package bootstrap_test

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/bootstrap"
	"yomifolio/internal/config"
	"yomifolio/internal/covermaterial"
	"yomifolio/internal/database"
	"yomifolio/internal/parser"
	"yomifolio/internal/storageio"
)

// verifyPrimitiveCoverCleanup: a cover receipt from the primitive keeps both images while
// referenced, and cleaning its undo reclaims only the material no receipt still needs.
func verifyPrimitiveCoverCleanup(t *testing.T, store database.Store, cfg *config.Manager, library int64, server *httptest.Server, request func(string, string, string, int) *httptest.ResponseRecorder, original, undo map[string]any) {
	t.Helper()
	ctx := t.Context()
	issued, err := delegated.New(delegated.NewSQLStore(store.DB())).Issue(ctx, 1, delegated.Restrictions{UserID: 1, Name: "cleanup", LibraryIDs: []int64{library}, Capabilities: []string{delegated.Cleanup}})
	if err != nil {
		t.Fatal(err)
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "primitive-cleanup", Version: "1"}, nil).Connect(ctx, &mcp.StreamableClientTransport{Endpoint: server.URL + "/mcp", HTTPClient: &http.Client{Transport: &bearerTransport{base: server.Client().Transport, token: issued.Token}}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	clean := func(key string, id any) map[string]any {
		t.Helper()
		result, e := client.CallTool(ctx, &mcp.CallToolParams{Name: "library_cleanup_metadata_operation", Arguments: map[string]any{"request_key": key, "operation_id": id}})
		if e != nil || result.IsError {
			t.Fatalf("cleanup %s: %+v %v", key, result, e)
		}
		raw, _ := json.Marshal(result.StructuredContent)
		out := map[string]any{}
		_ = json.Unmarshal(raw, &out)
		return out
	}
	oldKey, newKey := original["old_cover_material"].(string), original["new_cover_material"].(string)
	for _, key := range []string{oldKey, newKey} {
		request("GET", "/thumbnails/"+key, "", 200)
	}
	protected := clean("primitive-original", original["id"])
	for _, m := range protected["materials"].([]any) {
		if m.(map[string]any)["outcome"] != "protected" {
			t.Fatalf("referenced material not protected: %+v", protected)
		}
	}
	if result := clean("primitive-undo", undo["id"]); result["outcome"] != "complete" {
		t.Fatalf("undo cleanup %+v", result)
	}
	if _, err = os.Stat(covermaterial.FilePath(config.ThumbnailDir(cfg.Snapshot()), newKey)); !os.IsNotExist(err) {
		t.Fatalf("unreferenced material not reclaimed: %v", err)
	}
	request("GET", "/thumbnails/"+newKey, "", 404)
	request("GET", "/thumbnails/"+oldKey, "", 200)
}

// verifyPrimitiveCoverCancellation: a cover request abandoned while waiting on archive IO
// releases its IO wait, library read and archive borrow, and changes nothing.
func verifyPrimitiveCoverCancellation(t *testing.T, process *bootstrap.Process, cfg *config.Manager, server *httptest.Server, token, archive string, library int64, input map[string]any, state func() any) {
	t.Helper()
	before := state()
	previous := cfg.Snapshot()
	defer cfg.Replace(&previous)
	snapshot := previous
	snapshot.Library.IOPolicy.ArchiveOpenConcurrency = 1
	cfg.Replace(&snapshot)
	policy := config.ResolveStoragePolicy(snapshot, archive)
	lease, err := storageio.Default.Acquire(t.Context(), storageio.Request{VolumeKey: policy.VolumeKey, Limit: 1, Kind: storageio.WorkKindReader})
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Release()
	waiting := func() int {
		n := 0
		for _, s := range storageio.Default.Snapshot() {
			if s.VolumeKey == policy.VolumeKey {
				n += s.ReaderWaiting
			}
		}
		return n
	}
	wait := func(label string, condition func() bool) {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for !condition() {
			if time.Now().After(deadline) {
				t.Fatalf("timeout: %s", label)
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
	payload, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "library_improve_series_cover", "arguments": input}})
	host := strings.TrimPrefix(server.URL, "http://")
	conn, err := net.Dial("tcp", host)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if _, err = fmt.Fprintf(conn, "POST /mcp HTTP/1.1\r\nHost: %s\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nMCP-Protocol-Version: 2025-11-25\r\nContent-Length: %d\r\n\r\n%s", host, token, len(payload), payload); err != nil {
		t.Fatal(err)
	}
	wait("cover reached saturated volume", func() bool { return waiting() > 0 })
	_ = conn.Close()
	wait("disconnected cover released IO wait", func() bool { return waiting() == 0 })
	wait("disconnected cover released library read", func() bool {
		conflicts, e := process.Application.Engine.LibraryConflicts(t.Context(), library, 0)
		if e != nil {
			t.Fatal(e)
		}
		for _, c := range conflicts {
			if c.Reason == "wait_for_reads" {
				return false
			}
		}
		return true
	})
	if parser.ActiveArchiveBorrows(archive) != 0 {
		t.Fatal("retained archive borrow")
	}
	lease.Release()
	cfg.Replace(&previous)
	if got := state(); !reflect.DeepEqual(got, before) {
		t.Fatalf("cancelled cover changed state: %v", got)
	}
}
