// 前后端契约类型的生成器：以 Go 侧的响应结构体为单一事实源，反射生成对应的 TypeScript 声明到
// web/src/api/generated.ts。sql.Null* 复用 web/src/api/contracts.ts 的单一定义（生成文件 import 之）。
// 生成的根来自 api.Contract() 的路由表（视图、输入、拒绝码与详情）、下面两份手工清单和登记的字面量
// 联合；CI 会 `go run ./cmd/tsgen` 后用 git diff 校验不漂移。

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"sort"
	"strings"

	"yomifolio/internal/api"
	"yomifolio/internal/application"
	"yomifolio/internal/application/delegated"
	"yomifolio/internal/application/enrichment"
	"yomifolio/internal/organize"
	"yomifolio/internal/reading"
)

// pushContracts are the contracts that reach the browser without a route: the run push payload
// and the refresh frame's scope.
var pushContracts = []reflect.Type{
	reflect.TypeOf(api.RunPush{}),
	reflect.TypeOf(application.Refresh{}),
}

// unmigratedTargets are the views of routes that still answer through jsonResponse by hand. A family
// that migrates its routes to the adapter drops its views here; tsgen then reads them off the route
// table. The list ends empty.
var unmigratedTargets = []reflect.Type{
	reflect.TypeOf(enrichment.CleanupResult{}),
	reflect.TypeOf(enrichment.Page{}),
	reflect.TypeOf(delegated.Restrictions{}),
	reflect.TypeOf(delegated.Credential{}),
	reflect.TypeOf(delegated.IssuedCredential{}),
	reflect.TypeOf(api.SearchResult{}),
	reflect.TypeOf(api.RelocationSourceRoots{}),
	reflect.TypeOf(api.RelocationDetails{}),
	reflect.TypeOf(api.RelocationOperation{}),
	reflect.TypeOf(api.RelocationRestoration{}),
}

// unions 是登记为字符串字面量联合的具名字符串类型。联合的取值就是该类型在自己包里声明的全部常量，
// 不另列清单；结构体字段用到登记过的类型时，生成的字段类型是这个联合而不是 string。
var unions = []reflect.Type{
	reflect.TypeOf(api.ServerEventName("")),
	reflect.TypeOf(application.RefreshArea("")),
	reflect.TypeOf(api.LibraryRunOutcome("")),
	reflect.TypeOf(api.AccountRole("")),
	reflect.TypeOf(api.ProgressOutcome("")),
	reflect.TypeOf(reading.SyncStatus("")),
	reflect.TypeOf(api.SeriesRelationOutcome("")),
	reflect.TypeOf(organize.FranchiseStatus("")),
}

// nullTypeNames 记录 sql.Null* 到 contracts.ts 导出名的映射；用到哪些就 import 哪些。
var nullTypeNames = map[string]string{
	"database/sql.NullString":  "NullString",
	"database/sql.NullInt64":   "NullInt64",
	"database/sql.NullFloat64": "NullFloat64",
	"database/sql.NullTime":    "NullTime",
}

func main() {
	contract := api.Contract()
	roots, err := routeRoots(contract.Routes)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	roots = append(append(roots, pushContracts...), unmigratedTargets...)
	out, err := generate(roots, unions, contract.Refusals)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	const path = "web/src/api/generated.ts"
	if err := os.WriteFile(path, []byte(out), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "write %s: %v\n", path, err)
		os.Exit(1)
	}
	fmt.Printf("generated %s\n", path)
}

// routeRoots 是路由视图与输入里要生成接口的具名结构体：列表、映射与指针取元素类型，标量没有接口可生成。
func routeRoots(routes []api.RouteContract) ([]reflect.Type, error) {
	var roots []reflect.Type
	for _, route := range routes {
		for _, t := range []reflect.Type{route.View, route.Input} {
			for t != nil && (t.Kind() == reflect.Pointer || t.Kind() == reflect.Slice || t.Kind() == reflect.Array || t.Kind() == reflect.Map) {
				t = t.Elem()
			}
			switch {
			case t == nil || t.Kind() != reflect.Struct:
			case t.Name() == "":
				return nil, fmt.Errorf("%s %s declares an anonymous struct; name the view or input type", route.Method, route.Pattern)
			default:
				roots = append(roots, t)
			}
		}
	}
	return roots, nil
}

