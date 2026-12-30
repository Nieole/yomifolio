package booksort

import (
	"database/sql"
	"sort"
	"testing"
	"time"
)

func TestExtractSortNumberSupportsChineseOrdinalChapters(t *testing.T) {
	tests := []struct {
		name string
		want float64
	}{
		{"第一话.cbz", 1},
		{"第二話.cbz", 2},
		{"第十话.cbz", 10},
		{"第十一话.cbz", 11},
		{"第二十话.cbz", 20},
		{"第二十一话.cbz", 21},
		{"第一百零二话.cbz", 102},
		{"壹佰贰拾叁話.cbz", 123},
		{"100日后 第一话.cbz", 1},
		{"第2.5话.cbz", 2.5},
	}

	for _, tt := range tests {
		got, ok := ExtractSortNumber(tt.name)
		if !ok || got != tt.want {
			t.Fatalf("ExtractSortNumber(%q) = %v, %v; want %v, true", tt.name, got, ok, tt.want)
		}
	}
}

// TestExtractSortNumberIgnoresYearAndBracketNoise 守年份标签/会场号/组名不得污染卷号。
func TestExtractSortNumberIgnoresYearAndBracketNoise(t *testing.T) {
	tests := []struct {
		name string
		want float64
	}{
		{"[2020] Some Manga Vol 3.cbz", 3},
		{"(C99) Circle - Title 01.cbz", 1},
		{"Circle99 Vol 3.cbz", 3},
		{"[2019-2021] c010.cbz", 10},
		{"Title (2018) 004.cbz", 4},
		{"Volume 03.cbz", 3},
		{"Chapter 12.cbz", 12},
		{"Ch.7.cbz", 7},
		{"#5.cbz", 5},
		{"v05.cbz", 5},
		{"01.cbz", 1},
		{"2018.cbz", 2018}, // 纯年份仍可排序
	}
	for _, tt := range tests {
		got, ok := ExtractSortNumber(tt.name)
		if !ok || got != tt.want {
			t.Fatalf("ExtractSortNumber(%q) = %v, %v; want %v, true", tt.name, got, ok, tt.want)
		}
	}
}

func TestCompareBooksUsesParsedChapterNumberBeforeLegacyZeroSortNumber(t *testing.T) {
	books := []Book{
		{ID: 10, Name: "第十话.cbz", SortNumber: sql.NullFloat64{Float64: 0, Valid: true}},
		{ID: 2, Name: "第二话.cbz", SortNumber: sql.NullFloat64{Float64: 0, Valid: true}},
		{ID: 11, Name: "第十一话.cbz", SortNumber: sql.NullFloat64{Float64: 0, Valid: true}},
		{ID: 1, Name: "第一话.cbz", SortNumber: sql.NullFloat64{Float64: 0, Valid: true}},
	}

	sort.SliceStable(books, func(i, j int) bool {
		return CompareBooks(books[i], books[j]) < 0
	})

	got := []int64{books[0].ID, books[1].ID, books[2].ID, books[3].ID}
	want := []int64{1, 2, 10, 11}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("unexpected order: got %+v want %+v", got, want)
		}
	}
}

func TestCompareLabelsSupportsChineseOrdinalVolumes(t *testing.T) {
	volumes := []string{"第十一卷", "第二卷", "第十卷", "第一卷"}
	sort.SliceStable(volumes, func(i, j int) bool {
		return CompareLabels(volumes[i], volumes[j]) < 0
	})

	want := []string{"第一卷", "第二卷", "第十卷", "第十一卷"}
	for i := range want {
		if volumes[i] != want[i] {
			t.Fatalf("unexpected volume order: got %+v want %+v", volumes, want)
		}
	}
}

// TestExtractSortNumberReadsJapaneseVolumeOrdinal 守日文卷字「巻」：单卷标题取卷号，
// 同时包含卷号与话号时语义话号取话号（复合排序仍先卷后话），前面的年份不得顶替。
func TestExtractSortNumberReadsJapaneseVolumeOrdinal(t *testing.T) {
	tests := []struct {
		name string
		want float64
	}{
		{"第1巻.cbz", 1},
		{"第一巻.cbz", 1},
		{"第十二巻.cbz", 12},
		{"第3巻 第21話.cbz", 21},
		{"2021年 第一巻.cbz", 1},
	}
	for _, tt := range tests {
		got, ok := ExtractSortNumber(tt.name)
		if !ok || got != tt.want {
			t.Fatalf("ExtractSortNumber(%q) = %v, %v; want %v, true", tt.name, got, ok, tt.want)
		}
	}
}

