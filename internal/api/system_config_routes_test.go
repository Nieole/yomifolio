// The settings editor's configuration routes through Host.SetupRoutes: a save names the version it
// read in If-Match, and a version another tab has since replaced is refused, never overwritten.

package api

import (
	"encoding/json"
	"net/http"
	"testing"

	"yomifolio/internal/config"
	"yomifolio/internal/database"
)

// configTab is one settings page: a signed-in session and the configuration it last read.
type configTab struct {
	session *routeSession
	version string
	config  config.Config
}

func openConfigTab(t *testing.T, server *routeServer) *configTab {
	t.Helper()
	tab := &configTab{session: server.signIn("admin")}
	tab.read(t)
	return tab
}

func (tab *configTab) read(t *testing.T) {
	t.Helper()
	resp, body := tab.session.do(http.MethodGet, "/api/system/config", "", nil)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("read config: %d %s", resp.StatusCode, body)
	}
	var view struct {
		Config      config.Config `json:"config"`
		Publication struct {
			Version string `json:"version"`
		} `json:"publication"`
	}
	if err := json.Unmarshal(body, &view); err != nil {
		t.Fatal(err)
	}
	tab.version = resp.Header.Get("ETag")
	if tab.version == "" || tab.version != view.Publication.Version {
		t.Fatalf("ETag %q does not name the version read %q", tab.version, view.Publication.Version)
	}
	tab.config = view.Config
}

func newConfigServer(t *testing.T) *routeServer {
	t.Helper()
	c, store, _, _ := newTestController(t)
	mkTestUser(t, store, "admin", database.RoleAdmin)
	return newRouteServer(t, c)
}

func TestSavingConfigurationAnotherTabReplacedIsRefusedAsVersionChanged(t *testing.T) {
	server := newConfigServer(t)
	stale, current := openConfigTab(t, server), openConfigTab(t, server)

	current.config.Scanner.ArchivePoolSize = 9
	resp, body := current.session.with("If-Match", current.version).do(http.MethodPost, "/api/system/config", "", current.config)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("first save: %d %s", resp.StatusCode, body)
	}
	if saved := resp.Header.Get("ETag"); saved == "" || saved == current.version {
		t.Fatalf("a save answers the version it wrote as the ETag, got %q after %q", saved, current.version)
	}

	stale.config.Scanner.Workers = 3
	answer := stale.session.with("If-Match", stale.version).refused(http.MethodPost, "/api/system/config", stale.config, http.StatusConflict, "version_changed")
	if answer.ZH != "设置已在别处保存过（比如另一个标签页），请重新载入后再改。" || answer.EN != "The settings were saved elsewhere (another tab, perhaps). Reload them before changing them again." {
		t.Fatalf("version changed reads %q / %q", answer.ZH, answer.EN)
	}

	current.read(t)
	if current.config.Scanner.ArchivePoolSize != 9 || current.config.Scanner.Workers == 3 {
		t.Fatalf("the refused save overwrote the accepted one: %+v", current.config.Scanner)
	}
}

func TestSavingConfigurationWithoutTheVersionReadIsRefused(t *testing.T) {
	server := newConfigServer(t)
	tab := openConfigTab(t, server)

	answer := tab.session.refused(http.MethodPost, "/api/system/config", tab.config, http.StatusPreconditionRequired, "version_required")
	if answer.ZH != "保存前要先读取设置，并在 If-Match 里带上读到的版本。" || answer.EN != "Read the settings and send the version you read in If-Match before saving." {
		t.Fatalf("version required reads %q / %q", answer.ZH, answer.EN)
	}
}
