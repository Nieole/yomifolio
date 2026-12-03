// Package fixture 是 cmd/tsgen 测试用的 Go 类型。它们必须放在测试文件之外的独立包里：
// 重名检查要两个不同的包路径，字面量联合的取值要从包的编译产物里读，测试文件里的常量读不到。
package fixture

// Swatch 与测试里的同名类型分属两个包，用来验证重名会被拒绝。
type Swatch struct {
	Name string `json:"name"`
}

// Tone 登记为字面量联合时，取值就是下面这组常量。声明顺序故意不按字母，用来验证联合沿用声明顺序。
type Tone string

const (
	ToneWarm    Tone = "warm"
	ToneCool    Tone = "cool"
	ToneNeutral Tone = "neutral"
)

// Caption is a named string type with no constants of its own: it stays a string.
type Caption string
