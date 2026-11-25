package identification

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode"

	"yomifolio/internal/application/delegated"
	"yomifolio/internal/runhandle"
	"yomifolio/internal/task"
)

// ResearchType is the task type of single-series custom searches.
const ResearchType task.Type = "identification_research"

// maxResearchQueryRunes bounds a custom search term; source titles with an author fit easily.
const maxResearchQueryRunes = 100

// ResearchRecord is one custom search merged into an evidence packet.
type ResearchRecord struct {
	Query string    `json:"query"`
	At    time.Time `json:"at"`
}

// ResearchStarted is the owner-facing answer to starting a custom search.
type ResearchStarted struct {
	RunID    int64          `json:"run_id"`
	SeriesID int64          `json:"series_id"`
	Query    string         `json:"query"`
	Status   task.RunStatus `json:"status"`
}

// ResearchInput is the MCP request to research one series with a custom search term.
type ResearchInput struct {
	SeriesID int64  `json:"series_id" jsonschema:"series to research"`
	Query    string `json:"query" jsonschema:"custom search term, 1..100 characters with a letter or digit"`
}

// prepareRun lets a caller wrap a run with its own authorization before it starts.
type prepareRun func(task.RunSpec, task.Body) (task.RunSpec, task.Body, error)

// cleanResearchQuery trims a custom term and enforces its bounds: 1..100 runes, no control
// characters, and at least one letter or digit.
func cleanResearchQuery(query string) (string, error) {
	query = strings.TrimSpace(query)
	if query == "" || len([]rune(query)) > maxResearchQueryRunes || normalizeTitle(query) == "" || strings.IndexFunc(query, unicode.IsControl) >= 0 {
		return "", delegated.ErrInvalid
	}
	return query, nil
}

// StartResearch starts the owner's custom search of one series. An invalid term is
// delegated.ErrInvalid; an unknown series is ErrNotFound.
func (s *Service) StartResearch(ctx context.Context, seriesID int64, query string) (ResearchStarted, error) {
	query, err := cleanResearchQuery(query)
	if err != nil {
		return ResearchStarted{}, err
	}
	library, err := s.seriesLibrary(ctx, seriesID)
	if err != nil {
		return ResearchStarted{}, err
	}
	launched, err := s.startResearch(ctx, seriesID, library, query, task.TriggerManual, nil)
	if err != nil {
		return ResearchStarted{}, err
	}
	return ResearchStarted{RunID: launched.Run.ID, SeriesID: seriesID, Query: query, Status: launched.Run.Status}, nil
}

// ResearchForCredential starts the same search as a run owned by the credential; it needs
// metadata_write on the series' library, and an unknown series is denied like an unauthorized one.
func (s *Service) ResearchForCredential(ctx context.Context, subject delegated.Subject, in ResearchInput) (delegated.Run, error) {
	query, err := cleanResearchQuery(in.Query)
	if err != nil {
		return delegated.Run{}, err
	}
	if in.SeriesID <= 0 {
		return delegated.Run{}, delegated.ErrDenied
	}
	library, err := s.seriesLibrary(ctx, in.SeriesID)
	if errors.Is(err, ErrNotFound) {
		return delegated.Run{}, delegated.ErrDenied
	}
	if err != nil {
		return delegated.Run{}, err
	}
	launched, err := s.startResearch(ctx, in.SeriesID, library, query, task.TriggerManual, func(spec task.RunSpec, body task.Body) (task.RunSpec, task.Body, error) {
		return s.delegated.PrepareRun(ctx, subject, library, delegated.MetadataWrite, spec, body)
	})
	if err != nil {
		return delegated.Run{}, err
	}
	return delegated.Run{ID: launched.Run.ID, LibraryID: library, Status: launched.Run.Status, Current: launched.Run.Current, Total: launched.Run.Total, Coalesced: launched.Coalesced}, nil
}

func (s *Service) seriesLibrary(ctx context.Context, seriesID int64) (int64, error) {
	var library int64
	err := s.db.QueryRowContext(ctx, `SELECT library_id FROM series WHERE id=?`, seriesID).Scan(&library)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrNotFound
	}
	return library, err
}