func TestExtractKeyCompositeAndPriority(t *testing.T) {
	tests := []struct {
		label   string
		wantKey Key
		wantNum float64
		wantOK  bool
	}{
		// 复合卷+话键
		{"第1卷 第1话.cbz", Key{HasVolume: true, Volume: 1, HasChapter: true, Chapter: 1}, 1, true},
		{"第1卷 第2话.cbz", Key{HasVolume: true, Volume: 1, HasChapter: true, Chapter: 2}, 2, true},
		{"第2卷 第1话.cbz", Key{HasVolume: true, Volume: 2, HasChapter: true, Chapter: 1}, 1, true},
		{"第3巻 第21話.cbz", Key{HasVolume: true, Volume: 3, HasChapter: true, Chapter: 21}, 21, true},
		{"第3巻 第22話.cbz", Key{HasVolume: true, Volume: 3, HasChapter: true, Chapter: 22}, 22, true},
		{"Vol.2 Ch.15.cbz", Key{HasVolume: true, Volume: 2, HasChapter: true, Chapter: 15}, 15, true},
		{"Vol.5 第3话.cbz", Key{HasVolume: true, Volume: 5, HasChapter: true, Chapter: 3}, 3, true},
		{"第1卷 第4局 愚弄.cbz", Key{HasVolume: true, Volume: 1, HasChapter: true, Chapter: 4}, 4, true},
		// 泛化 第<数字/中文数字><单汉字> 与副标题数字隔离
		{"第4局 愚弄", Key{HasChapter: true, Chapter: 4}, 4, true},
		{"第160局 5决", Key{HasChapter: true, Chapter: 160}, 160, true},
		{"第5局 惨败", Key{HasChapter: true, Chapter: 5}, 5, true},
		{"第12幕", Key{HasChapter: true, Chapter: 12}, 12, true},
		{"第3夜.cbz", Key{HasChapter: true, Chapter: 3}, 3, true},
		{"第7战：决胜.cbz", Key{HasChapter: true, Chapter: 7}, 7, true},
		{"第五篇", Key{HasChapter: true, Chapter: 5}, 5, true},
		{"第十二局 终章.cbz", Key{HasChapter: true, Chapter: 12}, 12, true},
		{"第2.5幕 间奏.cbz", Key{HasChapter: true, Chapter: 2.5}, 2.5, true},
		{"【第5局】惨败.cbz", Key{HasChapter: true, Chapter: 5}, 5, true},
		// 已知话级量词优先于泛化 第<num><单汉字>
		{"第9局 第2话.cbz", Key{HasChapter: true, Chapter: 2}, 2, true},
		// 防误伤「第一人称」等普通词组与纯中文数字
		{"第一人称.cbz", Key{}, 0, false},
		{"第一人称的故事.cbz", Key{}, 0, false},
		{"第一人称 02.cbz", Key{HasChapter: true, Chapter: 2}, 2, true},
		{"第一人称 第5话.cbz", Key{HasChapter: true, Chapter: 5}, 5, true},
		{"第一人称 第4局 愚弄.cbz", Key{HasChapter: true, Chapter: 4}, 4, true},
		{"第三次世界大战.cbz", Key{}, 0, false},
		{"第五元素.cbz", Key{}, 0, false},
		{"第十一.cbz", Key{}, 0, false},
		// 卷级量词优先于兜底数字
		{"Circle99 Vol 3.cbz", Key{HasVolume: true, Volume: 3}, 3, true},
		{"第3巻 番外.cbz", Key{HasVolume: true, Volume: 3}, 3, true},
		// 无编号明确返回 false
		{"特别篇.cbz", Key{}, 0, false},
		{"序章.cbz", Key{}, 0, false},
		{"afterword.cbz", Key{}, 0, false},
		{"sample.7z", Key{}, 0, false},
		{"sample.cb7", Key{}, 0, false},
		{"", Key{}, 0, false},
		{"   ", Key{}, 0, false},
	}

	for _, tt := range tests {
		gotKey := ExtractKey(tt.label)
		if gotKey != tt.wantKey {
			t.Errorf("ExtractKey(%q) = %+v; want %+v", tt.label, gotKey, tt.wantKey)
		}
		gotNum, gotOK := ExtractSortNumber(tt.label)
		if gotOK != tt.wantOK || (tt.wantOK && gotNum != tt.wantNum) {
			t.Errorf("ExtractSortNumber(%q) = %v, %v; want %v, %v", tt.label, gotNum, gotOK, tt.wantNum, tt.wantOK)
		}
	}
}

