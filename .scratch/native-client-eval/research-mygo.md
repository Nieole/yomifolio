# 调研：用 egoist/mygo 原生 UI 做 Yomifolio 原生客户端

基线：`egoist/mygo` main @ `c3880a0c`（2026-11-30），最新发布 v0.10.0（2026-11-17）。文中仓库文件链接都固定在
该提交（`https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/...`）。只引用仓库源码、文档、
release、issue 和 pkg.go.dev；标「推断」的是我的推论，标「未找到」的是查过但没有一手证据。

## 结论摘要

1. **技术上能做桌面客户端**：GPU 自绘（Metal / D3D11 / OpenGL，另有 CPU 回退），文字排版走各平台系统文本栈，CJK 回退交给系统；每个平台都有专门的 IME 组字实现；有虚拟化 List/GridView、无障碍桥接。
2. **旧 iPad 是硬伤**：iOS 默认最低版本 17.0，内嵌的 Swift host 无条件调用 iOS 17 才有的 API，所以 iPadOS 16 设备上原生 UI 和 webview 两种模式都跑不了（推断：要支持只能 fork host）。手机支持到 v0.10.0（2026-11-17）才加入。
3. **WASM 能跑但没有额外价值**：原生 UI 可以编译成 WASM，用 WebGL 2 画在 Safari 里，但没有无障碍，也没声明浏览器下限。对 iPadOS 16 来说，它不比现有 React 前端好。
4. **图片能力有缺口**：只支持 PNG/JPEG/GIF/WebP/BMP，都是纯 Go 在 CPU 上解码，不支持 AVIF；超出 GPU 最大纹理尺寸的图不会自动切块。
5. **成熟度低**：仍是 v0.x，两个月内 79 个 release，多次 breaking change，没有 API 稳定性声明，提交者以作者本人为主，开发速度极快。适合做桌面端试点，不能当作覆盖旧 iPad 的方案。

---

## 1. 原生 UI 的架构

**渲染管线**：view（Go 函数）→ `ui` 做 build / layout / paint → `internal/scene`（设备像素下的扁平操作列表）→
`internal/gpu`（d3d11 | metal | gl），或 `internal/raster`（CPU）。文字由 `internal/text` 调系统引擎排版，
栅格化进字形 atlas。
出处：[docs/architecture.md「Native UI (`ui`)」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md) 一节的管线图。

**GPU 后端**（没有 Vulkan）：

| 平台 | 原生 UI 渲染 | 回退 |
|---|---|---|
| macOS | Metal，画进 CAMetalLayer | — |
| Windows | Direct3D 11，flip-model swap chain | 没有可用 GPU 驱动时用 WARP（Windows 自带的软件渲染器） |
| Linux | 在 GtkGLArea 里用 OpenGL 3.3 或 ES 3.0 | OpenGL 只能跑在 CPU 上时（虚拟机、WSL），改用 CPU 绘制，经 cairo 呈现 |
| iOS | Metal + Core Text，经 purego 调用 | — |
| Android | OpenGL ES 3（自建 EGL context） | — |
| 浏览器 | WebGL 2，与 Linux 共用 shader | 没有 WebGL 2 时在内存中绘制，再经 2D canvas 显示 |

设 `MYGO_GPU=0` 可在所有平台强制走 CPU 渲染。Shader 按到边缘的距离（SDF）计算圆角矩形、边框、渐变和阴影。
出处：[docs/ui/rendering.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/rendering.md)；[docs/architecture.md「Platform differences」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)
里的「native UI rendering」行；同文件「Phones (`internal/mobile`)」一节；
[docs/ui/browsers.md「What works」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/browsers.md)。

**布局**：CSS 式的 flexbox 加 grid，单位是 DIP（设备无关像素）。
出处：[docs/ui/layout.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/layout.md)、[docs/ui/grid.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/grid.md)。