// generate 渲染整份 TypeScript 模块：roots 各生成一个接口，它们引用到的具名结构体（逐层）一并生成，
// 不必列进 roots；unions 各生成一个字符串字面量联合；refusals 生成拒绝码联合 RefusalCode 与按 code
// 取详情类型的 RefusalDetails。声明按名字排序输出，与传入顺序无关。
func generate(roots, unions []reflect.Type, refusals []api.RefusalContract) (string, error) {
	g := &generator{
		owners:    map[string]reflect.Type{},
		decls:     map[string]string{},
		unions:    map[reflect.Type]bool{},
		usedNulls: map[string]bool{},
		consts:    newConstReader(),
	}
	// 联合先登记：之后渲染字段时才认得出哪些字符串类型要写成联合名。
	for _, t := range unions {
		g.emitUnion(t)
	}
	for _, t := range roots {
		g.emitInterface(t)
	}
	if len(refusals) > 0 {
		g.emitRefusals(refusals)
	}
	if g.err != nil {
		return "", g.err
	}

	var out strings.Builder
	out.WriteString("/**\n")
	out.WriteString(" * 本文件由 cmd/tsgen 自动生成，请勿手工编辑。\n")
	out.WriteString(" * 它以 Go 后端的响应结构体为单一事实源生成前端契约类型，防止手写类型与后端漂移。\n")
	out.WriteString(" * 重新生成：`go run ./cmd/tsgen`；CI 会校验其与源一致。\n")
	out.WriteString(" */\n\n")
	if len(g.usedNulls) > 0 {
		names := make([]string, 0, len(g.usedNulls))
		for n := range g.usedNulls {
			names = append(names, n)
		}
		sort.Strings(names)
		out.WriteString(fmt.Sprintf("import type { %s } from './contracts';\n\n", strings.Join(names, ", ")))
	}
	names := make([]string, 0, len(g.decls))
	for n := range g.decls {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		out.WriteString(g.decls[n])
	}
	return out.String(), nil
}

// generator 是一次生成的状态：owners 记着每个 TS 名归哪个 Go 类型，decls 是各名字渲染好的声明，
// unions 是已登记为联合的类型，err 只留第一个错误。
type generator struct {
	owners    map[string]reflect.Type
	decls     map[string]string
	unions    map[reflect.Type]bool
	usedNulls map[string]bool
	consts    *constReader
	err       error
}

func (g *generator) fail(format string, args ...any) {
	if g.err == nil {
		g.err = fmt.Errorf(format, args...)
	}
}

// claim 为 t 占下它的 TS 名，返回 t 是否还需要输出。TS 名只取 Go 类型名，所以两个包里的同名类型
// 会争同一个名字：那是错误而不是谁覆盖谁，生成的文件里两种形状只能留一种。
func (g *generator) claim(t reflect.Type) bool {
	owner, taken := g.owners[t.Name()]
	if !taken {
		g.owners[t.Name()] = t
		return true
	}
	if owner != t {
		g.fail("type name %s is used by both %s.%s and %s.%s; rename one of them",
			t.Name(), owner.PkgPath(), owner.Name(), t.PkgPath(), t.Name())
	}
	return false
}

func (g *generator) emitUnion(t reflect.Type) {
	if t.Kind() != reflect.String || t.Name() == "" {
		g.fail("%s is not a named string type and cannot be a literal union", t)
		return
	}
	if !g.claim(t) {
		return
	}
	g.unions[t] = true
	values, err := g.consts.values(t)
	if err != nil {
		g.fail("read constants of %s.%s: %v", t.PkgPath(), t.Name(), err)
		return
	}
	if len(values) == 0 {
		g.fail("%s.%s declares no constants of its own type, so its literal union would be empty", t.PkgPath(), t.Name())
		return
	}
	literals := make([]string, len(values))
	for i, v := range values {
		quoted, _ := json.Marshal(v)
		literals[i] = string(quoted)
	}
	g.decls[t.Name()] = fmt.Sprintf("export type %s = %s;\n\n", t.Name(), strings.Join(literals, " | "))
}

// emitRefusals 生成拒绝码的字面量联合 RefusalCode，以及把带详情的 code 映射到详情类型的
// RefusalDetails；没有 code 带详情时它是空对象类型。
func (g *generator) emitRefusals(refusals []api.RefusalContract) {
	for _, name := range []string{"RefusalCode", "RefusalDetails"} {
		if owner, taken := g.owners[name]; taken {
			g.fail("type name %s is reserved for the refusal contract but %s.%s uses it", name, owner.PkgPath(), owner.Name())
			return
		}
	}
	codes := make([]string, 0, len(refusals))
	var details strings.Builder
	var refs []reflect.Type
	for _, r := range refusals {
		quoted, _ := json.Marshal(r.Code)
		codes = append(codes, string(quoted))
		if r.Detail != nil {
			fmt.Fprintf(&details, "  %s: %s;\n", r.Code, g.tsType(r.Detail, &refs, "  "))
		}
	}
	sort.Strings(codes)
	g.decls["RefusalCode"] = fmt.Sprintf("export type RefusalCode = %s;\n\n", strings.Join(codes, " | "))
	if details.Len() == 0 {
		g.decls["RefusalDetails"] = "export type RefusalDetails = Record<never, never>;\n\n"
	} else {
		g.decls["RefusalDetails"] = "export interface RefusalDetails {\n" + details.String() + "}\n\n"
	}
	for _, r := range refs {
		g.emitInterface(r)
	}
}

