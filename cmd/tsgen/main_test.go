package main

import (
	"reflect"
	"strings"
	"testing"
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
