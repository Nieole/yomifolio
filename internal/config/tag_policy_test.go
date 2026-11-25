package config

import (
	"os"
	"slices"
	"testing"

	"gopkg.in/yaml.v3"
)

// The template spells out the tag policy defaults, and an unset policy takes them.
func TestTagPolicyDefaultsMatchTemplate(t *testing.T) {
	raw, err := os.ReadFile("../../config.example.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var cfg Config
	if err = yaml.Unmarshal(raw, &cfg); err != nil {
		t.Fatal(err)
	}
	minVotes, blocklist, maxAdded := TagPolicy(cfg)
	if minVotes != DefaultTagMinVotes || maxAdded != DefaultTagMaxAdded || !slices.Equal(blocklist, DefaultTagBlocklist) {
		t.Fatalf("template %d %v %d", minVotes, blocklist, maxAdded)
	}
	minVotes, blocklist, maxAdded = TagPolicy(Config{})
	if minVotes != DefaultTagMinVotes || maxAdded != DefaultTagMaxAdded || !slices.Equal(blocklist, DefaultTagBlocklist) {
		t.Fatalf("unset %d %v %d", minVotes, blocklist, maxAdded)
	}
}
