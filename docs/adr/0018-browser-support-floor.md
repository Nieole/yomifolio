---
id: mm-adr-0018
type: architecture-design
title: 浏览器兼容下限
status: active
parent: mm-architecture
references: [mm-web]
---

# 浏览器兼容下限

浏览器应用的兼容下限定为 Chrome/Edge 111、Safari/iOS 16.4、Firefox 128。高于下限的浏览器 API 必须先做特性检测，并在不支持时降级；不为此引入 polyfill 依赖。语法层面由 `web/vite.config.ts` 显式写死的 `build.target` 落实，API 层面靠评审把关。这条下限取的是 Vite 8 默认目标与 Tailwind 4 自身要求的交集：Tailwind 4 用到的 CSS 特性在更低的浏览器上会让整站样式失效，再往下压没有意义。之所以不跟着「Baseline 广泛可用」往上走，是因为停在 iPadOS 16 的旧 iPad 至今仍是常见的阅读设备。Vite 的默认目标会随升级悄悄提高，所以必须显式写死。

## Considered Options

- **沿用 Vite 默认的 `build.target`**：不用配置，但每次升级 Vite 都可能悄悄抬高语法下限，没有人会察觉。
- **跟随 Baseline 广泛可用**：可以直接用 Popover API、`AbortSignal.any`，代价是放弃 iOS 18.3 以下的设备。
- **用 `eslint-plugin-compat` 在 API 层面守门**：能查出超出下限的调用，但会新增开发依赖，并且对已经做了特性检测的代码误报。

## Consequences

- Popover API、CSS 锚点定位、`<dialog closedby>`、`AbortSignal.any` 都高于下限。弹窗外的 toast 与浮层进不了浏览器最顶层，只能改为挂进最上层打开的 `<dialog>` 里；需要动画的抽屉和下拉菜单继续自行实现。
- polyfill 只能用 z-index 模拟，压不过原生模态框所在的最顶层。所以哪怕允许 polyfill，也解决不了模态框上的层叠问题。
