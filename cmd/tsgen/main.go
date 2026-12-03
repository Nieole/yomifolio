// 前后端契约类型的生成器：以 Go 侧的响应结构体为单一事实源，反射生成对应的 TypeScript 声明到
// web/src/api/generated.ts。生成的根来自 api.Contract() 的路由表（视图、输入、拒绝码与详情），加上
// 不经路由的推送契约与事件名；CI 会 `go run ./cmd/tsgen` 后用 git diff 校验不漂移。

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
	"yomifolio/internal/database"
)

// databasePkg is the package of the database rows a view must not carry (internal/api/SPEC.md); its
// named string types, such as the shelf's sort fields, are values and stay unions.
var databasePkg = reflect.TypeOf(database.SeriesSortField("")).PkgPath()

// pushContracts are the contracts that reach the browser without a route: the run push payload
// and the refresh frame's scope.
var pushContracts = []reflect.Type{
	reflect.TypeOf(api.RunPush{}),
	reflect.TypeOf(application.Refresh{}),
}

// eventUnions are the literal unions no contract's field uses: the names of the event stream's
// frames.
var eventUnions = []reflect.Type{
	reflect.TypeOf(api.ServerEventName("")),
}

// valueLists are the literal unions the browser also iterates, such as a menu's options: each gets a
// readonly array of its values beside the union, so the browser keeps no copy of them.
var valueLists = []reflect.Type{
	reflect.TypeOf(database.SeriesSortField("")),
}

func main() {
	contract := api.Contract()
	roots, err := routeRoots(contract.Routes)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	out, err := generate(append(roots, pushContracts...), eventUnions, contract.Refusals, valueLists...)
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
// 不必列进 roots；字段用到的具名字符串类型在自己包里声明了常量的，生成为这组常量的字面量联合；
// unions 是没有字段用到、也要生成联合的类型；refusals 生成拒绝码联合 RefusalCode 与按 code 取详情
// 类型的 RefusalDetails；lists 除了联合，还生成取值数组 `<名字>Values`。声明按名字排序输出，与传入顺序无关。
func generate(roots, unions []reflect.Type, refusals []api.RefusalContract, lists ...reflect.Type) (string, error) {
	g := &generator{
		owners: map[string]reflect.Type{},
		decls:  map[string]string{},
		unions: map[reflect.Type]bool{},
		plain:  map[reflect.Type]bool{},
		consts: newConstReader(),
	}
	// 联合先登记：之后渲染字段时才认得出哪些字符串类型要写成联合名。
	for _, t := range unions {
		g.emitUnion(t)
	}
	for _, t := range lists {
		g.emitValueList(t)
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
// unions 是已写成联合的类型，plain 是查过没有常量、照旧写 string 的类型，err 只留第一个错误。
type generator struct {
	owners map[string]reflect.Type
	decls  map[string]string
	unions map[reflect.Type]bool
	plain  map[reflect.Type]bool
	consts *constReader
	err    error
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

// emitUnion 生成登记的 t 的字面量联合；登记的类型必须声明了自己的常量。
func (g *generator) emitUnion(t reflect.Type) {
	if t.Kind() != reflect.String || t.Name() == "" || t.PkgPath() == "" {
		g.fail("%s is not a named string type and cannot be a literal union", t)
		return
	}
	values, err := g.consts.values(t)
	if err != nil {
		g.fail("read constants of %s.%s: %v", t.PkgPath(), t.Name(), err)
		return
	}
	if len(values) == 0 {
		g.fail("%s.%s declares no constants of its own type, so its literal union would be empty", t.PkgPath(), t.Name())
		return
	}
	g.writeUnion(t, values)
}

// emitValueList 生成登记的 t 的字面量联合，以及按声明顺序列出各个取值的只读数组 `<名字>Values`。
func (g *generator) emitValueList(t reflect.Type) {
	g.emitUnion(t)
	if !g.unions[t] {
		return
	}
	values, err := g.consts.values(t)
	if err != nil {
		g.fail("read constants of %s.%s: %v", t.PkgPath(), t.Name(), err)
		return
	}
	name := t.Name() + "Values"
	if owner, taken := g.owners[name]; taken {
		g.fail("type name %s is reserved for the values of %s but %s.%s uses it", name, t.Name(), owner.PkgPath(), owner.Name())
		return
	}
	g.owners[name] = t
	g.decls[name] = fmt.Sprintf("export const %s: readonly %s[] = [%s];\n\n", name, t.Name(), strings.Join(quoted(values), ", "))
}

// literalUnion 报告字段用到的字符串类型 t 是否写成联合：具名、且在自己包里声明了自己类型的常量的
// 是，第一次遇到时生成它的联合；内置 string 与没有常量的具名类型照旧是 string。
func (g *generator) literalUnion(t reflect.Type) bool {
	if g.unions[t] {
		return true
	}
	if t.Name() == "" || t.PkgPath() == "" || g.plain[t] {
		return false
	}
	values, err := g.consts.values(t)
	if err != nil {
		g.fail("read constants of %s.%s: %v", t.PkgPath(), t.Name(), err)
		return false
	}
	if len(values) == 0 {
		g.plain[t] = true
		return false
	}
	g.writeUnion(t, values)
	return true
}

func (g *generator) writeUnion(t reflect.Type, values []string) {
	if !g.claim(t) {
		return
	}
	g.unions[t] = true
	g.decls[t.Name()] = fmt.Sprintf("export type %s = %s;\n\n", t.Name(), strings.Join(quoted(values), " | "))
}

// quoted 是各个取值的 JSON 字符串字面量。
func quoted(values []string) []string {
	literals := make([]string, len(values))
	for i, v := range values {
		literal, _ := json.Marshal(v)
		literals[i] = string(literal)
	}
	return literals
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
	var fields strings.Builder
	g.emitFields(t, &refs, &fields, "  ")
	if fields.Len() == 0 {
		// 没有字段的视图（答复体是空对象）：空接口在 TS 里接受任何非空值，写成只容空对象的类型。
		g.decls[t.Name()] = fmt.Sprintf("export type %s = Record<string, never>;\n\n", t.Name())
	} else {
		g.decls[t.Name()] = fmt.Sprintf("export interface %s {\n%s}\n\n", t.Name(), fields.String())
	}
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
		if g.literalUnion(t) {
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
		if t.PkgPath() == "database/sql" {
			g.fail("%s is a database row type; a view carries a pointer, which answers null", full)
			return ""
		}
		if t.PkgPath() == databasePkg {
			g.fail("%s is a database row; a view declares its own fields beside its family", full)
			return ""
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
