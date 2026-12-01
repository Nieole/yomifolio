package main

import (
	"reflect"
	"strings"
	"testing"

	"yomifolio/cmd/tsgen/internal/fixture"
)

func mustGenerate(t *testing.T, roots ...reflect.Type) string {
	t.Helper()
	out, err := generate(roots)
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

	out := mustGenerate(t, reflect.TypeOf(Book{}))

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

	_, err := generate([]reflect.Type{reflect.TypeOf(Palette{})})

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

	out := mustGenerate(t, reflect.TypeOf(Series{}))

	assertContains(t, out, "export interface Series {\n  rating: number | null;\n  cover: Cover | null;\n  note?: string;\n  summary?: string;\n  name: string;\n}\n")
}