func TestCompareBooksCompositeVolumeChapterAndGeneralizedCounter(t *testing.T) {
	t.Run("generalized counter with subtitle digits", func(t *testing.T) {
		books := []Book{
			{ID: 1, Name: "第160局 5决.cbz"},
			{ID: 2, Name: "第5局 惨败.cbz"},
			{ID: 3, Name: "第4局 愚弄.cbz"},
		}
		sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })
		want := []string{"第4局 愚弄.cbz", "第5局 惨败.cbz", "第160局 5决.cbz"}
		for i := range want {
			if books[i].Name != want[i] {
				t.Fatalf("got %q at %d; want %v", books[i].Name, i, want)
			}
		}
	})

	t.Run("composite volume then chapter", func(t *testing.T) {
		books := []Book{
			{ID: 1, Name: "第2卷 第1话.cbz"},
			{ID: 2, Name: "第3巻 第22話.cbz"},
			{ID: 3, Name: "第1卷 第2话.cbz"},
			{ID: 4, Name: "第3巻 第21話.cbz"},
			{ID: 5, Name: "第1卷 第1话.cbz"},
		}
		sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })
		want := []string{
			"第1卷 第1话.cbz",
			"第1卷 第2话.cbz",
			"第2卷 第1话.cbz",
			"第3巻 第21話.cbz",
			"第3巻 第22話.cbz",
		}
		for i := range want {
			if books[i].Name != want[i] {
				t.Fatalf("got %q at %d; want %v", books[i].Name, i, want)
			}
		}
	})

	t.Run("latin composite vol and ch", func(t *testing.T) {
		books := []Book{
			{ID: 1, Name: "Vol.2 Ch.1.cbz"},
			{ID: 2, Name: "Vol.1 Ch.10.cbz"},
			{ID: 3, Name: "Vol.1 Ch.2.cbz"},
			{ID: 4, Name: "Vol.2 Ch.15.cbz"},
		}
		sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })
		want := []string{"Vol.1 Ch.2.cbz", "Vol.1 Ch.10.cbz", "Vol.2 Ch.1.cbz", "Vol.2 Ch.15.cbz"}
		for i := range want {
			if books[i].Name != want[i] {
				t.Fatalf("got %q at %d; want %v", books[i].Name, i, want)
			}
		}
	})
}

// TestCompareLabelsOrdersMeasuredLabels 是阅读器书序的实测例子：输入故意打乱，排出来要是 want。
func TestCompareLabelsOrdersMeasuredLabels(t *testing.T) {
	tests := []struct {
		name   string
		labels []string
		want   []string
	}{
		{"japanese volumes", []string{"第十二巻", "第二巻", "第十巻"}, []string{"第二巻", "第十巻", "第十二巻"}},
		{"volume number beats year", []string{"2020年 第二巻", "2021年 第一巻"}, []string{"2021年 第一巻", "2020年 第二巻"}},
		{"bracketed year ignored", []string{"[2019] Title 10", "[2020] Title 3"}, []string{"[2020] Title 3", "[2019] Title 10"}},
		{"decimal chapters", []string{"第3话", "第2.5话", "第2话"}, []string{"第2话", "第2.5话", "第3话"}},
		{"chinese volumes", []string{"第十二卷", "第二卷", "第十卷"}, []string{"第二卷", "第十卷", "第十二卷"}},
		{"number in title", []string{"20th Century Boys 10", "20th Century Boys 2", "20th Century Boys 05"}, []string{"20th Century Boys 2", "20th Century Boys 05", "20th Century Boys 10"}},
	}
	for _, tt := range tests {
		got := append([]string(nil), tt.labels...)
		sort.SliceStable(got, func(i, j int) bool { return CompareLabels(got[i], got[j]) < 0 })
		for i := range tt.want {
			if got[i] != tt.want[i] {
				t.Fatalf("%s: got %q want %q", tt.name, got, tt.want)
			}
		}
	}
}

