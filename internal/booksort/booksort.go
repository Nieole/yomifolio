package booksort

import (
	"cmp"
	"database/sql"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Mode identifies the series book ordering strategy applied within each volume (or standalone section).
type Mode string

const (
	ModeAuto       Mode = "auto"
	ModeNatural    Mode = "natural"
	ModeModifiedAt Mode = "modified_at"
	ModeManual     Mode = "manual"
)

// ParseMode validates raw as a known series book ordering mode.
func ParseMode(raw string) (Mode, bool) {
	switch Mode(raw) {
	case ModeAuto, ModeNatural, ModeModifiedAt, ModeManual:
		return Mode(raw), true
	default:
		return "", false
	}
}

// NormalizeMode returns raw as a Mode when valid, otherwise ModeAuto.
func NormalizeMode(raw string) Mode {
	if mode, ok := ParseMode(raw); ok {
		return mode
	}
	return ModeAuto
}

// Book carries the catalogue fields needed to compute series book order without depending on database.Book.
type Book struct {
	ID             int64
	Volume         string
	Name           string
	Title          string
	Number         string
	SortNumber     sql.NullFloat64
	FileModifiedAt time.Time
	ManualOrder    sql.NullInt64
}

// Key represents the semantic volume and chapter numbers extracted from a book or volume label.
type Key struct {
	HasVolume  bool
	Volume     float64
	HasChapter bool
	Chapter    float64
}

// Valid reports whether Key carries at least one semantic number.
func (k Key) Valid() bool {
	return k.HasVolume || k.HasChapter
}

// SortNumber returns the primary single semantic number for external chapter numbering:
// chapter number when present, otherwise volume number.
func (k Key) SortNumber() (float64, bool) {
	if k.HasChapter {
		return k.Chapter, true
	}
	if k.HasVolume {
		return k.Volume, true
	}
	return 0, false
}

// SortBooks sorts books in place according to mode while preserving outer volume boundaries.
func SortBooks(mode Mode, books []Book) {
	if len(books) < 2 {
		return
	}
	mode = NormalizeMode(string(mode))
	prepared := prepareBooks(mode, books)
	order := make([]int, len(books))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(i, j int) bool {
		return comparePrepared(mode, prepared[order[i]], prepared[order[j]]) < 0
	})
	sorted := make([]Book, len(books))
	for i, idx := range order {
		sorted[i] = books[idx]
	}
	copy(books, sorted)
}

// SortSlice sorts items in place according to mode using project to extract each item's Book fields.
func SortSlice[T any](mode Mode, items []T, project func(T) Book) {
	if len(items) < 2 {
		return
	}
	mode = NormalizeMode(string(mode))
	projected := make([]Book, len(items))
	for i := range items {
		projected[i] = project(items[i])
	}
	prepared := prepareBooks(mode, projected)
	order := make([]int, len(items))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(i, j int) bool {
		return comparePrepared(mode, prepared[order[i]], prepared[order[j]]) < 0
	})
	sorted := make([]T, len(items))
	for i, idx := range order {
		sorted[i] = items[idx]
	}
	copy(items, sorted)
}

type preparedBook struct {
	book      Book
	volume    string
	volumeKey Key
	bookKey   Key
	label     string
}

func prepareBook(mode Mode, book Book) preparedBook {
	vol := strings.TrimSpace(book.Volume)
	p := preparedBook{
		book:      book,
		volume:    vol,
		volumeKey: ExtractKey(vol),
		label:     displayLabel(book),
	}
	if mode == ModeAuto || mode == ModeManual {
		p.bookKey = EffectiveBookKey(book)
	}
	return p
}

func prepareBooks(mode Mode, books []Book) []preparedBook {
	prepared := make([]preparedBook, len(books))
	for i := range books {
		prepared[i] = prepareBook(mode, books[i])
	}
	return prepared
}

const (
	chapterCounter = `(话|話|回|章|集|期)`
	volumeCounter  = `(卷|巻|册|冊|部)`
	chineseDigits  = `[零〇一二两三四五六七八九十百千万萬壹贰貳叁參肆伍陆陸柒捌玖拾佰仟]+`
)

