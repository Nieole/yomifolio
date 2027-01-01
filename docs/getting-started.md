# Getting started and operating Yomifolio

[English home](../README.md) · [中文指南](getting-started.zh-CN.md)

## Download and first run

Prefer a [prebuilt release](https://github.com/Nieole/yomifolio/releases/latest) unless developing the project. Targets are Linux AMD64, Windows AMD64, and macOS ARM64. Select the actual asset for your OS/architecture, not GitHub's source-code archive. Older releases may still have `manga-manager` filenames; current source builds and release workflow outputs use `yomifolio`. This documentation and its screenshots describe current source; features in downloaded binaries depend on that release's notes. Do not construct download URLs for unpublished assets. If a release supplies SHA256 checksums, compare the downloaded file against them.

1. Create a writable working directory owned by the service account. Put the binary there. The service account needs read access to archives; metadata write-back and moving files to trash also need write access.
2. Linux/macOS: `chmod +x ./ACTUAL_FILENAME`, then `./ACTUAL_FILENAME`. PowerShell: `.\ACTUAL_DOWNLOADED_FILENAME`. Use the actual downloaded filename, including `.exe` on Windows; do not append another extension.
3. Open `http://localhost:8080` on the server and create the administrator **before public exposure**. For a headless host use a trusted LAN or SSH tunnel; your browser's `localhost` otherwise points to your own computer.
4. Choose a library root using the folder rules below. In the form that opens after setup, enter the absolute path to the directory containing ZIP/CBZ or RAR/CBR archives, preview the layout, then choose **Save and scan**. EPUB/PDF are not supported archive formats. The English/Simplified Chinese UI follows supported browser language preferences and can be switched in the UI.

If navigation fails to refresh after saving, retry the library list. If the initial scan did not start, choose **Start initial scan**. Neither action creates another library. Open the library while the scan runs to read imported books. Check **View this run** for failures or choose **Add another library** to continue.

The binary embeds the web UI. End users do not need Node, Go, a cloud database, or an LLM for basic reading. Optional scrapers, remote models, and remotely hosted cover images require network access.

On **Home**, select a name under **My libraries** to browse its series. For larger collections, search by part of a library name or choose **Show all**. **View all** and **more...** in the storage chart open the complete library list. Only administrators can add a library using **+**.

Use the pin in the full list to pin or unpin a library. Clear the search to move libraries within each group with the arrows. Home and the sidebar share this order. Refresh on another device signed into the same account to see changes. With more than six libraries, frequently read libraries come first until you set a custom order.

Administrators can open **…** in the full list, sidebar or library toolbar. Check the library name at the top. **Scan history** links to the last 20 library scans. **More maintenance actions** includes series evidence preparation, invalid record cleanup and path relocation. While relocation protection is active, review the recovery option at the top before restoring automatic processing. **Remove library** is separate at the bottom.

**Check for changes using current settings** checks one library. **Full rescan** includes unchanged files and can keep disks busy. Fast scans compare file details without reading archive metadata. Repair forces processing even during routine checks. Rescanning a series targets that series alone. Refreshing duplicates reloads the list. Maintenance rebuilds affect the named data across all libraries. Check task history for results.

On phones, tap **Manga** for all manga, libraries or collections. **Saved** offers My favorites and Reading lists. **Me** includes offline books, reading statistics and account actions. Administrators can expand **Administration** there for maintenance and settings. Tap **Home** to return to the dashboard. The bottom bar disappears while reading.

In the sidebar, **Libraries** and its folder icon open the full list. Use the arrow to hide or show library names. Select a name to browse, or use **…** beside it for administrator actions. **Administration** at the bottom starts closed and remembers your choice in this browser.

On a series page, search across volumes in **Contents**. Open a volume with its folder icon and copy the address to share it. **Related series** includes franchise browsing. **Details** shows the synopsis, tags and links. Use **Add to reading list** to choose a list or create a private one. Open **Reading lists** to edit notes, reorder series or remove them. Your private lists follow your account across devices. Public lists are visible to everyone and managed by administrators. Deleting a list keeps the books and reading progress intact.

Administrators can edit metadata and add or remove Staff picks. **Manage series** groups rescanning, opening the system folder and writing to archives.
Open **Account → Personal preferences** (on phones, **Me → Personal preferences**) to set the language, theme, library view and reading display. This browser keeps those choices and sidebar state separately for each account on the site. The first account signed in after an upgrade inherits this browser’s previous display preferences. With browser storage blocked, changes last only for the current session and reset on reload.

## Series and volume folders

When adding a library, select a path and scan formats, then choose **Preview series and volumes**. The preview checks up to 1,000 entries in scan order and lists up to 50 matching files. Conflicts outside the sample may go undetected. Preview again after changing the root or formats. This checks paths without opening archives, creating a library or moving files.

Select **Folders** in a library to browse indexed books and their parent folders. Open a book by its cover or use the breadcrumbs and **Up one level** to navigate. Each account remembers its view per library on this device. Opening a library starts at the root or all series. Returning from the reader restores your position. Switching views preserves series, volumes, metadata and reading order.

Select **Locate in folders** on a series to open its directory. A loose book is highlighted on its page at the root. Use **View series** below a file to open its series. If the target is unavailable, browse from **Root** or use **Open library** on the series page. Administrators can separately select **Manage series** and **Open system directory**.

Choose the folder **directly above your series folders** as the library root. Each first-level folder defines one series. Its books share series metadata such as the title, authors, tags, and cover. The second folder level defines the volume. Deeper folders stay in that series and volume.

Each row shows a separate example relative to a library root named `Manga/`.

| Relative path | Series | Volume |
|---|---|---|
| `Slam Dunk/Vol 01.cbz` | Slam Dunk | None |
| `Slam Dunk/Vol 01/Ch 01.cbz` | Slam Dunk | Vol 01 |
| `Slam Dunk/Vol 01/Extras/Interview.cbz` | Slam Dunk | Vol 01 |
| `One-shot.cbz` | One-shot | None |

**Check the root when grouping by author.** If you scan `Manga/` with both `Inoue/Slam Dunk/` and `Inoue/Vagabond/` beneath it, both titles belong to a single series named Inoue. To maintain separate metadata, put both series folders directly under `Manga/` before importing, or choose `Manga/Inoue/` as the library root. The scanner does not infer separate series from author names, book titles, or embedded metadata.

An archive directly under the root uses its filename without the extension as its series name. Avoid placing `One-shot.cbz` alongside `One-shot/` or another root archive with the same base name and a different extension. They share a series. Put multiple books from one series in a single series folder.

Reorganizing files after import can change series membership. Library path relocation preserves relative paths when changing the root. It cannot guarantee that series metadata will follow a rearranged folder tree.

## Paths and command-line options

Defaults are relative to the process **working directory**:

| Item | Default | How to change it |
| --- | --- | --- |
| Configuration | `config.yaml` | `-config` / `YOMIFOLIO_CONFIG` |
| Logs | `data/yomifolio.log` | Directory: `-data-dir` / `YOMIFOLIO_DATA_DIR` |
| SQLite database | `./data/manga.db` | `database.path` in YAML |
| Cache | `./data/cache` | `cache.dir` in YAML |

If configuration is absent, the server generates it. You may instead copy [config.example.yaml](../config.example.yaml) to `config.yaml` and edit it before launching; the template is not exhaustive. For loopback-only setup, set `server.host: 127.0.0.1`. `-data-dir` is **not** a global storage-root override. Prefer absolute database/cache paths under a service manager and explicitly set its working directory.

```text
ACTUAL_FILENAME -config /absolute/path/config.yaml -data-dir /absolute/path/logs
ACTUAL_FILENAME -version
```

Path precedence: explicit CLI flag > trimmed, nonempty `YOMIFOLIO_CONFIG` / `YOMIFOLIO_DATA_DIR` > corresponding legacy `MANGA_MANAGER_CONFIG` / `MANGA_MANAGER_DATA_DIR` > default. Whitespace-only environment values count as unset.

### Configuration updates

Settings and YAML feed the configuration manager. File watching debounces saves for 500 ms; unchanged content is skipped. Invalid reload values are rejected and the current runtime configuration is retained, so disk and runtime can differ until you correct and save the file. Not every field is live: consult Settings' field-effect descriptions or `GET /api/system/config` (`field_effects`) for restart/rebuild scope. Changing a database path does not move a database.

### Permissions and backups

Configuration contains plaintext model API keys and scraper credentials. Newly generated files and settings saves use `0600` on systems supporting POSIX permissions. Existing/manually copied files can retain broader permissions; on multi-user Unix hosts use `chmod 600 config.yaml`. On Windows restrict files and parent directories with NTFS ACLs.

SQLite contains bcrypt password hashes, sessions, and CSRF tokens; database creation follows the host's umask, not the config-file permission policy. Protect it and its directory separately, including backups. Before upgrading, stop the service and back up the database, configuration, and original archives (plus cache if desired); stopping avoids an inconsistent live SQLite copy. Thumbnails and browser caches are not backups of your books.

## Deployment and security

- The server defaults to **`0.0.0.0:8080`** and serves **HTTP, not HTTPS**. Use a firewall or loopback binding during setup. Before an account exists, protected Web APIs return `401`; this is **not** API pass-through. Public auth/setup endpoints and the health probe remain. Anyone reaching setup can attempt to become the first administrator.
- For Internet access, terminate TLS at a reverse proxy such as Caddy/Nginx and block direct backend access. Proxy the same origin, API paths, downloads, and long-lived `/api/events` SSE traffic; avoid buffering/short timeouts that interrupt events or downloads. There is no built-in TLS or official container deployment implied here.
- Set `server.trusted_proxies` only to actual proxy IP ranges (CIDRs). Forwarded client IPs are trusted only from those peers; this affects login/protocol rate limiting. Do not trust all networks just to make forwarded headers work.
- `server.cookie_secure: auto` sets Secure for direct TLS or a trusted proxy reporting `X-Forwarded-Proto: https`. Untrusted forwarded headers are ignored. With TLS termination, configure the actual trusted proxies or explicitly set `cookie_secure: always`; the latter does **not** fix client IP attribution. `never` is an HTTP escape hatch, not an Internet recommendation. Secure cookies will not work over ordinary HTTP.
- Web authentication uses HttpOnly session cookies, SameSite=Lax, bcrypt passwords, and session-bound CSRF tokens for mutations. Preserve `X-CSRF-Token` through the proxy. Do not disable CSRF to work around proxy mistakes. The retired shared API token is not an authentication shortcut.
- Prefer exact `server.allowed_origins` entries if cross-origin access is needed. Wildcards disable credentialed CORS; they do not make cross-origin cookie login work. Same-origin reverse proxying is the simplest default.
- Security headers include nosniff, DENY framing, no-referrer, Permissions-Policy, and Content-Security-Policy. Login/Basic-auth failures are rate limited per client IP with backoff. These safeguards are not a claim of a complete security audit.
- Administrator-created users must change their password on the web before protocol access: OPDS/Mihon return `401`, and their bound KOReader accounts return `403` until then. Administrators cannot delete themselves; the last administrator cannot be removed/demoted.

OPDS, Mihon, and KOReader are **all off by default**; KOReader self-registration is also off. Enable only what you need. HTTP Basic and sync keys need TLS over untrusted networks. See [client capabilities](features.md#clients-and-progress).

Offline books require Service Worker and Cache Storage, normally available on HTTPS or localhost. A phone accessing a LAN HTTP address is not localhost. Browser quota/eviction, site-data clearing, logout, and user changes can remove local books. Offline progress can queue and synchronize after reconnecting under the same account; local storage is not permanent backup.

## Upgrading from Manga Manager

Keep the existing working directory, database, configuration, and cache. Stop the old process before replacing its executable. The database remains `./data/manga.db`; OPDS `urn:manga-manager:*` identities remain stable. Existing library files need no rename.

- Legacy path environment variables remain fallbacks below Yomifolio variables and CLI flags.
- A validated legacy `mm_session` cookie transitions to `yomifolio_session` without changing identity/CSRF. A present new cookie never falls back to the old one, even if invalid. Logout revokes and clears both; the transition does not bypass authorization/password-change checks.
- Ordinary browser preferences prefer the new key and copy an old key only when missing; failed copies retain old data for retry.
- Offline indexes, page caches, unsynced progress, and owner records retain stable underlying storage names. There is **no** copy/migration or parallel data set. User isolation and logout cleanup remain unchanged.
- New logs go to `yomifolio.log`; old files are retained, not renamed or deleted by the rebrand.

## Routine operations

Open an administrator task notification or select a run number in task history. Raw logs stay filtered to that run. Check failed files and their reasons before retrying. Follow the library or series link to inspect the target. When a job reports IDs for books it wrote, expand the book list to open them. Retry submits the same task again and leaves the previous run intact. A removed run has no replacement at its old link.

The task center shows runs, SSE progress, history, and controls supported by each task; pause/resume/cancel/retry are not universal. Resumable work can requeue after restart; interrupted destructive/billable work may need an explicit decision. Retention, throughput samples, run slots, and automatic backoff are configured under `tasks` in the example YAML.

Administrator log viewing supports levels and run/task filtering. Structured `slog` output uses Lumberjack rotation: 10 MB per file, five backups, 28-day retention, gzip compression. Diagnostics find empty books, missing covers/metadata, duplicate/missing identities, and unmatched KOReader records, with appropriate scan/scrape/identity/reconciliation actions.

`GET /api/health` returns service/database state; database ping failure gives `503`. This does not prove library disks or external providers are available.
