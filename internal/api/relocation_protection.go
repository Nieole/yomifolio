package api

import (
	"net/http"
	"time"

	"yomifolio/internal/database"
	"yomifolio/internal/relocation"
)

// LibraryRelocationProtection is the relocation protection holding a library: the operation and plan
// that set it, the anomalies accepted then, and the automatic settings restoring the library brings
// back.
type LibraryRelocationProtection struct {
	LibraryID    int64  `json:"library_id"`
	OperationID  int64  `json:"operation_id"`
	PlanID       int64  `json:"plan_id"`
	AnomalyCount int    `json:"anomaly_count"`
	ScanMode     string `json:"scan_mode"`
	ScanInterval int64  `json:"scan_interval"`
	ScanFormats  string `json:"scan_formats"`
}

func relocationProtectionOf(p *database.LibraryRelocationProtection) *LibraryRelocationProtection {
	if p == nil {
		return nil
	}
	return &LibraryRelocationProtection{LibraryID: p.LibraryID, OperationID: p.OperationID, PlanID: p.PlanID, AnomalyCount: p.AnomalyCount, ScanMode: p.ScanMode, ScanInterval: p.ScanInterval, ScanFormats: p.ScanFormats}
}

// RelocationPlan is a relocation check or a restoration check (purpose "restoration") as the
// administrator reviews it: the roots it maps, its counts and samples, and the protection holding the
// library when it was read.
type RelocationPlan struct {
	Purpose       string                       `json:"purpose,omitempty"`
	ProtectionID  int64                        `json:"protection_id,omitempty"`
	ID            int64                        `json:"id"`
	LibraryID     int64                        `json:"library_id"`
	LibraryName   string                       `json:"library_name"`
	LibraryRoot   string                       `json:"library_root"`
	SourceRoot    string                       `json:"source_root"`
	TargetRoot    string                       `json:"target_root"`
	RunID         int64                        `json:"run_id"`
	OperationID   int64                        `json:"operation_id,omitempty"`
	CommitRunID   int64                        `json:"commit_run_id,omitempty"`
	Status        string                       `json:"status"`
	SeriesCount   int                          `json:"series_count"`
	BookCount     int                          `json:"book_count"`
	BlockerCount  int                          `json:"blocker_count"`
	AnomalyCount  int                          `json:"anomaly_count"`
	PolicyCount   int                          `json:"policy_count"`
	AnomalyCounts map[string]int               `json:"anomaly_counts"`
	Samples       []RelocationDetail           `json:"samples"`
	CreatedAt     time.Time                    `json:"created_at"`
	UpdatedAt     time.Time                    `json:"updated_at"`
	Protection    *LibraryRelocationProtection `json:"protection,omitempty"`
}

func relocationPlanOf(p relocation.RelocationPlan) RelocationPlan {
	return RelocationPlan{
		Purpose: p.Purpose, ProtectionID: p.ProtectionID, ID: p.ID, LibraryID: p.LibraryID, LibraryName: p.LibraryName,
		LibraryRoot: p.LibraryRoot, SourceRoot: p.SourceRoot, TargetRoot: p.TargetRoot, RunID: p.RunID,
		OperationID: p.OperationID, CommitRunID: p.CommitRunID, Status: p.Status, SeriesCount: p.SeriesCount,
		BookCount: p.BookCount, BlockerCount: p.BlockerCount, AnomalyCount: p.AnomalyCount, PolicyCount: p.PolicyCount,
		AnomalyCounts: p.AnomalyCounts, Samples: p.Samples, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
		Protection: relocationProtectionOf(p.Protection),
	}
}

func writeRelocationProtected(w http.ResponseWriter) {
	jsonResponse(w, http.StatusConflict, map[string]string{"code": "relocation_protected", "error": "Relocation protection preserves missing records. Use explicit restoration to enable automatic processing."})
}