var (
	arabicChapterRegexp  = regexp.MustCompile(`第?\s*(\d+(?:\.\d+)?)\s*` + chapterCounter)
	chineseChapterRegexp = regexp.MustCompile(`第?\s*(` + chineseDigits + `)\s*` + chapterCounter)
	// 带西文话级前缀（Chapter/Chap/Ch/Episode/Ep），与裸 # 分开以避免组名内的 # 抢占明确话前缀。
	// 故意不含裸 c 单字母，避免误命中 (C99) 之类会场号。
	latinChapterRegexp = regexp.MustCompile(`(?i)\b(?:chapter|chap|ch|episode|ep)\s*\.?\s*#?\s*(\d+(?:\.\d+)?)`)
	hashChapterRegexp  = regexp.MustCompile(`#\s*(\d+(?:\.\d+)?)`)

	arabicVolumeRegexp  = regexp.MustCompile(`第?\s*(\d+(?:\.\d+)?)\s*` + volumeCounter)
	chineseVolumeRegexp = regexp.MustCompile(`第?\s*(` + chineseDigits + `)\s*` + volumeCounter)
	// 故意不含裸 v 单字母，避免误命中无关字母前缀。
	latinVolumeRegexp = regexp.MustCompile(`(?i)\b(?:volume|vol)\s*\.?\s*#?\s*(\d+(?:\.\d+)?)`)

	arabicNumberRegexp = regexp.MustCompile(`\d+(?:\.\d+)?`)
	// 括号段（含中英文括号），用于在裸数字兜底前剔除 [2020] 年份标签、(C99) 会场号等噪音。
	bracketRegexp = regexp.MustCompile(`[\(\[\{（【][^\)\]\}）】]*[\)\]\}）】]`)
	// 四位年份 token（19xx/20xx），兜底时优先跳过，避免年份被当卷号。
	yearRegexp = regexp.MustCompile(`^(?:19|20)\d{2}$`)
)

// ExtractKey extracts a composite (volume, chapter) semantic sort key from a label.
// Chapter extraction follows strict priority:
// known chapter counters > generalized "第<num><single Han>" > volume counters > bracket/year-stripped fallback.
func ExtractKey(label string) Key {
	label = stripKnownArchiveExt(strings.TrimSpace(label))
	if label == "" {
		return Key{}
	}

	var key Key
	if vol, ok := extractVolumeNumber(label); ok {
		key.HasVolume = true
		key.Volume = vol
	}
	if ch, ok := extractKnownChapterNumber(label); ok {
		key.HasChapter = true
		key.Chapter = ch
		return key
	}
	if ch, ok := extractGeneralizedChapterNumber(label); ok {
		key.HasChapter = true
		key.Chapter = ch
		return key
	}
	if key.HasVolume {
		return key
	}
	if fallback, ok := extractFallbackNumber(label); ok {
		key.HasChapter = true
		key.Chapter = fallback
	}
	return key
}

// ExtractSortNumber returns the semantic chapter-like (or volume-like) number in a book or volume label.
// It returns (0, false) when no semantic number can be extracted.
func ExtractSortNumber(label string) (float64, bool) {
	return ExtractKey(label).SortNumber()
}

func stripKnownArchiveExt(label string) string {
	ext := strings.ToLower(filepath.Ext(label))
	switch ext {
	case ".cbz", ".cbr", ".cb7", ".cbt", ".zip", ".rar", ".7z", ".tar",
		".pdf", ".epub", ".mobi", ".azw3", ".djvu", ".webp", ".jpg", ".jpeg", ".png":
		return strings.TrimSpace(strings.TrimSuffix(label, filepath.Ext(label)))
	default:
		return label
	}
}

func extractVolumeNumber(label string) (float64, bool) {
	if match := arabicVolumeRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, err := strconv.ParseFloat(match[1], 64); err == nil {
			return value, true
		}
	}
	if match := chineseVolumeRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, ok := parseChineseInteger(match[1]); ok {
			return float64(value), true
		}
	}
	if match := latinVolumeRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, err := strconv.ParseFloat(match[1], 64); err == nil {
			return value, true
		}
	}
	return 0, false
}

