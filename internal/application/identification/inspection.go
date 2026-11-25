package identification

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"yomifolio/internal/application/delegated"
)

// Duplicate group reasons.
const (
	DuplicateSameName        = "same_name"
	DuplicateSameSourceEntry = "same_source_entry"
)

// DuplicatesInput pages suspected duplicate groups over the credential's libraries.
type DuplicatesInput struct {
	LibraryIDs []int64 `json:"library_ids,omitempty" jsonschema:"optional subset of the credential's libraries; default all"`
	AfterKey   string  `json:"after_key,omitempty" jsonschema:"exclusive group key cursor from next_after_key"`
	Limit      int     `json:"limit,omitempty" jsonschema:"groups per page, 1..50, default 20"`
}

// DuplicateSeries is one member of a suspected duplicate group.
type DuplicateSeries struct {
	ID            int64  `json:"id"`
	LibraryID     int64  `json:"library_id"`
	DirectoryName string `json:"directory_name"`
	Title         string `json:"title"`
}

// DuplicateGroup is two or more series sharing a normalized name or an identified source entry.
type DuplicateGroup struct {
	Key    string            `json:"key"`
	Reason string            `json:"reason"`
	Series []DuplicateSeries `json:"series"`
}

// DuplicatesPage is one page of groups ordered by key.
type DuplicatesPage struct {
	LibraryIDs   []int64          `json:"library_ids"`
	Groups       []DuplicateGroup `json:"groups"`
	NextAfterKey string           `json:"next_after_key,omitempty"`
}

// TagUsageInput pages tag usage over the credential's libraries.
type TagUsageInput struct {
	LibraryIDs []int64 `json:"library_ids,omitempty" jsonschema:"optional subset of the credential's libraries; default all"`
	AfterName  string  `json:"after_name,omitempty" jsonschema:"exclusive tag name cursor from next_after_name"`
	Limit      int     `json:"limit,omitempty" jsonschema:"tags per page, 1..200, default 100"`
}

// TagUsage counts the granted series carrying one tag.
type TagUsage struct {
	Name        string `json:"name"`
	SeriesCount int    `json:"series_count"`
}

// TagUsagePage is one page of tags ordered by name.
type TagUsagePage struct {
	LibraryIDs    []int64    `json:"library_ids"`
	Items         []TagUsage `json:"items"`
	NextAfterName string     `json:"next_after_name,omitempty"`
}

// IssueInput is a non-identification report of one series.
type IssueInput struct {
	SeriesID int64          `json:"series_id"`
	Category ReportCategory `json:"category" jsonschema:"suspected_misgrouping, suspected_duplicate, tag_problem or challenged_human_identification"`
	Reason   string         `json:"reason" jsonschema:"one sentence, at most 300 characters"`
}

// IssueReceipt confirms a filed note.
type IssueReceipt struct {
	SeriesID int64          `json:"series_id"`
	Category ReportCategory `json:"category"`
	Filed    bool           `json:"filed"`
}

// readableLibraries resolves the requested libraries, or all of the credential's, each of which
// must currently grant read.
func (s *Service) readableLibraries(ctx context.Context, subject delegated.Subject, requested []int64) ([]int64, error) {
	if len(requested) > 256 {
		return nil, delegated.ErrInvalid
	}
	libraries := slices.Clone(requested)
	if len(libraries) == 0 {
		authority, err := s.delegated.Credential(ctx, subject)
		if err != nil {
			return nil, err
		}
		libraries = slices.Clone(authority.LibraryIDs)
	}
	slices.Sort(libraries)
	libraries = slices.Compact(libraries)
	for _, id := range libraries {
		if id <= 0 {
			return nil, delegated.ErrInvalid
		}
		if err := s.delegated.Authorize(ctx, subject, id, delegated.Read); err != nil {
			return nil, err
		}
	}
	return libraries, nil
}

func inClause(ids []int64) (string, []any) {
	args := make([]any, len(ids))
	for i, id := range ids {
		args[i] = id
	}
	return strings.TrimSuffix(strings.Repeat("?,", len(ids)), ","), args
}

