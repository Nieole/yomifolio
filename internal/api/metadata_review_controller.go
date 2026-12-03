package api

import (
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"yomifolio/internal/application"
	"yomifolio/internal/database"
	"yomifolio/internal/proposal"
)

type MetadataReviewFieldView struct {
	Name       string  `json:"name"`
	Label      string  `json:"label"`
	Current    string  `json:"current"`
	Proposed   string  `json:"proposed"`
	Confidence float64 `json:"confidence"`
	Locked     bool    `json:"locked"`
	Source     string  `json:"source"`
	SourceURL  string  `json:"source_url"`
}

type MetadataReviewView struct {
	ID          int64                     `json:"id"`
	SeriesID    int64                     `json:"series_id"`
	Provider    string                    `json:"provider"`
	SourceURL   string                    `json:"source_url"`
	SourceID    int64                     `json:"source_id"`
	SourceQuery string                    `json:"source_query"`
	Summary     string                    `json:"summary"`
	Confidence  float64                   `json:"confidence"`
	Status      string                    `json:"status"`
	RawPayload  string                    `json:"raw_payload"`
	CreatedAt   time.Time                 `json:"created_at"`
	UpdatedAt   time.Time                 `json:"updated_at"`
	AppliedAt   *time.Time                `json:"applied_at"`
	RejectedAt  *time.Time                `json:"rejected_at"`
	Fields      []MetadataReviewFieldView `json:"fields"`
}

type MetadataProvenanceView struct {
	FieldName  string    `json:"field_name"`
	Label      string    `json:"label"`
	Value      string    `json:"value"`
	Source     string    `json:"source"`
	SourceURL  string    `json:"source_url"`
	Confidence float64   `json:"confidence"`
	UpdatedAt  time.Time `json:"updated_at"`
}

type MetadataReviewResponse struct {
	Reviews    []MetadataReviewView     `json:"reviews"`
	Provenance []MetadataProvenanceView `json:"provenance"`
}

// MetadataReviewInboxItem is one pending proposal in the inbox, with the series and library it
// proposes for. field_count and locked_field_count count the fields it carries.
type MetadataReviewInboxItem struct {
	MetadataReviewView
	LibraryID        int64  `json:"library_id"`
	LibraryName      string `json:"library_name"`
	SeriesName       string `json:"series_name"`
	SeriesTitle      string `json:"series_title"`
	CoverBookID      int64  `json:"cover_book_id"`
	FieldCount       int64  `json:"field_count"`
	LockedFieldCount int64  `json:"locked_field_count"`
}

// MetadataReviewInboxPage is one page of pending proposals.
type MetadataReviewInboxPage struct {
	Items  []MetadataReviewInboxItem `json:"items"`
	Total  int64                     `json:"total"`
	Limit  int64                     `json:"limit"`
	Offset int64                     `json:"offset"`
}

// MetadataReviewMode chooses which of a proposal's fields a batch applies.
type MetadataReviewMode string

const (
	// MetadataReviewAllFields applies every field the proposal carries.
	MetadataReviewAllFields MetadataReviewMode = "all"
	// MetadataReviewFillEmpty applies only the fields the series leaves empty.
	MetadataReviewFillEmpty MetadataReviewMode = "fill_empty"
)

// MetadataReviewBatch decides up to maxMetadataReviewBatch proposals at once; an empty mode applies
// every field.
type MetadataReviewBatch struct {
	ReviewIDs []int64            `json:"review_ids"`
	Mode      MetadataReviewMode `json:"mode"`
}

// maxMetadataReviewBatch is how many proposals one batch decides; the page sends larger selections
// in batches.
const maxMetadataReviewBatch = 100

// MetadataReviewBatchResult sorts a batch's proposals by what deciding them did. applied and
// rejected are done and leave the inbox; partial wrote some fields and stays pending; skipped wrote
// nothing (locked or no change) and stays pending; conflict was decided by another request first;
// failed could not be decided.
type MetadataReviewBatchResult struct {
	Mode     MetadataReviewMode `json:"mode"`
	Total    int                `json:"total"`
	Applied  []int64            `json:"applied"`
	Partial  []int64            `json:"partial"`
	Rejected []int64            `json:"rejected"`
	Skipped  []int64            `json:"skipped"`
	Conflict []int64            `json:"conflict"`
	Failed   []int64            `json:"failed"`
}

