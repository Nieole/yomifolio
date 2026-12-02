package main

import (
	"database/sql"
	"reflect"
	"strings"
	"testing"

	"yomifolio/cmd/tsgen/internal/fixture"
	"yomifolio/internal/api"
	"yomifolio/internal/database"
)

func typesOf(values ...any) []reflect.Type {
	types := make([]reflect.Type, len(values))
	for i, v := range values {
		types[i] = reflect.TypeOf(v)
	}
	return types
}

func mustGenerate(t *testing.T, roots, unions []reflect.Type) string {
	t.Helper()
	out, err := generate(roots, unions, nil)
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	return out
}

func assertContains(t *testing.T, out, want string) {
	t.Helper()
	if !strings.Contains(out, want) {
		t.Fatalf("generated output lacks\n%s\n--- got ---\n%s", want, out)
	}
}

func TestReferencedStructsAreGeneratedWithoutBeingListed(t *testing.T) {
	type Link struct {
		URL string `json:"url"`
	}
	type Author struct {
		Name  string `json:"name"`
		Links []Link `json:"links"`
	}
	type Book struct {
		Title        string            `json:"title"`
		Lead         Author            `json:"lead"`
		Illustrators []Author          `json:"illustrators"`
		ByRole       map[string]Author `json:"by_role"`
	}

	out := mustGenerate(t, typesOf(Book{}), nil)

	assertContains(t, out, "export interface Book {\n  title: string;\n  lead: Author;\n  illustrators: Author[];\n  by_role: Record<string, Author>;\n}\n")
	assertContains(t, out, "export interface Author {\n  name: string;\n  links: Link[];\n}\n")
	assertContains(t, out, "export interface Link {\n  url: string;\n}\n")
	if n := strings.Count(out, "export interface Author "); n != 1 {
		t.Fatalf("Author emitted %d times, want once:\n%s", n, out)
	}
}

func TestSameTypeNameFromTwoPackagesIsRefused(t *testing.T) {
	type Swatch struct {
		Hex string `json:"hex"`
	}
	type Palette struct {
		Local  Swatch         `json:"local"`
		Shared fixture.Swatch `json:"shared"`
	}

	_, err := generate(typesOf(Palette{}), nil, nil)

	if err == nil {
		t.Fatal("generate succeeded, want a name collision error")
	}
	for _, want := range []string{"yomifolio/cmd/tsgen.Swatch", "yomifolio/cmd/tsgen/internal/fixture.Swatch"} {
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("error %q does not name %s", err, want)
		}
	}
}

func TestPointerFieldsAreNullUnlessOmittedWhenEmpty(t *testing.T) {
	type Cover struct {
		Path string `json:"path"`
	}
	type Series struct {
		Rating  *float64 `json:"rating"`
		Cover   *Cover   `json:"cover"`
		Note    *string  `json:"note,omitempty"`
		Summary string   `json:"summary,omitempty"`
		Name    string   `json:"name"`
	}

	out := mustGenerate(t, typesOf(Series{}), nil)

	assertContains(t, out, "export interface Series {\n  rating: number | null;\n  cover: Cover | null;\n  note?: string;\n  summary?: string;\n  name: string;\n}\n")
}

func TestAnonymousStructFieldsAreWrittenInline(t *testing.T) {
	type Origin struct {
		Host string `json:"host"`
	}
	type Settings struct {
		Server struct {
			Port    int      `json:"port"`
			Origins []string `json:"origins"`
			Proxy   struct {
				Trusted bool   `json:"trusted"`
				Origin  Origin `json:"origin"`
			} `json:"proxy"`
		} `json:"server"`
		Hooks []struct {
			Name string `json:"name"`
		} `json:"hooks,omitempty"`
	}

	out := mustGenerate(t, typesOf(Settings{}), nil)

	assertContains(t, out, "export interface Settings {\n  server: {\n    port: number;\n    origins: string[];\n    proxy: {\n      trusted: boolean;\n      origin: Origin;\n    };\n  };\n  hooks?: {\n    name: string;\n  }[];\n}\n")
	assertContains(t, out, "export interface Origin {\n  host: string;\n}\n")
}

func TestRegisteredStringTypeBecomesUnionOfItsConstants(t *testing.T) {
	type Paint struct {
		Tone  fixture.Tone   `json:"tone"`
		Tones []fixture.Tone `json:"tones"`
		Label string         `json:"label"`
	}

	out := mustGenerate(t, typesOf(Paint{}), typesOf(fixture.Tone("")))

	assertContains(t, out, "export type Tone = \"warm\" | \"cool\" | \"neutral\";\n")
	assertContains(t, out, "export interface Paint {\n  tone: Tone;\n  tones: Tone[];\n  label: string;\n}\n")
}

func TestStringTypeAFieldUsesBecomesUnionOfItsConstantsWithoutBeingRegistered(t *testing.T) {
	type Brush struct {
		Tone  fixture.Tone    `json:"tone"`
		Tones []fixture.Tone  `json:"tones"`
		Note  fixture.Caption `json:"note"`
	}

	out := mustGenerate(t, typesOf(Brush{}), nil)

	assertContains(t, out, "export type Tone = \"warm\" | \"cool\" | \"neutral\";\n")
	assertContains(t, out, "export interface Brush {\n  tone: Tone;\n  tones: Tone[];\n  note: string;\n}\n")
}