// TestCompareLabelsIgnoresSurroundingSpace 守卷名先去首尾空格再比较：「 第1卷」与「第1卷」是同一卷。
func TestCompareLabelsIgnoresSurroundingSpace(t *testing.T) {
	if got := CompareLabels(" 第1卷", "第1卷"); got != 0 {
		t.Fatalf("CompareLabels(%q, %q) = %d; want 0", " 第1卷", "第1卷", got)
	}
}

// TestCompareBooksFallsBackToTitleWhenNameHasNoNumber 守 name 取不到序号时退到 title：
// 番外 extra.cbz 的 title 是「第3话」，就排在第1话与第5话之间。
func TestCompareBooksFallsBackToTitleWhenNameHasNoNumber(t *testing.T) {
	books := []Book{
		{Name: "第5话.cbz"},
		{Name: "extra.cbz", Title: "第3话"},
		{Name: "第1话.cbz"},
	}
	sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })

	want := []string{"第1话.cbz", "extra.cbz", "第5话.cbz"}
	for i := range want {
		if books[i].Name != want[i] {
			t.Fatalf("unexpected order at %d: got %q want %q", i, books[i].Name, want[i])
		}
	}
}

func TestCompareNaturalAndTieBreak(t *testing.T) {
	t.Run("CompareNatural basic cases", func(t *testing.T) {
		if got := CompareNatural("ABC", "abc"); got != 0 {
			t.Fatalf("CompareNatural(ABC, abc) = %d; want 0", got)
		}
		if got := CompareNatural("999999999999999999999", "1000000000000000000000"); got >= 0 {
			t.Fatalf("expected huge 21-digit < 22-digit, got %d", got)
		}
		items := []string{"ch10", "ch2", "ch1", "CH100", "ch5"}
		sort.SliceStable(items, func(i, j int) bool { return CompareNatural(items[i], items[j]) < 0 })
		want := []string{"ch1", "ch2", "ch5", "ch10", "CH100"}
		for i := range want {
			if items[i] != want[i] {
				t.Fatalf("natural order got %v want %v", items, want)
			}
		}
	})

	t.Run("same semantic key breaks ties naturally", func(t *testing.T) {
		books := []Book{
			{ID: 1, Name: "第1卷 番外10.cbz"},
			{ID: 2, Name: "第1卷 番外2.cbz"},
			{ID: 3, Name: "第1卷 番外1.cbz"},
		}
		sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })
		want := []string{"第1卷 番外1.cbz", "第1卷 番外2.cbz", "第1卷 番外10.cbz"}
		for i := range want {
			if books[i].Name != want[i] {
				t.Fatalf("got %q at %d; want %v", books[i].Name, i, want)
			}
		}
	})

	t.Run("unnumbered books and volumes sort naturally", func(t *testing.T) {
		labels := []string{"[10] 番外", "[2] 番外", "[1] 番外"}
		sort.SliceStable(labels, func(i, j int) bool { return CompareLabels(labels[i], labels[j]) < 0 })
		want := []string{"[1] 番外", "[2] 番外", "[10] 番外"}
		for i := range want {
			if labels[i] != want[i] {
				t.Fatalf("got %v want %v", labels, want)
			}
		}
	})

	t.Run("same chapter number breaks subtitle digit tie naturally", func(t *testing.T) {
		books := []Book{
			{ID: 1, Name: "第160局 12决.cbz"},
			{ID: 2, Name: "第160局 5决.cbz"},
			{ID: 3, Name: "第160局 2决.cbz"},
		}
		sort.SliceStable(books, func(i, j int) bool { return CompareBooks(books[i], books[j]) < 0 })
		want := []string{"第160局 2决.cbz", "第160局 5决.cbz", "第160局 12决.cbz"}
		for i := range want {
			if books[i].Name != want[i] {
				t.Fatalf("got %q at %d; want %v", books[i].Name, i, want)
			}
		}
	})
}

