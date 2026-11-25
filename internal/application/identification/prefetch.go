package identification

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strconv"
	"sync"
	"time"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bookcontent"
	"yomifolio/internal/config"
	"yomifolio/internal/metadata"
	"yomifolio/internal/runhandle"
	"yomifolio/internal/task"
)

// PrefetchType is the task type of evidence-packet prefetch runs.
const PrefetchType task.Type = "identification_prefetch"

// sourceInterval is the server-wide minimum spacing between two requests to one catalog source.
const sourceInterval = time.Second

// PrefetchAccess is what prefetch needs beyond the database.
type PrefetchAccess struct {
	Config    func() config.Config
	Source    func(config.Config, string) metadata.Provider
	Start     func(context.Context, task.RunSpec, task.Body) (task.Launched, error)
	ComicInfo func(ctx context.Context, bookID, libraryID int64) (bookcontent.ComicInfoClue, error)
	// Unthrottled turns off the per-source rate limit; only test assemblies set it.
	Unthrottled bool
}

// PrefetchProgress counts unprocessed series with and without a usable evidence packet.
type PrefetchProgress struct {
	Ready   int `json:"ready"`
	Pending int `json:"pending"`
}

// throttle spaces requests per catalog source across all prefetch runs.
type throttle struct {
	mu   sync.Mutex
	next map[string]time.Time
}

