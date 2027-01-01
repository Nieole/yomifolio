package application

import "context"

type StaffPickStore interface {
	SetStaffPick(context.Context, int64, int64, bool) (bool, error)
}

type SelectionResult struct {
	// Partial identifies failed or skipped series with some books already marked.
	Partial   []int64 `json:"partial,omitempty"`
	Succeeded []int64 `json:"succeeded"`
	Failed    []int64 `json:"failed"`
	Skipped   []int64 `json:"skipped"`
}

func SetStaffPicks(ctx context.Context, store StaffPickStore, ids []int64, libraryID int64, pick bool) SelectionResult {
	out := SelectionResult{Succeeded: []int64{}, Failed: []int64{}, Skipped: []int64{}}
	seen := make(map[int64]bool)
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		if ctx.Err() != nil {
			out.Skipped = append(out.Skipped, id)
			continue
		}
		changed, err := store.SetStaffPick(ctx, id, libraryID, pick)
		switch {
		case err != nil:
			out.Failed = append(out.Failed, id)
		case !changed:
			out.Skipped = append(out.Skipped, id)
		default:
			out.Succeeded = append(out.Succeeded, id)
		}
	}
	return out
}