// MetadataReviewOutcome is what applying one proposal did.
type MetadataReviewOutcome string

const (
	// MetadataReviewApplied wrote every field and closed the proposal.
	MetadataReviewApplied MetadataReviewOutcome = "applied"
	// MetadataReviewPartial wrote some fields; the proposal stays pending with the rest.
	MetadataReviewPartial MetadataReviewOutcome = "partial"
	// MetadataReviewLockedSkipped wrote nothing because the series locks every field it carries.
	MetadataReviewLockedSkipped MetadataReviewOutcome = "locked_skipped"
	// MetadataReviewNoChanges wrote nothing because nothing would change.
	MetadataReviewNoChanges MetadataReviewOutcome = "no_changes"
)

// MetadataReviewApplication is what applying one proposal did, and to which fields.
type MetadataReviewApplication struct {
	ReviewID        int64                 `json:"review_id"`
	Outcome         MetadataReviewOutcome `json:"outcome"`
	AppliedFields   []string              `json:"applied_fields"`
	RemainingFields []string              `json:"remaining_fields"`
}

// MetadataReviewRejection names the proposal a rejection closed.
type MetadataReviewRejection struct {
	ReviewID int64 `json:"review_id"`
}

func metadataFieldLabel(name string) string {
	switch name {
	case "title":
		return "Title"
	case "summary":
		return "Summary"
	case "publisher":
		return "Publisher"
	case "status":
		return "Status"
	case "rating":
		return "Rating"
	case "tags":
		return "Tags"
	case "authors":
		return "Authors"
	case "source_link":
		return "Source link"
	default:
		return titleFieldLabel(strings.ReplaceAll(name, "_", " "))
	}
}

// titleFieldLabel upper-cases the first letter of each space-separated word (ASCII field keys such
// as "release date"), replacing the deprecated strings.Title for the metadata-field-label use case.
func titleFieldLabel(s string) string {
	words := strings.Fields(s)
	for i, w := range words {
		if w == "" {
			continue
		}
		words[i] = strings.ToUpper(w[:1]) + w[1:]
	}
	return strings.Join(words, " ")
}

// metadataReviewFieldToView 把待审字段转成前端视图：只搬字段，只补面向用户的标签。
// 锁定标志由 proposal.Field.Locked 定值，展示层不得参与那条规则。
func metadataReviewFieldToView(field proposal.Field) MetadataReviewFieldView {
	return MetadataReviewFieldView{
		Name:       field.Name,
		Label:      metadataFieldLabel(field.Name),
		Current:    field.Current,
		Proposed:   field.Proposed,
		Confidence: field.Confidence,
		Locked:     field.Locked,
		Source:     field.Source,
		SourceURL:  field.SourceURL,
	}
}

func metadataReviewToView(review database.MetadataReview, fields []proposal.Field) MetadataReviewView {
	view := MetadataReviewView{
		ID:          review.ID,
		SeriesID:    review.SeriesID,
		Provider:    review.Provider,
		SourceURL:   review.SourceUrl,
		SourceID:    review.SourceID,
		SourceQuery: review.SourceQuery,
		Summary:     review.Summary,
		Confidence:  review.Confidence,
		Status:      review.Status,
		RawPayload:  review.RawPayload,
		CreatedAt:   review.CreatedAt,
		UpdatedAt:   review.UpdatedAt,
		AppliedAt:   nullableTime(review.AppliedAt),
		RejectedAt:  nullableTime(review.RejectedAt),
		Fields:      make([]MetadataReviewFieldView, 0, len(fields)),
	}
	for _, field := range fields {
		view.Fields = append(view.Fields, metadataReviewFieldToView(field))
	}
	return view
}