func TestValueListCarriesTheUnionsValuesForTheBrowserToIterate(t *testing.T) {
	type Brush struct {
		Tone fixture.Tone `json:"tone"`
	}

	out, err := generate(typesOf(Brush{}), nil, nil, typesOf(fixture.Tone(""))...)
	if err != nil {
		t.Fatalf("generate: %v", err)
	}

	assertContains(t, out, "export type Tone = \"warm\" | \"cool\" | \"neutral\";\n")
	assertContains(t, out, "export const ToneValues: readonly Tone[] = [\"warm\", \"cool\", \"neutral\"];\n")
	assertContains(t, out, "export interface Brush {\n  tone: Tone;\n}\n")
}

func TestValueListOfATypeWithoutConstantsIsRefused(t *testing.T) {
	_, err := generate(nil, nil, nil, typesOf(fixture.Caption(""))...)

	if err == nil || !strings.Contains(err.Error(), "Caption") {
		t.Fatalf("generate = %v, want it to refuse a value list without values", err)
	}
}

func TestAViewWithoutFieldsIsAnEmptyObjectType(t *testing.T) {
	type Acknowledged struct{}

	out := mustGenerate(t, typesOf(Acknowledged{}), nil)

	assertContains(t, out, "export type Acknowledged = Record<string, never>;\n")
	if strings.Contains(out, "export interface Acknowledged") {
		t.Fatalf("an empty interface accepts any value:\n%s", out)
	}
}

func TestSQLNullFieldsAreRefused(t *testing.T) {
	type Row struct {
		Title sql.NullString `json:"title"`
	}

	_, err := generate(typesOf(Row{}), nil, nil)

	if err == nil || !strings.Contains(err.Error(), "sql.NullString") {
		t.Fatalf("generate = %v, want it to refuse the sql.NullString field", err)
	}
}

func TestDatabaseRowsInAViewAreRefused(t *testing.T) {
	type View struct {
		Library database.Library `json:"library"`
	}

	_, err := generate(typesOf(View{}), nil, nil)

	if err == nil || !strings.Contains(err.Error(), "internal/database.Library") {
		t.Fatalf("generate = %v, want it to refuse the database.Library field", err)
	}
}

func TestStringTypesFromTheDatabasePackageStayUnions(t *testing.T) {
	type View struct {
		Sort database.SeriesSortField `json:"sort"`
	}

	assertContains(t, mustGenerate(t, typesOf(View{}), nil), "sort: SeriesSortField;")
}

func TestRefusalCodesBecomeAUnionAndTheirDetailsAreKeyedByCode(t *testing.T) {
	type Holder struct {
		RunID int64 `json:"run_id"`
	}
	type Holders struct {
		Holders []Holder `json:"holders"`
	}
	refusals := []api.RefusalContract{
		{Code: "internal"},
		{Code: "library_busy", Detail: reflect.TypeOf(Holders{})},
		{Code: "invalid_id"},
	}

	out, err := generate(nil, nil, refusals)
	if err != nil {
		t.Fatal(err)
	}

	assertContains(t, out, "export type RefusalCode = \"internal\" | \"invalid_id\" | \"library_busy\";\n")
	assertContains(t, out, "export interface RefusalDetails {\n  library_busy: Holders;\n}\n")
	assertContains(t, out, "export interface Holders {\n  holders: Holder[];\n}\n")
	assertContains(t, out, "export interface Holder {\n  run_id: number;\n}\n")
}

func TestRefusalDetailsStayAnObjectTypeWhenNoCodeCarriesOne(t *testing.T) {
	out, err := generate(nil, nil, []api.RefusalContract{{Code: "internal"}})
	if err != nil {
		t.Fatal(err)
	}

	assertContains(t, out, "export type RefusalCode = \"internal\";\n")
	assertContains(t, out, "export type RefusalDetails = Record<never, never>;\n")
}

func TestRouteViewsAreGeneratedFromTheElementsOfListsAndMaps(t *testing.T) {
	type Shelf struct {
		Name string `json:"name"`
	}
	type Pick struct {
		IDs []string `json:"ids"`
	}
	routes := []api.RouteContract{
		{Method: "GET", Pattern: "/api/shelves", View: reflect.TypeOf([]Shelf{})},
		{Method: "POST", Pattern: "/api/picks", View: reflect.TypeOf(map[string]*Shelf{}), Input: reflect.TypeOf(Pick{})},
		{Method: "GET", Pattern: "/api/count", View: reflect.TypeOf(0)},
	}

	roots, err := routeRoots(routes)
	if err != nil {
		t.Fatal(err)
	}
	out := mustGenerate(t, roots, nil)

	assertContains(t, out, "export interface Shelf {\n  name: string;\n}\n")
	assertContains(t, out, "export interface Pick {\n  ids: string[];\n}\n")
}