func extractKnownChapterNumber(label string) (float64, bool) {
	if match := arabicChapterRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, err := strconv.ParseFloat(match[1], 64); err == nil {
			return value, true
		}
	}
	if match := chineseChapterRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, ok := parseChineseInteger(match[1]); ok {
			return float64(value), true
		}
	}
	if match := latinChapterRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, err := strconv.ParseFloat(match[1], 64); err == nil {
			return value, true
		}
	}
	if match := hashChapterRegexp.FindStringSubmatch(label); len(match) >= 2 {
		if value, err := strconv.ParseFloat(match[1], 64); err == nil {
			return value, true
		}
	}
	return 0, false
}

// extractGeneralizedChapterNumber matches "第<arabic|chinese><single Han>" where the counter
// is not a volume counter and is followed by whitespace, punctuation/symbol, or end-of-string.
func extractGeneralizedChapterNumber(label string) (float64, bool) {
	for idx := 0; idx < len(label); {
		rel := strings.Index(label[idx:], "第")
		if rel < 0 {
			return 0, false
		}
		start := idx + rel + len("第")
		idx = start

		pos := skipSpaces(label, start)
		if pos >= len(label) {
			continue
		}

		var value float64
		var parsed bool
		if isASCIIDigit(label[pos]) {
			numEnd := scanArabicDecimal(label, pos)
			if v, err := strconv.ParseFloat(label[pos:numEnd], 64); err == nil {
				value = v
				parsed = true
				pos = numEnd
			}
		} else {
			numEnd := scanChineseNumerals(label, pos)
			if numEnd > pos {
				if v, ok := parseChineseInteger(label[pos:numEnd]); ok {
					value = float64(v)
					parsed = true
					pos = numEnd
				}
			}
		}
		if !parsed {
			continue
		}

		pos = skipSpaces(label, pos)
		if pos >= len(label) {
			continue
		}
		counter, size := utf8.DecodeRuneInString(label[pos:])
		if !unicode.Is(unicode.Han, counter) || isVolumeCounterRune(counter) || isChineseNumeralRune(counter) {
			continue
		}
		after := pos + size
		if after < len(label) {
			next, _ := utf8.DecodeRuneInString(label[after:])
			if !unicode.IsSpace(next) && !unicode.IsPunct(next) && !unicode.IsSymbol(next) {
				continue
			}
		}
		return value, true
	}
	return 0, false
}

func extractFallbackNumber(label string) (float64, bool) {
	// 谨慎兜底：先剔除括号段（排除年份标签/会场号），再取最后一个非年份数字 token；
	// 若全为年份则回退首个年份，保证纯年份文件名仍可排序。
	cleaned := bracketRegexp.ReplaceAllString(label, " ")
	var firstYear string
	var lastValue float64
	var haveValue bool
	for _, tok := range arabicNumberRegexp.FindAllString(cleaned, -1) {
		if yearRegexp.MatchString(tok) {
			if firstYear == "" {
				firstYear = tok
			}
			continue
		}
		if value, err := strconv.ParseFloat(tok, 64); err == nil {
			lastValue = value
			haveValue = true
		}
	}
	if haveValue {
		return lastValue, true
	}
	if firstYear != "" {
		if value, err := strconv.ParseFloat(firstYear, 64); err == nil {
			return value, true
		}
	}
	return 0, false
}

func skipSpaces(s string, pos int) int {
	for pos < len(s) {
		r, size := utf8.DecodeRuneInString(s[pos:])
		if !unicode.IsSpace(r) {
			break
		}
		pos += size
	}
	return pos
}

func isASCIIDigit(b byte) bool {
	return b >= '0' && b <= '9'
}

func scanArabicDecimal(s string, pos int) int {
	i := pos
	for i < len(s) && isASCIIDigit(s[i]) {
		i++
	}
	if i < len(s) && s[i] == '.' && i+1 < len(s) && isASCIIDigit(s[i+1]) {
		i++
		for i < len(s) && isASCIIDigit(s[i]) {
			i++
		}
	}
	return i
}

func scanChineseNumerals(s string, pos int) int {
	i := pos
	for i < len(s) {
		r, size := utf8.DecodeRuneInString(s[i:])
		if !isChineseNumeralRune(r) {
			break
		}
		i += size
	}
	return i
}

func isVolumeCounterRune(r rune) bool {
	switch r {
	case '卷', '巻', '册', '冊', '部':
		return true
	default:
		return false
	}
}

func isChineseNumeralRune(r rune) bool {
	if _, ok := chineseDigitValue(r); ok {
		return true
	}
	_, ok := chineseUnitValue(r)
	return ok
}

