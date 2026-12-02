// 浏览器 JSON 路由的类型化 adapter（mm-adr-0019）：路由经 jsonRoute / jsonBodyRoute 登记一次，
// 视图与输入类型、成功状态码和拒绝表都记在挂进路由树的 typedRoute 上，结构测试与 tsgen 从路由树读它们。

package api

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"sync"

	"github.com/go-chi/chi/v5"
)

// typedRoute is the handler a typed JSON route mounts. Its declaration stays readable off the
// router (chi.Walk hands it back), which is how the contract test and tsgen find every typed route.
type typedRoute struct {
	view     reflect.Type
	input    reflect.Type // nil when the route reads no JSON body
	status   int
	refusals refusalTable
	serve    func(w http.ResponseWriter, r *http.Request) (any, error)
}

// ServeHTTP answers the view with the route's status, or the refusal its error maps to.
func (t *typedRoute) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	view, err := t.serve(w, r)
	if err != nil {
		t.refuse(w, r, err)
		return
	}
	if v, ok := view.(versioned); ok {
		w.Header().Set("ETag", v.version())
	}
	if v, ok := view.(headerSetter); ok {
		v.setHeaders(w.Header())
	}
	jsonResponse(w, t.status, emptySlices(view))
}

// headerSetter is a view or a refused error that sets response headers of its own beyond what its
// route and refusal row declare: the cookies of an answer that starts, renames or ends the browser
// session (sessionCookies), the wait a locked-out login is told.
type headerSetter interface{ setHeaders(http.Header) }

// versioned is a view of a resource saved under a version precondition, such as the system
// configuration: the route answers its version as the ETag, and a save sends that version back in
// If-Match. The save refuses a missing If-Match as version_required and one that no longer names
// the current version as version_changed (sharedRefusals), so it never overwrites a version its
// page has not read.
type versioned interface{ version() string }

// routeOption adjusts how a typed route reads its JSON body.
type routeOption func(*bodyRules)

type bodyRules struct {
	optional    bool
	knownFields bool
	limit       int64
}

// optionalBody lets an empty request body stand for the zero input instead of being refused.
func optionalBody(rules *bodyRules) { rules.optional = true }

// knownFieldsOnly refuses a body naming a field the input does not declare as invalid_body, so a
// misspelt field of a grant is refused rather than read as left out.
func knownFieldsOnly(rules *bodyRules) { rules.knownFields = true }

// bodyLimit caps the route's request body below the server-wide limit; a longer body is refused
// as invalid_body.
func bodyLimit(bytes int64) routeOption {
	return func(rules *bodyRules) { rules.limit = bytes }
}

// jsonRoute mounts a typed route that reads no JSON body: handle turns the request into the view
// or an error, and the route answers the view with status (200, 201 for a creation, 202 for a
// launch) or translates the error through refusals, then the shared refusals. A multipart upload
// is such a route too: handle parses the form itself.
func jsonRoute[View any](r chi.Router, method, pattern string, status int, refusals refusalTable, handle func(*http.Request) (View, error)) {
	r.Method(method, pattern, &typedRoute{
		view:     reflect.TypeFor[View](),
		status:   status,
		refusals: refusals,
		serve: func(_ http.ResponseWriter, r *http.Request) (any, error) {
			return handle(r)
		},
	})
}

// jsonBodyRoute mounts a typed route like jsonRoute whose request carries a JSON body of In; a body
// that does not decode is refused as invalid_body before handle runs.
func jsonBodyRoute[In, View any](r chi.Router, method, pattern string, status int, refusals refusalTable, handle func(*http.Request, In) (View, error), options ...routeOption) {
	var rules bodyRules
	for _, option := range options {
		option(&rules)
	}
	r.Method(method, pattern, &typedRoute{
		view:     reflect.TypeFor[View](),
		input:    reflect.TypeFor[In](),
		status:   status,
		refusals: refusals,
		serve: func(w http.ResponseWriter, r *http.Request) (any, error) {
			in, err := decodeBody[In](w, r, rules)
			if err != nil {
				return nil, err
			}
			return handle(r, in)
		},
	})
}