func TestParseAndNormalizeMode(t *testing.T) {
	for _, m := range []Mode{ModeAuto, ModeNatural, ModeModifiedAt, ModeManual} {
		got, ok := ParseMode(string(m))
		if !ok || got != m {
			t.Fatalf("ParseMode(%q) = %q, %v; want %q, true", m, got, ok, m)
		}
		if norm := NormalizeMode(string(m)); norm != m {
			t.Fatalf("NormalizeMode(%q) = %q; want %q", m, norm, m)
		}
	}
	for _, bad := range []string{"", " ", "AUTO", "unknown", "custom"} {
		if got, ok := ParseMode(bad); ok || got != "" {
			t.Fatalf("ParseMode(%q) = %q, %v; want '', false", bad, got, ok)
		}
		if norm := NormalizeMode(bad); norm != ModeAuto {
			t.Fatalf("NormalizeMode(%q) = %q; want %q", bad, norm, ModeAuto)
		}
	}
}

func TestSortBooksModesAndVolumeBoundary(t *testing.T) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

	t.Run("natural mode preserves volume boundary and uses filename natural order", func(t *testing.T) {
		books := []Book{
			{ID: 1, Volume: "第2卷", Name: "b10.cbz"},
			{ID: 2, Volume: "第2卷", Name: "b2.cbz"},
			{ID: 3, Volume: "第1卷", Name: "zzz.cbz", Title: "第1话"},
			{ID: 4, Volume: "第1卷", Name: "aaa10.cbz", Title: "第5话"},
			{ID: 5, Volume: "第1卷", Name: "aaa2.cbz", Title: "第9话"},
		}
		SortBooks(ModeNatural, books)
		want := []int64{5, 4, 3, 2, 1}
		for i := range want {
			if books[i].ID != want[i] {
				t.Fatalf("natural order got IDs %v; want %v", bookIDsOf(books), want)
			}
		}
	})

	t.Run("modified_at mode sorts oldest to newest within volume with natural and ID tie-breaks", func(t *testing.T) {
		books := []Book{
			// Vol 2 has older mtime than Vol 1, but must stay after Vol 1.
			{ID: 1, Volume: "第2卷", Name: "c.cbz", FileModifiedAt: base.Add(-10 * time.Hour)},
			// Vol 1: tie on mtime broken by natural name, tie on same name broken by ID.
			{ID: 20, Volume: "第1卷", Name: "ch10.cbz", FileModifiedAt: base.Add(2 * time.Hour)},
			{ID: 15, Volume: "第1卷", Name: "ch2.cbz", FileModifiedAt: base.Add(2 * time.Hour)},
			{ID: 12, Volume: "第1卷", Name: "ch2.cbz", FileModifiedAt: base.Add(2 * time.Hour)},
			{ID: 30, Volume: "第1卷", Name: "ch99.cbz", FileModifiedAt: base.Add(1 * time.Hour)},
		}
		SortBooks(ModeModifiedAt, books)
		want := []int64{30, 12, 15, 20, 1}
		for i := range want {
			if books[i].ID != want[i] {
				t.Fatalf("modified_at order got IDs %v; want %v", bookIDsOf(books), want)
			}
		}
	})

	t.Run("manual mode orders assigned ascending then unassigned by auto per volume", func(t *testing.T) {
		books := []Book{
			// Vol 2 with manual_order 1 must stay after Vol 1.
			{ID: 201, Volume: "第2卷", Name: "第1话.cbz", ManualOrder: sql.NullInt64{Int64: 1, Valid: true}},
			// Vol 1 unassigned new books: must land at tail of Vol 1 sorted by auto (4 -> 5 -> 160).
			{ID: 105, Volume: "第1卷", Name: "第160局 5决.cbz"},
			{ID: 104, Volume: "第1卷", Name: "第5局 惨败.cbz"},
			{ID: 103, Volume: "第1卷", Name: "第4局 愚弄.cbz"},
			// Vol 1 manually ordered books: 0 -> 10 -> 20 regardless of filename.
			{ID: 102, Volume: "第1卷", Name: "第1局.cbz", ManualOrder: sql.NullInt64{Int64: 20, Valid: true}},
			{ID: 101, Volume: "第1卷", Name: "第99局.cbz", ManualOrder: sql.NullInt64{Int64: 10, Valid: true}},
			{ID: 100, Volume: "第1卷", Name: "番外.cbz", ManualOrder: sql.NullInt64{Int64: 0, Valid: true}},
		}
		SortBooks(ModeManual, books)
		want := []int64{100, 101, 102, 103, 104, 105, 201}
		for i := range want {
			if books[i].ID != want[i] {
				t.Fatalf("manual order got IDs %v; want %v", bookIDsOf(books), want)
			}
		}
	})

	t.Run("SortSlice honors mode", func(t *testing.T) {
		type row struct{ b Book }
		rows := []row{
			{b: Book{ID: 1, Name: "a.cbz", FileModifiedAt: base.Add(2 * time.Hour)}},
			{b: Book{ID: 2, Name: "b.cbz", FileModifiedAt: base.Add(1 * time.Hour)}},
		}
		SortSlice(ModeModifiedAt, rows, func(r row) Book { return r.b })
		if rows[0].b.ID != 2 || rows[1].b.ID != 1 {
			t.Fatalf("SortSlice(ModeModifiedAt) got %+v", rows)
		}
	})
}