// startResearch is the one use case behind both entries. The run is cancellable and runs on its
// own context, so a closed request or MCP session does not stop it.
func (s *Service) startResearch(ctx context.Context, seriesID, library int64, query string, trigger task.Trigger, prepare prepareRun) (task.Launched, error) {
	if s.prefetch == nil {
		return task.Launched{}, errors.New("evidence research is not assembled")
	}
	// The term is part of the variant, so two different terms on one series never coalesce.
	sum := sha256.Sum256([]byte(query))
	variant := task.Variant(fmt.Sprintf("series:%d:%x", seriesID, sum[:8]))
	spec := task.RunSpec{Identity: task.Identity{Type: ResearchType, Scope: task.ScopeLibrary, ScopeID: library, Variant: variant},
		LibraryIDs: []int64{library}, Key: fmt.Sprintf("%s_series_%d", ResearchType, seriesID), Trigger: trigger, Total: 1, CanCancel: true,
		Args:      map[string]string{"series_id": strconv.FormatInt(seriesID, 10), "query": query},
		StartCode: "task.msg.identification_research.start", CompleteCode: "task.msg.identification_research.complete", CancelCode: "task.msg.identification_research.cancelled", FailCode: "task.msg.identification_research.failed"}
	body := task.Body(func(ctx context.Context, h *runhandle.Handle) (task.Result, error) {
		return s.runResearch(ctx, h, seriesID, query)
	})
	if prepare != nil {
		var err error
		if spec, body, err = prepare(spec, body); err != nil {
			return task.Launched{}, err
		}
	}
	return s.prefetch.Start(ctx, spec, body)
}

func (s *Service) runResearch(ctx context.Context, h *runhandle.Handle, seriesID int64, query string) (task.Result, error) {
	zero, one := 0, 1
	h.Report(runhandle.Frame{Current: &zero, Total: &one, Phase: "research"})
	local, err := s.seriesClues(ctx, seriesID)
	if err != nil {
		return task.Result{}, err
	}
	excluded, err := s.excluded(ctx, seriesID)
	if err != nil {
		return task.Result{}, err
	}
	// The search happens on a scratch packet so a slow source never holds the merge lock.
	// It starts from the stored candidates, so entries already present do not use up the
	// per-source allowance of new ones.
	scratch, err := s.storedPacket(ctx, seriesID)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return task.Result{}, err
	}
	scratch = EvidencePacket{SeriesID: seriesID, Local: local, Sources: scratch.Sources}
	for i := range scratch.Sources {
		scratch.Sources[i].Status = EvidenceUnavailable
	}
	available, err := s.searchInto(ctx, h, s.prefetch.Config(), &scratch, []string{query}, excluded, candidatesPerSource)
	if err != nil {
		return task.Result{}, err
	}
	if err = h.Checkpoint(ctx); err != nil {
		return task.Result{}, err
	}
	added := 0
	if available {
		if added, err = s.mergeResearch(ctx, seriesID, query, local, scratch, excluded); err != nil {
			return task.Result{}, err
		}
	}
	h.Report(runhandle.Frame{Current: &one, Total: &one, Phase: "research", Metrics: map[string]int64{"added": int64(added)}})
	return task.Result{Params: map[string]string{"added": strconv.Itoa(added), "available": strconv.FormatBool(available)}}, nil
}

// mergeResearch folds a search result into the stored packet, or stores a new packet when the
// series has none. Existing candidates stay; a source that answered becomes available; excluded
// and already-present entries are skipped.
func (s *Service) mergeResearch(ctx context.Context, seriesID int64, query string, local LocalClues, found EvidencePacket, excluded map[string]bool) (int, error) {
	s.researchMu.Lock()
	defer s.researchMu.Unlock()
	now := s.now().UTC()
	packet, err := s.storedPacket(ctx, seriesID)
	if errors.Is(err, ErrNotFound) {
		packet = EvidencePacket{SeriesID: seriesID, FetchedAt: now, Queries: searchTerms(local), Local: local}
		for _, name := range delegated.CatalogSources(s.prefetch.Config()) {
			packet.source(name)
		}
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
		kept := into.Candidates[:0]
		for _, c := range into.Candidates {
			if !excluded[src.Source+"\x00"+c.EntryID] {
				kept = append(kept, c)
			}
		}
		into.Candidates = kept
		for _, c := range src.Candidates {
			if !excluded[src.Source+"\x00"+c.EntryID] && !hasEntry(into.Candidates, c.EntryID) {
				into.Candidates = append(into.Candidates, c)
				added++
			}
		}
	}
	packet.Researches = append(packet.Researches, ResearchRecord{Query: query, At: now})
	return added, s.storePacket(ctx, packet)
}
