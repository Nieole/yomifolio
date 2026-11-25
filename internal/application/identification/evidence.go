package identification

import (
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
	"yomifolio/internal/metadata"
)

// Evidence packet shape limits. They keep one packet near 1.5 KB of agent-facing text so a
// claim of 20 series stays around 30 KB.
const (
	candidatesPerSource = 3
	summaryExcerptRunes = 120
	localFileNames      = 3
	maxSearchTerms      = 4
	// searchPageSize leaves room to drop excluded candidates and still keep three.
	searchPageSize = 5
)

// Source statuses inside an evidence packet.
const (
	EvidenceAvailable   = "available"
	EvidenceUnavailable = "unavailable"
)

// Author comparison outcomes of a candidate against the ComicInfo writer.
const (
	AuthorMatches = "matches"
	AuthorDiffers = "differs"
	AuthorUnknown = "unknown"
)

// LocalClues are the series' own identifying facts.
type LocalClues struct {
	DirectoryName   string   `json:"directory_name"`
	BookCount       int      `json:"book_count"`
	FileNames       []string `json:"file_names"`
	ComicInfoSeries string   `json:"comicinfo_series,omitempty"`
	ComicInfoWriter string   `json:"comicinfo_writer,omitempty"`
	ComicInfoYear   int      `json:"comicinfo_year,omitempty"`
}

// CandidateSignals are checkable facts comparing a candidate with the local clues; none is a
// probability.
type CandidateSignals struct {
	TitleMatches  bool   `json:"title_matches"`
	AuthorMatch   string `json:"author_match"`
	SourceVolumes int    `json:"source_volumes"`
	LocalBooks    int    `json:"local_books"`
}

// EvidenceCandidate is one source entry. EntryID and EntryURL name the entry the way
// identification conclusions and excluded candidates do; CoverURL is kept for cover review and
// is not identification text.
type EvidenceCandidate struct {
	EntryID       string           `json:"entry_id"`
	EntryURL      string           `json:"entry_url,omitempty"`
	CoverURL      string           `json:"cover_url,omitempty"`
	Title         string           `json:"title"`
	OriginalTitle string           `json:"original_title,omitempty"`
	Authors       []string         `json:"authors"`
	Year          int              `json:"year,omitempty"`
	Volumes       int              `json:"volumes,omitempty"`
	Summary       string           `json:"summary,omitempty"`
	Signals       CandidateSignals `json:"signals"`
}

// SourceEvidence is one catalog source's part of a packet; an unavailable source has no candidates.
type SourceEvidence struct {
	Source     string              `json:"source"`
	Status     string              `json:"status"`
	Candidates []EvidenceCandidate `json:"candidates"`
}

// EvidencePacket is the text-only identification evidence of one series.
type EvidencePacket struct {
	SeriesID  int64            `json:"series_id"`
	FetchedAt time.Time        `json:"fetched_at"`
	Queries   []string         `json:"queries"`
	Local     LocalClues       `json:"local"`
	Sources   []SourceEvidence `json:"sources"`
	// Researches lists the custom searches merged in after the fetch, oldest first.
	Researches []ResearchRecord `json:"researches,omitempty"`
}

var (
	bracketNoise = regexp.MustCompile(`\[[^\]]*\]|【[^】]*】|\([^)]*\)|（[^）]*）|\{[^}]*\}`)
	volumeNoise  = []*regexp.Regexp{
		regexp.MustCompile(`(?i)\b(?:vol(?:ume)?|v|tome)\.?\s*\d+(?:\s*[-~～]\s*\d+)?\b`),
		regexp.MustCompile(`第?\s*[\d一二三四五六七八九十百]+\s*(?:[-~～]\s*[\d一二三四五六七八九十百]+\s*)?[卷巻册冊话話集]`),
		regexp.MustCompile(`全\s*\d+\s*[卷巻册冊话話集]?`),
		// A bare trailing number is a volume only when zero-padded or a range; "Mob Psycho 100" keeps it.
		regexp.MustCompile(`\s(?:0\d*|\d+\s*[-~～]\s*\d+)$`),
	}
	spaces = regexp.MustCompile(`\s+`)
)

// cleanSearchTerm strips directory-name noise: bracketed tags such as scanlation groups and
// formats, volume and chapter ranges, and separator debris. A name that is nothing but
// brackets keeps its longest cleaned bracketed part instead.
func cleanSearchTerm(name string) string {
	if s := cleanUnbracketed(bracketNoise.ReplaceAllString(name, " ")); s != "" {
		return s
	}
	best := ""
	for _, group := range bracketNoise.FindAllString(name, -1) {
		r := []rune(group)
		if inner := cleanUnbracketed(string(r[1 : len(r)-1])); len([]rune(inner)) > len([]rune(best)) {
			best = inner
		}
	}
	return best
}

