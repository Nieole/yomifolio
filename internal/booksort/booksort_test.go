package booksort

import (
	"database/sql"
	"sort"
	"testing"

	"yomifolio/internal/database"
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
	books := []database.Book{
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

// TestExtractSortNumberReadsJapaneseVolumeOrdinal 守日文卷字「巻」：阿拉伯数字与中文数字两种写法都取卷号，
// 卷号后面跟着的话号、前面的年份都不能顶替它。
func TestExtractSortNumberReadsJapaneseVolumeOrdinal(t *testing.T) {
	tests := []struct {
		name string
		want float64
	}{
		{"第1巻.cbz", 1},
		{"第一巻.cbz", 1},
		{"第十二巻.cbz", 12},
		{"第3巻 第21話.cbz", 3},
		{"2021年 第一巻.cbz", 1},
	}
	for _, tt := range tests {
		got, ok := ExtractSortNumber(tt.name)
		if !ok || got != tt.want {
			t.Fatalf("ExtractSortNumber(%q) = %v, %v; want %v, true", tt.name, got, ok, tt.want)
		}
	}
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
	books := []database.Book{
		{Name: "第5话.cbz"},
		{Name: "extra.cbz", Title: sql.NullString{String: "第3话", Valid: true}},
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
