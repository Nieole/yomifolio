# Yomifolio

**Self-hosted manga & comic server**

[![CI](https://github.com/Nieole/yomifolio/actions/workflows/ci.yml/badge.svg)](https://github.com/Nieole/yomifolio/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Nieole/yomifolio)](https://github.com/Nieole/yomifolio/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

English · [简体中文](README.zh-CN.md) | [Download](https://github.com/Nieole/yomifolio/releases/latest) · [Quick start](#quick-start) · [Documentation](#documentation)

Point Yomifolio at a folder of ZIP, CBZ, RAR or CBR archives. Pick a book by its cover, browse your original folders or resume on the page you left open. A single executable serves the web reader and keeps the index in a local SQLite database.

![All manga in Books view, showing the first five episodes of Pepper&Carrot in title order](images/yomifolio-library.png)

Choose **All manga → Books** and select a cover or title to start reading. Select the series name to see the whole set. Search across libraries or narrow the grid to one library.

Screenshots feature [Pepper&Carrot by David Revoy](images/README.md) (CC BY 4.0). Supply your own comics.

## Quick start

1. Download the binary for your platform from [Releases](https://github.com/Nieole/yomifolio/releases/latest): Linux AMD64, Windows AMD64, or macOS ARM64. Use the **actual asset filename** on the release page: older releases may still use `manga-manager` names; current source builds and release workflow outputs use `yomifolio`. This documentation and its screenshots describe current source; for downloaded binaries, consult that release’s notes for available features.
2. Put it in a writable working directory. On Linux/macOS, make the downloaded file executable (`chmod +x ./ACTUAL_FILENAME`), then run `./ACTUAL_FILENAME`; in PowerShell, run `.\ACTUAL_DOWNLOADED_FILENAME`. These are placeholders—use the actual downloaded filename, including `.exe` on Windows.
3. On the server, open [http://localhost:8080](http://localhost:8080), create the first administrator, choose a library root using the [series and volume folder rules](docs/getting-started.md#series-and-volume-folders), then enter its absolute path in the form that opens, preview the folder layout and choose **Save and scan**. Use archives you are authorized to store and read. The web interface supports English and Simplified Chinese.

> **Set up locally or on a trusted network before exposing the server.** It listens on `0.0.0.0:8080` by default and has no built-in HTTPS. Protected Web APIs reject access before setup; the public setup endpoint can still be claimed by anyone who can reach it. For Internet access, use a TLS reverse proxy and configure trusted proxies / secure cookies. See [deployment and security](docs/getting-started.md#deployment-and-security).

The default `config.yaml` is created in the **working directory**, not inside `data/`. `-data-dir` controls **logs only**; database and cache locations come from configuration (defaults: `./data/manga.db`, `./data/cache`). See [paths, configuration, and upgrades](docs/getting-started.md).

> **Upgrading from v1.16 or earlier?** Apply any AI grouping suggestions you want to keep, then stop the server and back up the database, configuration and original archives. Applied groups become collections. Unapplied suggestions remain in history only. Find former site-wide favorites under **Collections → Staff picks**. See the [changelog](CHANGELOG.md).

## Find your next read

### Remember the folder?

Open a library from **My libraries** on the home page and choose **Folders**. You’ll see indexed books and the directories that contain them. Open a file, read several books in a row, then go back once to return to that directory.

![Folders view showing Pepper&Carrot archive names and links back to the series](images/yomifolio-folders.png)

### Remember an author or part of a title?

Press **Ctrl + K** (**⌘ + K** on Mac) to search across libraries. Pick a book to read, a series to browse, or open the full results to look up an author. Going back restores your search and scroll position.

Within a series, search across volumes by title, volume or chapter number. Jump to the last book you read or the first unread book. **Locate in folders** takes you back to its directory.

![Pepper&Carrot series page with a resume button, overall progress and episode covers](images/yomifolio-series.png)

### Plan your reading order

- **My favorites** keeps the series you mark with a heart. Choose **Add to reading list** on a series to create a private list, reorder entries and add notes. On mobile, open Favorites to find both.
- **Collections** are shared. Administrators can star series for **Staff picks**, save filters as smart shelves that update with the library, or take a snapshot to keep the current selection.
- **Continue reading** resumes your page or opens the next book. Recently added shows new series, while Recently updated shows existing series with new books. Each account can hide or reorder home sections.

## Read on desktop or phone

- **Choose your rhythm:** page turns, double-page spreads, or continuous Webtoon scrolling; left-to-right or right-to-left in paged mode.
- **Make the page fit:** width/height/screen fitting, paged zoom and pan, themes, warm eye-comfort overlay, automatic border cropping, and image resampling.
- **Keep your place:** bookmarks with notes, saved progress, and whole-book downloads to the current browser. Offline progress queues for synchronization when you reconnect.

<p>
  <img src="images/yomifolio-reader-desktop.png" width="74%" alt="Desktop reader showing real Pepper&amp;Carrot pages in a double-page spread">
  <img src="images/yomifolio-reader-mobile.png" width="24%" alt="Phone-sized reader showing Pepper&amp;Carrot in continuous vertical mode">
</p>

If the server is unreachable, choose **Offline shelf** in the browser where you downloaded the books. Return to the shelf from the reader to check pending progress. Choose **Reconnect** to verify your account and resume syncing. If your session has expired, sign back into the same account.

Offline reading requires Service Worker / Cache Storage support, normally HTTPS or localhost. Browser storage limits and eviction apply; logout or user changes can clear local books. These downloads are not permanent backups. The phone view is a real touch-emulated browser capture, not a physical-device photograph. [Artwork attribution and capture details](images/README.md).

## Improve metadata without losing editorial control

Connect optional sources such as Bangumi, AniList, MangaDex, MyAnimeList, and Comic Vine. Compare suggested fields with current values, inspect sources and confidence, then apply or reject proposals individually or in batches. Lock fields you want to preserve.

Optional LLM assistance can suggest metadata and recommendations based on reading preferences. Suggestions remain subject to review; basic library use needs no AI service. Embedded `ComicInfo.xml` can be imported, and edited metadata can be written back to **ZIP/CBZ** archives; RAR/CBR write-back is not supported.

Back up your archives before writing. Check the list of books and volumes in the confirmation dialog. Writes replace the original archives without keeping backups. Cancelling a running job leaves completed writes in place. Check the task center for the result.

Removing a series from a collection or favorites only removes that association. Duplicate removal permanently drops the selected books’ records and reading history. Source files stay in place unless you choose to move them to the trash folder beside the database. Clearing the server page cache leaves original archives, thumbnails and offline copies intact.

## Share the library, keep personal reading records

Administrators manage the shared collection and accounts. Each reader keeps their own progress, bookmarks, series comments, reading time, streaks, and period statistics. Accounts separate reading records, **not private library partitions**.

Expand a series in **Reading history** to distinguish reading sessions from manual marks. Removing a history entry preserves progress, bookmarks and statistics. Choose a month in **Reading statistics** to revisit books you finished that month.

## Keep a growing collection manageable

- **Ingest at your pace:** choose scan profiles and optional folder watching; tune background IO for SSD, HDD, or network storage rather than competing with reading.
- **Review duplicates and missing files:** identity scans support content-based duplicate detection; selected originals can be moved to trash instead of permanently deleted. Scan cleanup has missing-root safeguards, but still needs backups.
- **Follow background work:** inspect task progress and logs, review failures, and retry supported jobs. External-library comparison helps identify and transfer missing books; supported library-path relocation preserves identities after you prepare the destination files.

For detailed behavior and limits, see [library, reading, and maintenance features](docs/features.md).

## Clients and integrations

| Entry point | What it provides | Setup and limits |
| --- | --- | --- |
| Web reader | Browsing, paged/vertical reading, per-user progress and bookmarks, browser-local offline books | Session cookie + CSRF. Offline support requires Service Worker / Cache Storage, normally HTTPS or localhost. |
| OPDS 1.2 | Catalog navigation, archive acquisition, and PSE page streaming | **Off by default.** Enable in settings; site username/password via HTTP Basic. Client support varies; do not assume progress write-back. Catalog: `/opds/v1.2/`. |
| Mihon companion extension | Manga Manager provides five independently configured sources for browsing, searching, reading and downloading across servers or accounts | Off by default. Enable Mihon on the server, then follow the [extension guide](extensions/mihon/README.md). Enter the site root without `/api/mihon/v1`. The extension does not sync page progress both ways. |
| KOReader | kosync-compatible device progress storage and matching to library books | **Off by default**, as is self-registration. Separate per-account sync keys; bind an account to a site user and match book identities before expecting site progress updates. Default base path: `/koreader`. |

Accounts created by an administrator must first change their password in the web UI before using any reading protocol. Arbitrary third-party readers do not automatically write progress back.

### Scoped MCP access

Setup steps, client examples and troubleshooting are in **[configuring MCP access](docs/mcp.md)**.

Administrators can issue, inspect, narrow and revoke independent credentials at **Settings → MCP access**. Each credential belongs to a real account and explicitly selected libraries and capabilities; an empty library selection grants no access. Every capability except `read` requires an administrator account, so a regular user's credential can only read and report. Password changes and resets revoke that account's MCP credentials. Save the secret at issuance: it cannot be viewed again.

<details>
<summary>Connection options, permissions and rollback limits</summary>

Set `mcp.public_url` to the service's canonical HTTPS origin, then connect a Streamable HTTP MCP client to `<origin>/mcp` using `Authorization: Bearer <secret>`. This is static credential authentication, **not OAuth**; there is no authorization-server discovery or interactive authorization flow. `library_get_series` with `{ "series_id": 123 }` returns identity fields from an authorized library. Scan-control credentials can use `library_start_scan` (`library_id`) and `library_get_run`, `library_wait_run`, `library_cancel_run` (`run_id`), plus paginated `library_list_runs`. Runs are private to their credential and current restrictions. Waits are capped at 30 seconds; timeout/disconnect does not cancel accepted work. Revocation stops queued work before dispatch and running work at safe checkpoints, without undoing committed changes. Scan preparation does not launch separate cover/hash jobs. Retrying a start request is not idempotent: only an existing queued task may coalesce. Restart retains interrupted history but does not automatically replay delegated work. The official Go SDK v1.8.0 client has been exercised with protocol `2025-11-25`; product-specific clients and other versions are not compatibility guarantees.

Agents identify series rather than assemble metadata. The server prefetches an **evidence packet** for each unprocessed series (local clues plus up to three candidates per source with checkable match signals). An agent with `metadata_write` claims up to 20 series at a time under a 30-minute lease, answers them in one `library_submit_verdicts` call with `identify`, `not_found` or `escalate`, and re-searches a hard series with its own term. The server remembers each verdict per series and source, derives the series' identification status, and fills only empty fields by a fixed policy: a configurable source priority (Bangumi's Chinese title first), an equal-weight rating from every source, tags filtered by votes, blocklist and a per-series limit, united source links, and a directory-name placeholder title replaced under its lock. Covers never change with an identification. Agents can replace their own wrong identification and correct source values nobody changed since; series-local author corrections never rename shared identities, and compared archive pages can improve automatic covers. Every write leaves an undoable receipt. A person's edits, ComicInfo values, locked fields, manual covers and owner-confirmed identifications are never changed by an agent; it can only report them. Read-only credentials can look for duplicates and tag problems and leave notes. The owner handles escalations and rechecks on **Review center → Series identification**. The tool table, the main loop and known limits are in [configuring MCP access](docs/mcp.md).

RAR evidence (ComicInfo clues and page thumbnails) is intentionally narrower than ordinary reading: only standard single-volume, non-solid RAR4/5 with known entry sizes and supported unencrypted headers is eligible. Solid (including archive-wide solid), split/multi-volume, unknown-size, encrypted, SFX, service/comment or unknown header layouts are refused **before decoding**, as are malformed headers or header-preflight limits (65536 blocks, 16 MiB total headers, 1 MiB per RAR5 header). ComicInfo reports `unavailable`; thumbnails return an unavailable/unsafe error, never an original-file fallback. Eligible RAR evidence also has 16 MiB dictionary/cumulative predecessor limits and a 64 KiB ComicInfo limit. ZIP evidence and normal RAR library scanning/reading, including solid reading, are unchanged.

Administrators can inspect changes, sources and safe Undo at **Settings → Metadata operations**. Undo refuses later conflicting edits or locks. Recovery snapshots and old covers have no automatic expiry. Independently authorized cleanup can be performed autonomously without per-batch confirmation: **discarding rollback material is irreversible; Undo becomes unavailable**, while minimal audit facts and current/shared images remain. Pending cleanup can be inspected and resumed with its original request key by the currently authorized original executor; it is not a new operation. Protected files that later lose references, terminal file failures and unjournaled prepared images may conservatively remain on disk; cleanup is not a whole-cache/orphan sweep or a collection-file deletion tool.

For stdio-only clients, build the separate helper with `go build -o mcp-proxy ./cmd/mcp-proxy`, then configure the client to launch that executable with `--url https://your-service.example` and supply the independent credential through the child environment variable `YOMIFOLIO_MCP_TOKEN`. Do not put the secret in command arguments or a URL; protect the client's environment/configuration from other local users. The helper needs no server config, database or library access and must connect to the already running service. It exposes the same server tools and live authorization, with protocol-only stdout. For an explicitly accepted private-network plaintext connection, add `--allow-lan-http` as well as enabling the server option below. HTTPS certificate verification cannot be disabled; redirects and environment-selected HTTP proxies are not followed. The supported upstream is this service's stateless JSON-response MCP endpoint, not arbitrary SSE/sessionful servers. EOF exits the helper; transport failures are reported without automatically replaying operations. Reconnect to query accepted runs; disconnect is not a business cancellation. The generic Go SDK client is tested; no product-specific launch/configuration compatibility is promised.

For LAN plaintext, explicitly set `mcp.allow_lan_http: true` and use a literal private/loopback IP (or localhost) in the HTTP origin. Only private/loopback clients are accepted. **Anyone intercepting LAN traffic can steal the credential.** Public HTTP and plaintext DNS hostnames are rejected. HTTPS reverse proxies must preserve the configured Host, strip untrusted forwarding headers, set accurate protocol/client-IP headers, and be narrowly listed under `server.trusted_proxies`; otherwise forwarded HTTPS is not trusted. LAN HTTP via a trusted proxy requires a private client IP header. Do not publish the backend around the proxy, put credentials in URLs, or log Authorization headers, request/response bodies or issuance responses in proxies/debug tooling. Cookie secure overrides do not enable MCP plaintext.

</details>

### Optional services and image enhancement

Online metadata sources and remote LLM endpoints may send library metadata to external services; some sources require API credentials. Local Ollama is also supported. Enable only the providers you trust.

For low-resolution pages, optional **waifu2x / Real-CUGAN** processing runs on demand while reading. It requires separately installed executables and suitable Vulkan hardware/drivers; it is not required for normal reading. See [provider requirements and optional tools](docs/features.md).

## Documentation

- [Getting started, deployment, configuration, and upgrades](docs/getting-started.md)
- [Configuring MCP access](docs/mcp.md)
- [Library management, reader features, clients, and optional tools](docs/features.md)
- [Building, testing, and development](docs/development.md)
- [Example configuration](config.example.yaml) · [Changelog](CHANGELOG.md)

## Contributing and feedback

Read [CONTRIBUTING.md](CONTRIBUTING.md) for contribution and safe reporting guidance. For bugs and feature requests, [open an issue](https://github.com/Nieole/yomifolio/issues/new/choose) with the version, platform, steps to reproduce, and sanitized logs. Do not post credentials or private library files. Report security issues using the [private-channel guidance](SECURITY.md).

## License

[Apache License 2.0](LICENSE) · Yomifolio contributors. Third-party components retain their own licenses; see [notices and outstanding release checks](THIRD_PARTY_NOTICES.md). The code license does not grant rights to third-party comics or artwork.