// EffectiveBookKey resolves the composite sort key for book with field priority:
// Name > Title > Number > SortNumber.
func EffectiveBookKey(book Book) Key {
	if key := ExtractKey(book.Name); key.Valid() {
		return key
	}
	if strings.TrimSpace(book.Title) != "" {
		if key := ExtractKey(book.Title); key.Valid() {
			return key
		}
	}
	if num := strings.TrimSpace(book.Number); num != "" {
		if value, err := strconv.ParseFloat(num, 64); err == nil {
			return Key{HasChapter: true, Chapter: value}
		}
		if key := ExtractKey(num); key.Valid() {
			return key
		}
	}
	if value, ok := nullableSortNumber(book.SortNumber); ok {
		return Key{HasChapter: true, Chapter: value}
	}
	return Key{}
}

func EffectiveBookSortNumber(book Book) (float64, bool) {
	return EffectiveBookKey(book).SortNumber()
}

func nullableSortNumber(value sql.NullFloat64) (float64, bool) {
	if !value.Valid {
		return 0, false
	}
	return value.Float64, true
}

func compareKeys(a, b Key) int {
	aValid, aPrimary, aHasSec, aSec := keyTuple(a)
	bValid, bPrimary, bHasSec, bSec := keyTuple(b)
	if aValid != bValid {
		if aValid {
			return -1
		}
		return 1
	}
	if !aValid {
		return 0
	}
	if c := cmp.Compare(aPrimary, bPrimary); c != 0 {
		return c
	}
	if aHasSec != bHasSec {
		if !aHasSec {
			return -1
		}
		return 1
	}
	if aHasSec {
		return cmp.Compare(aSec, bSec)
	}
	return 0
}

func keyTuple(k Key) (valid bool, primary float64, hasSecondary bool, secondary float64) {
	if k.HasVolume && k.HasChapter {
		return true, k.Volume, true, k.Chapter
	}
	if k.HasVolume {
		return true, k.Volume, false, 0
	}
	if k.HasChapter {
		return true, k.Chapter, false, 0
	}
	return false, 0, false, 0
}

// CompareBooks compares two books using ModeAuto while preserving outer volume boundaries.
func CompareBooks(a, b Book) int {
	return CompareBooksWithMode(ModeAuto, a, b)
}

// CompareBooksWithMode compares two books under mode while preserving outer volume boundaries.
// Invalid or empty modes fall back to ModeAuto.
func CompareBooksWithMode(mode Mode, a, b Book) int {
	mode = NormalizeMode(string(mode))
	return comparePrepared(mode, prepareBook(mode, a), prepareBook(mode, b))
}

func comparePrepared(mode Mode, a, b preparedBook) int {
	if c := comparePreparedLabels(a.volume, a.volumeKey, b.volume, b.volumeKey); c != 0 {
		return c
	}
	switch mode {
	case ModeNatural:
		return comparePreparedTieBreak(a, b)
	case ModeModifiedAt:
		if c := a.book.FileModifiedAt.Compare(b.book.FileModifiedAt); c != 0 {
			return c
		}
		return comparePreparedTieBreak(a, b)
	case ModeManual:
		if a.book.ManualOrder.Valid != b.book.ManualOrder.Valid {
			if a.book.ManualOrder.Valid {
				return -1
			}
			return 1
		}
		if a.book.ManualOrder.Valid {
			if c := cmp.Compare(a.book.ManualOrder.Int64, b.book.ManualOrder.Int64); c != 0 {
				return c
			}
		}
		if c := compareKeys(a.bookKey, b.bookKey); c != 0 {
			return c
		}
		return comparePreparedTieBreak(a, b)
	default:
		if c := compareKeys(a.bookKey, b.bookKey); c != 0 {
			return c
		}
		return comparePreparedTieBreak(a, b)
	}
}

func comparePreparedTieBreak(a, b preparedBook) int {
	if c := CompareNatural(a.label, b.label); c != 0 {
		return c
	}
	if c := cmp.Compare(a.book.Name, b.book.Name); c != 0 {
		return c
	}
	return cmp.Compare(a.book.ID, b.book.ID)
}