**组件集**：`docs/ui/` 下约 80 篇组件指南，覆盖 button、list、grid-view、table、tree、text-input、
search-field、combobox、dialog、popover、menu、tabs、sidebar、split、image、video、markdown、rich-text-editor、
code-editor、chart、web-view 等。手机组件在 `ui/mobile`：`Sheet`、`ActionSheet`、`Drawer`、`PageView`、
`SwipeRow`，以及**双指缩放内容的 `Zoomable`**。阅读器常用的翻页（`PageView`）和缩放（`Zoomable`）都有现成组件。
出处：[docs/ui/](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui)；[docs/mobile/interface.md「Widgets of phones」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/mobile/interface.md)；
`ui/mobile` 的 `Zoomable`、`PageView`（[pkg.go.dev](https://pkg.go.dev/github.com/egoist/mygo/ui/mobile)）。

**状态与重绘模型**：介于立即模式和保留模式之间。

- 每帧把 view 函数 `func(c *ui.Context)` 整个重跑一遍。控件像 Dear ImGui 那样在构造时返回交互结果，例如 `ui.PrimaryButton(...).Clicked()`。
- 引擎比对、布局并放置本帧构造出的全部元素：布局会复用没变的部分，但工作量随构造出的元素数增长，不随改动量增长。
- 只在有事件时出帧：输入、`Window.Update` / `Invalidate`、`After` 定时器或动画。窗口空闲时不画、不起定时器。
- 改一个值会让同一帧里的 view 再构造一次，所以输入一个字符要跑两遍。
- 实测：在 3000 行的 `Scroll` 上方输入一个字母，一帧约 17 ms；把行换成 `List` 后，改一个 label 只要 0.2 ms。

出处：[docs/ui/performance.md「What a frame costs」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/performance.md)；
[docs/architecture.md「Native UI」开头几段](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；
增量重建仍未实现的 open issue [#1599](https://github.com/egoist/mygo/issues/1599)。

**线程模型**：

- main goroutine 在 `init` 中锁定在主线程上，`App.Run` 必须从主线程调用。
- 所有平台调用和事件回调都在主线程上执行。
- 公开方法可以从任意 goroutine 调用。实现上经 `postMain` / `onMain` 投递到主线程。
- view 在主线程上读取状态。其他 goroutine 要改状态，就调 `Window.Update(fn)`：它在主线程执行 `fn`，然后重绘。
- 只想触发重绘用 `Window.Invalidate`，只想在主线程执行、不重绘用 `mygo.RunOnMain`。

出处：[docs/architecture.md「Threading model」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；
[docs/ui/views.md「Change the state from other goroutines」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/views.md)；
[pkg.go.dev `Window.Update`](https://pkg.go.dev/github.com/egoist/mygo#Window.Update)。

## 2. Yomifolio 关键能力

### 2.1 CJK 排版与字体回退：横排具备，竖排不具备

- `internal/text` 通过 `engine` 接口调用系统文本栈：Windows 是 DirectWrite，macOS/iOS 是 Core Text，Linux 是 Pango（底下是 fontconfig + HarfBuzz），浏览器是 canvas 2D，Android 经 host 的 `Paint` 走 Minikin/Skia。找字体、字体回退、shaping、bidi、断行都交给这些系统引擎。出处：[docs/architecture.md「Text」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；Android 部分见同文件「Phones」一节。
- 已修复的中文问题：
  - Linux 拉丁词之间的 CJK 标点回退到了非 CJK 字体：[#595](https://github.com/egoist/mygo/issues/595)
  - Windows 中文字重不一致：[#1454](https://github.com/egoist/mygo/issues/1454)、[#1479](https://github.com/egoist/mygo/issues/1479)
  - 软换行的中文行溢出：[#1576](https://github.com/egoist/mygo/issues/1576)
  - 不带空格的 CJK 文本，按词移动、删除时被当成一个整词：[#668](https://github.com/egoist/mygo/issues/668)
- 仍未解决：
  - **不支持竖排**：[#1304「text only sets across, so a column of Chinese is built a character at a time」](https://github.com/egoist/mygo/issues/1304)（open）
  - 富文本中超长段落的 O(n²) shaping：[#2128](https://github.com/egoist/mygo/issues/2128)（open）

### 2.2 中文输入法（IME 组字）：每个平台都有专门实现

| 平台 | 实现 | 源码位置 |
|---|---|---|
| macOS | NSTextInputClient：`setMarkedText`、`firstRectForCharacterRange` | `internal/darwin/surface.go`、`internal/darwin/surface_input.go` |
| Linux | GtkIMContext / GtkIMMulticontext：绑定 `gtk_im_context_get_preedit_string`、`gtk_im_context_set_cursor_location`，连接 `preedit-changed` / `preedit-end` 信号。IBus、Fcitx 经 GTK 的 IM 模块接入 | `internal/linux/surface.go` |
| Windows | **只用 IMM32**：处理 `WM_IME_STARTCOMPOSITION` / `WM_IME_COMPOSITION` / `WM_IME_ENDCOMPOSITION`，调 `ImmSetCompositionWindow` / `ImmSetCandidateWindow` 定位候选窗，经 `WM_IME_REQUEST` 支持重新转换。**`internal/windows` 中未找到 TSF 实现** | `internal/windows/surface.go`、`internal/windows/surface_input.go` |
| iOS | `UITextInput`：`setMarkedText`、`unmarkText`、`firstRect(for:)` | `internal/mobile/ios/Sources/MyGoHost/SurfaceWindow.swift` |
| Android | `InputConnection`：`setComposingText`、`commitText`、`finishComposingText` | `internal/mobile/android/mygo/src/main/java/dev/mygo/SurfaceWindow.kt` |
| 浏览器 | 在光标处放一个不可见的 textarea，接收 composition 事件和 `isComposing` | `internal/web/surface.go` |

iOS 和 Android 都经 `internal/mobile/textinput.go` 按 UTF-16 区间编辑文本。

- **组字期间的按键归输入法**：用回车选候选词不会触发 Submitted、快捷键或关闭对话框。各平台由系统层过滤这些按键，测试器 `Tester` 模拟同样的行为。`Composing()` 可查询当前是否在组字。出处：[docs/ui/text-input.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/text-input.md)；[docs/architecture.md「The surface」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)。
- **测试只有 headless 的**：`ui/ime_undo_test.go` 的 `TestWidgetCompositionUndoesOnce` 组字输入「你好」。**未找到**真实拼音输入法（微软拼音、搜狗、Rime、fcitx5-pinyin）的 issue 或端到端测试。按「pinyin」搜 issue，只命中两条不相关的：[搜索](https://github.com/egoist/mygo/issues?q=pinyin)。
- **IME 类 issue 共 9 条，全部已关闭**，以日文、韩文为主：
  - [#1030](https://github.com/egoist/mygo/issues/1030) Windows：按 Esc 提交了未转换的日文
  - [#1402](https://github.com/egoist/mygo/issues/1402) macOS：韩文组字时的 Enter 被吞
  - [#2098](https://github.com/egoist/mygo/issues/2098) macOS：韩文 Backspace 删掉整个音节
  - [#986](https://github.com/egoist/mygo/issues/986) Linux/fcitx：撤销组字要按两次 Ctrl+Z
  - [#987](https://github.com/egoist/mygo/issues/987) 编辑器里组字没有下划线
  - [#2078](https://github.com/egoist/mygo/issues/2078) Android：Gboard 输入乱序
  - [#1896](https://github.com/egoist/mygo/issues/1896) Windows：IME 导致进程无法退出
- 推断：Windows 上微软拼音等 TSF 输入法一般经 IMM32 兼容层工作，但候选窗定位和重新转换等细节需要在真机上用中文输入法验证。

### 2.3 大图解码与显示：格式不全，没有超大图切块

- **格式**：`ui.DecodeBitmap` 支持 PNG、JPEG（按 EXIF 方向转正）、GIF（只取第一帧）、WebP、BMP。用的是 Go 标准库的 `image/*` 加 `golang.org/x/image/webp` 和 `golang.org/x/image/bmp`，纯 Go，在 CPU 上解码。**不支持 AVIF**：仓库代码里找不到 avif/heif 解码。出处：[ui/bitmap.go](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/ui/bitmap.go)（`DecodeBitmap` 及其 import）；[docs/ui/image.md「Bitmaps」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/image.md)。
- **内存**：
  - 解码结果是预乘 RGBA，每像素 4 字节。
  - bitmap 在 CPU 和 GPU 上各存一份。显示过之后，`ReleasePixels` 可以丢掉 CPU 那份；需要时，从原始数据重新解码。
  - 缩小显示时，用逐级减半的副本采样，避免闪烁。
  - `DecodeBitmapScaled(data, maxSide)` 限制最终保留的尺寸，但实现是**先完整解码、再缩小**（`decodeImage` 后接 `shrinkImage`），所以峰值内存仍按原图计算。
  - 出处：[ui/bitmap.go](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/ui/bitmap.go)（`DecodeBitmapScaled`、`shrinkImage`）；[docs/ui/image.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/image.md)。
- **网络图片 `ui/netimage`**：
  - 下载在后台进行，解码在下载用的 goroutine 上完成，不占主线程。屏幕内的图优先下载。
  - 内存缓存上限 128 MB 像素，磁盘缓存 256 MB，单张图不超过 64 MB / 64M 像素。这些上限是包内常量，不能配置。
  - 默认 `MaxSide` 为 2048：不调大的话，高分辨率漫画页会被缩小。
  - `SetClient(*http.Client)` 可以带上鉴权。
  - 出处：[ui/netimage/netimage.go](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/ui/netimage/netimage.go)（`Options`、`SetClient`、`memoryLimit` 等常量）。
- **超大图**：GL 渲染器在图片宽或高超过 `GL_MAX_TEXTURE_SIZE` 时直接返回 0，即不画（`internal/gpu/gl/gl.go` 的 `imageTexture`）。Metal 和 D3D11 渲染器中**未找到**自动切块。推断：长条漫画这类极高的图需要应用自己切成多块。
- 路线图 [#105](https://github.com/egoist/mygo/issues/105) 第 16 项「advanced image viewing as optional components」仍未勾选。

### 2.4 长列表与滚动：具备虚拟化

- `ui.List` 只构造可见行和前后少量缓冲行，支持不等高行（滚到时实测，其余按估算）。它按行而不是按偏移记住位置，文档声称百万行也一样快。出处：[docs/ui/list.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/list.md)。
- `ui.GridView` 是固定行高的虚拟化网格，适合封面墙。出处：[docs/ui/grid-view.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/grid-view.md)。
- 手机上有惯性滑动、越界回弹和 `PullToRefresh`。出处：[docs/mobile/interface.md「Fingers」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/mobile/interface.md)。
- 限制：
  - 没有瀑布流：[#2028](https://github.com/egoist/mygo/issues/2028)（open）
  - 虚拟列表中的长富文本有问题：[#1471](https://github.com/egoist/mygo/issues/1471)（open）

### 2.5 HiDPI：具备

- 所有尺寸用 DIP，按屏幕缩放比例绘制。
- Windows 进程是 per-monitor DPI aware（v2）。
- Linux 取 `gtk_widget_get_scale_factor`。推断：GTK 3 的缩放因子是整数，分数缩放要靠合成器。
- 浏览器按 `devicePixelRatio` 绘制。
- 另有 `Context.SetZoom`，可在 0.25 到 5 倍之间清晰地缩放整个窗口的内容。
- 出处：[docs/architecture.md「Windows」的 DPI 条目](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；[ui/zoom.go](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/ui/zoom.go)（`SetZoom`）。

### 2.6 键盘快捷键：具备

- `c.Shortcut(ui.Cmd, ui.KeyS)` 对整个窗口生效；`Element.Shortcut` 只在焦点位于该元素内时生效。
- `ui.Cmd` 在非 macOS 平台对应 Ctrl。
- 能区分按住不放产生的重复按键（`ShortcutRepeated`）。
- 应用级的全局快捷键只在桌面平台有。
- 外接键盘问题已修复：iOS 上 ⌘ 快捷键无效（[#2075](https://github.com/egoist/mygo/issues/2075)），字母键进不了输入框（[#2073](https://github.com/egoist/mygo/issues/2073)）。
- 出处：[docs/ui/input.md「Shortcuts」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/input.md)。

### 2.7 无障碍：桌面和手机具备，浏览器不具备

- 各平台的读屏桥接：
  - macOS：`NSAccessibilityElement` 子类
  - Windows：UI Automation fragment
  - Linux：经 purego 注册的 ATK 对象，再由 GTK 桥接到 AT-SPI
  - iOS / Android：VoiceOver / TalkBack
- **浏览器（WASM）版本中，辅助技术看不到内容**。
- 出处：[docs/ui/accessibility.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/accessibility.md)；[docs/architecture.md「Assistive technology」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；[docs/ui/browsers.md「What does not」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/browsers.md)。

## 3. 平台覆盖

| 平台 | 原生 UI 模式 | Webview 模式 | 最低版本或依赖 |
|---|---|---|---|
| macOS | 支持（Metal） | WKWebView | 默认 `minimumSystemVersion` 12.0（`cmd/mygo/config.go` 的 `MacOS`） |
| Windows | 支持（D3D11，WARP 回退），amd64/arm64 | WebView2（Windows 10 需另装 runtime） | 未找到明确的最低版本；32 位不支持 |
| Linux | 支持（GL 3.3 / ES 3.0 或 CPU），X11 + Wayland，amd64/arm64 | WebKitGTK 4.1（回退到 4.0） | 运行时需要 GTK 3；在 GTK 3.18 上启动 panic：[#2575](https://github.com/egoist/mygo/issues/2575)（open） |
| iOS/iPadOS | 支持（Metal + Core Text），**v0.10.0 起** | WKWebView | **默认 17.0**，见下文 |
| Android | 支持（GLES 3），v0.10.0 起 | Android WebView | 默认 minSdk 26（Android 8.0） |
| 浏览器 WASM | 支持（WebGL 2，或 2D canvas 回退） | 不适用：浏览器里不显示网页窗口 | 未找到浏览器版本下限 |
| HarmonyOS | 不支持；只有社区提案 [#2576](https://github.com/egoist/mygo/issues/2576)、[#2335](https://github.com/egoist/mygo/issues/2335) | — | — |

出处：

- [docs/getting-started.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/getting-started.md)
- [docs/mobile/README.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/mobile/README.md)
- [cmd/mygo/config.go](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/cmd/mygo/config.go)：`IOS.MinimumSystemVersion` 的注释和默认值写的都是 "17.0"，`Android.MinSdk` 默认 26
- [docs/architecture.md「Goals and constraints」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)：32 位 Windows/Linux 走 `internal/unsupported`
- [v0.10.0 release](https://github.com/egoist/mygo/releases/tag/v0.10.0)：「Apps on iPhone, iPad and Android」首次加入

**iPadOS 16 的判断**：

- `mygo build -platform ios` 用 swiftc 编译内嵌的 Swift host，`-target` 为 `arm64-apple-ios<minimumVersion>`（`cmd/mygo/ios.go` 的 `iosToolchain`）。
- host 无条件调用了两个 iOS 17 才有的 API：`registerForTraitChanges`（`App.swift` 的 `RootViewController`）和 `UITextLoupeSession`（`SurfaceWindow.swift` 的 `showMagnifier`）。整个 `internal/mobile/ios` 中没有 `#available` 保护。
- 推断：把 `ios.minimumSystemVersion` 设成 16.x 时，Swift 编译会失败；即使编译通过，在 iPadOS 16 上也会因缺符号而崩溃。两种模式共用这个 host，所以 **webview 模式同样不能覆盖 iPadOS 16**。
- CI 中只有 Go 部分用 `-miphoneos-version-min=16.0` 跑过 `go vet`；app 构建用的是默认的 17.0（[.github/workflows/ci.yml](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/.github/workflows/ci.yml) 的「Vet iOS and Android」步骤和 `mobile` job）。
- 证据：[internal/mobile/ios/Sources/MyGoHost/App.swift](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/internal/mobile/ios/Sources/MyGoHost/App.swift)、[SurfaceWindow.swift](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/internal/mobile/ios/Sources/MyGoHost/SurfaceWindow.swift)。

**WASM 路线**：

- `mygo build -platform web` 产出静态站点，计数器示例 8.2 MB（gzip 后 2.2 MB）。
- 代码里有针对 iOS Safari 的处理：阻止 `mousedown` 以免软键盘被收起，把 Safari 的 gesture 事件当作双指缩放（`internal/web/surface.go`）。
- 文档写明的缺失：网页窗口、文件对话框、辅助技术支持、通知等。
- 推断：iPadOS 16.4 的 Safari 有 WebGL 2；但 Go 的 WASM 在浏览器里是单线程的，图片在 WASM 中用纯 Go 解码，性能需要实测。仓库没有声明或测试 Safari 的版本下限（未找到）。
- 出处：[docs/ui/browsers.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/browsers.md)；[docs/architecture.md「Browsers」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)。

## 4. 分发

- **打包**：`mygo build` 按平台产出以下内容。
  - macOS：.app 和 dmg，支持签名与公证；在非 Mac 机器上需自己提供签名命令
  - Windows：exe 和 NSIS 安装包，签名用 signtool、osslsigncode 或自定义命令
  - Linux：可执行文件、desktop entry、tar 包加 `install.sh`，以及 deb、rpm、PKGBUILD
  - iOS：签名的 .ipa；Android：apk 和 aab
  - `mygo publish` 可直接上传到 App Store Connect 和 Google Play
  - 出处：[docs/distribution.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/distribution.md)、[docs/mobile/building.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/mobile/building.md)。
- **自动更新**：`mygo.Updater` 下载签名过的更新包，用内置公钥验签后替换自身。发布源可以是 GitHub、任意 HTTPS 服务器或 S3。支持增量更新，自带类似 Sparkle 的更新窗口。包管理器安装的副本和手机端不自动更新：手机走商店。出处：[docs/updates.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/updates.md)。
- **二进制体积**：
  - hello world 约 7 MB
  - `counter-native` 约 8.9 MB（[docs/architecture.md「Binary size」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)）
  - 对比基准中 mygo 0.7.4 的体积为 9.7 MB（[benchmarks/results.json](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/benchmarks/results.json)）
  - 引入 `net/http` 约增加 2.3 MB
- **内存**：
  - 小的原生 UI 窗口，在 macOS 上空闲约 44 MB
  - 计数器示例在 Linux（4K 屏一半大小、2 倍缩放）上为 65–67 MB；加载 Mesa 后 122–155 MB
  - 出处：[docs/architecture.md「Goals and constraints」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)。
- **「纯 Go 无 cgo」是否成立**：
  - **桌面端成立**：以 `CGO_ENABLED=0` 构建。macOS 和 Linux 经 purego 在运行时 `dlopen` 系统库，Windows 走 `syscall`，所以能从任意机器交叉编译。
  - **但运行时依赖系统库**：
    - macOS：AppKit、Metal、Core Text
    - Linux：GLib、GObject、GIO、GDK、GTK 3、cairo、GdkPixbuf，GPU 渲染还要 Mesa/libGL；WebKitGTK 只在显示网页时才加载
    - Windows：D3D11、DirectWrite；显示网页时要 WebView2 runtime
  - **手机端不成立**：iOS 和 Android 必须开 cgo 链接，需要 Xcode（只能在 Mac 上）或 NDK。
  - 出处：[docs/architecture.md「Goals and constraints」「Linux (`internal/linux`)」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)；[docs/mobile/README.md「What you need」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/mobile/README.md)。

## 5. 成熟度

- **版本与节奏**：
  - 从 v0.1.1（2026-09-27）到 v0.10.0（2026-11-17），共 79 个 release、83 个 `v*` tag，Go module proxy 上的最新版本是 v0.10.0（[releases](https://github.com/egoist/mygo/releases)）。
  - v0.5.0、v0.7.0、v0.8.0、v0.9.0 的发布说明都有「Breaking changes」一节；v0.10.0 声明没有 Go API 的破坏性变更（[v0.8.0](https://github.com/egoist/mygo/releases/tag/v0.8.0)、[v0.9.0](https://github.com/egoist/mygo/releases/tag/v0.9.0)）。
  - UI 元素 API 经历过一次需要 codemod（`mygo migrate-ui`）的大迁移（[docs/ui/migration.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/migration.md)）。
- **稳定性声明**：
  - README、docs 索引和 AGENTS.md 中**未找到** API 稳定性或 semver 承诺。
  - 唯一明确标 experimental 的是 native modules（[docs/README.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/README.md)、v0.9.0 发布说明）。
  - pkg.go.dev 的「Stable version」一项未达标（v0 版本）：[pkg.go.dev/github.com/egoist/mygo/ui](https://pkg.go.dev/github.com/egoist/mygo/ui)。该页显示被 34 个模块导入。
- **贡献者**：
  - contributors API 共列出 149 个，其中 egoist 1028 次提交，约占 1915 次的 54%；其次 pseudoyu 152 次、claude 92 次。
  - 浅克隆的最近 50 个提交跨度约 3 天（2026-11-27 至 11-30），提交信息中有 61 条 `Co-authored-by` 尾注，多数署名为 Claude。即开发速度极快，并大量使用 AI 协作。
- **Issue 分布**：共 665 个 issue（89 open、576 closed），另有 163 个 open PR。标签几乎不用（`bug` 只有 3 个），下面按标题关键词粗分（按词匹配，仍可能有少量误判）：
  - **崩溃、panic、挂起**：18 个，1 个 open。例如：
    - [#2575](https://github.com/egoist/mygo/issues/2575) GTK 3.18 启动 panic（open）
    - [#2002](https://github.com/egoist/mygo/issues/2002) iOS 平移卡顿、偶发冻结（closed）
    - [#1566](https://github.com/egoist/mygo/issues/1566) 老 Intel 核显上 Metal 致 GPU hang（closed）
    - [#982](https://github.com/egoist/mygo/issues/982) macOS 释放了仍在使用的 CTFont，use-after-free（closed）
    - [#246](https://github.com/egoist/mygo/issues/246) Linux 无 GPU 机器上 SIGABRT（closed）
  - **渲染**：42 个，5 个 open。例如：
    - [#2463](https://github.com/egoist/mygo/issues/2463) Linux/X11 软件渲染画面不更新
    - [#2237](https://github.com/egoist/mygo/issues/2237) CPU 过渡动画性能回退约 5 倍
    - [#2515](https://github.com/egoist/mygo/issues/2515) backdrop 读取开销大
  - **文本、字体**：61 个，5 个 open（见 2.1）。
  - **IME**：9 个，0 个 open（见 2.2）。
  - **手机**：33 个，11 个 open。集中出现在 v0.10.0 之后，例如：
    - [#2219](https://github.com/egoist/mygo/issues/2219) Android 旋转屏幕后黑屏
    - [#2336](https://github.com/egoist/mygo/issues/2336) Android 10 上 TalkBack 读 Select 时崩溃
  - 完整列表来自 `gh api repos/egoist/mygo/issues?state=all`。
- **实际使用**：
  - 官方 showcase（[egoist/mygo-showcase 的 showcase.yaml](https://github.com/egoist/mygo-showcase/blob/main/showcase.yaml)）列了 51 个应用，46 个用原生 UI、5 个用 webview，其中 8 个是作者本人的。
  - 类型以音乐播放器、终端、Git 客户端、邮件客户端、系统工具为主，例如 Quaver Astra 由 Electron 迁移而来，另有 Godwit、MyTwig。
  - **未找到手机应用，也未找到漫画或图片阅读器类应用。**

## 6. 性能

- **微基准**（[docs/ui/performance.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/ui/performance.md)）：在 Apple M5 / macOS、`GOMAXPROCS=1` 下，用 `ui.Tester` 做 CPU 渲染的稳态帧。
  - 1000 个静态 label：397 µs/帧
  - 百万行 List 的可见行：14.5 µs/帧
  - 50 KB Markdown：1.3 ms/帧
  - 1000 个 label 的视图保留约 2.5 MB Go 堆
  - 文档自己声明：这些数字不与其他框架比较，也不含 GPU 和原生窗口的开销。
- **框架对比**（[benchmarks/README.md](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/benchmarks/README.md)、[benchmarks/results.json](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/benchmarks/results.json)）：
  - 对手是 GPUI、GPUI Fast、egui，只在一台 M5 Mac 上手动跑（2026-11-05，mygo 0.7.4），从进程外测 CPU 和内存，**不含 GPU 时间**。
  - 10 万行列表场景，CPU/帧：mygo 2.71 ms，GPUI Fast 1.46 ms，egui 2.13 ms，GPUI 2.54 ms。
  - mygo 的峰值内存 111 MB，启动 173 ms。
  - 作者注明，同一构建两次完整运行之间的 CPU/帧可相差三分之一。
  - CI 中的 `comparison.yml` 只检查能否构建和运行。
- **持续基准**：`bench.yml` 在每次推送 main 时，在 GitHub 的三平台 runner 上跑各包的 Go 基准，结果发布在网站的 /measures 页面。仓库中约有 184 个 `Benchmark*` 函数。出处：[docs/architecture.md「Benchmarks」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)。
- **输入延迟**（`internal/inputlatency`，只测了 macOS）：M5 接 120 Hz 外接屏时，打字平均 26.6 ms，触控板滚动平均 27.2 ms。出处：[docs/architecture.md「Input latency」](https://github.com/egoist/mygo/blob/c3880a0c5fab42b01c9c6bb75a993c115830d897/docs/architecture.md)。
- **未找到**：
  - 图片解码或上传的基准：只有 `internal/raster` 的 `BenchmarkImagePixels`
  - Windows、Linux、iOS、Android、WASM 的帧耗时数字

---

## 未查清的问题

- 真实中文拼音输入法（微软拼音、搜狗、Rime、fcitx5）在三个桌面平台和 iPadOS 上的表现：只有源码和 headless 测试作证据，没有真机证据。
- Metal 和 D3D11 遇到超出最大纹理尺寸的图片时的实际表现（只核实了 GL 渲染器）。
- WASM 构建在 iPadOS 16.4 Safari 上能否运行，以及大图解码性能：仓库没有声明，需要实测。
- 把 iOS host 改到 16.0 需要替换多少处 iOS 17 API：这里只确认了两处，没有逐行审计。