// FindDuplicates groups the granted series that share a normalized name (directory name or
// title) or an identification conclusion on the same source entry.
func (s *Service) FindDuplicates(ctx context.Context, subject delegated.Subject, in DuplicatesInput) (DuplicatesPage, error) {
	if in.Limit < 0 || in.Limit > 50 {
		return DuplicatesPage{}, delegated.ErrInvalid
	}
	if in.Limit == 0 {
		in.Limit = 20
	}
	libraries, err := s.readableLibraries(ctx, subject, in.LibraryIDs)
	if err != nil {
		return DuplicatesPage{}, err
	}
	out := DuplicatesPage{LibraryIDs: libraries, Groups: []DuplicateGroup{}}
	if len(libraries) == 0 {
		return out, nil
	}
	marks, args := inClause(libraries)
	members := map[string][]DuplicateSeries{}
	add := func(key string, v DuplicateSeries) {
		if group := members[key]; len(group) == 0 || group[len(group)-1].ID != v.ID {
			members[key] = append(group, v)
		}
	}
	rows, err := s.db.QueryContext(ctx, `SELECT id,library_id,name,coalesce(title,'') FROM series WHERE library_id IN (`+marks+`) ORDER BY id`, args...)
	if err != nil {
		return out, err
	}
	byID := map[int64]DuplicateSeries{}
	for rows.Next() {
		var v DuplicateSeries
		if err = rows.Scan(&v.ID, &v.LibraryID, &v.DirectoryName, &v.Title); err != nil {
			rows.Close()
			return out, err
		}
		byID[v.ID] = v
		for _, name := range []string{cleanSearchTerm(v.DirectoryName), v.Title} {
			if key := normalizeTitle(name); key != "" {
				add(DuplicateSameName+":"+key, v)
			}
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	rows, err = s.db.QueryContext(ctx, `SELECT i.series_id,i.source,i.entry_id FROM series_identifications i JOIN series s ON s.id=i.series_id WHERE s.library_id IN (`+marks+`) ORDER BY i.series_id`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var source, entry string
		if err = rows.Scan(&id, &source, &entry); err != nil {
			return out, err
		}
		add(DuplicateSameSourceEntry+":"+source+"/"+entry, byID[id])
	}
	if err = rows.Err(); err != nil {
		return out, err
	}
	keys := make([]string, 0, len(members))
	for key, group := range members {
		if len(group) > 1 && key > in.AfterKey {
			keys = append(keys, key)
		}
	}
	slices.Sort(keys)
	for i, key := range keys {
		if i == in.Limit {
			out.NextAfterKey = keys[i-1]
			break
		}
		reason, _, _ := strings.Cut(key, ":")
		out.Groups = append(out.Groups, DuplicateGroup{Key: key, Reason: reason, Series: members[key]})
	}
	return out, nil
}

// TagUsage counts granted series per tag; tags no granted series carries are left out.
func (s *Service) TagUsage(ctx context.Context, subject delegated.Subject, in TagUsageInput) (TagUsagePage, error) {
	if in.Limit < 0 || in.Limit > 200 {
		return TagUsagePage{}, delegated.ErrInvalid
	}
	if in.Limit == 0 {
		in.Limit = 100
	}
	libraries, err := s.readableLibraries(ctx, subject, in.LibraryIDs)
	if err != nil {
		return TagUsagePage{}, err
	}
	out := TagUsagePage{LibraryIDs: libraries, Items: []TagUsage{}}
	if len(libraries) == 0 {
		return out, nil
	}
	marks, args := inClause(libraries)
	args = append(args, in.AfterName, in.Limit+1)
	rows, err := s.db.QueryContext(ctx, `SELECT t.name, count(*) FROM tags t JOIN series_tags st ON st.tag_id=t.id JOIN series s ON s.id=st.series_id
WHERE s.library_id IN (`+marks+`) AND t.name>? GROUP BY t.id ORDER BY t.name LIMIT ?`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var v TagUsage
		if err = rows.Scan(&v.Name, &v.SeriesCount); err != nil {
			return out, err
		}
		out.Items = append(out.Items, v)
	}
	if len(out.Items) > in.Limit {
		out.Items = out.Items[:in.Limit]
		out.NextAfterName = out.Items[in.Limit-1].Name
	}
	return out, rows.Err()
}

// ReportIssue files a report that does not put the series before a human. It needs only read on
// the series' library; only a challenge of a human identification changes the status, to recheck.
func (s *Service) ReportIssue(ctx context.Context, subject delegated.Subject, in IssueInput) (IssueReceipt, error) {
	reason := strings.TrimSpace(in.Reason)
	if !in.Category.Valid() || in.Category.BlocksIdentification() || reason == "" || utf8.RuneCountInString(reason) > maxReasonRunes {
		return IssueReceipt{}, delegated.ErrInvalid
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return IssueReceipt{}, err
	}
	defer func() { _ = tx.Rollback() }()
	var library int64
	if err = tx.QueryRowContext(ctx, `SELECT library_id FROM series WHERE id=?`, in.SeriesID).Scan(&library); errors.Is(err, sql.ErrNoRows) {
		return IssueReceipt{}, delegated.ErrDenied
	} else if err != nil {
		return IssueReceipt{}, err
	}
	if err = delegated.AuthorizeTx(ctx, tx, subject, library, delegated.Read); err != nil {
		return IssueReceipt{}, err
	}
	if err = s.fileReport(ctx, tx, Report{SeriesID: in.SeriesID, Category: in.Category, Reason: reason, Reporter: subject}); err != nil {
		if errors.As(err, new(rejection)) {
			return IssueReceipt{}, delegated.ErrInvalid
		}
		return IssueReceipt{}, err
	}
	if err = tx.Commit(); err != nil {
		return IssueReceipt{}, err
	}
	return IssueReceipt{SeriesID: in.SeriesID, Category: in.Category, Filed: true}, nil
}