func metadataReviewInboxRowToView(row database.ListPendingMetadataReviewInboxRow, fields []proposal.Field) MetadataReviewInboxItem {
	review := database.MetadataReview{
		ID:          row.ID,
		SeriesID:    row.SeriesID,
		Provider:    row.Provider,
		SourceUrl:   row.SourceUrl,
		SourceID:    row.SourceID,
		SourceQuery: row.SourceQuery,
		Summary:     row.Summary,
		Confidence:  row.Confidence,
		Status:      row.Status,
		RawPayload:  row.RawPayload,
		CreatedAt:   row.CreatedAt,
		UpdatedAt:   row.UpdatedAt,
		AppliedAt:   row.AppliedAt,
		RejectedAt:  row.RejectedAt,
	}
	view := MetadataReviewInboxItem{
		MetadataReviewView: metadataReviewToView(review, fields),
		LibraryID:          row.LibraryID,
		LibraryName:        row.LibraryName,
		SeriesName:         row.SeriesName,
		SeriesTitle:        row.SeriesTitle,
		CoverBookID:        row.CoverBookID,
	}
	// 两个计数都数眼前这批字段视图，不另取一份：列表的徽章与展开后 diff 面板上的锁标记
	// 出自同一个响应体，各算各的就会自相矛盾——徽章恒为 0，用户事前看不出哪些提案有锁，
	// 批量应用后才收到一串 locked_skipped。
	view.FieldCount = int64(len(view.Fields))
	for _, field := range view.Fields {
		if field.Locked {
			view.LockedFieldCount++
		}
	}
	return view
}

func provenanceToView(row database.SeriesMetadataProvenance) MetadataProvenanceView {
	return MetadataProvenanceView{
		FieldName:  row.FieldName,
		Label:      metadataFieldLabel(row.FieldName),
		Value:      row.Value,
		Source:     row.Source,
		SourceURL:  row.SourceUrl,
		Confidence: row.Confidence,
		UpdatedAt:  row.UpdatedAt,
	}
}

