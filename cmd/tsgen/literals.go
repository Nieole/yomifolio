// 字面量联合的取值来源：具名字符串类型在自己包里声明的常量就是取值清单，Go 侧不另写一份。
// 常量从包的编译产物（`go list -export`）里读而不是解析源码，所以常量表达式、跨文件的声明
// 都按编译器的理解算。

package main

import (
	"bytes"
	"fmt"
	"go/constant"
	"go/importer"
	"go/token"
	"go/types"
	"io"
	"os"
	"os/exec"
	"reflect"
	"sort"
	"strings"
)

// constReader 按包读常量；同一个包只读一次编译产物。
type constReader struct {
	fset *token.FileSet
	imp  types.Importer
}

func newConstReader() *constReader {
	fset := token.NewFileSet()
	return &constReader{fset: fset, imp: importer.ForCompiler(fset, "gc", exportData)}
}

// exportData 经 `go list -export` 找到包的编译产物，必要时先编译它。
func exportData(path string) (io.ReadCloser, error) {
	cmd := exec.Command("go", "list", "-export", "-f", "{{.Export}}", path)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("go list -export %s: %w: %s", path, err, strings.TrimSpace(stderr.String()))
	}
	return os.Open(strings.TrimSpace(string(out)))
}

// values 返回 t 所在包里类型恰为 t 的全部常量的值，按声明位置排序，重复的值只留一个。
// 别的包里声明的同类型常量不算：取值清单归类型自己的包。
func (r *constReader) values(t reflect.Type) ([]string, error) {
	pkg, err := r.imp.Import(t.PkgPath())
	if err != nil {
		return nil, err
	}
	type decl struct {
		pos   token.Position
		value string
	}
	var decls []decl
	scope := pkg.Scope()
	for _, name := range scope.Names() {
		c, ok := scope.Lookup(name).(*types.Const)
		if !ok {
			continue
		}
		named, ok := types.Unalias(c.Type()).(*types.Named)
		if !ok || named.Obj().Pkg() != pkg || named.Obj().Name() != t.Name() {
			continue
		}
		decls = append(decls, decl{pos: r.fset.Position(c.Pos()), value: constant.StringVal(c.Val())})
	}
	sort.SliceStable(decls, func(i, j int) bool {
		a, b := decls[i].pos, decls[j].pos
		if a.Filename != b.Filename {
			return a.Filename < b.Filename
		}
		if a.Line != b.Line {
			return a.Line < b.Line
		}
		return a.Column < b.Column
	})
	seen := map[string]bool{}
	var values []string
	for _, d := range decls {
		if !seen[d.value] {
			seen[d.value] = true
			values = append(values, d.value)
		}
	}
	return values, nil
}
