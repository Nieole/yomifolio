// Package fixture 是 cmd/tsgen 测试用的 Go 类型。它们必须放在测试文件之外的独立包里：
// 重名检查要两个不同的包路径。
package fixture

// Swatch 与测试里的同名类型分属两个包，用来验证重名会被拒绝。
type Swatch struct {
	Name string `json:"name"`
}
