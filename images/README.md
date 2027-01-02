# Product screenshots and comic credits

These five PNGs show Yomifolio at `b21fe8f0` on 2027-01-02. Both READMEs use the same English interface, Midnight theme and device scale factor of 1. Chromium captured the running application directly, with touch emulation for the phone view. The screenshots have no compositing or retouching.

| File | View | Pixels |
| --- | --- | --- |
| [Library](yomifolio-library.png) | All manga → Books, sorted by title | 1280 × 820 |
| [Folders](yomifolio-folders.png) | Five indexed CBZ files in the Pepper&Carrot directory | 1280 × 820 |
| [Series](yomifolio-series.png) | Resume progress and episode list | 1280 × 1350 |
| [Desktop reader](yomifolio-reader-desktop.png) | Two-page spread | 1440 × 1000 |
| [Mobile reader](yomifolio-reader-mobile.png) | Continuous vertical scrolling | 390 × 844 |

## Artwork credits

**[Pepper&Carrot](https://www.peppercarrot.com/) by David Revoy** is used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [author’s licensing information](https://www.peppercarrot.com/en/about/index.html) and the individual episodes for contributor credits. Keep this attribution with the screenshots. The application’s Apache-2.0 license covers the software. Comics are supplied separately.

The isolated library contains five sample CBZ archives assembled from the official low-resolution English JPEGs in story order. The first opens with [David Revoy’s Book One cover](https://www.peppercarrot.com/0_sources/0ther/artworks/low-res/2016-02-24_vertical-cover_remake_by-David-Revoy.jpg). Each episode omits the header and final credits sheet. Book counts and page numbers describe these samples. The app scales pages and frames thumbnails.

- [Episode 1](https://www.peppercarrot.com/en/webcomic/ep01_Potion-of-Flight.html)
- [Episode 2](https://www.peppercarrot.com/en/webcomic/ep02_Rainbow-potions.html)
- [Episode 3](https://www.peppercarrot.com/en/webcomic/ep03_The-secret-ingredients.html)
- [Episode 4](https://www.peppercarrot.com/en/webcomic/ep04_Stroke-of-genius.html)
- [Episode 5](https://www.peppercarrot.com/en/webcomic/ep05_Special-holiday-episode.html)

For older screenshots featuring other works, see the [previous credits and publication requirements](https://github.com/Nieole/yomifolio/blob/2ac7cc258b7017a7e85afdfe5b2d923ac1030995/images/README.md).

## Reproduce with your own authorized samples

Prerequisites: Node.js 24+ (native WebSocket/fetch), Python 3 (standard library), Go, and Chrome or Chromium. Set `CHROME_PATH` to the browser executable on your system. Prepare current `web/dist` with the normal frontend build. PDF rendering tools are needed only when preparing PDF-sourced images; **the application imports CBZ images, not PDFs**.

Download artwork from the credited sources and comply with its current terms. Create a local JSON manifest; image paths are relative to that manifest. Each series supplies `title`, `author`, `language`, `summary`, `tags`, and `books`; each book supplies `title`, optional `number`, and an ordered `pages` array. Set `focus: true` on the series to show in the detail/reader captures. For example:

```json
[
  {
    "title": "Your authorized sample",
    "author": "Actual author",
    "language": "en",
    "summary": "Accurate description and sample scope.",
    "tags": ["Fantasy"],
    "focus": true,
    "books": [
      {"title": "Episode 1", "number": 1, "pages": ["cover.jpg", "page-01.jpg"]}
    ]
  }
]
```

From the repository root, with Node, Python, and Go on PATH:

```powershell
$env:CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe' # default
node scripts/capture-demo.mjs .tmp/authorized-comics/capture-manifest.json
```

The manifest and source downloads are deliberately untracked. The script refuses occupied ports or an existing `.tmp/yomifolio-demo` directory. For another run, move **that demo directory only** to an unused name under `.tmp`. It overwrites the five named screenshots; it does not delete or reuse an existing library.

The script sets explicit database, cache, configuration, logs, executable, and browser-profile paths under `.tmp/yomifolio-demo`; `-data-dir` alone would isolate only logs. Server and Chrome debugging bind to loopback (`18080` and `19222`); OPDS, Mihon and KOReader are disabled. The server can still contact metadata providers during automatic series identification. Use public sample metadata only. Browser requests outside the local origin are blocked, apart from data/blob URLs. No normal configuration, private library, or existing browser is used.

The real scan and cover tasks must complete before capture; visible images must load. Both child processes stop in `finally`. Local evidence remains in `.tmp/yomifolio-demo/{capture,tasks}.json` and `process.log`. The recorded run processed five archives and generated five covers with zero failures. All five images were opened and visually inspected. Reproduction is not promised to be byte-identical across browser versions, fonts, or reading-state timing.
