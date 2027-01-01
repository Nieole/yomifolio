# Yomifolio

**Self-hosted manga & comic server**

[![CI](https://github.com/Nieole/yomifolio/actions/workflows/ci.yml/badge.svg)](https://github.com/Nieole/yomifolio/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Nieole/yomifolio)](https://github.com/Nieole/yomifolio/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

English · [简体中文](README.zh-CN.md) | [Download](https://github.com/Nieole/yomifolio/releases/latest) · [Quick start](#quick-start) · [Documentation](#documentation)

Turn your local manga, comics, and artbook archives into a browsable library. Read in your browser, save books for offline reading, or connect through OPDS, the Mihon API, and KOReader sync—with different capabilities for each client.

![Yomifolio library browser with series covers and reading progress](images/yomifolio-library.png)

Your collection, with real covers and a place to continue reading. Screenshots feature **Pepper&Carrot**, **Give My Regards to Black Jack**, **Coffee For You**, and **Superflu**, used under their respective public permissions. [Comic credits, licenses, and screenshot details](images/README.md). Comics are not bundled with the server.

## Why Yomifolio?

- **Keep your collection local.** Scan ZIP/CBZ and RAR/CBR files into an embedded SQLite index. Basic library browsing and reading need no cloud database or LLM.
- **Check a library.** Open More library options → Library checks to inspect books and series. Administrators can also review duplicates across libraries and unmatched KOReader records. Fingerprint rebuilds and progress reconciliation apply to all libraries.
- **Review pending work.** In Administration, open Series identification or Metadata reviews. Both follow the selected library. The Review inbox badge adds pending series and metadata proposals. Home’s Admin overview links to both queues across all libraries.
- **Find your next read.** Search series and books, build collections and reading lists, and review metadata suggestions before applying them.
- **Read your way.** Switch between paged, double-page, and vertical reading on desktop or mobile. Download books into this browser for offline use, or enable a supported client integration.
- **Share a server, not your reading history.** Each account has its own progress, bookmarks, comments, and reading statistics; administrators manage the shared library.

## Quick start

1. Download the binary for your platform from [Releases](https://github.com/Nieole/yomifolio/releases/latest): Linux AMD64, Windows AMD64, or macOS ARM64. Use the **actual asset filename** on the release page: older releases may still use `manga-manager` names; current source builds and release workflow outputs use `yomifolio`. This documentation and its screenshots describe current source; for downloaded binaries, consult that release’s notes for available features.
2. Put it in a writable working directory. On Linux/macOS, make the downloaded file executable (`chmod +x ./ACTUAL_FILENAME`), then run `./ACTUAL_FILENAME`; in PowerShell, run `.\ACTUAL_DOWNLOADED_FILENAME`. These are placeholders—use the actual downloaded filename, including `.exe` on Windows.
3. On the server, open [http://localhost:8080](http://localhost:8080), create the first administrator, choose a library root using the [series and volume folder rules](docs/getting-started.md#series-and-volume-folders), then enter its absolute path in the form that opens, preview the folder layout and choose **Save and scan**. Use archives you are authorized to store and read. The web interface supports English and Simplified Chinese.

> **Set up locally or on a trusted network before exposing the server.** It listens on `0.0.0.0:8080` by default and has no built-in HTTPS. Protected Web APIs reject access before setup; the public setup endpoint can still be claimed by anyone who can reach it. For Internet access, use a TLS reverse proxy and configure trusted proxies / secure cookies. See [deployment and security](docs/getting-started.md#deployment-and-security).

The default `config.yaml` is created in the **working directory**, not inside `data/`. `-data-dir` controls **logs only**; database and cache locations come from configuration (defaults: `./data/manga.db`, `./data/cache`). See [paths, configuration, and upgrades](docs/getting-started.md).

## From a folder of archives to your next read

### Find a book, then give it a place

Click a library name to browse all its series with your preferred sort order and layout. From a series, **Back** returns to the list you were browsing. **Open library** opens the full library. Copy the filtered library URL to share the current search and page.

Press Ctrl+K or ⌘K to search. Choose a series to see its details or a book to start reading. Back restores your query, scope and position in the results, even after you switch books. Press Esc to dismiss the search and keep it closed when navigating through history.
Shared search links retain the keyword and category. Choose **View full results** to load more series or books, or switch to **Authors** and select a name to browse their series.

Search across volumes by book title, volume or chapter number. In long lists, choose a range of 50 books. **Last read** and **First unread** clear the search and reveal the book in your current sort order. Browsing leaves the reading order unchanged.

- **Search across libraries** by series or book name and title; narrow the library view with author, tag, rating, publication status, and reading-progress filters.
- **My favorites** syncs across libraries and devices for your account. Select the heart on a card or series page to add or remove a favorite. Open My favorites from Saved on phones or from My reading on larger screens.
- **Staff picks** appear under Collections across libraries. Administrators use the star on series cards to update the list for everyone. Existing site-wide favorites and smart shelf ordering carry over.
- **Batch actions** keep selected series across pages. Select a page or the loaded series in infinite scroll. Administrators can select all matches, review the count and choose **Add to collection**. Later matches stay out. The result separates additions, existing members and skipped series. Cancel a filter change to keep your selection.
- **Smart shelves** share one public rule between a library and **Collections → Smart shelves**. Readers can filter temporarily or apply a shelf. Administrators can save filters in a library, replace a rule by saving under the same name, or edit it in Collections. Matches update with the library and use each reader’s own status and progress. Manual collections and existing snapshots keep their members.
- **Organize beyond folders:** curate collections, save smart filters, turn their current matches into a collection snapshot, or build an ordered reading list. After an upgrade, previously applied AI groupings appear as manual collections. Their links and member order stay the same. AI grouping is retired. Pending suggestions remain in the database and grouping runs stay in task history without a retry option.
- **Keep a series together:** view books, authors, tags, descriptions, and progress in one place. Link prequels, sequels, and spinoffs, then explore relationships in a graph.

![Pepper&Carrot series details in Yomifolio, with real artwork, author, tags, and reading progress](images/yomifolio-series.png)

### Read comfortably on desktop or phone

- On Home, open a series from its cover or title. Use the reading button to resume or open the next book in series order. After you finish the series, look for sequels under You may like.
- Recently added shows each series’ first import. Recently updated shows the latest batch of new books in an existing series. Choose View all to filter by library. Covers, metadata edits and reconnected files do not count as new books. Earlier scans without reliable records are omitted.
- Choose All manga or the Series count on Home to browse across libraries. Each series shows its library, even when titles match. Narrow the list by library and copy the URL to share your filters, sort order and page.
- Select an author on a card or an author or tag in series details to find related series across all accessible libraries. For results in one library, use its filter panel.
- Choose Books in All manga or select the Books count on Home. Search by book or series, sort by title, then select a book to read or a series to see details. Switching between Books and Series keeps the library and search term and resets other filters, sorting and pagination.
- On Home, open Books started (including partial progress and manual read marks) or Unread. In a year or month in review, Books with activity lists each book once. Books completed lists finished books by the date you last read them or marked them read. Rereading can move a book to a later month.
- In My reading (Me on phones), open Reading history to search by series, book or library and filter by completion. Expand a series to open a book and see when you read it or marked it as read. Older entries may have an unknown source. Remove hides one book from your history across devices and keeps your progress, read status, bookmarks and statistics. Reading or marking it as read again creates a new entry.
- In Reading statistics, open a series from your year or month in review, or choose Read on the all-time book ranking. Back restores your selected period and position. Choose **Customize home** to hide or reorder sections and save across devices, or choose **Restore defaults**. Administrators can enable **Admin overview** there and expand **Library Storage Usage** to open a library.
- **Choose your rhythm:** page turns, double-page spreads, or continuous Webtoon scrolling; left-to-right or right-to-left in paged mode.
- **Make the page fit:** width/height/screen fitting, paged zoom and pan, themes, warm eye-comfort overlay, automatic border cropping, and image resampling.
- **Keep your place:** bookmarks with notes, saved progress, and whole-book downloads to the current browser. Offline progress queues for synchronization when you reconnect.

<p>
  <img src="images/yomifolio-reader-desktop.png" width="74%" alt="Desktop reader showing real Pepper&amp;Carrot pages in a double-page spread">
  <img src="images/yomifolio-reader-mobile.png" width="24%" alt="Phone-sized reader showing Pepper&amp;Carrot in continuous vertical mode">
</p>

If the server is unreachable, choose **Offline shelf** in the browser where you downloaded the books. Return to the shelf from the reader to check pending progress. Choose **Reconnect** to verify your account and resume syncing. If your session has expired, sign back into the same account.

Offline reading requires Service Worker / Cache Storage support, normally HTTPS or localhost. Browser storage limits and eviction apply; logout or user changes can clear local books. These downloads are not permanent backups. The phone view is a real touch-emulated browser capture, not a physical-device photograph. [Artwork attribution and capture details](images/README.md).

### Improve metadata without losing editorial control

Connect optional sources such as Bangumi, AniList, MangaDex, MyAnimeList, and Comic Vine. Compare suggested fields with current values, inspect sources and confidence, then apply or reject proposals individually or in batches. Lock fields you want to preserve.

Optional LLM assistance can suggest metadata and recommendations based on reading preferences. Suggestions remain subject to review; basic library use needs no AI service. Embedded `ComicInfo.xml` can be imported, and edited metadata can be written back to **ZIP/CBZ** archives; RAR/CBR write-back is not supported.

Back up your archives before writing. Check the list of books and volumes in the confirmation dialog. Writes replace the original archives without keeping backups. Cancelling a running job leaves completed writes in place. Check the task center for the result.

Removing a series from a collection or favorites only removes that association. Duplicate removal permanently drops the selected books’ records and reading history. Source files stay in place unless you choose to move them to the trash folder beside the database. Clearing the server page cache leaves original archives, thumbnails and offline copies intact.

### Share the library, keep personal reading records

Administrators manage the shared collection and accounts. Each reader keeps their own progress, bookmarks, series comments, reading time, streaks, and period statistics. Accounts separate reading records, **not private library partitions**.

### Keep a growing collection manageable

- **Ingest at your pace:** choose scan profiles and optional folder watching; tune background IO for SSD, HDD, or network storage rather than competing with reading.
- **Review duplicates and missing files:** identity scans support content-based duplicate detection; selected originals can be moved to trash instead of permanently deleted. Scan cleanup has missing-root safeguards, but still needs backups.
- **Follow background work:** inspect task progress and logs, review failures, and retry supported jobs. External-library comparison helps identify and transfer missing books; supported library-path relocation preserves identities after you prepare the destination files.

For detailed behavior and limits, see [library, reading, and maintenance features](docs/features.md).

## Clients and integrations

| Entry point | What it provides | Setup and limits |
| --- | --- | --- |
| Web reader | Browsing, paged/vertical reading, per-user progress and bookmarks, browser-local offline books | Session cookie + CSRF. Offline support requires Service Worker / Cache Storage, normally HTTPS or localhost. |
| OPDS 1.2 | Catalog navigation, archive acquisition, and PSE page streaming | **Off by default.** Enable in settings; site username/password via HTTP Basic. Client support varies; do not assume progress write-back. Catalog: `/opds/v1.2/`. |
| Mihon API + companion source | Series/books, filters, collections, reading lists; companion source supports browsing, reading, and downloads | **Off by default.** HTTP Basic, `/api/mihon/v1`. See the [companion extension guide](extensions/mihon/README.md) for build/install and release prerequisites. Not an upstream-store extension; the standalone source does **not** provide page-level two-way sync. |
| KOReader | kosync-compatible device progress storage and matching to library books | **Off by default**, as is self-registration. Separate per-account sync keys; bind an account to a site user and match book identities before expecting site progress updates. Default base path: `/koreader`. |

Accounts created by an administrator must first change their password in the web UI before using any reading protocol. Arbitrary third-party readers do not automatically write progress back.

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

### Scoped MCP access

Setup steps, client examples and troubleshooting are in **[configuring MCP access](docs/mcp.md)**.

Administrators can issue, inspect, narrow and revoke independent credentials at **Settings → MCP access**. Each credential belongs to a real account and explicitly selected libraries and capabilities; an empty library selection grants no access. Every capability except `read` requires an administrator account, so a regular user's credential can only read and report. Password changes and resets revoke that account's MCP credentials. Save the secret at issuance: it cannot be viewed again.

Set `mcp.public_url` to the service's canonical HTTPS origin, then connect a Streamable HTTP MCP client to `<origin>/mcp` using `Authorization: Bearer <secret>`. This is static credential authentication, **not OAuth**; there is no authorization-server discovery or interactive authorization flow. `library_get_series` with `{ "series_id": 123 }` returns identity fields from an authorized library. Scan-control credentials can use `library_start_scan` (`library_id`) and `library_get_run`, `library_wait_run`, `library_cancel_run` (`run_id`), plus paginated `library_list_runs`. Runs are private to their credential and current restrictions. Waits are capped at 30 seconds; timeout/disconnect does not cancel accepted work. Revocation stops queued work before dispatch and running work at safe checkpoints, without undoing committed changes. Scan preparation does not launch separate cover/hash jobs. Retrying a start request is not idempotent: only an existing queued task may coalesce. Restart retains interrupted history but does not automatically replay delegated work. The official Go SDK v1.8.0 client has been exercised with protocol `2025-11-25`; product-specific clients and other versions are not compatibility guarantees.

Agents identify series rather than assemble metadata. The server prefetches an **evidence packet** for each unprocessed series (local clues plus up to three candidates per source with checkable match signals). An agent with `metadata_write` claims up to 20 series at a time under a 30-minute lease, answers them in one `library_submit_verdicts` call with `identify`, `not_found` or `escalate`, and re-searches a hard series with its own term. The server remembers each verdict per series and source, derives the series' identification status, and fills only empty fields by a fixed policy: a configurable source priority (Bangumi's Chinese title first), an equal-weight rating from every source, tags filtered by votes, blocklist and a per-series limit, united source links, and a directory-name placeholder title replaced under its lock. Covers never change with an identification. Agents can replace their own wrong identification and correct source values nobody changed since; series-local author corrections never rename shared identities, and compared archive pages can improve automatic covers. Every write leaves an undoable receipt. A person's edits, ComicInfo values, locked fields, manual covers and owner-confirmed identifications are never changed by an agent; it can only report them. Read-only credentials can look for duplicates and tag problems and leave notes. The owner handles escalations and rechecks on **Review center → Series identification**. The tool table, the main loop and known limits are in [configuring MCP access](docs/mcp.md).

RAR evidence (ComicInfo clues and page thumbnails) is intentionally narrower than ordinary reading: only standard single-volume, non-solid RAR4/5 with known entry sizes and supported unencrypted headers is eligible. Solid (including archive-wide solid), split/multi-volume, unknown-size, encrypted, SFX, service/comment or unknown header layouts are refused **before decoding**, as are malformed headers or header-preflight limits (65536 blocks, 16 MiB total headers, 1 MiB per RAR5 header). ComicInfo reports `unavailable`; thumbnails return an unavailable/unsafe error, never an original-file fallback. Eligible RAR evidence also has 16 MiB dictionary/cumulative predecessor limits and a 64 KiB ComicInfo limit. ZIP evidence and normal RAR library scanning/reading, including solid reading, are unchanged.

Administrators can inspect changes, sources and safe Undo at **Settings → Metadata operations**. Undo refuses later conflicting edits or locks. Recovery snapshots and old covers have no automatic expiry. Independently authorized cleanup can be performed autonomously without per-batch confirmation: **discarding rollback material is irreversible; Undo becomes unavailable**, while minimal audit facts and current/shared images remain. Pending cleanup can be inspected and resumed with its original request key by the currently authorized original executor; it is not a new operation. Protected files that later lose references, terminal file failures and unjournaled prepared images may conservatively remain on disk; cleanup is not a whole-cache/orphan sweep or a collection-file deletion tool.

For stdio-only clients, build the separate helper with `go build -o mcp-proxy ./cmd/mcp-proxy`, then configure the client to launch that executable with `--url https://your-service.example` and supply the independent credential through the child environment variable `YOMIFOLIO_MCP_TOKEN`. Do not put the secret in command arguments or a URL; protect the client's environment/configuration from other local users. The helper needs no server config, database or library access and must connect to the already running service. It exposes the same server tools and live authorization, with protocol-only stdout. For an explicitly accepted private-network plaintext connection, add `--allow-lan-http` as well as enabling the server option below. HTTPS certificate verification cannot be disabled; redirects and environment-selected HTTP proxies are not followed. The supported upstream is this service's stateless JSON-response MCP endpoint, not arbitrary SSE/sessionful servers. EOF exits the helper; transport failures are reported without automatically replaying operations. Reconnect to query accepted runs; disconnect is not a business cancellation. The generic Go SDK client is tested; no product-specific launch/configuration compatibility is promised.

For LAN plaintext, explicitly set `mcp.allow_lan_http: true` and use a literal private/loopback IP (or localhost) in the HTTP origin. Only private/loopback clients are accepted. **Anyone intercepting LAN traffic can steal the credential.** Public HTTP and plaintext DNS hostnames are rejected. HTTPS reverse proxies must preserve the configured Host, strip untrusted forwarding headers, set accurate protocol/client-IP headers, and be narrowly listed under `server.trusted_proxies`; otherwise forwarded HTTPS is not trusted. LAN HTTP via a trusted proxy requires a private client IP header. Do not publish the backend around the proxy, put credentials in URLs, or log Authorization headers, request/response bodies or issuance responses in proxies/debug tooling. Cookie secure overrides do not enable MCP plaintext.