func (t *throttle) wait(ctx context.Context, source string) error {
	t.mu.Lock()
	now := time.Now()
	at := t.next[source]
	if at.Before(now) {
		at = now
	}
	t.next[source] = at.Add(sourceInterval)
	t.mu.Unlock()
	if d := time.Until(at); d > 0 {
		timer := time.NewTimer(d)
		defer timer.Stop()
		select {
		case <-timer.C:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

type throttledSource struct {
	metadata.Provider
	name     string
	throttle *throttle
}

func (s throttledSource) SearchMetadata(ctx context.Context, query string, limit, offset int) ([]*metadata.SeriesMetadata, int, error) {
	if err := s.throttle.wait(ctx, s.name); err != nil {
		return nil, 0, err
	}
	return s.Provider.SearchMetadata(ctx, query, limit, offset)
}

// WithPrefetch enables evidence-packet prefetch.
func (s *Service) WithPrefetch(access PrefetchAccess) *Service {
	s.prefetch = &access
	s.throttle = &throttle{next: map[string]time.Time{}}
	return s
}

// staleAfter is the age past which a packet is withheld from claims until a refresh replaces it.
const staleAfter = 30 * 24 * time.Hour

// offeredSQL holds for series offered for identification: unprocessed, or not found while an
// enabled source (:sources, a JSON array) is newly enabled, i.e. neither searched for the verdict
// nor among the sources enabled when its packet was fetched.
const offeredSQL = `((` + statusSQL + `)='unprocessed' OR ((` + statusSQL + `)='not_found' AND EXISTS(SELECT 1 FROM json_each(:sources) e WHERE e.value NOT IN (SELECT n.value FROM json_each(d.not_found_sources) n) AND e.value NOT IN (SELECT n.value FROM json_each(d.not_found_considered) n))))`

// readySQL holds when packet p may be handed out: fetched after :stale, and after the not-found
// verdict a newly enabled source reopened.
const readySQL = `(p.series_id IS NOT NULL AND p.fetched_at>=:stale AND (d.not_found_at IS NULL OR p.fetched_at>d.not_found_at))`

// fromSQL joins a series with its decisions and packet for offeredSQL and readySQL.
const fromSQL = ` FROM series s LEFT JOIN series_identification_decisions d ON d.series_id=s.id LEFT JOIN series_evidence_packets p ON p.series_id=s.id `

// pendingSQL selects offered series in scope (0 means every library) without a ready packet,
// narrowed to one selection.
const pendingSQL = `SELECT s.id` + fromSQL + `WHERE (:library=0 OR s.library_id=:library) AND ` + offeredSQL + ` AND NOT ` + readySQL + `
 AND (:since='' OR (p.series_id IS NULL AND s.created_at>=:since)) AND (NOT :outdated OR p.series_id IS NOT NULL) ORDER BY s.id`

// prefetchSelection narrows a run to part of the pending series. The zero value takes them all.
type prefetchSelection struct {
	// since keeps series without a packet created at or after it (SQLite timestamp text).
	since string
	// outdated keeps series whose packet exists but is stale or predates a reopening.
	outdated bool
}

// readiness binds the named parameters of offeredSQL and readySQL.
func (s *Service) readiness() []any {
	sources := []string{}
	if s.prefetch != nil {
		sources = delegated.CatalogSources(s.prefetch.Config())
	}
	raw, _ := json.Marshal(sources)
	return []any{sql.Named("sources", string(raw)), sql.Named("stale", s.now().UTC().Add(-staleAfter))}
}

// ErrLibraryNotFound reports a prefetch scope naming no library.
var ErrLibraryNotFound = errors.New("library not found")

// StartPrefetch launches one prefetch run over a library, or over every library when libraryID
// is 0. It only fetches offered series without a ready packet, so a run started after an
// interruption continues where the last one stopped; with nothing pending it launches no run.
func (s *Service) StartPrefetch(ctx context.Context, libraryID int64, trigger task.Trigger) (task.Launched, error) {
	return s.startPrefetch(ctx, libraryID, trigger, prefetchSelection{})
}

// ChainPrefetch follows a completed library scan with a prefetch over the series that scan
// added. It only runs while the MCP endpoint is configured, since no agent can claim otherwise.
func (s *Service) ChainPrefetch(ctx context.Context, libraryID int64, since time.Time) {
	if s.prefetch == nil {
		return
	}
	if origin, err := s.prefetch.Config().MCP.Origin(); origin == nil || err != nil {
		return
	}
	_, err := s.startPrefetch(ctx, libraryID, task.TriggerChained, prefetchSelection{since: since.UTC().Format(time.DateTime)})
	if err != nil && !errors.Is(err, task.ErrRunAlreadyActive) {
		slog.WarnContext(ctx, "Evidence prefetch after scan not started", "library_id", libraryID, "error", err)
	}
}

// refreshOutdated starts a refresh of the outdated packets in each library a claim found them in.
func (s *Service) refreshOutdated(ctx context.Context, libraries []int64) {
	for _, id := range libraries {
		_, err := s.startPrefetch(ctx, id, task.TriggerChained, prefetchSelection{outdated: true})
		if err != nil && !errors.Is(err, task.ErrRunAlreadyActive) {
			slog.WarnContext(ctx, "Evidence packet refresh not started", "library_id", id, "error", err)
		}
	}
}

func (s *Service) startPrefetch(ctx context.Context, libraryID int64, trigger task.Trigger, selection prefetchSelection) (task.Launched, error) {
	if s.prefetch == nil {
		return task.Launched{}, errors.New("evidence prefetch is not assembled")
	}
	scopeName := "全库"
	if libraryID != 0 {
		err := s.db.QueryRowContext(ctx, `SELECT name FROM libraries WHERE id=?`, libraryID).Scan(&scopeName)
		if errors.Is(err, sql.ErrNoRows) {
			return task.Launched{}, ErrLibraryNotFound
		}
		if err != nil {
			return task.Launched{}, err
		}
	}
	pending, err := s.pendingSeries(ctx, libraryID, selection)
	if err != nil || len(pending) == 0 {
		return task.Launched{}, err
	}
	spec := task.RunSpec{Identity: task.Identity{Type: PrefetchType, Scope: task.ScopeSystem}, LibraryIDs: []int64{task.AllLibraries}, Key: string(PrefetchType), Trigger: trigger, Total: len(pending), CanCancel: true, CanPause: true,
		ScopeName: scopeName, StartCode: "task.msg.identification_prefetch.start", CompleteCode: "task.msg.identification_prefetch.complete", CancelCode: "task.msg.identification_prefetch.cancelled", FailCode: "task.msg.identification_prefetch.failed"}
	if libraryID != 0 {
		spec.Identity = task.Identity{Type: PrefetchType, Scope: task.ScopeLibrary, ScopeID: libraryID}
		spec.LibraryIDs = []int64{libraryID}
		spec.Key = fmt.Sprintf("%s_library_%d", PrefetchType, libraryID)
	}
	return s.prefetch.Start(context.WithoutCancel(ctx), spec, func(ctx context.Context, h *runhandle.Handle) (task.Result, error) {
		return s.runPrefetch(ctx, h, libraryID, selection)
	})
}

func (s *Service) pendingSeries(ctx context.Context, libraryID int64, selection prefetchSelection) ([]int64, error) {
	args := append(s.readiness(), sql.Named("library", libraryID), sql.Named("since", selection.since), sql.Named("outdated", selection.outdated))
	rows, err := s.db.QueryContext(ctx, pendingSQL, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Service) runPrefetch(ctx context.Context, h *runhandle.Handle, libraryID int64, selection prefetchSelection) (task.Result, error) {
	pending, err := s.pendingSeries(ctx, libraryID, selection)
	if err != nil {
		return task.Result{}, err
	}
	total, ready := len(pending), 0
	for i, id := range pending {
		if err = h.Checkpoint(ctx); err != nil {
			return task.Result{}, err
		}
		current := i
		h.Report(runhandle.Frame{Current: &current, Total: &total, Phase: "prefetch", Metrics: map[string]int64{"ready": int64(ready)}})
		stored, e := s.prefetchSeries(ctx, h, id)
		if e != nil {
			if check := h.Checkpoint(ctx); check != nil {
				return task.Result{}, check
			}
			if ctx.Err() != nil {
				return task.Result{}, ctx.Err()
			}
			slog.WarnContext(ctx, "Evidence prefetch failed for series", "series_id", id, "error", e)
		}
		if stored {
			ready++
		}
	}
	done := total
	h.Report(runhandle.Frame{Current: &done, Total: &total, Phase: "prefetch", Metrics: map[string]int64{"ready": int64(ready)}})
	slog.InfoContext(ctx, "Evidence prefetch completed", "ready", ready, "total", total)
	return task.Result{Params: map[string]string{"ready": strconv.Itoa(ready), "total": strconv.Itoa(total)}}, nil
}

// prefetchSeries builds and stores one packet; it stores nothing when every source failed, so
// the series stays pending for the next run. A not-found series reopened by a newly enabled
// source is searched on the sources its verdict has not covered only.
func (s *Service) prefetchSeries(ctx context.Context, h *runhandle.Handle, seriesID int64) (bool, error) {
	local, err := s.seriesClues(ctx, seriesID)
	if err != nil {
		return false, err
	}
	excluded, err := excludedCandidates(ctx, s.db, seriesID)
	if err != nil {
		return false, err
	}
	packet := EvidencePacket{SeriesID: seriesID, FetchedAt: s.now().UTC(), Queries: searchTerms(local), Local: local}
	cfg := s.prefetch.Config()
	_, covered, err := notFoundSources(ctx, s.db, seriesID)
	if err != nil {
		return false, err
	}
	for _, name := range delegated.CatalogSources(cfg) {
		if !slices.Contains(covered, name) {
			packet.Sources = append(packet.Sources, SourceEvidence{Source: name, Status: EvidenceUnavailable, Candidates: []EvidenceCandidate{}})
		}
	}
	available, err := s.searchInto(ctx, h, cfg, &packet, packet.Queries, excluded, candidatesPerSource, covered)
	if err != nil || !available {
		return false, err
	}
	_, err = s.mergePacket(ctx, packet, packet, nil)
	return err == nil, err
}

// mergePacket is the only writer of evidence packets. It stores fresh when the series has no
// packet yet; otherwise it folds the available sources of found into the stored packet: every
// stored candidate stays (excluded ones are hidden when read), new entries are appended, and
// research is recorded. Writers are serialized so a research and a prefetch never overwrite
// each other. It returns how many candidates were appended to a stored packet.
func (s *Service) mergePacket(ctx context.Context, fresh, found EvidencePacket, research *ResearchRecord) (int, error) {
	s.packetMu.Lock()
	defer s.packetMu.Unlock()
	packet, err := storedPacket(ctx, s.db, fresh.SeriesID)
	if errors.Is(err, ErrNotFound) {
		packet = fresh
	} else if err != nil {
		return 0, err
	}
	added := 0
	for _, src := range found.Sources {
		if src.Status != EvidenceAvailable {
			continue
		}
		into := packet.source(src.Source)
		into.Status = EvidenceAvailable
		for _, c := range src.Candidates {
			if !hasEntry(into.Candidates, c.EntryID) {
				into.Candidates = append(into.Candidates, c)
				added++
			}
		}
	}
	if research != nil {
		packet.Researches = append(packet.Researches, *research)
	} else {
		// A prefetch that found anything refreshes the packet, so its fetch time moves.
		packet.FetchedAt = fresh.FetchedAt
	}
	return added, s.storePacket(ctx, packet)
}

// seriesClues reads the local clues of a series, including the first available ComicInfo.
func (s *Service) seriesClues(ctx context.Context, seriesID int64) (LocalClues, error) {
	local, libraryID, books, err := s.localClues(ctx, seriesID)
	if err != nil {
		return local, err
	}
	for _, book := range books {
		clue, e := s.prefetch.ComicInfo(ctx, book, libraryID)
		if e != nil {
			if ctx.Err() != nil {
				return local, ctx.Err()
			}
			continue
		}
		if clue.Status == "available" {
			local.ComicInfoSeries, local.ComicInfoWriter, local.ComicInfoYear = clue.Series, clue.Writer, clue.Year
			break
		}
	}
	return local, nil
}

// searchInto fans each query out over the catalog sources outside skip and merges the results
// into packet: a source that answers becomes available, keeps its existing candidates, and gains
// at most perSource new candidates that are neither excluded nor already present. A source
// missing from the packet is added. It reports whether any source answered.
func (s *Service) searchInto(ctx context.Context, h *runhandle.Handle, cfg config.Config, packet *EvidencePacket, queries []string, excluded map[string]bool, perSource int, skip []string) (bool, error) {
	added := map[string]int{}
	source := func(cfg config.Config, name string) metadata.Provider {
		if slices.Contains(skip, name) {
			return nil
		}
		p := s.prefetch.Source(cfg, name)
		if p == nil || s.prefetch.Unthrottled {
			return p
		}
		return throttledSource{Provider: p, name: name, throttle: s.throttle}
	}
	available := false
	full := map[[2]string]metadata.SeriesMetadata{}
	for _, query := range queries {
		_, err := delegated.FanOutSources(ctx, cfg, source, delegated.SourceQuery{Text: query, Limit: searchPageSize}, h.Checkpoint, func(_, _ int, page delegated.SourcePage) delegated.SourcePage {
			if page.Status != delegated.SourceAvailable {
				return page
			}
			evidence := packet.source(page.Source)
			evidence.Status, available = EvidenceAvailable, true
			for _, c := range page.Candidates {
				id := entryID(c.Metadata)
				if added[page.Source] == perSource || id == "" || excluded[page.Source+"\x00"+id] || hasEntry(evidence.Candidates, id) {
					continue
				}
				evidence.Candidates = append(evidence.Candidates, candidate(c.Metadata, packet.Local))
				added[page.Source]++
				full[[2]string{page.Source, id}] = c.Metadata
			}
			return page
		})
		if err != nil {
			return false, err
		}
	}
	return available, s.storeSourceMetadata(ctx, packet.SeriesID, full)
}

// storeSourceMetadata keeps the full source metadata of newly found candidates beside the
// evidence packet, for supplementation once one of them is confirmed.
func (s *Service) storeSourceMetadata(ctx context.Context, seriesID int64, full map[[2]string]metadata.SeriesMetadata) error {
	for key, m := range full {
		raw, err := json.Marshal(m)
		if err != nil {
			return err
		}
		if _, err = s.db.ExecContext(ctx, `INSERT INTO series_evidence_sources(series_id,source,entry_id,metadata) VALUES(?,?,?,?)
ON CONFLICT(series_id,source,entry_id) DO UPDATE SET metadata=excluded.metadata`, seriesID, key[0], key[1], string(raw)); err != nil {
			return err
		}
	}
	return nil
}

// source returns the packet's part for one catalog source, adding it when missing.
func (p *EvidencePacket) source(name string) *SourceEvidence {
	for i := range p.Sources {
		if p.Sources[i].Source == name {
			return &p.Sources[i]
		}
	}
	p.Sources = append(p.Sources, SourceEvidence{Source: name, Status: EvidenceUnavailable, Candidates: []EvidenceCandidate{}})
	return &p.Sources[len(p.Sources)-1]
}

func (s *Service) storePacket(ctx context.Context, packet EvidencePacket) error {
	raw, err := json.Marshal(packet)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO series_evidence_packets(series_id,packet,fetched_at) VALUES(?,?,?)
ON CONFLICT(series_id) DO UPDATE SET packet=excluded.packet, fetched_at=excluded.fetched_at`, packet.SeriesID, string(raw), packet.FetchedAt)
	return err
}

func hasEntry(candidates []EvidenceCandidate, id string) bool {
	for _, c := range candidates {
		if c.EntryID == id {
			return true
		}
	}
	return false
}

// localClues reads the series' directory name, book count and first file names, and returns
// the books whose ComicInfo may be consulted.
func (s *Service) localClues(ctx context.Context, seriesID int64) (LocalClues, int64, []int64, error) {
	local := LocalClues{FileNames: []string{}}
	var libraryID int64
	if err := s.db.QueryRowContext(ctx, `SELECT name, library_id, (SELECT count(*) FROM books b WHERE b.series_id=s.id) FROM series s WHERE id=?`, seriesID).Scan(&local.DirectoryName, &libraryID, &local.BookCount); err != nil {
		return local, 0, nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id, name FROM books WHERE series_id=? ORDER BY sort_number IS NULL, sort_number, name, id LIMIT ?`, seriesID, localFileNames)
	if err != nil {
		return local, 0, nil, err
	}
	defer rows.Close()
	var books []int64
	for rows.Next() {
		var id int64
		var name string
		if err = rows.Scan(&id, &name); err != nil {
			return local, 0, nil, err
		}
		books = append(books, id)
		local.FileNames = append(local.FileNames, name)
	}
	return local, libraryID, books, rows.Err()
}

// queryer is a database or a transaction to read from.
type queryer interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

func excludedCandidates(ctx context.Context, q queryer, seriesID int64) (map[string]bool, error) {
	rows, err := q.QueryContext(ctx, `SELECT source, entry_id FROM series_excluded_candidates WHERE series_id=?`, seriesID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var source, id string
		if err = rows.Scan(&source, &id); err != nil {
			return nil, err
		}
		out[source+"\x00"+id] = true
	}
	return out, rows.Err()
}

// Evidence reads the stored evidence packet of one series for the owner.
func (s *Service) Evidence(ctx context.Context, seriesID int64) (EvidencePacket, error) {
	return storedEvidence(ctx, s.db, seriesID)
}

// storedEvidence reads a stored packet without the candidates excluded since it was fetched.
func storedEvidence(ctx context.Context, q queryer, seriesID int64) (EvidencePacket, error) {
	packet, err := storedPacket(ctx, q, seriesID)
	if err != nil {
		return packet, err
	}
	// Candidates excluded after the fetch leave the packet too.
	excluded, err := excludedCandidates(ctx, q, seriesID)
	if err != nil {
		return EvidencePacket{}, err
	}
	for i := range packet.Sources {
		kept := packet.Sources[i].Candidates[:0]
		for _, c := range packet.Sources[i].Candidates {
			if !excluded[packet.Sources[i].Source+"\x00"+c.EntryID] {
				kept = append(kept, c)
			}
		}
		packet.Sources[i].Candidates = kept
	}
	return packet, nil
}

// storedPacket reads a stored packet as written; ErrNotFound when the series has none.
func storedPacket(ctx context.Context, q queryer, seriesID int64) (EvidencePacket, error) {
	var raw string
	err := q.QueryRowContext(ctx, `SELECT packet FROM series_evidence_packets WHERE series_id=?`, seriesID).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return EvidencePacket{}, ErrNotFound
	}
	if err != nil {
		return EvidencePacket{}, err
	}
	var packet EvidencePacket
	if err = json.Unmarshal([]byte(raw), &packet); err != nil {
		return EvidencePacket{}, err
	}
	return packet, nil
}

// prefetchCounts counts the offered series of one library with and without a ready packet.
func (s *Service) prefetchCounts(ctx context.Context, libraryID int64) (PrefetchProgress, error) {
	var out PrefetchProgress
	err := s.db.QueryRowContext(ctx, `SELECT coalesce(sum(`+readySQL+`),0), coalesce(sum(NOT `+readySQL+`),0)`+fromSQL+`WHERE s.library_id=:library AND `+offeredSQL,
		append(s.readiness(), sql.Named("library", libraryID))...).Scan(&out.Ready, &out.Pending)
	return out, err
}

// notFoundSources reads the sources a standing not-found verdict searched, and those it covered:
// searched or enabled when its packet was fetched. Both are nil without such a verdict.
func notFoundSources(ctx context.Context, q queryer, seriesID int64) (searched, covered []string, err error) {
	var rawSearched, rawConsidered string
	err = q.QueryRowContext(ctx, `SELECT not_found_sources, not_found_considered FROM series_identification_decisions WHERE series_id=? AND not_found_at IS NOT NULL`, seriesID).Scan(&rawSearched, &rawConsidered)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	var considered []string
	if err = json.Unmarshal([]byte(rawSearched), &searched); err == nil {
		err = json.Unmarshal([]byte(rawConsidered), &considered)
	}
	covered = append(slices.Clone(searched), considered...)
	slices.Sort(covered)
	return searched, slices.Compact(covered), err
}