func decodeBody[In any](w http.ResponseWriter, r *http.Request, rules bodyRules) (In, error) {
	var in In
	body := r.Body
	if rules.limit > 0 {
		body = http.MaxBytesReader(w, body, rules.limit)
	}
	decoder := json.NewDecoder(body)
	if rules.knownFields {
		decoder.DisallowUnknownFields()
	}
	err := decoder.Decode(&in)
	switch {
	case err == nil:
		return in, nil
	case errors.Is(err, io.EOF) && rules.optional:
		var zero In
		return zero, nil
	default:
		var zero In
		return zero, errInvalidBody
	}
}

// emptySlices returns v with every nil slice it holds replaced by an empty one, so a view never
// encodes a list as null. Like redactHostPaths it never writes into v and returns v itself when
// nothing changes. Byte slices are left alone: they encode as strings, and json.RawMessage is one.
func emptySlices(v any) any {
	if v == nil {
		return nil
	}
	out, changed := fillSlices(reflect.ValueOf(v))
	if !changed {
		return v
	}
	return out.Interface()
}

func fillSlices(v reflect.Value) (reflect.Value, bool) {
	if !typeMayHoldSlice(v.Type()) {
		return v, false
	}
	switch v.Kind() {
	case reflect.Interface, reflect.Pointer:
		if v.IsNil() {
			return v, false
		}
		elem, changed := fillSlices(v.Elem())
		if !changed {
			return v, false
		}
		if v.Kind() == reflect.Pointer {
			out := reflect.New(v.Type().Elem())
			out.Elem().Set(elem)
			return out, true
		}
		out := reflect.New(v.Type()).Elem()
		out.Set(elem)
		return out, true
	case reflect.Slice:
		if v.IsNil() {
			return reflect.MakeSlice(v.Type(), 0, 0), true
		}
		return fillElements(v)
	case reflect.Array:
		return fillElements(v)
	case reflect.Map:
		var out reflect.Value
		for iter := v.MapRange(); iter.Next(); {
			elem, changed := fillSlices(iter.Value())
			if !changed {
				continue
			}
			if !out.IsValid() {
				out = reflect.MakeMapWithSize(v.Type(), v.Len())
				for all := v.MapRange(); all.Next(); {
					out.SetMapIndex(all.Key(), all.Value())
				}
			}
			out.SetMapIndex(iter.Key(), elem)
		}
		return out, out.IsValid()
	case reflect.Struct:
		var out reflect.Value
		for i := 0; i < v.NumField(); i++ {
			if !v.Type().Field(i).IsExported() {
				continue
			}
			field, changed := fillSlices(v.Field(i))
			if !changed {
				continue
			}
			if !out.IsValid() {
				out = reflect.New(v.Type()).Elem()
				out.Set(v)
			}
			out.Field(i).Set(field)
		}
		return out, out.IsValid()
	default:
		return v, false
	}
}

func fillElements(v reflect.Value) (reflect.Value, bool) {
	var out reflect.Value
	for i := 0; i < v.Len(); i++ {
		elem, changed := fillSlices(v.Index(i))
		if !changed {
			continue
		}
		if !out.IsValid() {
			if v.Kind() == reflect.Slice {
				out = reflect.MakeSlice(v.Type(), v.Len(), v.Len())
			} else {
				out = reflect.New(v.Type()).Elem()
			}
			reflect.Copy(out, v)
		}
		out.Index(i).Set(elem)
	}
	return out, out.IsValid()
}

var sliceHolders sync.Map // reflect.Type -> bool

// typeMayHoldSlice reports whether a value of t can hold a slice JSON would encode as a list. An
// interface might hold anything, so it counts; its value is looked at when one is there.
func typeMayHoldSlice(t reflect.Type) bool {
	if cached, ok := sliceHolders.Load(t); ok {
		return cached.(bool)
	}
	result := mayHoldSlice(t, map[reflect.Type]bool{})
	sliceHolders.Store(t, result)
	return result
}

func mayHoldSlice(t reflect.Type, visiting map[reflect.Type]bool) bool {
	if visiting[t] {
		return false
	}
	visiting[t] = true
	defer delete(visiting, t)
	switch t.Kind() {
	case reflect.Interface:
		return true
	case reflect.Slice:
		return t.Elem().Kind() != reflect.Uint8
	case reflect.Pointer, reflect.Array, reflect.Map:
		return mayHoldSlice(t.Elem(), visiting)
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if f := t.Field(i); f.IsExported() && mayHoldSlice(f.Type, visiting) {
				return true
			}
		}
		return false
	default:
		return false
	}
}

// noStore marks every answer of the routes it wraps, refusals included, as not to be cached.
func noStore(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r)
	})
}
