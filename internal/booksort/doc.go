// Package booksort 实现系列书序的纯函数排序引擎：解析卷话复合序号、自然数序比较，
// 并按系列排序模式（auto、natural、modified_at、manual）在保持子目录分卷边界的前提下排列书目。
//
// 本包只依赖标准库，不 import 任何内部兄弟包，也不接触磁盘或数据库。
//
// 边界：把语义序号或物化规范位次落库归 scanner 与 database；何时读取并呈现结果归 reading 与 api。
package booksort