// metadataReviewBatchIDs reads a batch's proposals, each once and in order, and its mode. A batch
// without a proposal or with an unknown mode does not decode; one over maxMetadataReviewBatch is
// refused as too large.
func metadataReviewBatchIDs(in MetadataReviewBatch) ([]int64, MetadataReviewMode, error) {
	mode := MetadataReviewMode(strings.TrimSpace(string(in.Mode)))
	switch mode {
	case "":
		mode = MetadataReviewAllFields
	case MetadataReviewAllFields, MetadataReviewFillEmpty:
	default:
		return nil, "", fmt.Errorf("%w: mode %q", errInvalidBody, in.Mode)
	}
	seen := make(map[int64]struct{}, len(in.ReviewIDs))
	ids := make([]int64, 0, len(in.ReviewIDs))
	for _, id := range in.ReviewIDs {
		if _, ok := seen[id]; ok || id <= 0 {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	switch {
	case len(ids) == 0:
		return nil, "", fmt.Errorf("%w: no review_ids", errInvalidBody)
	case len(ids) > maxMetadataReviewBatch:
		return nil, "", errMetadataReviewBatchTooLarge
	}
	return ids, mode, nil
}

func (c *organizationHTTP) listSeriesMetadataReview(r *http.Request) (MetadataReviewResponse, error) {
	seriesID, err := parseID(r, "seriesId")
	if err != nil {
		return MetadataReviewResponse{}, err
	}
	listed, err := c.proposals.ListBySeries(r.Context(), seriesID)
	if err != nil {
		return MetadataReviewResponse{}, err
	}
	return metadataReviewResponseFrom(listed), nil
}

// metadataReviewResponseFrom 把模块给出的提案折成响应体。系列详情的上下文接口也用它，
// 两处因此不会对同一批数据给出两种形状。
func metadataReviewResponseFrom(listed proposal.SeriesProposals) MetadataReviewResponse {
	payload := MetadataReviewResponse{
		Reviews:    make([]MetadataReviewView, 0, len(listed.Proposals)),
		Provenance: make([]MetadataProvenanceView, 0, len(listed.Provenance)),
	}
	for _, item := range listed.Proposals {
		payload.Reviews = append(payload.Reviews, metadataReviewToView(item.Row, item.Fields))
	}
	for _, row := range listed.Provenance {
		payload.Provenance = append(payload.Provenance, provenanceToView(row))
	}

	return payload
}

func (c *organizationHTTP) listMetadataReviewInbox(r *http.Request) (MetadataReviewInboxPage, error) {
	libraryID, err := reviewLibraryFilter(r)
	if err != nil {
		return MetadataReviewInboxPage{}, err
	}
	limit, offset, err := reviewPage(r)
	if err != nil {
		return MetadataReviewInboxPage{}, err
	}
	page, err := c.proposals.Inbox(r.Context(), proposal.InboxQuery{
		LibraryID: libraryID,
		Provider:  strings.TrimSpace(r.URL.Query().Get("provider")),
		Keyword:   strings.TrimSpace(r.URL.Query().Get("q")),
		Offset:    offset,
		Limit:     limit,
	})
	if err != nil {
		return MetadataReviewInboxPage{}, err
	}
	payload := MetadataReviewInboxPage{Items: make([]MetadataReviewInboxItem, 0, len(page.Items)), Total: page.Total, Limit: limit, Offset: offset}
	for _, item := range page.Items {
		payload.Items = append(payload.Items, metadataReviewInboxRowToView(item.Row, item.Fields))
	}
	return payload, nil
}

// applyOutcome 把模块的结局分类折成前端分支用的结果码。
//
// 映射写在这里而不是直接把 ApplyStatus 的值当 JSON 发出去：结果码是前端契约，改它要看
// web/ 里谁在读；模块的分类是领域词汇，改它只看领域。两者今天字面相同，不该因此被焊在一起。
// 不是结果的两种结局（被抢先、不存在）是拒绝。
func applyOutcome(status proposal.ApplyStatus) (MetadataReviewOutcome, error) {
	switch status {
	case proposal.ApplyApplied:
		return MetadataReviewApplied, nil
	case proposal.ApplyPartial:
		return MetadataReviewPartial, nil
	case proposal.ApplyLockedSkipped:
		return MetadataReviewLockedSkipped, nil
	case proposal.ApplyNoChanges:
		return MetadataReviewNoChanges, nil
	case proposal.ApplyNotFound:
		return "", errMetadataReviewNotFound
	case proposal.ApplyConflict:
		// 被并发的 apply/reject（或用户重复点击、多标签页）抢先，元数据写入已整体撤销。
		return "", errMetadataReviewNotPending
	default:
		return "", fmt.Errorf("unknown apply status %q", status)
	}
}

// applyMetadataReview applies every field of one proposal. A proposal the series locks entirely, or
// that would change nothing, is not a failure: it answers its outcome and stays pending. A write
// (applied or partial) refreshes the catalogue of that series and its library, and the review queues.
func (c *organizationHTTP) applyMetadataReview(r *http.Request) (MetadataReviewApplication, error) {
	reviewID, err := parseID(r, "reviewId")
	if err != nil {
		return MetadataReviewApplication{}, err
	}
	result, err := c.proposals.Apply(r.Context(), reviewID, proposal.ApplyModeAll)
	if err != nil {
		return MetadataReviewApplication{}, err
	}
	outcome, err := applyOutcome(result.Status)
	if err != nil {
		return MetadataReviewApplication{}, err
	}
	if outcome == MetadataReviewApplied || outcome == MetadataReviewPartial {
		c.publish(application.Refresh{LibraryID: result.LibraryID, SeriesID: result.SeriesID, Areas: proposalsDecided})
	}
	return MetadataReviewApplication{ReviewID: reviewID, Outcome: outcome, AppliedFields: result.Applied, RemainingFields: result.Remaining}, nil
}

// bulkApplyMetadataReviews applies a batch proposal by proposal and sorts each into its bucket. The
// catalogue and review queues of every library it wrote to (applied or partial) are refreshed; a
// batch that wrote nothing refreshes nothing.
func (c *organizationHTTP) bulkApplyMetadataReviews(r *http.Request, in MetadataReviewBatch) (MetadataReviewBatchResult, error) {
	ids, mode, err := metadataReviewBatchIDs(in)
	if err != nil {
		return MetadataReviewBatchResult{}, err
	}
	result := MetadataReviewBatchResult{Mode: mode, Total: len(ids)}
	var written []int64
	for _, id := range ids {
		outcome, err := c.proposals.Apply(r.Context(), id, proposal.ApplyMode(mode))
		if err != nil {
			slog.ErrorContext(r.Context(), "Failed to apply metadata review", "review_id", id, "error", err)
			result.Failed = append(result.Failed, id)
			continue
		}
		switch outcome.Status {
		case proposal.ApplyApplied:
			result.Applied = append(result.Applied, id)
			written = append(written, outcome.LibraryID)
		case proposal.ApplyPartial:
			// 只应用了一部分（fill_empty 筛掉的、或已被锁的）。单独成桶而不是塞进 Applied：
			// 这条提案还留在收件箱里等着处理，报成「已应用」会让用户以为它已经消失了。
			result.Partial = append(result.Partial, id)
			written = append(written, outcome.LibraryID)
		case proposal.ApplyLockedSkipped, proposal.ApplyNoChanges:
			// 良性结果落 Skipped 而不是 Failed——前端把 Failed 当成出错来提示，
			// 会让用户以为系统坏了。
			result.Skipped = append(result.Skipped, id)
		case proposal.ApplyConflict:
			result.Conflict = append(result.Conflict, id)
		default:
			// ApplyNotFound 落这里：入参指向的行不存在，是真故障。模块若新增一种结局而
			// 这里没跟上，也落 failed——保守：报成成功会让用户以为已经处理完了。
			result.Failed = append(result.Failed, id)
		}
	}
	refreshLibraries(c.publish, written, proposalsDecided)
	return result, nil
}

// rejectMetadataReview rejects one proposal. A rejection refreshes the review queues, not the
// catalogue: it writes nothing to the series.
func (c *organizationHTTP) rejectMetadataReview(r *http.Request) (MetadataReviewRejection, error) {
	reviewID, err := parseID(r, "reviewId")
	if err != nil {
		return MetadataReviewRejection{}, err
	}
	outcome, err := c.proposals.Reject(r.Context(), reviewID)
	if err != nil {
		return MetadataReviewRejection{}, err
	}
	switch outcome.Status {
	case proposal.RejectRejected:
		c.publish(application.Refresh{LibraryID: outcome.LibraryID, SeriesID: outcome.SeriesID, Areas: proposalsRejected})
		return MetadataReviewRejection{ReviewID: reviewID}, nil
	case proposal.RejectNotFound:
		return MetadataReviewRejection{}, errMetadataReviewNotFound
	case proposal.RejectConflict:
		return MetadataReviewRejection{}, errMetadataReviewNotPending
	default:
		return MetadataReviewRejection{}, fmt.Errorf("unknown reject status %q", outcome.Status)
	}
}

// bulkRejectMetadataReviews rejects a batch proposal by proposal and sorts each into its bucket. The
// review queues of every library it rejected in are refreshed; a batch that rejected nothing
// refreshes nothing.
func (c *organizationHTTP) bulkRejectMetadataReviews(r *http.Request, in MetadataReviewBatch) (MetadataReviewBatchResult, error) {
	ids, mode, err := metadataReviewBatchIDs(in)
	if err != nil {
		return MetadataReviewBatchResult{}, err
	}
	result := MetadataReviewBatchResult{Mode: mode, Total: len(ids)}
	var rejected []int64
	for _, id := range ids {
		outcome, err := c.proposals.Reject(r.Context(), id)
		if err != nil {
			slog.ErrorContext(r.Context(), "Failed to reject metadata review", "review_id", id, "error", err)
			result.Failed = append(result.Failed, id)
			continue
		}
		// 归桶与批量应用一侧一致：被抢先落 Conflict，其余（RejectNotFound 与将来新增的
		// 结局）落 Failed。
		switch outcome.Status {
		case proposal.RejectRejected:
			result.Rejected = append(result.Rejected, id)
			rejected = append(rejected, outcome.LibraryID)
		case proposal.RejectConflict:
			result.Conflict = append(result.Conflict, id)
		default:
			result.Failed = append(result.Failed, id)
		}
	}
	refreshLibraries(c.publish, rejected, proposalsRejected)
	return result, nil
}