func (g *generator) emitInterface(t reflect.Type) {
	if !g.claim(t) {
		return
	}
	var refs []reflect.Type
	var b strings.Builder
	fmt.Fprintf(&b, "export interface %s {\n", t.Name())
	g.emitFields(t, &refs, &b, "  ")
	b.WriteString("}\n\n")
	g.decls[t.Name()] = b.String()
	for _, r := range refs {
		g.emitInterface(r)
	}
}

// emitFields 以 indent 缩进逐字段写出，**内嵌的匿名结构体按 encoding/json 的规则摊平**；字段里引用到的
// 具名结构体追加进 refs，由调用方接着生成。
//
// 摊平是必需的：Go 那边写成内嵌是为了让同一组字段只有一处定义，而它在 JSON 里与外层字段平级。
// 照着字段名生成一层嵌套的话，前端按生成类型写出来的代码在运行期一个值都读不到。
func (g *generator) emitFields(t reflect.Type, refs *[]reflect.Type, b *strings.Builder, indent string) {
	for i := 0; i < t.NumField(); i++ {
		f := t.Field(i)
		if !f.IsExported() {
			continue
		}
		tag := f.Tag.Get("json")
		if tag == "-" {
			continue
		}
		if f.Anonymous && tag == "" && f.Type.Kind() == reflect.Struct {
			g.emitFields(f.Type, refs, b, indent)
			continue
		}
		parts := strings.Split(tag, ",")
		name := parts[0]
		if name == "" {
			name = f.Name
		}
		omitempty := false
		for _, p := range parts[1:] {
			if p == "omitempty" {
				omitempty = true
			}
		}
		// 带 omitempty 的字段可能缺席（指针为 nil 时同样缺席）；不带的总会出现，指针为 nil 时编码成 null。
		tsT := g.tsType(f.Type, refs, indent)
		opt := ""
		switch {
		case omitempty:
			opt = "?"
		case f.Type.Kind() == reflect.Pointer:
			tsT += " | null"
		}
		fmt.Fprintf(b, "%s%s%s: %s;\n", indent, name, opt, tsT)
	}
}

// tsType 是 t 在 TS 里的类型写法；indent 是引用它的那个字段的缩进，匿名结构体就地写成对象类型时
// 按它排版。
func (g *generator) tsType(t reflect.Type, refs *[]reflect.Type, indent string) string {
	switch t.Kind() {
	case reflect.Pointer:
		return g.tsType(t.Elem(), refs, indent)
	case reflect.String:
		if g.unions[t] {
			return t.Name()
		}
		return "string"
	case reflect.Bool:
		return "boolean"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64,
		reflect.Float32, reflect.Float64:
		return "number"
	case reflect.Slice, reflect.Array:
		elem := g.tsType(t.Elem(), refs, indent)
		if strings.ContainsAny(elem, " |") && !strings.HasPrefix(elem, "{") {
			return "(" + elem + ")[]"
		}
		return elem + "[]"
	case reflect.Map:
		return fmt.Sprintf("Record<%s, %s>", g.tsType(t.Key(), refs, indent), g.tsType(t.Elem(), refs, indent))
	case reflect.Struct:
		full := t.PkgPath() + "." + t.Name()
		if full == "time.Time" {
			return "string"
		}
		if nn, ok := nullTypeNames[full]; ok {
			g.usedNulls[nn] = true
			return nn
		}
		if t.Name() == "" {
			// 匿名结构体没有名字可引用，就地写成对象类型，字段规则与具名结构体相同。
			var b strings.Builder
			b.WriteString("{\n")
			g.emitFields(t, refs, &b, indent+"  ")
			b.WriteString(indent + "}")
			return b.String()
		}
		*refs = append(*refs, t)
		return t.Name()
	default:
		g.fail("unhandled kind %s", t.Kind())
		return ""
	}
}
