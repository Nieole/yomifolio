# 04: 手机视口：动态视口单位与恢复缩放

**What to build:** 修好手机上的显示问题：

- 主内容区的底部不再被浏览器工具栏挡住，也不再出现两层滚动；
- 关系图谱底部的控件看得见；
- 登录页的表单在可见区域里居中。

Android 上的资料库页、设置页等页面可以双指缩放；webtoon 在 Android 上也能像 iOS 一样缩放。翻页阅读器自己的手势不变。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] 所有基于 `100vh` 的高度都换成对应的 `dvh`，包括 Tailwind 的屏幕高度类和直接写的 `100vh`。主内容区仍然在内部容器里滚动，顶栏高度不变。
- [x] viewport meta 只删掉 `user-scalable=no`，不新增任何 `touch-action`。
- [x] 无头 Chrome 手机模拟截图验证三点：主布局滚到底时最后一项可见，且没有外层滚动条；关系图谱底部控件可见；页面允许缩放。
- [x] 用 WebKit 按 spec 第 4 层的规则尽力补验；如果需要 sudo 装系统库，就停下来问用户，装不上就在记录里注明「未经 WebKit 验证」。验收记录写在本目录。
- [x] CHANGELOG 记一条：手机上内容不再被工具栏遮挡，Android 上可以缩放页面。
- [x] 前端门禁通过：`npm run lint`、`npm run test`、`npm run build`、`scripts/check.sh`。

## Comments

- 未经 WebKit 验证：这台机器缺 Playwright WebKit 依赖的系统库，用户决定不验。真浏览器验收只在无头 Chrome 上做，见本目录的验收记录。