func cleanUnbracketed(s string) string {
	s = strings.ReplaceAll(s, "_", " ")
	for _, re := range volumeNoise {
		s = re.ReplaceAllString(s, " ")
	}
	s = spaces.ReplaceAllString(s, " ")
	return strings.Trim(s, " -~～·・.,，")
}

// firstName returns the first person of a ComicInfo name list.
func firstName(list string) string {
	names := splitNames(list)
	if len(names) == 0 {
		return ""
	}
	return names[0]
}

func splitNames(list string) []string {
	var out []string
	for _, n := range strings.FieldsFunc(list, func(r rune) bool { return strings.ContainsRune(",，、;；&/", r) }) {
		if n = strings.TrimSpace(n); n != "" {
			out = append(out, n)
		}
	}
	return out
}

// searchTerms derives the deterministic search variants of a series: the cleaned directory
// name, the ComicInfo series name, and that title together with the ComicInfo writer.
func searchTerms(local LocalClues) []string {
	dir := cleanSearchTerm(local.DirectoryName)
	series := cleanSearchTerm(local.ComicInfoSeries)
	title := series
	if title == "" {
		title = dir
	}
	candidates := []string{dir, series}
	if writer := firstName(local.ComicInfoWriter); writer != "" && title != "" {
		candidates = append(candidates, title+" "+writer)
	}
	var out []string
	seen := map[string]bool{}
	for _, c := range candidates {
		key := normalizeTitle(c)
		if key == "" || seen[key] || len(out) == maxSearchTerms {
			continue
		}
		seen[key] = true
		out = append(out, c)
	}
	return out
}

// normalizeTitle folds width and case and keeps only letters and digits.
func normalizeTitle(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(norm.NFKC.String(s)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// entryID names a source entry the way history derivation does: the numeric ID, else the URL.
func entryID(m metadata.SeriesMetadata) string {
	if m.SourceID > 0 {
		return strconv.Itoa(m.SourceID)
	}
	return strings.TrimSpace(m.SourceURL)
}

// candidate turns one source result into packet text with its comparison signals.
func candidate(m metadata.SeriesMetadata, local LocalClues) EvidenceCandidate {
	authors := []string{}
	for _, a := range m.Authors {
		if name := strings.TrimSpace(a.Name); name != "" {
			authors = append(authors, name)
		}
	}
	c := EvidenceCandidate{EntryID: entryID(m), EntryURL: m.SourceURL, CoverURL: m.CoverURL, Title: m.Title, OriginalTitle: m.OriginalTitle, Authors: authors, Volumes: m.VolumeCount, Summary: excerpt(m.Summary)}
	if len(m.ReleaseDate) >= 4 {
		if y, err := strconv.Atoi(m.ReleaseDate[:4]); err == nil {
			c.Year = y
		}
	}
	c.Signals = CandidateSignals{TitleMatches: titleMatches(m, local), AuthorMatch: authorMatch(authors, local.ComicInfoWriter), SourceVolumes: m.VolumeCount, LocalBooks: local.BookCount}
	return c
}

func titleMatches(m metadata.SeriesMetadata, local LocalClues) bool {
	for _, mine := range []string{normalizeTitle(cleanSearchTerm(local.DirectoryName)), normalizeTitle(local.ComicInfoSeries)} {
		if mine == "" {
			continue
		}
		for _, theirs := range []string{m.Title, m.OriginalTitle} {
			if normalizeTitle(theirs) == mine {
				return true
			}
		}
	}
	return false
}

func authorMatch(authors []string, writer string) string {
	local := splitNames(writer)
	if len(local) == 0 || len(authors) == 0 {
		return AuthorUnknown
	}
	for _, mine := range local {
		for _, theirs := range authors {
			if normalizeTitle(mine) != "" && normalizeTitle(mine) == normalizeTitle(theirs) {
				return AuthorMatches
			}
		}
	}
	return AuthorDiffers
}

func excerpt(s string) string {
	s = strings.TrimSpace(spaces.ReplaceAllString(s, " "))
	if r := []rune(s); len(r) > summaryExcerptRunes {
		return string(r[:summaryExcerptRunes]) + "…"
	}
	return s
}
