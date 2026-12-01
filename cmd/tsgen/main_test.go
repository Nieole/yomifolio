package main

import (
	"reflect"
	"strings"
	"testing"

	"yomifolio/cmd/tsgen/internal/fixture"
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
	out, err := generate(roots, unions)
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

	_, err := generate(typesOf(Palette{}), nil)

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
