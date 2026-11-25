package metadata

import (
	"net/url"
	"strings"
)

// coverHosts are the domains each catalog source serves its cover images from; a cover host is
// the domain itself or any of its subdomains.
var coverHosts = map[string][]string{
	"bangumi":     {"bgm.tv"},
	"anilist":     {"anilist.co"},
	"mangadex":    {"mangadex.org"},
	"myanimelist": {"myanimelist.net"},
	"comicvine":   {"comicvine.gamespot.com"},
}

// IsSourceCoverURL reports whether raw is an HTTPS URL on one of source's own cover hosts, on the
// default port and without credentials. Unknown sources have no cover hosts.
func IsSourceCoverURL(source, raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, domain := range coverHosts[source] {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			return true
		}
	}
	return false
}