func TestCompareBooksWithModeStrictWeakOrdering(t *testing.T) {
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	sample := []Book{
		{ID: 1, Volume: "第1卷", Name: "第1卷 第1话.cbz", FileModifiedAt: base},
		{ID: 2, Volume: "第1卷", Name: "第1卷 第2话.cbz", FileModifiedAt: base, ManualOrder: sql.NullInt64{Int64: 20, Valid: true}},
		{ID: 3, Volume: "第1卷", Name: "第2卷.cbz", FileModifiedAt: base.Add(time.Hour)},
		{ID: 4, Volume: "第1卷", Name: "第4局 愚弄.cbz", FileModifiedAt: base, ManualOrder: sql.NullInt64{Int64: 10, Valid: true}},
		{ID: 5, Volume: "第1卷", Name: "第160局 5决.cbz", FileModifiedAt: base.Add(-time.Hour)},
		{ID: 6, Volume: "第1卷", Name: "特别篇.cbz", FileModifiedAt: base},
		{ID: 7, Volume: " 第1卷", Name: "01.cbz", FileModifiedAt: base},
		{ID: 8, Volume: "第2卷", Name: "1.cbz", FileModifiedAt: base},
		{ID: 9, Volume: "", Name: "a01.cbz", FileModifiedAt: base},
		{ID: 10, Volume: "", Name: "a1.cbz", FileModifiedAt: base},
		{ID: 11, Volume: "", Name: "A1.cbz", FileModifiedAt: base},
	}
	for _, mode := range []Mode{ModeAuto, ModeNatural, ModeModifiedAt, ModeManual} {
		for i := range sample {
			if c := CompareBooksWithMode(mode, sample[i], sample[i]); c != 0 {
				t.Fatalf("mode %s: irreflexivity failed for %+v: %d", mode, sample[i], c)
			}
			for j := range sample {
				cij := CompareBooksWithMode(mode, sample[i], sample[j])
				cji := CompareBooksWithMode(mode, sample[j], sample[i])
				if cij != -cji {
					t.Fatalf("mode %s: antisymmetry failed for (%d,%d): %d vs %d", mode, sample[i].ID, sample[j].ID, cij, cji)
				}
				for k := range sample {
					cjk := CompareBooksWithMode(mode, sample[j], sample[k])
					cik := CompareBooksWithMode(mode, sample[i], sample[k])
					if cij < 0 && cjk < 0 && cik >= 0 {
						t.Fatalf("mode %s: transitivity failed for (%d,%d,%d)", mode, sample[i].ID, sample[j].ID, sample[k].ID)
					}
					if cij == 0 && cjk == 0 && cik != 0 {
						t.Fatalf("mode %s: equivalence transitivity failed for (%d,%d,%d)", mode, sample[i].ID, sample[j].ID, sample[k].ID)
					}
				}
			}
		}
	}
}

func bookIDsOf(books []Book) []int64 {
	ids := make([]int64, len(books))
	for i, b := range books {
		ids[i] = b.ID
	}
	return ids
}
