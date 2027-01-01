package api

import (
	"net/http"
	"slices"
)

type HomeLayout struct {
	Modules []string `json:"modules"`
}

type HomeLayoutRequest struct {
	Modules []string `json:"modules,omitempty"`
	Reset   bool     `json:"reset,omitempty"`
}

func defaultHome() []string {
	return []string{"continue", "libraries", "updated", "added", "recommendations", "reading"}
}

func allowedHomeModule(name string, admin bool) bool {
	return slices.Contains(defaultHome(), name) || admin && name == "admin"
}

func (c *libraryHTTP) homePreferences(r *http.Request) (HomeLayout, error) {
	user, ok := userFromContext(r.Context())
	if !ok {
		return HomeLayout{}, errInvalidBody
	}
	modules, err := c.preferences.HomeModules(r.Context(), user.ID)
	if err != nil {
		return HomeLayout{}, err
	}
	if modules == nil {
		modules = defaultHome()
	}
	modules = slices.DeleteFunc(modules, func(name string) bool { return !allowedHomeModule(name, user.IsAdmin()) })
	return HomeLayout{Modules: modules}, nil
}

func (c *libraryHTTP) saveHomePreferences(r *http.Request, in HomeLayoutRequest) (HomeLayout, error) {
	user, ok := userFromContext(r.Context())
	if !ok || in.Reset != (in.Modules == nil) {
		return HomeLayout{}, errInvalidBody
	}
	for i, name := range in.Modules {
		if !allowedHomeModule(name, user.IsAdmin()) || slices.Contains(in.Modules[:i], name) {
			return HomeLayout{}, errInvalidBody
		}
	}
	if err := c.preferences.SaveHomeModules(r.Context(), user.ID, in.Modules); err != nil {
		return HomeLayout{}, err
	}
	if in.Reset {
		in.Modules = defaultHome()
	}
	return HomeLayout{Modules: in.Modules}, nil
}