func comparePreparedLabels(a string, aKey Key, b string, bKey Key) int {
	if strings.EqualFold(a, b) {
		return 0
	}
	if c := compareKeys(aKey, bKey); c != 0 {
		return c
	}
	return CompareNatural(a, b)
}

func displayLabel(book Book) string {
	if name := strings.TrimSpace(book.Name); name != "" {
		return name
	}
	return strings.TrimSpace(book.Title)
}

// CompareLabels compares two book or volume labels using semantic volume/chapter keys first,
// falling back to natural order comparison.
func CompareLabels(a, b string) int {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	return comparePreparedLabels(a, ExtractKey(a), b, ExtractKey(b))
}

// CompareNatural compares two strings in natural order: contiguous ASCII digit runs are compared
// numerically without integer overflow and non-digit text is compared case-insensitively.
func CompareNatural(a, b string) int {
	ia, ib := 0, 0
	for ia < len(a) && ib < len(b) {
		aDigit := isASCIIDigit(a[ia])
		bDigit := isASCIIDigit(b[ib])
		if aDigit && bDigit {
			aEnd := scanASCIIDigits(a, ia)
			bEnd := scanASCIIDigits(b, ib)
			if c := compareDigitRuns(a[ia:aEnd], b[ib:bEnd]); c != 0 {
				return c
			}
			ia = aEnd
			ib = bEnd
			continue
		}
		if aDigit != bDigit {
			if aDigit {
				rb, _ := utf8.DecodeRuneInString(b[ib:])
				if c := cmp.Compare('0', unicode.ToLower(rb)); c != 0 {
					return c
				}
				return -1
			}
			ra, _ := utf8.DecodeRuneInString(a[ia:])
			if c := cmp.Compare(unicode.ToLower(ra), '0'); c != 0 {
				return c
			}
			return 1
		}
		ra, sa := utf8.DecodeRuneInString(a[ia:])
		rb, sb := utf8.DecodeRuneInString(b[ib:])
		if c := cmp.Compare(unicode.ToLower(ra), unicode.ToLower(rb)); c != 0 {
			return c
		}
		ia += sa
		ib += sb
	}
	if ia < len(a) {
		return 1
	}
	if ib < len(b) {
		return -1
	}
	return cmp.Compare(strings.ToLower(a), strings.ToLower(b))
}

func scanASCIIDigits(s string, pos int) int {
	i := pos
	for i < len(s) && isASCIIDigit(s[i]) {
		i++
	}
	return i
}

func compareDigitRuns(a, b string) int {
	aTrim := strings.TrimLeft(a, "0")
	bTrim := strings.TrimLeft(b, "0")
	if c := cmp.Compare(len(aTrim), len(bTrim)); c != 0 {
		return c
	}
	return cmp.Compare(aTrim, bTrim)
}

func parseChineseInteger(input string) (int, bool) {
	input = strings.TrimSpace(input)
	if input == "" {
		return 0, false
	}
	total := 0
	section := 0
	current := 0
	seen := false
	for _, r := range input {
		if digit, ok := chineseDigitValue(r); ok {
			current = digit
			seen = true
			continue
		}
		unit, ok := chineseUnitValue(r)
		if !ok {
			return 0, false
		}
		seen = true
		if unit == 10000 {
			section += current
			if section == 0 {
				section = 1
			}
			total += section * unit
			section = 0
			current = 0
			continue
		}
		if current == 0 {
			current = 1
		}
		section += current * unit
		current = 0
	}
	if !seen {
		return 0, false
	}
	return total + section + current, true
}

func chineseDigitValue(r rune) (int, bool) {
	switch r {
	case '零', '〇':
		return 0, true
	case '一', '壹':
		return 1, true
	case '二', '两', '贰', '貳':
		return 2, true
	case '三', '叁', '參':
		return 3, true
	case '四', '肆':
		return 4, true
	case '五', '伍':
		return 5, true
	case '六', '陆', '陸':
		return 6, true
	case '七', '柒':
		return 7, true
	case '八', '捌':
		return 8, true
	case '九', '玖':
		return 9, true
	default:
		return 0, false
	}
}

func chineseUnitValue(r rune) (int, bool) {
	switch r {
	case '十', '拾':
		return 10, true
	case '百', '佰':
		return 100, true
	case '千', '仟':
		return 1000, true
	case '万', '萬':
		return 10000, true
	default:
		return 0, false
	}
}
