# Changelog

本文件记录项目各版本的功能新增、改动与修复。

---

### Mihon 扩展 1.4.2 — 2027-01-02

- 修复 Manga Manager 在 Komikku 1.14.3 中安装后仍显示可下载的问题。更新扩展后，五个源及各自的连接设置均可正常加载，无需升级 Yomifolio 服务端。

---

### 🏷️ v1.17.1 — 2027-01-01（恢复按书浏览的封面，统一页面宽度）

- 「全部漫画 → 按书」现在用封面网格展示每一本书。点击封面或书名都能直接阅读。
- 首页、资料库、合集、阅读历史和管理等页面统一了内容宽度与左右留白，切换页面时内容边缘保持对齐。

**从 v1.16 或更早版本升级**

本版包含 [v1.17.0 的阅读导航更新](https://github.com/Nieole/yomifolio/releases/tag/v1.17.0)，包括按文件夹浏览、跨库搜索、个人收藏和私人阅读清单。原全站收藏移至「合集 → 精选」。升级前请先应用要保留的 AI 分组候选，再停服备份数据库、配置和原始藏书。已应用的分组会转为普通合集，未应用的候选仅保留历史记录。

**English highlights**

The book grid now shows covers. Select a cover or title to start reading. Main pages now share the same content width and side margins. If upgrading from v1.16 or earlier, apply any AI grouping suggestions you want to keep before upgrading.

---

### 🏷️ v1.17.0 — 2027-01-01（从首页直达漫画、按文件夹浏览与个人收藏）

在首页「我的资料库」点库名，切到「按文件夹」，就能沿着磁盘目录找到漫画。点书名直接开读，连读几本后按一次返回，仍能回到出发时的目录。想找上个月读完的书，也可以从「阅读统计」直接打开当月明细。

**升级前请留意**

- **原来的全站收藏移到「合集 → 精选」。** 管理员用星标维护，原有智能书架按收藏筛选或排序的规则继续对应精选。旧收藏不会复制到每个人的「我的收藏」。点系列上的爱心即可加入自己的收藏。
- **AI 智能分组已移除。** 想保留的候选请在升级前应用。已应用的分组会转为普通合集，保留名称、描述、成员顺序、人工修改和原链接。未应用的候选只留历史记录，不会自动创建合集。旧运行仍可查看，不能恢复或重试。系列识别、元数据提案、推荐、作品群和智能书架继续可用。
- 升级前请停服备份数据库、配置和原始藏书。离线下载和缩略图缓存不能代替原件。

**找漫画与返回原处**

- 桌面和平板侧栏直接列出「首页」「全部漫画」和各资料库。手机底栏从「漫画」进库或看合集，从「收藏」看个人收藏和清单，从「我的」看历史、离线书架和统计。阅读时底栏自动隐藏。
- 资料库可在「按系列」与「按文件夹」之间切换，按账号和设备记住选择。文件夹只展示已收录的书及其目录。系列页的「在文件夹中定位」能找到对应目录或根目录散书，文件夹中的书也能跳回所属系列。
- 「全部漫画」支持跨库按系列或按书浏览。点作者或标签可跨库查找，也能收窄到单库。按 `Ctrl + K`（Mac 上用 `⌘ + K`）打开全局搜索。快速搜索会标明来源库，完整结果可按系列、书或作者查看。
- 从搜索、筛选列表或排行进入详情再返回，保留原条件和浏览位置。主动点库名则从全系列或根目录开始，清掉临时搜索和筛选。按 `/` 优先搜索当前页，分页列表支持 `Home` 和 `End`，`Esc` 先关闭最上层浮窗。

**继续阅读与个人书单**

- 「继续阅读」的封面和标题打开系列，阅读按钮恢复上次进度或按系列书序进入下一本。修复跳读末本后漏掉此前在读书的问题。长系列可跨卷搜索、定位上次阅读或第一本未读的书，也能分享分卷链接。
- 首页分开展示「最近添加」的新系列与「最近更新」的已有系列补书。只换封面、改简介或重扫而未新增书，不会算作补书。
- 阅读统计可按年月核对读完的书和涉及的系列，返回后保留所选月份。阅读历史可按系列展开，区分实际阅读与手动标记。移除历史条目会保留进度、已读标记、书签和统计。
- 可在系列页新建私人阅读清单、安排顺序和编辑备注。公共清单仍由管理员维护。个人收藏、清单、资料库置顶与排序、首页模块布局随账号保存。语言、主题、网格密度和阅读显示偏好在当前浏览器按账号分别保存。
- 服务器不可达时，符合离线访问条件的读者可从「离线书架」打开本机已下载的书，查看待同步进度，重新连接后继续同步。

**建库与维护**

- 首次创建管理员后自动进入建库表单。保存前可抽样预览系列和分卷归属、检查同名冲突。首扫期间即可阅读已入库的漫画，扫描未启动时可单独重试。
- 系列归属规则不变。根目录下第一级文件夹对应系列，第二级对应分卷。对于 `日漫/作者名/作品名/` 这样的目录，按作品维护资料时可选 `日漫/作者名/` 为库根。浏览更深目录不会拆分系列或改写元数据。
- 「管理与维护」集中提供资料库管理、馆藏检查、审核中心、维护工具和任务与日志。「同步资料库」更名为「外部库对比与传输」。审核中心分列系列识别与元数据待办，任务通知能直达本次运行的进度、结果与日志。
- 可跨页选择全部匹配系列。批量编辑元数据、调整精选或标记读态前可核对范围，确认后新增的匹配项不会被纳入。完成后可查看成功、失败、未处理明细并只重试失败项。系列读态另标明部分完成，保留较新的阅读进度。
- 移除资料库前会列出影响范围。磁盘原件会保留，部分元数据与阅读记录无法靠重扫恢复。清理索引、清理缓存、移入回收站与写入漫画文件分别说明后果。全站维护操作会标明涉及全部资料库。

**界面与错误恢复**

- 修复窄屏账户名称被遮挡、任务按钮与状态重叠、提示框挡住手机底栏等问题。触屏上可直接看到有权限使用的合集删除按钮，删除前仍需确认。
- 阅读清单和成员加载失败时可原地重试。合集与智能书架追加或刷新失败时保留已有内容。空列表不再要求选择不存在的条目，任务成功后不再提示排错。

**接口变更**

- 移除 `POST /api/libraries/{libraryId}/ai-grouping`、`/api/ai-grouping/reviews` 及其子接口。审核汇总移除 `counts.ai_grouping`，新增 `counts.identification`，总数包含系列识别和元数据待办。审核汇总及元数据审核列表限管理员访问。
- `POST /api/series/{seriesId}/comicinfo` 需要提交确认过的书目清单。书目变化时返回 `409 comicinfo_targets_changed`，请重新核对后提交。

**English highlights**

- Browse scanned books by folder, search across libraries, and return to the same list or folder after reading. Personal favorites, private reading lists and a customizable home page are available per account.
- **Before upgrading**, apply any AI grouping suggestions you want to keep. Applied groups become regular collections. Pending suggestions will no longer be available. Existing shared favorites are now under **Collections → Staff picks**.
- Administrators can preview library organization, review batch targets and retry failed items. Integrations using AI grouping, review counts or series-wide ComicInfo writes should check the API changes above.

---

### 🏷️ v1.16.0 — 2026-12-30（系列书序升级、系列页浏览排序与自定义调序）

这一版让系列里的书排得对、也排得由你：默认「智能书序」认得更多命名（`第4局`、`第3巻 第21話` 等），系列页新增每个读者自己用的「浏览排序」，管理员可为系列切换书序策略或手工调序。升级后首次启动会自动回填历史资料库的书序与受影响系列的封面，无需重新扫描。

**新增**

- 系列详情页工具栏新增浏览器本地「浏览排序」：所有登录读者均可按「系列书序」「名称」「修改时间」切换并一键翻转正序 / 倒序；在多卷总览视图下切换倒序时同步反转分卷与各分卷内书序，在单卷视图下仅重排当前卷。偏好按系列保存在浏览器本地，不影响阅读器上一本 / 下一本与继续阅读顺序。
- 管理员可在系列详情页工具栏的「书序设置」中切换该系列的持久「系列书序」策略（智能书序、文件名自然序、文件修改时间、自定义书序）；非默认智能书序时展示模式徽章。
- 管理员新增「自定义调序」弹窗：支持按分卷（及单行本册子）切换编辑，提供原生拖拽、上移 / 下移 / 置顶 / 置底按钮、输入目标位次直达、一键按自动规则重置以及显式取消 / 保存。增量重扫、强制重扫与资料库路径迁移均保留已保存的手工顺序；自定义书序下后续新扫描入库的书自动按智能书序追加到所在分卷末尾。

**改进**

- CI/发布工具链升级到 Go 1.27.5，修复标准库 net/http、mime/multipart、encoding/json 等已知漏洞。
- 升级默认「智能书序」解析：支持泛化中文「第 N + 单字量词」（如局、幕、夜、战、篇，避免「第一人称」等词组误判）与卷 / 话复合编号（如 `第3巻 第21話`、`Vol.2 Ch.1`），并列与无编号兜底全面改用自然数序；无编号书籍不再写入 `0`。
- 全链路统一以物化的系列规范书序驱动系列详情、阅读器翻页、继续阅读、阅读清单下一本、OPDS、Mihon 与默认封面挑选，同时保持 Mihon 话号与 `ComicInfo.xml` `<Number>` 的语义纯净；升级启动时自动通过数据库迁移回填历史资料库的书序与受影响系列的默认封面。

---

### 🏷️ v1.15.0 — 2026-12-03（失败说明原因、切走不串结果、别的标签页随改动刷新）

这一版把网页各页的取数与写入收拢到同一套规则上：操作失败时说明原因；操作还没答复就切走，迟到的结果不再落到新页面上；别的标签页随改动刷新。审核中心批量执行遇到失败不再拦下后面的标记；设置页有没保存的修改时，离开前会请你确认。阅读器去掉了 Comimi 主题，内容安全策略随之收紧。

**改动**

- 阅读器去掉了 Comimi 主题，只留一套外观，阅读设置里不再有主题切换。之前选了 Comimi 的，打开阅读器直接是这一套，顶栏、进度条、书签与设置都在。
- 审核中心的元数据提案与 AI 分组批量执行标记时，某一处失败不再拦下后面的：做成的标记清掉，没做成的标记留着，再点一次「应用已标记」就是重试；汇总提示带上第一个失败的原因。此前元数据提案遇到失败的那一批就停下、后面的标记都没有提交，AI 分组执行完连没做成的标记也一并清掉，汇总也不说失败的原因。AI 分组执行期间，列表不再随每应用一条就回到第一页、闪回加载中，执行完回到第一页一次。
- 系列页的手动搜索：搜索之后不再弹「找到了 N 条新结果」或「未找到匹配的条目」，没有候选时只在弹窗里显示空状态；挑中其它来源的条目交去审核失败时，弹窗和选中的条目留着，可以直接重试，此前弹窗会先关掉；翻页失败时页码停在原来那页，不再跳到没取到的那页。
- 资料库书架卡片上的手动搜索与系列页用同一套规则：选 LLM 时直接生成提案、加入审核队列，不再先弹出候选弹窗；弹窗打开时默认选中第一条候选；关键词为空时点重新搜索不发请求；失败时服务端说明了原因就只显示原因，不再写成「刮削失败: 原因」，断网或超时就显示这项操作失败。打开弹窗时也少读一次系列详情。

**修复**

- 阅读器读到一本的末尾、切到下一本时，直接用上已经预取好的页，不再重新加载一遍；此前切书会把预取的下一本整份丢掉。离开阅读器时这些页图占的内存一并释放。
- 阅读器里正在缓存到本机的书，下载途中切到下一本再切回来，设置里的离线面板照样显示「正在缓存」与已下到的页数，下完显示已缓存；此前切回来后面板当它已经缓存好了，页数停在切回来那一刻，下完也不更新，「缓存本书」按钮还能再点一次。
- 在用户管理里改了自己账户的角色或重置了自己的密码之后，若随后重新读取登录状态失败，会提示「账户已保存，但会话资料刷新失败」，登录照旧保持；此前这条提示从不出现，读取失败还会把你当成已经退出、退回登录页。
- 在一个标签页里保存系列元数据、批量编辑系列、收藏或取消收藏系列、应用元数据提案（单条或批量）后，别的标签页和其他用户开着的书架、合集与统计页随之刷新，保存元数据和单条应用提案还会刷新那个系列的系列页；应用提案也会刷新审核页和仪表盘的待审核横幅，拒绝提案（单条或批量）则只刷新这两处。此前只有做改动的那个标签页会更新，别处要等下一次无关的刷新。
- 资料库书架卡片上发起刮削失败之后，那张卡片的刮削按钮不再一直停用、闪着动画，可以直接再点一次。
- 系列页保存元数据之后，如果随后的刷新恰好被服务端推送打断、最后那次刷新又失败了，照样提示「已保存但刷新失败」；此前这条提示会被吞掉。
- 系列页添加、修改、删除系列关系或重试失败任务之后，侧栏显示的是服务端重新读出的关系与失败任务，页面下方的关联作品也随之更新；此前改类型和删除只在本页按操作意图改写列表，关联作品要重新进入页面才更新。操作已经成功、只是随后的刷新失败时，提示「系列关系已添加 / 加载系列信息失败」这样的两段话，不再误报成添加或重试失败。
- 系列页的保存、重新扫描、打开文件夹、搜索候选、刮削、应用元数据与元数据提案的应用或拒绝，以及资料库书架卡片上的重新扫描失败时，提示只说一遍：服务端说明了原因就显示原因，断网或超时就显示这项操作失败，不再写成「刮削失败: 刮削失败」。
- 下面这些操作失败时，服务端说明了原因就显示原因，断网或超时才显示这项操作失败；此前一律只说「暂停任务失败」「操作失败」这类笼统的话，看不出是哪里不行：后台任务的暂停、恢复、取消、重试、启用与禁用、全部暂停或恢复、清理，以及任务列表、历次运行与运行详情的读取；系列页标记已读或未读；维护页页面缓存的统计与清空、存储 IO 诊断；资料库书架卡片上的收藏、批量收藏、批量标记已读或未读、保存或删除视图；整理工作台的报告读取与修复动作；阅读清单的系列搜索；连接中心的读取与 OPDS、Mihon 开关；系统设置的读取与保存；KOReader 设置页操作之后的刷新。
- 登录、首次建管理员、强制改密与账户菜单里的改密失败时，断网或超时显示「发生错误，请重试。」这类随界面语言的提示，不再显示「login failed」「setup failed」「change password failed」这类写死的英文；服务端说明了原因的照旧显示原因。
- 审核中心的元数据提案与 AI 分组两个标签页，资料库下拉列出全部资料库，可以只看某一个资料库的审核；此前下拉里只有「全部资料库」。
- AI 分组批量执行标记后的汇总提示每一项都有数，「部分应用」不再是空的，与元数据提案用同一套口径：只建成一部分合集、审核还留着的算部分应用，候选里的系列都已删除的算跳过，已在别处处理过的算已被处理，不再一律算作失败。
- AI 分组审核里应用单个候选合集之后，审核列表不再重新载入、跳回顶部，翻到的位置留着，合集页照样刷新。整条审核因此处理完时（应用或驳回的是最后一个待处理的合集，或整条驳回），各处的审核列表与待审核计数才随之刷新；此前驳回之后，别的标签页里的待审核计数要等下一次无关的刷新才更新。
- 系列页手动搜索弹窗里连着重搜或翻页时，只显示最后一次的候选；先发出、后答复的那次不再盖掉新结果，也不再多弹一条它的提示。
- 系统设置的 MCP 接入页和其它有保存按钮的设置页一样了：改了没保存，左侧导航上那一项出现未保存标记；配置在别处被改过时，页面顶部出现冲突提示和「放弃本分区修改并重新载入」按钮。
- 系统设置里任何一个分组有没保存的修改，离开设置页都会先请你确认：点侧栏或页面里的链接去别处、按浏览器的后退、关闭或刷新页面都算，确认离开才丢弃这些修改。此前在站内离开不提示、修改直接丢掉，关闭或刷新页面也只在正停在改过的那个分组时才问。在设置的各分组之间切换不提示，修改照旧留着。
- 连接中心的 OPDS、Mihon 开关遇到配置已在别处改过时，不再只说「保存失败」：页面会重新读取配置和连接状态，并提示「配置已在别处改过，已重新读取，请再操作一次」。
- 合集页与阅读清单页里，移除成员、调整顺序、改名这类操作还没答复就切到另一个合集或清单时，迟到的结果不再改动新选中的那个，也不再弹出上一个的提示；左侧列表照样刷新。此前从合集里移除的系列若新合集里也有，会一并从新合集的列表里消失；阅读清单排序失败时的回滚会把上一个清单的条目铺到新清单下面；改名的答复会把选中项拉回原来那个合集。
- 整理工作台提交修复动作或重建身份索引之后，如果答复到来之前切换了资料库，不再弹出切走之前那次动作的提示，按钮也不再一直转圈；动作照样提交，健康报告重新取回的是当前选中的那个资料库的；此前可能取回切走之前那个库的报告，下拉框与列表对不上。
- 离开资料库页、关掉「批量编辑」弹窗、离开阅读器或系列页之后才完成的操作（书架卡片上的收藏与重新扫描、保存或删除视图、批量编辑、设为封面、上传封面）不再弹出提示，也不再改动已经离开的页面，改动本身照常提交。外部库抽屉里清掉会话之后，此前还没答复的扫描、读取与转移结果一律丢弃，不会落进新的会话。
- 系列页多选时，底部选择栏的计数按书算，就是批量标为已读或未读实际会处理的本数：选中一卷算这一卷里的书，卷与单独选中的书重叠的只算一次；此前一卷只算一项。范围里的每本书都选上了，不论是单独选的还是经卷选的，按钮就是「取消全选」，按下即清空；此前经卷选全了，按钮仍是「全选」。
- 在连接中心切换 OPDS、Mihon 开关，或在维护页清空页面缓存之后马上切到别的页面，结果迟到时不再在新页面上弹出提示。
- KOReader 设置页连着操作几个同步账号、随后的刷新又失败时，「配置刷新失败」只提示一次；此前每操作一次就提示一次。

**安全**

- 网页的内容安全策略（CSP）收紧：不再放行内联样式（`style-src` 去掉 `'unsafe-inline'`），图片不再放行 `data:` 地址（`img-src` 去掉 `data:`）。这两项原本只为已去掉的 Comimi 阅读主题放开，页面与阅读器的显示不受影响。

### 🏷️ v1.14.0 — 2026-12-02（页面局部自刷新、切换不串数据与错误说明原因）

这一版整理了网页与服务端之间的接口：后台改动之后，开着的页面只刷新受影响的那部分；快速切换时不再串数据；出错时按界面语言说明原因，不再显示服务端的内部报错原文。阅读器与系列页改用同一份书序与分卷。

**升级须知**

- 自己写脚本调用浏览器用的 `/api` JSON 接口的，这一版有大量不兼容改动：错误答复改用稳定的 `code`，可空值改为值或 `null`，结果改为枚举，成功状态码统一，查询参数给错一律回 400，刷新帧改为带作用域的 `refresh:{json}`，还删除了几个接口。升级前请对照下面「`/api` 脚本」一节修改。
- Mihon 扩展、OPDS、KOReader 同步与 MCP 的协议不变。唯一的例外是读页图或下载出错时：Mihon 与 OPDS 拿到的答复体改用 `code` 判别，取代原来的 `reason`，状态码不变。
- 部分系列的书序与分卷会变化，比如日文「巻」的卷名、带年份的卷名，详见下面「改进」的第二条。无需重新扫描。

**改进**

- 打开网页时首屏要下载的脚本少了约三分之一（压缩后少约 46 KiB）：只有阅读器用到的 Comimi 主题库不再随首屏一起加载，改为打开阅读器时才加载。
- 阅读器与系列页用服务端给的同一份书序与分卷：从系列页点开一本、读完翻到下一本不再跳顺序，阅读器顶栏的卷内列表与系列页的分卷相同。部分系列的顺序与分卷会因此变化：卷名用日文「巻」的按卷号排（「第二巻 / 第十巻 / 第十二巻」不再排成第二巻、第十二巻、第十巻）；带年份的卷不按年份排（「2021年 第一巻」排在「2020年 第二巻」之前，书名开头方括号里的年份如「[2019] Title 10」不参与排序）；文件名里取不到序号的书按标题里的序号排（标题为「第3话」的书排在第 2 话与第 4 话之间，不再排到最后）；卷名只差首尾空格的书归为同一卷。无需重新扫描。
- 开着的页面自己刷新，而且只刷新受影响的那部分：
  - 资料库扫描完成后（手动、定时或监听文件变动触发的都算），开着的书架、资料库页和统计页自己刷新，新书直接出现。
  - 系列的元数据被补全、撤销、加了关联或被识别（含 agent 经 MCP 识别）后，开着的那个系列页自己更新，别的系列页不再跟着重新加载、闪一下；保存或删除资料库、外部库扫描或转移结束，刷新那个资料库的书架和统计等汇总页，别的资料库的书架不受打扰；AI 分组生成后审核页刷新，应用后合集页和审核页刷新。改变待审队列的改动（系列被识别、资料库被删除、AI 分组生成与应用）让开着的审核页和仪表盘的待审核横幅自己更新。
  - 网络断开又恢复后，书架和系列页自己刷新一次，补上断线期间别人或后台做的改动。
- 快速切换时不再串数据：连着切换系列、资料库、阅读清单、书、筛选条件或目录时，只显示最后选中那一项的内容，前面还没回来的请求直接取消，晚到的结果不会盖上来。切换账号或退出登录后，上一个账号迟到的请求不再弹出提示，也不写进离线阅读数据。全局搜索等被接着输入打断的旧请求不提示失败，真正超时才提示。
- 错误提示随界面语言显示，并说明原因；服务端出了意料之外的错，提示说的是哪项操作失败，不再显示服务端的内部错误原文或「Failed to fetch series」这类英文句子，原文记在服务端日志里。涉及的页面与新给出的原因：
  - 登录、首次建管理员、改密、用户管理、系统设置与诊断页面（连接中心、日志、健康报告、目录选择）。另一个标签页先保存了系统设置时，这边保存会被拒绝并提示「设置已在别处保存过」，改动留在页面上。LLM 连通测试失败时按原因提示：密钥被拒、找不到模型、连不上或超时、服务答复异常，各自说明该检查什么。
  - 资料库：删除正在使用的资料库时，删除弹窗写明「资料库正在使用，未删除」，并逐条列出占着它的阅读与运行。新增或编辑资料库被拒时，说明在表单弹窗里显示，草稿留着：资料库暂时被占用时提示稍后重试并列出是哪些阅读与运行占着它，设置有误时逐条列出有问题的字段。扫描与清理失败的提示同样随界面语言。
  - 书架、系列短评与标签管理页读取失败，以及保存短评时评分越界。
  - 系列识别（待人工页的各项决定、系列详情页的识别页签、手动搜索挑中条目、证据包预取）：参数不合法、请求格式不对时提示一致；预取被拒绝时提示原因（如资料库暂时不可用）。
  - 系列编辑、刮削、标签管理、自定义字段、封面、ComicInfo 写回与重复文件：编辑期间元数据已在别处改过、同名标签已存在、标签名为空、上传的不是图片或超过 16 MiB、归档格式不支持写入、系列在服务器上没有可打开的文件夹等。刮削与搜索候选时元数据来源出错，按原因提示：来源拒绝了密钥或缺少密钥、连不上或超时、被来源限制了请求频率、来源答复了错误或读不懂的内容、LLM 上找不到设置的模型，各自说明该检查什么。从资料库书架发起的刮削、搜索候选与挑选条目失败时，也和系列页一样说出这些原因，此前书架只说「刮削失败」。
  - 系列关联与阅读清单：阅读清单新建、改名、删除失败或清单列表取不到时提示原因，不再点了没反应；新建与改名的弹窗留着，输入不丢。修改一条已被别处删除的关联时提示它已不存在，不再报成修改成功。
  - 关系图谱页取不到关系时在页面上说明原因，不再显示一张空图。
  - 合集与智能书架：新建、改名合集或固化智能书架撞名时提示换个名字；改动作品群时提示它由系列关联推导、不能手动修改；智能书架的条件不对时说明各项的取值范围；书架里一个系列都没有时提示没有可固化的成员。删除合集、移除合集里的系列、修改或删除智能书架、从书架把系列加入合集失败时会提示原因，不再点了没反应；修改智能书架的弹窗留着，输入不丢。
  - 元数据提案审核、AI 分组审核与批量编辑：提案已在别处处理过或已随系列删除，AI 分组候选撞上已有的合集名、候选里的系列都已删除、编辑时名称为空、没留系列或选了提案之外的系列。资料库的「AI 智能分组」发起被拒时提示原因（如同样的任务已在运行），不再只说「提交失败」。
  - KOReader 设置页与 MCP 设置页（凭据、操作记录）：新建 KOReader 账号时提示用户名不能为空或已存在，账号操作失败时提示账号已不存在；另一个标签页先保存了 KOReader 设置时提示「设置已在别处保存过」，改动留在页面上；MCP 凭据设置无效、凭据已不存在或操作记录找不到时各自说明。
  - 资料库路径迁移、恢复自动处理与外部库的每种失败，不再落到通用的「操作失败」：确认迁移或恢复被拒时说明原因（如检查后文件、记录或设置已变化，需先接受文件异常，相关读取或工作尚未退出，检查尚未完成）；发起检查被拒时说明原因（如这个资料库已经排着一次检查、资料库暂时不可用）；外部库扫描或传输失败时说明原因（如目录不存在、不是绝对路径、与资料库重叠、会话已失效、仍在扫描）。
- 新建或编辑资料库后，如果保存成功而资料库列表没刷新出来，会提示「资料库已保存，但导航刷新失败」；之前这条提示总被随后的自动刷新吞掉，从来不出现。
- 打开一本归档里一页都没有的书时，阅读器说「当前书籍没有可读取的页面」，不再报「归档打不开」。升级前下载到本机离线阅读的书照样能打开，书名与上次读到的页不变。
- 刮削与写回的结果说得准确：
  - 系列页与书架用同一份口径提示刮削结果：从书架应用一条刮削结果后，加入审核时说出提案里有几个字段（此前总说 0 个），没加入时说明是已有相同提案、此前拒绝过、差异字段都锁着还是没有变化，不再一律按失败提示。
  - 从资料库书架对系列发起刮削时，弹窗按这个系列锁定的字段处理，锁定的字段不再被当成可改；此前书架读错了系列详情，锁定在书架发起的刮削里不生效。
  - 整系列写回 ComicInfo 后提示「已在后台开始写回 N 本」，进度在任务中心看；此前提示的是一句数字全为空的「写入完成」。
  - 保存系列的自定义字段后，编辑区显示服务端实际留下的字段：字段名去掉首尾空白，重复的字段名只留第一个。
- 书架批量收藏写入出错时提示失败，此前出错也报成功。
- 外部库扫描失败时，抽屉里说明是扫描被中止还是没能完成，不再显示服务端的错误原文（其中可能带服务器路径）；原文记在服务端日志里。
- 手动搜索弹窗（系列页与资料库书架）翻到来源允许的最远一页后，「下一页」按钮变灰，不再点出「参数不对」的报错；系列页打开弹窗时第一页就显示正确的页数，可以直接翻页。

**`/api` 脚本**

下面汇总浏览器用的 `/api` JSON 接口这一版的全部破坏性改动，按主题归类；同一个接口可能出现在几个主题里。Mihon（`/api/mihon/…`）、OPDS、KOReader 设备端点（`/koreader/…`）与 `/mcp` 不变；页图、封面、整卷下载等二进制接口只改了会话闸门与读不到书时的拒绝（见「错误答复」）。

- **错误答复**：每个错误都带稳定的 `code`，脚本请按 `code` 分支，不要匹配文案。`error` 按 `X-App-Locale`（没有时按 `Accept-Language`）给中文或英文文案。意外错误只回 500 `{"code":"internal"}`，不带 `error`，内部错误原文（如 `AI inference failed: …`、来源的答复）只进服务端日志。后台工作失败的原因也不再出现在答复里，见「结果改为枚举」里的外部库会话与作品群状态。
  - 会话闸门在路由之前的拒绝也带 `code`，状态码不变：没有有效会话回 401 `login_required`，写请求的 `X-CSRF-Token` 不对回 403 `csrf_invalid`，普通账号碰管理员接口回 403 `admin_required`，初始密码还没改回 403 `password_change_required`。
  - 请求本身不对：路径 ID 不是正整数（含 `0` 与负数）回 400 `invalid_id`，此前多为 404 或空结果（AI 分组候选的路径 ID 此前回 404）；请求体格式不对回 400 `invalid_body`，MCP 管理接口的请求体写了没声明的字段也回它，缺 `target_series_id`、`series_id`、合并标签的 `target_id`、`expected_version` 为空串、设封面页码小于 1、批量裁决的 `mode` 不认得或没有提案 ID 也回它；固化智能书架快照（`POST /api/collection-views/smart/{id}/snapshot`）的请求体格式不对时回它，此前当作空体；查询参数不对回 400 `invalid_query`（见「查询参数」）。
  - 各接口共用的拒绝：资料库暂时不可用回 503 `library_unavailable` 与 `Retry-After: 1`，`conflicts` 列出占着它的阅读与运行，没有可列的时为空数组；迁移保护中回 409 `relocation_protected`；同样的任务已在运行回 409 `task_already_running`，此前 409 没有 `code`；保存带版本的设置（`POST /api/system/config`、`POST /api/system/koreader`）缺 `If-Match` 回 428 `version_required`，`If-Match` 不是当前版本回 409 `version_changed`，校验不过回 422 `config_invalid`（照旧带 `validation`）。
  - 读不到书的字节时（页清单、页图、整卷下载，含 Mihon 与 OPDS 的页图和下载）改用 `code` 判别，取代原来的 `reason`：`storage_offline`（503，带 `Retry-After: 30`）、`file_missing`（404）、`archive_unreadable`（422）、`path_unreadable`（500），状态码不变。`library_id`、`library_name`、`library_path`、`path` 照旧与 `code` 并列；`error` 改为按界面语言给出的一句说明，不再拼路径。
  - 会话与用户（`/api/auth/…`、`/api/users…`）：`invalid_credentials`、`too_many_attempts`、`setup_done`、`password_incorrect`、`role_invalid`、`username_required`、`password_too_short`、`username_taken`、`last_admin`、`cannot_delete_self`、`user_not_found`。首个管理员已建好但没能登录时回 500 `admin_created_without_session`，改密已生效但没能重新登录时回 500 `password_changed_without_session`；原有的 `account_committed`、`warnings` 与 `password_committed`、`login_required` 照旧在响应里。
  - 系统配置与诊断（`/api/system/config`、`capabilities`、`client-connections`、`logs`、`performance`、`test-llm`，`/api/health/report`，`/api/browse-dirs`）：`config_invalid`、`llm_target_unsupported`、`not_a_directory`；LLM 连通测试失败按原因回 500 `llm_auth_failed`、`llm_model_not_found`、`llm_unreachable`、`llm_upstream_error`，其余为 `llm_test_failed`。
  - 系列识别（`/api/identification/…`）：如 `series_not_found`、`not_pending`、`candidate_unavailable`、`not_a_note`、`note_not_found`、`no_conclusion`、`not_identifiable`、`invalid_research`；`invalid_awaiting` 只用于决定引用的候选不对，待人工列表的查询参数不对改回 `invalid_query`。
  - 资料库：保存（`POST /api/libraries`、`PUT /api/libraries/{id}`）设置有误回 422 `library_invalid`，字段问题在 `issues: [{field, message}]`，不再在 `validation` 里，缺名称或路径也回它，不再是 400；资料库暂时被占用回上面的 `library_unavailable`。删除（`DELETE /api/libraries/{id}`）没删成时回 `library_busy`（409）、`library_delete_cancelled`（408）、`library_delete_failed`（500）或 `library_not_found`（404），前三种照旧带取消、退出与占用的事实（`cancellation_requested`、`exited_runs`、`conflicts`、`drain_timed_out` 等）。
  - 系列、书与标签：`series_not_found`、`book_not_found`、`no_next_book`、`no_previous_book`（404）；编辑期间元数据被改过回 409 `series_metadata_changed`，`current_version` 照旧与 `code` 并列；短评评分越界回 400 `invalid_rating`；系列在服务器上没有文件夹回 400 `series_directory_missing`，服务器打不开文件管理器回 500 `series_directory_open_failed`；书的 ComicInfo 格式不支持写入回 415 `comicinfo_unsupported`，已有的 ComicInfo.xml 无法安全合并回 415 `comicinfo_not_mergeable`，写入失败回 500 `comicinfo_write_failed`；上传封面不是表单回 400 `cover_upload_invalid`，缺 `file` 回 400 `cover_file_missing`，超过 16 MiB 回 413 `cover_too_large`（整个请求超限也回它，此前回 400），不是图片回 415 `cover_not_image`；标签名为空回 400 `tag_name_required`，与别的标签重名回 409 `tag_name_taken`。
  - 阅读进度、书签与统计：后面的批次失败、前面已写进去时回 500 `read_marks_incomplete`，`committed_book_ids` 列出已写进去的书；一次标记超过上限回 400 `read_marks_over_limit`；删除的书签不存在或不是自己的回 404 `bookmark_not_found`；读书签时书库读不出这本书回 500 `internal`，此前回 404。
  - 系列关联、作品群与阅读清单：`relation_self`（422）；`relation_not_found`、`reading_list_not_found`、`reading_list_item_not_found`、`series_not_found`（404）；`relation_type_required`、`reading_list_name_required`、`invalid_reading_list_order`（400）。改一条不存在的关联（`PUT /api/relations/{id}`）回 404 `relation_not_found`，此前回 200。
  - 合集、合集视图与智能书架：`collection_not_found`、`collection_member_not_found`、`smart_filter_not_found`、`library_not_found`（404），`collection_read_only`（403），`collection_name_taken`、`smart_filter_name_taken`、`smart_snapshot_empty`（409），`collection_name_required`、`smart_filter_invalid`（400）；往合集加系列时 `series_ids` 为空或超过 1000 个回 400 `invalid_collection_members`。
  - 审核与批量编辑：`metadata_review_not_found`、`ai_grouping_not_found`（404），`metadata_review_not_pending`、`ai_grouping_not_pending`、`ai_grouping_series_gone`、`collection_name_taken`（409，与合集撞名相同），`metadata_review_batch_too_large`、`ai_grouping_name_required`、`ai_grouping_series_required`、`ai_grouping_series_foreign`（400）。
  - 刮削与元数据来源（`/api/series/{id}/scrape`、`/scrape-apply`、`/scrape-search`、`/api/metadata/search`）：来源出错时按原因回 500 `metadata_source_auth_failed`（来源拒绝了凭据或缺少凭据）、`metadata_source_unreachable`（连不上或超时）、`metadata_source_rate_limited`（被来源限流）、`metadata_source_upstream_error`（来源答复了错误状态或读不懂的内容）、`metadata_source_model_not_found`（LLM 上没有设置的模型），其余为 `metadata_source_failed`，`error` 不再拼来源的原文。`provider` 写了服务端不认得的来源时回 400（查询参数里的为 `invalid_query`，`scrape` 请求体里的为 `invalid_body`），不再悄悄改问 Bangumi。
  - 任务中心（`/api/system/tasks…`、`/api/system/runs/…`）：`task_not_found`、`run_not_found`、`no_retryable_run`、`task_not_retryable`、`run_not_paused`、`run_not_pausable`、`run_not_cancelable`。
  - KOReader 与 MCP 管理（`/api/system/koreader…`、`/api/mcp/credentials…`、`/api/mcp/operations…`、`/api/mcp/cleanups/…`）：`koreader_username_required`（422，不再带 `validation`）、`koreader_username_taken`（409）、`koreader_account_not_found` 与 `koreader_progress_not_found`（404）、`credential_denied`（403）、`credential_invalid`（400）、`metadata_operation_denied`（403）、`metadata_operation_invalid`（400，请求键无效或已用于别的操作）。
  - 迁移、恢复与外部库（`/api/libraries/{id}/relocation-…`、`/api/relocation-plans/…`、`/api/relocation-operations/…`、`/api/libraries/{id}/external-libraries/session…`）：原有的 `relocation_check_queued`、`relocation_conflict`、`relocation_stale_plan`、`relocation_anomalies_require_confirmation`、`relocation_plan_not_ready` 不变；新增 `relocation_not_found`（404，计划、操作或资料库不存在，此前没有 `code`）、`restoration_check_not_found`（404）、`relocation_target_required`（400）、`external_session_not_found`（404）、`external_session_not_ready`（409）、`external_path_required`、`external_path_invalid`、`external_path_missing`、`external_path_unreadable`、`external_series_required`、`external_too_many_series`（均为 400，此前没有 `code`，不存在的路径等还带服务端错误原文）与 `library_not_found`（404，此前为 400）。建外部库会话时，目录与资料库重叠（`external_root_overlap`）或目录边界无法安全解析（`external_root_unresolvable`）由 400 改为 409，与传输相同。`relocation_persistence_failed` 取消。
- **空值**：可空的值由 `{"String": …, "Valid": …}`、`{"Time": …, "Valid": …}` 这类对象改为值或 `null`；没有值的字段写出 `null`，不再缺席；列表没有项时是 `[]`，不是 `null`。
  - 改为值或 `null`：系列上下文与书信息的书（`title`、`last_read_page`）；系列（`title`、`summary`、`publisher`、`status`、`rating`、`language`、`locked_fields`），出现在系列上下文、`GET /api/series/search`、`/api/series/recent-read`、`/api/series/info/{id}`（读与 `PUT`）、`/api/series/{id}/tags|authors|links|custom-fields|continue|review`、`/api/search`、`/api/tags/all|search`、`/api/authors/all|search`；书架项与合集成员（`GET /api/collections/{id}/series`）的 `cover_path`；资料库列表与保存结果的 `created_at`；`GET /api/system/koreader` 的 `stats.latest_sync_at`；`GET /api/stats/recent-read` 的 `book_title`、`last_read_page`、`last_read_at`。
  - 总在、没有值时为 `null`：短评的 `updated_at`（没写过短评时）；AI 分组审核与候选的 `applied_at`、`rejected_at`、`created_collection_id`；提案（`/api/metadata/reviews`、`/api/series/{id}/metadata-review`、系列上下文的 `metadata_review`）的 `applied_at`、`rejected_at`；刮削结果的 `review_id`；系列上下文每卷没有封面时的 `cover_book_id`。
  - 总是数组：`GET /api/series/{id}/scrape-search` 没有候选时的 `results`；资料库保存结果的 `warnings`；批量应用、拒绝提案的各桶；`GET /api/system/logs` 在还没有日志文件时回 `{items: [], summary}`，此前回 `[]`。
  - 由缺席改为 `null`：继续阅读（`GET /api/series/{id}/continue` 与系列上下文的 `continue`）的 `next_unread_book_id`（全部读完时）、`last_read_book_id`、`last_read_page`、`last_read_at`（还没读过时）；系列上下文 `failed_task_summary.latest_at`（没有失败的运行时）；KOReader 设置的 `latest_error`、设备账号的 `last_used_at` 与 `latest_error`、设备诊断里设备的 `latest_sync_at` 与 `latest_error`、冲突的 `progress_id` 与 `book_id`；健康报告（`GET /api/health/report`）每个问题的 `library_id`、`series_id`、`book_id`、`last_run_id`。健康报告问题的 `library_name`、`series_name`、`book_name`、`path`、`detail` 没有值时是空串、`count` 是数字，都不再缺席。
- **书视图**：系列上下文（`GET /api/series/{id}/context`）与书信息、上一本、下一本（`GET /api/book-info/{id}`、`/api/book-next/{id}`、`/api/book-prev/{id}`）的书只剩 `id`、`series_id`、`name`、`title`、`volume`、`page_count`、`last_read_page`、`is_read` 与取代 `cover_path` 的 `has_cover`；不再带资料库 ID、路径、大小、修改时间、哈希与指纹、`summary`、`number`、`sort_number`、`cover_locked`、`last_read_at`、`created_at`、`updated_at`。系列上下文的书按服务端的书序；每卷新增按书序排列的 `book_ids`，去掉 `cover_path` 与 `updated_at`；标签只剩 `id`、`name`，作者只剩 `id`、`name`、`role`，链接只剩 `id`、`name`、`url`。页清单 `GET /api/pages/{id}` 的项只剩 `number`，去掉指向不存在路由的 `url`。
- **删除的接口与字段**：
  - 删除 `GET /api/books/{seriesId}`（系列的书改读 `GET /api/series/{id}/context`）、`GET /api/series/{libraryId}`（书架按页读 `GET /api/series/search?libraryId=…`）、`GET /api/reviews/inbox`（元数据提案读 `GET /api/metadata/reviews`，AI 分组审核读 `GET /api/ai-grouping/reviews`）。三者网页端都已不调用。
  - 书架项（`GET /api/series/search`、智能书架成员与快照预览的 `items`）是系列自身字段加 `cover_path`、`read_pages`、`last_read_at`、`last_read_book_id`、`last_read_page`：`read_count` 改名 `read_pages`，`actual_book_count` 改名 `book_count`，`total_pages` 改为数字，去掉 `tags_string`。`/api/series/recent-read` 的每一项是系列自身字段加 `cover_path`、`recent_book_id`、`last_read_at`、`last_read_page`。
  - 标签（`/api/tags/all` 另带 `series_count`）、作者与链接都不再带 `created_at`；书签去掉 `user_id`；迁移保护（`GET /api/libraries/{id}/relocation-restoration` 与计划里的 `protection`）去掉 `facts_digest`；`GET /api/metadata/search` 没找到时只回 `found: false` 与 `provider`，条目字段为空，不再带 `message`。
- **结果改为枚举、`code` 或结构化的答复**：响应体不再用英文句子或 `{"status": …}`、`{"success": …}` 表达结果。
  - 阅读进度上报 `POST /api/books/{id}/progress` 回 `{outcome}`，`outcome` 为 `updated` 或 `unchanged`，取代 `{"status":"Progress updated"}` 与 `{"status":"Progress unchanged"}`。离线补传 `POST /api/books/bulk-progress/sync` 每条结果去掉英文 `message`，`status` 照旧。标记阅读状态（`POST /api/books/bulk-progress`、`POST /api/series/bulk-progress`）成功时回 `{updated, committed_book_ids, warnings}`，没选书时也是这个形状，不再带 `message`；部分失败见 `read_marks_incomplete`，那时不带 `updated`、`warnings`、`message`。
  - 刮削 `POST /api/series/{id}/scrape` 与 `/scrape-apply` 回 `{outcome, review_id, field_count}`：`outcome` 为 `queued`、`duplicate_ignored`、`no_changes`、`all_locked`、`rejected_before`，`scrape` 另有来源没找到时的 `not_found`；只有 `queued` 带 `review_id` 与字段数，其余 `review_id` 为 `null`、`field_count` 为 `0`。不再带 `success`、`scraped`、`queued`、`message`、`provider`、`series`、`metadata`。
  - 删除资料库成功回删除结果（`deleted: true`），不再带 `status: "deleted"`；没删成按 `code` 判别（见「错误答复」）。
  - 发起后台运行的接口回 `{run_id, outcome}`，`outcome` 为 `started`，或在并进已排队的同一运行时为 `coalesced`：资料库扫描与清理（`POST /api/libraries/{id}/scan`、`/cleanup`，取代 `{"status":"Scan initiated"}` 这类句子；强制扫描并进不带强制的排队扫描时照旧带 `message`）、系列重扫（`POST /api/series/{id}/rescan`）、发起 AI 分组（`POST /api/libraries/{id}/ai-grouping`，去掉英文 `message`）。整系列写回 ComicInfo（`POST /api/series/{id}/comicinfo`）去掉 `status`，回 `{run_id, task_key, total}`。
  - 外部库传输（`POST …/external-libraries/session/{sessionId}/transfer`）去掉英文 `message`，用 `outcome` 区分 `queued`（带 `task_key`）与 `already_present`（不带 `task_key`）。
  - 外部库会话（`POST …/external-libraries/session`、`GET …/external-libraries/session/{sessionId}`）去掉带错误原文的 `error`，改为 `failure`：扫描被中止为 `canceled`，其余失败为 `failed`，没有失败时为 `null`；原因记在服务端日志里。作品群状态（`GET /api/franchise-state`、`POST /api/system/rebuild-franchises`）去掉 `last_error`，重建失败看 `status: "failed"`。
  - 成功的答复不再带恒为 `"ok"` 的 `status`：登出（`POST /api/auth/logout`）、删除账户（`DELETE /api/users/{id}`）与上报阅读时长（`POST /api/books/{id}/reading-time`）回空对象 `{}`；改密（`POST /api/auth/change-password`）回 `user`、`csrf_token`、`password_committed`，管理员重置密码（`POST /api/users/{id}/password`）回 `password_committed`、`user`。
  - 建关联（`POST /api/series/{id}/relations`）由 `{"status":"created"}` / `{"status":"exists","id"}` 改为 `{outcome, id}`，`outcome` 为 `created` 或 `exists`，两种情况都带 `id`。
  - 应用一条提案回 `{review_id, outcome, applied_fields, remaining_fields}`，`outcome` 为 `applied`、`partial`、`locked_skipped`、`no_changes`，去掉 `success`、`applied`、`review` 与系列行 `series`；拒绝一条提案回 `{review_id}`，去掉 `success`、`review`；批量应用、拒绝去掉 `success`。AI 分组的裁决都带操作后的整条审核 `review`：应用一条候选回 `{review, created_collection_id}`，应用整条回 `{review, applied, skipped}`（`collections` 改名 `applied`），驳回回 `{review}`；去掉 `success`、`review_id`、`collection_id`。审核与候选的 `status` 只会是 `pending`、`applied`、`rejected`。
  - 回被操作对象的标识，取代 `{"status": …}`：改关联、删关联回 `{id}`；删阅读清单、重排条目回清单的 `{id}`，移除条目回条目的 `{id}`；改合集、删合集回 `{id}`，从合集移除系列回 `{collection_id, series_id}`，删智能书架回 `{id}`；删书签回 `{bookmark_id}`；打开系列文件夹（`POST /api/series/{id}/open-dir`）回 `{series_id}`，不再是 `{"success":true}`；书的 ComicInfo 写回（`POST /api/books/{id}/comicinfo`）回 `{book_id}`；标签改名回 `{id, name}`，合并回 `{source_id, target_id}`，删除回 `{id}`。任务中心的暂停、恢复、取消回 `{run_id}`，禁用、启用回 `{task_id, disabled}`，重试回 `{task_id}`。
  - 回改完之后的样子：删短评（`DELETE /api/series/{id}/review`）回删除后的短评（`exists: false`）；保存自定义字段（`PUT /api/series/{id}/custom-fields`）回保存后的字段列表；`PUT /api/series/info/{id}` 回系列视图；手动重建作品群（`POST /api/system/rebuild-franchises`）回重建后的作品群状态（与 `GET /api/franchise-state` 相同），取代 `{"status":"success"}`。
  - 其余：`rebuild-initials` 由 `{"status":"success"}` 改为与其它重建相同的 `{message}`；清空页缓存的结果去掉 `message`；`POST /api/books/remove` 没选书时也回 `{removed, trashed, failed}`，不再只有 `removed`；批量编辑失败时什么都没提交，只回 500 `{"code":"internal"}`，不再带 `updated`、`committed` 等字段，成功的结果去掉 `error`；书架批量收藏（`POST /api/series/bulk-update`）回 `{updated}`，取代英文 `message`，写入出错回 500，此前照样回成功。阅读时长上报照旧免 CSRF、要会话。
- **成功状态码**：创建回 201，启动后台运行回 202，其余回 200；一条接口有几种结局时由响应体的枚举区分，不换状态码。与此前不同的：
  - 由 200 改为 201：建首个管理员（`POST /api/auth/setup`）、建账户（`POST /api/users`）、签发 MCP 凭据（`POST /api/mcp/credentials`）、建关联（不论新建还是两部系列早已关联）、往阅读清单加系列、往合集加系列（`POST /api/collections/{id}/series`）、保存书签（`POST /api/books/{id}/bookmarks`，同一页再存是改笔记）。
  - 由 200 改为 202：识别预取（`POST /api/identification/prefetch`）与重搜（`POST /api/identification/series/{id}/research`）、`rebuild-index`、`rebuild-thumbnails`、`cleanup-thumbnails`、资料库扫描与清理、系列重扫；外部库传输不论有没有书要复制都回 202，此前所选系列已全部在外部库时回 200。
  - 由 202 改为 200：运行的暂停、恢复、取消，任务的禁用、启用，以及全部暂停、全部恢复。
  - 页清单 `GET /api/pages/{id}` 在归档里一页都没有时回 200 与 `[]`，不再回 422 `archive_unreadable`。
- **刷新帧**：`/api/events` 的刷新帧从 `refresh` 改为 `refresh:{json}`，载荷是 `{areas?, library_id?, series_id?}`，三项都不带即全量刷新。扫描完成与资料库保存带 `library_id` 和 `["catalog","stats"]`，删除资料库带 `library_id` 和 `["catalog","stats","reviews"]`；外部库扫描与转移结束带 `library_id`；元数据补全、撤销与关联变更带 `series_id` 和 `library_id`，系列识别（确认、挑选、撤回、纠正、替换、裁决）带 `series_id`、`library_id` 和 `["catalog","reviews"]`；AI 分组生成带 `library_id` 和 `["reviews"]`，应用带 `["collections","reviews"]`；作品群重建仍是全量刷新。不再发出没有消费者的 `batch_inserted`、`scan_completed`、`thumbnail_updated`、`refresh_thumbnails` 和 `hot_reload:`。运行推送帧 `run_snapshot:`、`run_live:` 不变。
- **查询参数**：没给或给了空串用默认值；给了却不是接口收的值（不是数、越出上下限、不在可选值里）一律回 400 `invalid_query`，不再按默认值处理，也不再夹到上下限。各接口的取值：
  - 书架 `GET /api/series/search`：`libraryId` 必带，非负整数（`0` 为全部资料库）；`limit` 1–200（默认 50），`page` 1–100000；`readState` 为 `unread`、`reading`、`completed`；`minRating`、`maxRating` 0–10，`minProgress`、`maxProgress` 0–100，`addedWithinDays` 1–3650；`sortBy` 为 `name`、`created`、`updated`、`rating`、`volumes`、`books`、`pages`、`read`、`favorite` 之一加 `_asc` 或 `_desc`；`identification` 为六种识别状态之一，非管理员带它回 403 `admin_required`。服务端发的游标用不上时照旧按 `page` 取这一页。`GET /api/series/recent-read` 的 `libraryId` 同上，`limit` 1–200（默认 10）。`/api/tags/search`、`/api/authors/search` 的 `limit` 1–100（默认 30）。全局搜索 `/api/search` 的 `target`、`limit`（1–100）不合法回 `invalid_query`，游标接不上照旧回 400 `invalid_search_cursor`。
  - 统计与推荐：热力图 `weeks` 1–52（默认 16），阅读时长排行 `limit` 1–100（默认 10），期间回顾 `year` 1–9999（默认今年）、`month` 0–12（0 或不给为全年），继续阅读 `limit` 1–500（默认 20）；`/api/recommendations` 与 `/api/stats/recommendations` 的 `refresh` 认下面的是非值。
  - 是非值（`force`、`refresh`）认 `1`、`true`、`yes`、`on` 与 `0`、`false`、`no`、`off`，不分大小写：资料库扫描与系列重扫的 `force` 此前只认 `true`。
  - 任务中心 `GET`、`DELETE /api/system/tasks` 与 `GET /api/system/tasks/summary`：`status` 为运行状态之一（`queued`、`running`、`paused`、`cancelling`、`completed`、`cancelled`、`failed`、`interrupted`），`scope` 为 `system`、`library`、`series`，`scope_id`、`task_id` 为正整数，`limit` 1–500（不给不限）。日志 `GET /api/system/logs`：`limit` 1–2000（默认 100），`level` 为 `ALL`、`DEBUG`、`INFO`、`WARN`、`ERROR`，不分大小写（默认 `ERROR`）。
  - 健康报告 `GET /api/health/report`：`library_id` 正整数，`limit` 1–200（默认 50），`type` 为报告的七种问题之一。KOReader 诊断 `/api/system/koreader/unmatched`、`/devices` 的 `limit` 1–200。MCP 操作记录 `GET /api/mcp/operations`：`series_id`、`before` 正整数，`limit` 1–50（默认 20），此前越界回 `metadata_operation_invalid`。
  - 审核：`GET /api/metadata/reviews`、`/api/ai-grouping/reviews` 的 `library_id` 非负（`0` 为全部资料库），`limit` 1–100（默认 30），`offset` 非负，AI 分组的 `status` 为 `pending`、`applied`、`rejected` 或不给。识别待人工 `GET /api/identification/pending`：`offset` 非负，`limit` 0–50（默认 20，`0` 只回计数），`category` 不超过 64 字节，此前越界回 `invalid_awaiting`。
  - 智能书架：成员 `GET /api/collection-views/smart/{id}/series` 的 `limit` 1–100（不给按书架自己的每页条数）、`offset` 非负；快照预览 `…/snapshot-preview` 的 `limit` 1–1000、`preview_limit` 1–50（默认 12）。
  - 迁移：检查明细 `GET /api/relocation-plans/{id}/details` 的 `kind` 为 `blocker`、`anomaly`、`mapping`、`policy` 或不给，`offset` 非负，`limit` 1–100（默认 50）；外部库覆盖查询的 `ids` 为逗号分隔的正整数。
  - 刮削：`GET /api/series/{id}/scrape-search` 的 `limit` 1–50（默认 20）、`offset` 0–1000，此前超出时截到 50 与 1000；答复新增 `next_offset`，是下一页的 `offset`，来源没有更多候选或下一页超出 1000 时为 `null`；`GET /api/metadata/search` 缺 `q` 回 `invalid_query`；`provider` 见「错误答复」。

### 🏷️ v1.13.0 — 2026-11-28（输入法、手机视口与弹窗无障碍）

这一版改进浏览器端的日常使用：拼音输入、手机浏览、局域网 HTTP 访问和读屏软件下的弹窗都更顺手，首屏加载的第三方脚本也少了一半。

**升级须知**

- 网页端的浏览器兼容下限定为 Chrome/Edge 111、Safari/iOS 16.4、Firefox 128，低于这些版本的浏览器不再保证可用。

**改进**

- 用拼音等输入法打字时，按回车选词不再误提交：标签和作者不会加成半截拼音，全局搜索不会直接打开第一条结果，标签重命名、刮削搜索、日志与任务中心搜索、资料库跳页也不会拿拼音去执行；组字时按逗号不会切出标签，方向键不会挪动搜索选中项，Esc 只取消组字，不会关掉弹窗或退出重命名。不用输入法时行为不变。
- 请求超时或网络断开时，提示显示该操作本地化的失败文案，而不是 `timeout of 30000ms exceeded`、`Network Error` 这类英文报错。
- 任务中心的相对时间按当前语言自然显示，文案随之改变：「大约 2 小时前」变成「2小时前」，前一天显示「昨天」，英文为「2 hours ago」「yesterday」；刚发生的事显示「现在」，服务器时钟快几秒也不会显示成「几秒后」。首屏也少加载一份日期库。
- 用局域网 HTTP 地址（如 `http://192.168.x.x:8080`）访问时，元数据操作页的「撤销」和 MCP 操作的「清理」不再报错，可以正常使用。
- 手机上主内容区的底部不再被浏览器工具栏挡住，也不再出现两层滚动；关系图谱页底部的控件看得见，登录页表单在可见区域里居中。Android 上的资料库、设置等页面和 webtoon 阅读可以双指缩放，翻页阅读器的手势不变。
- 复制失败时说明原因：用局域网 HTTP 访问时，复制 KOReader 同步密钥、连接地址、书籍识别码、日志原文和 MCP 接入地址会提示「复制需要 HTTPS 或 localhost」；日志原文和 MCP 接入指南的复制按钮失败时也会在按钮上显示，不再点了没反应。
- 弹窗（含快捷键面板）的键盘与读屏支持：弹窗打开时，背后的页面对读屏软件隐藏，鼠标和 Tab 也碰不到，弹窗按标题朗读；弹窗里打开的操作菜单按 Esc 只关菜单，不再连弹窗一起关掉。
- 阅读清单里搜索系列失败时会提示「搜索系列失败」，不再只是什么都不显示；服务端卡住时 30 秒后提示。接着输入打断的旧搜索不提示。

### 🏷️ v1.12.0 — 2026-11-26（MCP 系列识别与批量整理）

这一版把元数据整理交给 agent：服务端预先为每个系列备好证据包，agent 经 MCP 按「领取 → 提交裁决 → 难判时上报」的主循环批量识别，识别一经确认，服务端按固定策略补充元数据；你只需处理待人工与待复核的系列。系统持久记住每个系列识别到哪个来源条目，已处理的系列不会被重复处理，新系列自然进入待处理。

**升级须知**

- 首次启动会从历史提案推导识别状态：已应用（含部分应用）的提案记为人工确认的识别，驳回过的条目记为排除候选、不会再被 agent 选中，已识别系列的其余待审提案以「被识别取代」结案（可与驳回区分）。推导只做一次，重复执行结果不变。
- 存量系列需要在网页上点一次原「批量刮削」入口（全库或资料库），它现在启动的是证据包预取：在后台按来源限速搜索 Bangumi、AniList、MangaDex（以及配了凭据的 MyAnimeList、Comic Vine），可在任务中心暂停、取消，中断后再次发起从还没备好的系列继续。之后每次扫描结束会自动为新出现的系列预取。
- 给整理用的 agent 签发 `read` + `metadata_write` 能力的凭据；客户端重新连接后会读到新的工具清单与初始化说明（其中写明主循环）。按旧工具写的提示词需要改写，见下方「不兼容」。
- 管理员接口 `POST /api/libraries/{id}/scrape`、`POST /api/system/batch-scrape` 由 `POST /api/identification/prefetch` 取代；任务中心里已有的批量刮削运行照常显示，但不能再重试。
- 新增配置项 `identification.source_priority`（来源优先级）、`identification.source_intervals_ms`（各来源限速）、`identification.tags`（标签过滤），都有默认值，见 `config.example.yaml`，不配置也能用。

**新功能**

- **系列识别与识别状态**：按「系列 × 来源」保存识别结论（来源条目、确认者、确认时间、理由、原名与别名），一个系列可识别到多个来源；识别状态（未处理、已识别、待人工、待复核、查无此作、已审定）由结论推导。资料库路径迁移后结论保留，系列删除时一并删除。不想让流程碰的系列可设为已审定，随时可撤回。
- **证据包**：本地线索（目录名、书数、前几本文件名、ComicInfo 系列名、作者、年份）加上每个来源至多 3 条候选与可核对的比对信号（标题是否一致、作者是否与 ComicInfo 一致、来源卷数与本地书数），只含文本、体积受控。搜索词由服务端从去掉卷号、汉化组、方括号标签等噪声的目录名与 ComicInfo 生成；单个来源失败不影响其它来源。超过 30 天的证据包在被领取时先刷新；新启用 MyAnimeList 或 Comic Vine 后，查无此作的系列只对新来源重新开放。
- **MCP 识别主循环**：`library_claim_series` 一次领取至多 20 个带证据包的系列（租约 30 分钟，并行会话不会拿到同一批；没有可领取的系列时说明是全部处理完、预取未就绪还是都已被领取）；`library_submit_verdicts` 一次提交整批裁决——识别到一个或多个来源、查无此作或带分类上报，逐系列返回结果，同一请求键重放返回原结果；`library_research_series` 用自定义搜索词重搜并并入证据包；`library_identification_progress` 查看各识别状态的系列数与预取进度。
- **识别后自动补充元数据**：无论 agent 还是你确认识别，服务端都在同一项操作里补充，并留下可查询、可撤销的收据。标题、简介、出版社、状态只填空值，按来源优先级取第一个有值的（默认 Bangumi > AniList > MangaDex > MyAnimeList > Comic Vine，Bangumi 标题优先取中文名）；仍等于目录名的占位标题替换为来源标题并保持锁定；缺失的评分按所有已识别来源等权计算，新来源到达时重算仍由公式得出的评分；来源链接取并集；作者只补系列缺少的角色；来源标签经票数阈值、屏蔽列表（媒介、地区、年份、个人状态等）与每系列上限过滤后才追加。封面不随识别变化。
- **扫描不再冲掉补充的值**：已有系列加入带 ComicInfo 的新书或强制重扫时，由识别补充或提案应用写入、之后没人改过的字段不被 ComicInfo 覆盖或清空，也不为此加锁。扫描期间的人工编辑与锁也不会再被扫描开始时的旧数据回退。
- **待复核**：已识别系列新加入的书，ComicInfo 系列名与该系列所有来源结论的标题、原名、别名都对不上时，系列转为待复核，原识别带来的字段保持不变。
- **审核中心「待人工」页**：集中列出 agent 上报的难判系列、待复核系列和备注，显示证据包与 agent 的理由，可按分类筛选。可挑候选（一次点击即记为人工确认并补充元数据）、否决候选、判查无此作、自定义重搜、设为已审定；待复核系列可确认「识别无误」，同一个 ComicInfo 系列名以后不再报；备注关闭后同一系列同一分类不再重复上报。
- **系列详情页「识别」页签**（仅管理员）：查看各来源的识别结论、确认者、时间与条目链接，可撤换或撤回识别（旧条目记为排除候选，并撤回它带来、之后没被改动的字段），可设为或撤回已审定。单系列手动搜索挑中条目即记为人工确认的识别并补充，不再生成提案；挑中之前排除过的条目会先确认再解除排除。资料库筛选新增识别状态。
- **MCP 原语**：`library_replace_identification` 撤换 agent 自己的识别，`library_correct_series_field` 改正来源写入、之后没人改过的字段，作者校正与封面改善拆为独立的 `library_correct_authors`、`library_improve_cover`（配合只读的 `library_get_series_authors`），`library_get_identification_images` 一次取本地封面、指定页缩略图与候选封面（候选封面只从各来源自己的图片域名拉取并缩小），`library_add_series_relation` 添加可撤销的作品群关系。只读凭据可用 `library_find_duplicate_series`、`library_count_tags` 巡检，用 `library_report_series` 挂备注（目录分组、疑似重复、标签问题、受保护的值疑似有误）；有写入能力的 agent 还可以质疑一个识别，系列进入待复核、字段不动，由你决定。
- **你的工作 agent 碰不到**：人工编辑过的值、ComicInfo 导入的值、锁定字段、人工封面和你确认的识别一律拒绝改动，agent 会被提示改为上报；agent 也不能撤销你操作留下的收据，或你已确认的识别带来的补充。

**不兼容**

- MCP 下线细粒度识别链 `library_search_sources`、`library_get_source_search`、`library_propose_match`、`library_get_match_proposal`、`library_get_enrichment_state`、`library_enrich_metadata`、`library_enrich_metadata_batch`，以及内部模型工具 `library_assess_match`、`library_get_model_operation` 和 `internal_llm` 能力。它们不再出现在工具清单中，调用时得到未知工具错误；签发与收窄凭据不再接受 `internal_llm`，已有凭据上的这项能力不再授权任何东西，网页签发界面去掉了该选项。已有的模型额度记录保留在数据库中，但不再提供查询入口。
- `library_find_series` 的 `missing_fields` 改为所列字段**任一**缺失即命中（此前要求全部缺失）。

**MCP 改进与修复**

- 工具清单只列出当前凭据实际可用的工具，收紧能力后下一次清单立即生效；普通用户的凭据只列查询类工具，初始化说明也不再介绍它用不了的写入工具。运行类工具（`library_get_run`、`library_wait_run`、`library_cancel_run`、`library_list_runs`）随任一能力可用，只有元数据写入能力的凭据也能跟进自己的重搜运行。
- 每个工具结果都附带载荷的 JSON 文本，只读取文本内容的客户端也能拿到结果；图片工具的文本块同样是结构化结果。
- 工具描述压到 400 字符以内并各附一个调用示例；被拒绝时附一句下一步提示，仍不区分「对象不存在」与「无权访问」。签发凭据页的能力说明改正为当前的权限规则。[MCP 接入配置指南](docs/mcp.zh-CN.md)更新了工具与能力对照、主循环说明和已知限制。
- 修复 stdio 代理（`mcp-proxy`）在上游断线后可能连续失败两次：同一次断线至多让一个后续请求失败（返回 `MCP upstream unavailable`，不重放），下一个请求即重新连接。

**其它改进与修复**

- 系列关系图谱依赖 @xyflow/react 升级至 13.0.3：图谱内置的控件、小地图、框选等部件的深浅色跟随应用主题，浅色主题不再被系统的深色偏好带偏，深色主题下画布仍保持透明、透出主题渐变；连线方向箭头、适配视图的留白、缩放和节点点击/拖动行为不变。
- 修复 AI 分组审核「全部应用」与单条应用同时发生时整批失败：被单条应用抢先提交的候选不再让整批回滚，其余仍待裁决的候选照常应用。

### 🏷️ v1.11.1 — 2026-11-25（修复 MCP 公开地址无法键入）

- 修复 MCP 访问设置页的公开地址输入框无法键入：键入时不再改写用户输入的原文（原先每敲一个字符就去一次末尾斜杠，`https://` 的两个斜杠会被当场吞掉，只有整段粘贴才进得去），改为保存时在分区 payload 边界统一去掉首尾空白与末尾斜杠。

### 🏷️ v1.11.0 — 2026-11-24（MCP 接入说明与页内服务器配置）

- 新增 [MCP 接入配置指南](docs/mcp.zh-CN.md)：`public_url` 与 `allow_lan_http` 的作用和生效时机、签发凭据、HTTP/stdio 客户端配置示例、五项能力与 26 个工具的对照表、按序排错与已知限制。
- MCP 访问设置页新增页内接入说明：可折叠的指南卡给出推导出的 `/mcp` 地址与 HTTP、stdio 两段客户端配置（带复制与打开完整文档），`public_url` 与局域网明文开关改为页内服务器配置并按 `mcp` 分区独立保存，不必再回配置文件修改。站内文档由构建期从 `docs/mcp*.md` 生成，不再单独维护一份。

### 🏷️ v1.10.0 — 2026-11-24（MCP 自动化、原子发布与发布许可通知）

- 发布流程增加同版本第三方许可通知压缩包、下载解包校验和三平台构建元数据；门禁对完整性/交付缺陷失败（清单内许可文本缺失或被改、版本不符、证据被篡改、产物版本/构建设置/完整性/路径不符）；仍缺适用全文的分发组件、未定的许可适用性、MPL 对应源码相符性与未收齐的清单项仅作为残留风险输出而不阻断；AVIF/libyuv/WASI 上游构建来源与可复现构建/attestation 证据作为非阻断暂缓风险列出。

- RAR 证据在解码前严格预检：拒绝 solid（含首条目未标 solid 的全局 solid）、多卷/分片、未知大小、加密及不支持的头布局，避免依赖在 Next 中绕过输出预算隐式解压。ComicInfo 如实返回 unavailable；非 solid 单卷标准 RAR4/5 仍支持，ZIP 和普通 solid 扫描/阅读不变。

- 修复委托运行列表漏掉带操作变体的来源搜索、内部模型和清理运行；收紧能力后仍可分页找回当前有权访问的扫描及其他运行。
- ComicInfo 线索读取贯穿实际传输取消，限制 RAR 字典与累计前置解压；保持普通扫描及阅读语义。

- 完善 MCP 双传输接入与整理流程文档：补充中文 stdio 配置、模型额度的转述信任/准入计数限制，以及自主清理后的不可恢复和保守残留说明；以同一生产服务的组合验收核对匹配、文字/作者/封面发布、提案关闭、撤销、清理重开和当前授权。

- 修复匹配确认复用已部分接受的 pending 提案时 accepted 丢失：在实际授权入队事务内与提案读取、裁决收据共享持久接受事实投影，不重写证据或元数据。

- 修复管理历史在部分接受后经普通网页拒绝时误报“全部差异已拒绝”：按收据 rejected + accepted 显示已接受部分内容、剩余差异已拒绝，冲突结果仍保留；不改变人工状态、接受事实或不可变收据。

- 修复普通网页只补空部分应用后，MCP 提案读取和无新增变更的 partial 收据误报未接受：在同一授权事务统一结合持久标记、终态和现存提案来源；拒绝不撤销先前内容，清理快照保留接受事实，不改变普通人工流程或旧请求摘要。

- 修复 MCP 已有提案裁决的同键重放在撤销 read、保留 metadata_write 后仍返回旧收据的问题：按持久裁决收据在同一事务重查当前 read，拒权不泄露快照；恢复授权后仍可重放原终态前收据，不重新消费字段，不改变普通补充、作者或封面请求摘要。

- MCP 可在保护已有描述、评分、标签及共享作者身份的策略下裁决已有提案：部分补充、补充并关闭剩余差异或明确拒绝，网页与 MCP 区分全部拒绝与补充后关闭。当前权限、字段锁、实际剩余字段及终态在真实事务内重查，消费、来源与持久幂等审计一起提交；关闭不撤销已应用内容，Undo 不回退提案状态。无身份/版本确认证据的旧提案不自动应用，须明确拒绝或重新匹配；不改普通人工提案语义。

- 修复清理隔离后失败或取消导致刷新丢失续办入口：管理历史从持久 cleaned_by 恢复真实 pending 结果，原网页执行者可用服务器校验的原请求键继续，不创建新键绕过幂等或隔离归属。

- 管理员可在元数据操作历史中显式清理撤销快照和旧图片；MCP 提供独立 cleanup 授权的同等操作及共享异步运行，无额外逐批确认。默认不自动过期，保留最小审计并明确 Undo unavailable；当前封面、其他系列/操作共享图片及藏书受保护。持久隔离后有限回收，部分文件失败和待完成结果可查，原请求键安全重放，不改变已有补充/撤销意图摘要。

- 修复同步封面补充在准备前发现封面已换、加锁或转为人工来源时丢失冲突收据的问题：不准备无用图片，在当前授权事务持久保存 conflict；恢复旧状态后原请求键仍重放同一冲突，非法输入和拒权不伪造审计。

- 修复 MCP 同步封面补充未传播真实 HTTP/stdio 断连取消的问题：单项和批量准备在等待卷 IO 时及时释放读资格及图片/封面槽，取消贯穿后续事务；保留已提交项的幂等审计，不改变已接纳后台运行断线继续的行为。

- MCP 可在比较后显式选择本系列归档页改善未锁自动封面，保护人工手选/上传封面；封面先准备，与涉及文字、审计及引用一起提交。保留旧图片并支持整项安全撤销、重开与幂等查询，管理页显示封面前后图及撤销风险。未提交材料不能经公开图片路径读取；不接受任意远程图片 URL，不自动清理撤销数据。

- 修复作者扩展导致旧元数据请求键无法永久重放：命令摘要与响应快照解耦，升级后保留原补充/撤销收据及 replayed 状态；旧请求无需新增 authors，异载荷及不同作者校正仍拒绝。

- MCP 可追加目标系列作者，并以已确认来源及短理由显式归并别名、校正角色；仅替换该系列关联，不改共享作者身份或其他系列。作者整组预期值、当前权限和字段锁保护提交及撤销，可与补空字段原子提交；网页与 MCP 可查姓名/角色前后差异及来源，重开后仍可安全撤销。此作者特许例外不开放已有描述或评分覆盖。

- 修复元数据撤销遇常规存储错误时缺少持久失败收据：同一授权事务中回滚全部撤销写入并保存脱敏结果，网页及 MCP 可查身份、原操作和请求键；同键重放不再写入，失败不误标已撤销或阻止其他键合法撤销。日志存储自身失败明确返回不可用，不冒报已持久化。

- MCP 可基于明确确认的来源证据原子补空描述、筛选追加内容标签和来源链接，并用原始站点评分等权换算缺失评分；保护当前权限、锁及相关字段预期值，逐系列报告部分成功。持久保存身份、前后状态、短理由、来源及评分公式，幂等重试不冒报新变更；管理员设置与授权 MCP 可查历史和安全撤销，重启后可用、默认不自动清理撤销材料。不包含作者、封面或 LLM 扩展。

- 修复 MCP 模型预算在正常运行历史裁剪后无法读取的问题：查询和同额度重复声明仍返回原持久额度、用量与逐项结果，以 history_unavailable 明示历史缺失，不伪造运行终态或重发请求；当前用户、凭据、资料库及模型/read 权限限制不变。

- 修复 MCP 图片证据等待普通 RAR 阅读会话锁时取消仍阻塞的问题：目录与选页可取消地获取会话锁，及时归还证据槽、内容资格、IO 许可和归档借用，同时保留与关闭的生命周期互斥；普通阅读和预算不变。

- MCP 新增可选内部模型匹配辅助：须当前管理权限、独立模型能力及本次明确转述的次数额度；冻结操作跨请求/并发/重连/重启累计，预留即消耗（失败不退款），耗尽不调用，报告剩余额度、未知结果和未处理候选。断线不取消运行，撤权阻止后续请求；不恢复重发、不承诺货币费用或独立核验用户批准。仅输出辅助标签，不写系列/模型评分/内部推理，普通来源搜索仍不调用模型。

- 修复 MCP 图片证据在 RAR 目录枚举时仍可能先分配大解码字典的问题：目录与选页 reader 创建时统一限制 16 MiB 字典，取消贯穿枚举及 solid 跳过条目，超限明确报告预算结果；普通阅读与扫描上限不变。

- MCP 新增授权系列当前封面及自选 1–3 页缩略图：固定 JPEG、最长边 384 像素、单图 96 KiB、完整响应 256 KiB（包含 base64/JSON），拒绝越界、过量与跨库对象，不返回原图或归档。复用内容准入与句柄释放，限制源图解压/像素和并发，图片请求取消或断连及时释放 IO 等待中的资格；HTTP 与 stdio 提供同一工具契约。
- 修复 MCP 来源检索在分页边界返回无法提交的后继游标：保持每页及 offset 上限，受限停止时显式返回 truncated，不冒称来源已无后续。

- MCP 新增目标系列的多来源、多个候选详情检索（不调用 LLM），按来源报告部分失败与取消；显式确认身份和版本后可跨来源组合提案字段，持久保存短匹配摘要与字段出处，准确区分新建、复用、无差异及全锁。构建提案在实际事务中重查当前写权限和字段锁，不应用系列元数据，源封面/链接不冒充可裁决字段。
- 修复 Windows 目录监听注册/注销与停机并发时可能永久阻塞的问题；关闭先拒绝新命令，持续排空通知直至已接纳命令返回，再等待原生监听资源退出，并发停机调用同样等待完成。

- 修复 MCP 运行工具在存储失败时公开底层路径、表名或 SQL 诊断的问题；统一稳定通用错误，保留明确授权拒绝及参数校验语义。

- 修复 ComicInfo 只读取首个根元素而漏检损坏尾部的问题；额外根或非空文本不再被报告为可用线索，保留合法 XML 序言、注释和空白及既有容错。

- MCP 新增受限系列发现、书目分页和按书 ID 的本地 ComicInfo 线索读取：可组合资料库、加入时间、全部缺失字段及明确系列目标；固定分页和响应上限，目录名/文件名不暴露宿主路径，缺失或损坏证据如实报告。
- 修复 `mcp-proxy` 上游并发占满时无法及时观察 stdin EOF 的退出阻塞；超额请求明确返回协议过载错误，不排队或转发，超额通知不回复并丢弃，断开仍只取消传输而不发送业务取消。

- MCP 新增受限扫描接纳、运行查询/分页、最长 30 秒等待及取消；沿用共享任务引擎并持久保留委托归属。断线不取消工作，撤销、收紧授权及改密在排队放行/安全检查点阻止后续工作；不回滚已提交内容，不自动重跑付费调用。扫描准备不串联无归属的封面或哈希回填；请求重试不是幂等，已有排队合并会显式返回。
- 新增独立 `mcp-proxy` stdio 辅助进程，使用环境凭据连接正在运行的服务，不读数据库或另启运行时；通用客户端可发现并调用同一工具，权限收紧/撤销逐次生效。协议 stdout 与诊断分离，局域网明文须显式许可；断线不自动重试业务调用或发起取消。

- 新增管理员 MCP 凭据设置：为真实用户签发独立的资料库与能力限制，查看、收紧及撤销；改密/重置密码事务同步撤销 MCP 凭据。生产服务新增显式配置的 Streamable HTTP MCP 最小只读系列工具，逐次重查账号与凭据交集；普通用户不获得新管理或付费权限。公网要求 HTTPS，局域网明文须显式启用并限制私网来源；静态 Bearer 认证不冒充 OAuth。

- 扩充中英文 README 的搜索整理、阅读离线、元数据审核、多用户及维护场景介绍；以公开授权漫画的真实封面与内页重拍四张系统截图，补充逐作品署名、许可、样本范围和日漫公开后报告义务，移除几何占位素材生成器。
- GitHub Actions 区分主程序验证、手动测试构建与正式 tag 发布，以及 Mihon 验证与签名发布；检查分类展示，日常按相关改动运行，前端产物同次共享，正式发布保留当次全量门禁。必需检查名称有变化，仓库维护者须按 `.github/CI.md` 同步配置。
- CI 操作说明使用非 README 文件名，避免遮蔽 GitHub 首页的根目录项目介绍。

### 🏷️ v1.9.4 — 2026-11-19（搜索一致性与结果可达性修复）

- `v1.9.3` 发布因 Linux race 验收等待超时中止，未生成发布产物。维护验收改为受测试总期限约束的有界等待，保留本次新任务及成功/失败终态断言；不关闭 race 检查，不改变生产搜索行为。

- 修复系统级索引维护吞掉单库扫描错误而误报完成：等待已发起扫描，汇总携带资料库信息的失败，保留上下文取消优先语义。真实 HTTP 删除资料库根目录故障注入已验证失败终态；真实有效归档的维护仍可成功完成。

- 优化全局搜索候选排名：系列单次索引候选流选择最佳完整字段再排序，书以互斥自身/继承索引候选流和有界数值键堆取后继，限额后才装载结果，避免书的广泛候选去重排序及宽字段物化；补充真实HTTP字段/来源/游标回归。20万本书/2万系列两轮低负载完整矩阵通过相对2倍预算，首批最大1.267倍、深页最大1.156倍；同期固定旧版、全部原始采样与外部负载污染的失败记录均留档，不保证任意后台负载下的延迟。

- 全局、资料库与 OPDS/Mihon 的系列名称及元数据标题搜索统一支持 Unicode 宽度、NFC、大小写、空白和标点宽松匹配；保留符号、独立字段连续子串及原有协议排序与真实总数分页。旧库自动升级系列索引，无需重新扫描；改名与维护重建沿用同一规则，书自身名称与标题也采用同一规则并自动升级索引。直接外部写库须使用支持 `search_normalize` 的连接，升级前仍须备份，全库迁移不是原子操作。
- 全局搜索区分输入等待、查询中、失败与成功无结果，失败可立即重试；切词、切范围、关闭或重置后旧响应不再回填或被误选，重开会重新查询。保留系列/书导航；全局首批改为系列与书统一相关度排序、去重后取 20 项，自身精确和子串命中优先于仅所属系列带出的书，隐藏相关度数值。
- 全局搜索弹窗支持继续加载，显示去重后的已加载数量与是否还有更多；追加失败保留列表和选择并可重试，游标失效时可显式重新搜索。后端按统一排序键续页，游标绑定关键词、范围及当前读者和权限，长标题不阻断后续结果；静态藏书无重漏，并发增删改不提供跨批快照。

- Mihon 插件密码采用官方私有偏好机制，普通备份排除、显式包含敏感偏好时才导出；兼容迁移早期调试配置，无需修改客户端。
- 为 Mihon 扩展增加独立 CI、默认分支手动签名发布和标准更新仓库生成工具；发布前校验证书、版本及历史 APK 哈希，拒绝调试包和同版本覆盖，正式发布仍需配置签名秘密并完成设备验收。
- 为 Mihon 增加能力发现、校时与权威进度读取，写入确认返回事务内胜出状态；可选严格同步校验事实 ID 与发生时间，拒绝超前五分钟以上的异常事实，不改变既有网页进度响应。
- 新增独立构建的 Mihon 配套源扩展，支持五组服务器/账号、目录搜索与组织导航、系列元数据、阅读和下载；通过自有扩展仓库分发，不修改官方客户端或提供页级双向同步，测试 APK 不作为公开签名版本。
- 修复 Mihon 跨库关键词搜索忽略显式排序的问题；系列详情补充作者角色和标签，客户端连接说明准确提示站点 Basic 认证与首次改密要求。

- 升级 Go 与前后端稳定依赖，CI/发布工具链统一为 Go 1.27.4、Node 26.13.1；更新支持 Go 1.27 的 lint 分析器及漏洞扫描工具，修复构建、测试工具与传递依赖的已知安全问题。Go 最低要求随依赖提升至 1.26；TypeScript 维持 6.0.3，等待兼容的 ESLint 支持后再升 7，不改变产品功能或数据库结构。

- 项目品牌更名为 Yomifolio，Go 模块、发布二进制、环境变量、日志及 Web / 协议展示同步采用新名称；GitHub 仓库已更名为 [Nieole/yomifolio](https://github.com/Nieole/yomifolio)，核验仓库 id 不变，本地 origin 已更新。
- 启动路径采用 CLI > 非空且去除首尾空白的 `YOMIFOLIO_*` > 对应旧 `MANGA_MANAGER_*` > 默认值；保留默认数据库路径与 OPDS 条目身份，新日志使用 `yomifolio.log`，旧日志文件保留。
- 新会话 Cookie 使用 `yomifolio_session`，旧 `mm_session` 验证成功后安全换名；新 Cookie 存在时不回退旧值，登出撤销并清除两种会话，保持原有认证与 CSRF 规则。
- 普通浏览器偏好使用新键并兼容读取、复制旧值，写入失败保留旧数据以便重试。离线索引、页图缓存、待同步进度与 owner 保留稳定兼容身份，不搬数据、不双写，不改变用户隔离与登出清理规则。

- 重新设计英文首页与中文完整版 README，以藏书浏览实拍、用途价值与快速启动为主线；部署、安全、功能和开发细节下沉到双语指南。
- 使用原创隔离演示库拍摄当前藏书浏览、系列详情及桌面/手机阅读界面，提供素材来源和复现脚本，移除早期展示图片；明确客户端能力、离线条件、可选外联与下载版本边界。
- 更新 GitHub 简介与主题词，准确描述自托管漫画管理、网页阅读和客户端集成能力；新增展示上线、适度传播与 7/14/28 天同口径效果复查清单，不承诺排名或自动发布。
- 自有代码采用 Apache-2.0，署名 Yomifolio contributors；新增第三方通知与原样许可文本、依赖快照校验、贡献/安全说明及双语反馈模板。内嵌 codec 来源、实际发布产物通知及部分依赖收集仍有待核验项，不将这些文件视为完整合规审计或新版发布许可。

### 🏷️ v1.9.2 — 2026-11-04（小屏内容与操作可达性）

- 书籍卡片的操作菜单挂载到文档根部，并根据屏幕边缘自动避让，避免被封面圆角和卡片容器裁切；内容较多时可在菜单内滚动，手机上无需悬停即可找到入口，既有操作和权限不变。
- 修复资料库等目录表单的输入框挤走「浏览」按钮、搜索输入框挤走清空按钮，以及合集长名称挤走编辑和快照按钮的问题。
- 阅读设置和帮助面板整体适应窄屏、矮屏，头部固定、正文内部滚动；修复底部进度托盘的透明外壳截获设置点击的问题，隐藏控制层不再获得焦点或响应操作。

### 🏷️ v1.9.1 — 2026-11-04（小屏操作修复）

- 侧栏资料库的三点操作菜单会自动避开屏幕边缘，空间不足时支持内部滚动，修复小尺寸显示器上底部选项被遮挡的问题；滚动或调整窗口时同步定位，入口被列表裁切后关闭菜单。
- 手机漫画阅读器将书签、下载、设封面与帮助收进「更多操作」，保留返回、章节与阅读设置入口，避免窄屏按钮溢出导致齿轮无法点击；桌面操作布局不变。

### 🏷️ v1.9.0 — 2026-11-03（架构整理与一致性修复）

- 按阅读、目录、组织、运行及设置职责重整服务与 HTTP 装配，统一生产启动、恢复及停机资源归还；保留既有 HTTP、OPDS 与 Mihon 协议。

- 不同重启输入被并入排队运行时，每次记录被丢弃的声明；环境变化不制造重复事件。封面重启按显式回填输入执行，任务详情与外部会话观察同步消费声明标签。
- 系列与资料库的重新加载、重试和本地列表修补只更新查询投影；阅读标记与编辑动作按实际提交结果刷新其他页面。部分阅读提交保留原操作身份及选区供重试，已提交但刷新失败与写入失败分别提示，迟到操作不能覆盖新目标。编辑、阅读与系列详情提案裁决先等待本地权威刷新再交接共享失效，避免自身刷新竞争吞掉保存告警；刷新失败或切换目标仍交接已知提交影响。提案已应用或已拒绝后的刷新失败单独提示，重试读取不重复提交裁决，迟到结果不干扰新系列。
- 看板与个人统计分别显示查询不可用、重试及旧结果；故障不再伪装为零、空列表或首次建库引导。阅读者、回顾期间与请求代次切换会隔离迟到结果，附属面板失败不影响其他已加载内容。
- 设置按分区保留草稿、已保存基线及版本；保存期间的新编辑不会被响应覆盖，冲突可显式重载本分区。KOReader 诊断与维护动作独立处理迟到响应，保存后的读取失败保留已提交设置并单独提示。连接协议保存期间同时禁用两个开关，跳过的保存不再误报成功；KOReader 冲突重载同时刷新已发布诊断及设置地址。

- 文件监听仅在实际摄入完成且覆盖最新变化后清理缺失记录；回滚、解析或身份不确定会保留旧记录并重排。排队清理在执行时重新核对资格，停止监听会取消并等待已交接工作，目录注册不再阻塞事件消费。
- 资源配置失败时保留原归档池与图像预算，关闭后的迟到配置不能重新打开资源；启动资源失败会阻止输入开放。切换与退休保留活跃读取及处理的归还资格，停机等待已准入使用者退出后再释放资源。
- 改密与旧会话撤销在同一事务完成，失败时保留原凭据；新会话建立失败会明确提示使用已保存的新密码登录。Basic 凭据缓存拒绝改密前在飞校验的迟到回填，管理员重置后页面保留权威改密状态。

- 设置保存与文件热重载共用配置发布能力，明确区分即时、后续操作与待重启字段；保存后的刷新故障单独提示，发布期间的外部编辑不会被覆盖。已发起的分组来源、缓存清理保护与活动数据库的回收站目标保持固定。
- 账户角色变更和删除在同一事务核对操作者权限与管理员数量，并发操作保留管理员；账户管理页面直接显示已提交的角色及删除结果。

- 扫描入库批次回滚后，后续批次重新建立有效系列归属；改名重连的成功日志与计数只在事务提交后发布，避免回滚结果被误报为已完成。
- 首次管理员创建在事务内核对站点状态，并发初始化仅成功一次；用户名按原始字节匹配，历史数据认领告警与会话失败会保留已建号事实并引导继续登录。

- 系列上下文、目录搜索、推荐偏好与个人看板查询失败时明确返回错误，避免把读取故障显示成空目录或其他主体的阅读统计。
- 外部传输可在当前文件的复制块边界暂停，保留暂存进度并释放 IO 配额供阅读使用；恢复前核对源、暂存与目标资格，无法安全续拷时清理本次暂存并保留已完成文件，暂停期间也可取消。

- 资料库创建和编辑统一校验目录占用与扫描设置，已有记录改路径仍须迁移；保存结果分别报告监听和首扫准入，后续失败不会误报保存失败。校验或占用失败会保留表单和目录选择，导航刷新失败则单独提示。
- 外部传输在复制块之间响应取消，清理未提交暂存并保留已完成文件；目标竞争使用原子不覆盖提交，取消或部分失败仍记录已提交书籍并刷新会话覆盖。
- 阅读清单的创建、编辑、成员及重排操作统一经清单专用事务能力维护，保留成员身份、批内回滚及当前读者的续读导航语义。

- AI 分组裁决返回事务内确定的候选与整单状态；审核页直接消费权威结果，并在结果离开待审核筛选后保留当前选区与滚动列表。

- 外部库拒绝与任一登记资料库相等、包含或被包含的目录；会话与保留计划在执行前重新核对路径及访问保护，界面分别提示路径冲突与无法核实边界。

- 人工合集与智能快照在成员消失时准确报告未找到，并保留整批回滚和一次性快照的人工编辑权限。

- ComicInfo 回写构建暂存归档后再短期协调活跃页读取与整书下载；取消、占用超时或原文件已变化时保留原文件，文件已提交但后续事实刷新失败时记录单独告警。

- 删除资料库前统一关闭新访问和队列准入，仅请求取消实际属于本库的可取消运行，并有界等待访问退出；阅读、不可取消或跨库工作仍占用时保留资料库。失败恢复适用监听与访问资格，界面区分取消请求、实际退出与删除结果，已取消工作不会自动重启。

- HTTP、OPDS 与 Mihon 整书下载共用内容句柄，下载结束或客户端断连后归还读取资格；活跃流可被资料库删除、迁移及后续归档发布协调观察。

- 阅读器切换账户后停止旧会话时长上报；切书后迟到的书签结果不会覆盖当前书签或触发旧书写入。

- 页图、页清单及封面页读取共用内容能力；页字节物化后立即归还归档借用，缓存区分来源路径及处理参数，并保留图像透传和加工回退语义。

- 删除系列、删除资料库及相关系列改名后持久标记作品群待更新，重启仍会继续核对；人工保存、提案与扫描共享同一事实标记，避免长期显示陈旧的作品群。

- 批量元数据编辑返回真实已提交系列与后续统计刷新告警；界面保留已提交成果，并将后续刷新失败与保存失败分别提示。

- 作品群关系更新保留持久修复依据，失败后退避重试并在重启后继续；合集页明确标注旧结果、首次不可用与更新失败，并允许管理员立即重试。

- 资料库列表查询按登录会话隔离，快速切换账户不会复用上一位读者的结果；刷新会获取新读态并保留当前筛选和选区。

- 人工元数据保存统一处理事务、派生统计与保存结果；编辑草稿使用普通字段值，并在保存已提交但刷新失败时明确提示，避免误报保存失败。

- 提案完整与部分应用在事务内重读待裁决状态、剩余字段和当前锁定；并发拒绝先提交时返回冲突，不再写入元数据或来源沿革。

### 🏷️ v1.8.0 — 2026-10-26（阅读状态与运行生命周期）

- 阅读清单在系列全部已读后仍可从首书重读，继续阅读目标保留清单的书序；空系列保持不可阅读。

- 阅读器在线上报、离线排队及网络失败回退都保留真实阅读时间，修复同一毫秒连续报告在日界处被记到次日的问题。

- KOReader 的有效新报告可回退当前位置；对账沿用原设备记录时间，清除后旧记录不会通过重放复活进度。上下本与继续阅读统一使用当前用户读态。

- 离线批量补传与逐本回退共用时间和冲突规则，原阅读日期及稳定事实身份在重试中保留。

- AI 分组审核拒绝剩余建议时保留已落地合集，整条审核按真实混合结果收尾，避免覆盖已应用事实。

- 修复同一时钟刻度内连续阅读与标记操作被误拒的问题，避免将日界处的阅读日期错记为次日。

- 实时刷新保留筛选、选区和未保存草稿；切书、切系列或切资料库后的迟到响应不再改写当前视图，外部传输终态可在重连后补拉恢复。

- 批量标记已读统一记录原标记日期的活动；跨日重试沿用原操作时间。未知页数的完成态独立保存，不再把内部哨兵计为真实阅读页数。

- 封面运行发起失败时保留缺封面供正式运行回填，不再绕过运行槽位与暂停控制直接生成。

- 批量标记未读持久保存清除依据，重启后旧进度补传不能复活已清除的位置；分批操作中后批失败仍保留前批结果并刷新相关视图。

- 在线阅读位置按发生时间保存；较新的有效报告可以前进或回退，同页新阅读也更新最近阅读时间。携带稳定事实依据的重试不会改写阅读日期。
- 阅读位置已保存但活动统计失败时保留进度，并记录独立告警；兼容统计各自尝试。

---

### 🏷️ v1.7.2 — 2026-10-22（大资料库迁移效率）

- 目标漫画文件仅在预检时完整核验一次；确认迁移复用已确认的文件结果，仅检查数据库记录、路径冲突和设置变化，不再重复逐个访问目标文件。
- 路径更新显示已处理的系列与书记录数量，减少大资料库迁移时进度长期不动的情况。
- 预检后请保持目标文件不变；文件已改动时须主动重新检查。旧版本未提交的检查结果需要重新预检；正在执行的任务保持原流程，更新不会加速已开始的任务。

---

### 🏷️ v1.7.1 — 2026-10-22（降低迁移弹窗 GPU 占用）

- 共享弹窗改用分块背景模糊，降低持续动画叠加时的 GPU 占用；迁移与恢复自动处理弹窗保留背景模糊，进度刷新、任务动画与明细分页保持可用。

---

### 🏷️ v1.7.0 — 2026-10-22（资料库路径迁移）

#### 资料库路径迁移

- 迁移或恢复祖先资料库时，保留独立嵌套资料库共用的文件监听，其他资料库继续接收文件变动。
- 受迁移保护的资料库可由管理员重新检查，再明确解除保护并选择自动处理设置；仍有文件异常时须单独确认后续清理可能删除记录与关联数据的风险。检查完成不会自动解除，恢复本身不扫描、不清理，也不改写路径。
- 管理员可从资料库菜单选择目标目录，后台预览路径映射、目标文件异常、已有记录与任务冲突，以及目录 IO 策略的影响。
- 检查结果独立持久化，可关闭弹窗后重新查看，也可从任务中心打开对应历史计划；大量明细分批读取。
- 检查可以取消。无阻断项的计划可确认迁移；提交前重验，保留原有身份与阅读记录，不改写漫画文件。
- 管理员可明确接受当前计划的缺失、不可读、非普通文件或大小不同的书文件异常，仍迁移全部原记录；该库自动处理停用，书与系列的失踪清理受到持久保护，重启、普通编辑及手动扫描不会解除。
- 根目录及子目录的显式 IO 策略随迁移更新，相同目标策略去重；策略冲突或会影响其他资料库时阻止。配置写入或服务中断后按持久化依据补偿或完成，恢复前保持受影响库受阻。
- 迁移结果与实际阶段持久化，关闭后可重新查看；已有记录的普通根路径编辑引导迁移，其他未确认编辑不会捆绑保存。
- 支持补迁移已单独修改资料库根目录的历史记录：核对候选或明确输入原根，无需访问原硬盘，复用同一检查与确认流程保留原记录。

#### 配置保存一致性

- 设置保存与配置文件热重载共用更新边界，配置过期时提示刷新，避免覆盖其他已保存设置。
- 配置生效失败时返回失败并恢复原配置及派生资源；更新完成后才放行排队中的运行。
- 配置与 KOReader 设置 API 的修改请求须携带对应 GET 返回的 `ETag`，通过 `If-Match` 提交；缺少版本返回 428，版本过期返回 409。

#### 发布构建

- CI 与正式发布统一使用 Go 1.26.10，修复旧构建工具链标准库中的已知漏洞；发布前继续执行完整测试、漏洞扫描与生成契约检查。

---

### 🏷️ v1.6.3 — 2026-09-09（在任务中心搜库名，搜不到那个库的扫描）

> 任务中心的搜索框里打一个资料库或系列的名字，一条都筛不出来——想找到那个库的扫描，
> 得知道 `scan_library_1` 这种由内部标识拼出来的串。而那个串界面上任何地方都不显示。

#### 改动
- **搜索改判在作用域的显示名上。** 打资料库名字筛得到该库的运行，打系列名字筛得到该系列的运行，
  运行列表与任务清单两处口径一致。打任务类型名（如 `scan_library`）仍然命中——那一路走的是文案码，
  不受影响。
- **系统级的那几类任务没有显示名，不因此被筛掉也不会被误筛入。**

#### 说明
- 升级不用做任何事，界面上也没有新控件：还是原来那个搜索框，只是现在认得出你看得见的名字。

---

### 🏷️ v1.6.3 — 2026-09-09（点了强制重扫，界面说「已提交」，而强制在路上没了）

> 这个库已经排着一次扫描时（守护 tick 或监听扫描在长扫期间排下的，很常见），你点的强制重扫
> 会**并进**那一次——跑的仍是那条不强制的普通扫描。而界面回的是「强制全量扫描任务已提交」。

#### 改动
- **手动强制重扫被合并掉时，界面如实说明**：「这个库已经排着一次扫描，本次强制重扫并入了那一次
  ——而那一次不是强制的。想要强制重扫，请等它跑完之后再点一次。」中英各一句，跟随界面语言。
- **合并的语义一个字没改。** 排队那条运行的发起方与它自己的参数一个字不动，本次发起也不会新建
  第二条一模一样的运行。变的只是这次发起交回给你的那句话。
- **队列里没有排队运行时，强制重扫照常生效**：新建一条排队运行、写下你这次的强制，等前面那条
  跑完就开跑。丢强制只发生在「队列里已经排着一条」这一种，窗口比看上去窄。
- **守护扫描与监听扫描被合并时不弹这句话**：没有人在等它们的答案。

#### 说明
- 升级不用做任何事。看得见的变化只有一处：强制重扫恰好撞上一条已经排着的扫描时，弹出来的
  那句话变了；其余情况下那两句「已提交」照旧。
- **系列扫描的强制重扫还是老样子**：它走的是同一个形状，这次没有跟着改。

---

### 🏷️ v1.6.3 — 2026-09-09（重建缩略图写着一个存储档位，而它是编的）

> 重建缩略图**逐库**扫，可它的运行详情里偏偏写着一个存储档位。那个档位既不是全局默认，也不是
> 你正看着的那个库——它是最后一个跑完的库的答案。配了按库策略的用户，会照着它去调设置。

#### 改动
- **重建缩略图的详情里不再显示存储档位、磁盘与封面并发这三格。** 这个任务一个库一个库地扫，
  每个库用自己那条存储策略，因此整条运行根本没有一个「它跑在哪块盘上」的答案可给。
  2026-09-06 撤掉这五个任务的并发徽章，理由正是这一条（「它逐库扫、每个库用自己的策略，
  而徽章上钉死的是全局默认那一份」）；这三格是那次留下的尾巴。
- **它的执行模式照旧标着**：那一格说的是「正以低影响模式在跑」，与跑在哪块盘上无关。
- **它的 IO 数一个不少。** 打开的归档数、哈希过的文件数、IO 等待、暂停与耗时仍在指标里各占一格，
  一个数都没有因此不见。
- **运行详情里的「存储 IO」那一条，认不出是哪块盘时整条不画。** 那一条要答的就是「这次 IO 跑在
  哪块盘上」；答不出还摆着几个数，是把一行说不出所以然的东西留给你看。

#### 说明
- 升级不用做任何事。重建缩略图的详情里会少掉「存储 IO」那一条——它显示的档位与磁盘是一个
  错的答案，照着它调设置只会调错。按库的存储策略照旧逐库生效，资料库扫描的详情里那一条不变。

---

### 🏷️ v1.6.3 — 2026-09-09（任务键退回日志，接口上不再有它）

> 一条运行的载荷里从此没有「任务键」那一格。界面上看不出区别——任务中心、系列详情与侧边栏
> 的气泡早就按运行与任务寻址了；变的是直接读这份 JSON 的人。

#### 改动
- **运行快照上的 `key` 字段删除。** 它认得出「哪件事」、认不出「哪一次」：同一个任务此刻可以
  有一条在跑、另一条排着队，两条共用同一个键。要指认一件事用 `task_id`，要指认某一次用
  `run_id`，两个字段本来就都在载荷里。
- **`runs` 表上的任务键那一列与它的索引一并撤掉**，升级时自动执行且可重放，
  任务与运行的历史一条不少。
- **日志里那一格原样保留。** 每一行任务日志仍带着 `task_key=…`，`GET /api/system/logs` 的
  `task_key` 与 `run_id` 两条筛选也照旧——「这个任务历次运行的日志」这个问题只有它答得出。

#### 说明
- 界面上不用做任何事。
- **直接读这份 JSON 的脚本要改**：`/api/system/tasks`、任务事件流与系列详情里的运行对象都不再
  带 `key`。改用 `task_id`（同一件事的历次运行共用）或 `run_id`（就这一次）。
- 升级不触发任何重算：这次只动表结构，不推那个门控全量回填的版本号。

---

### 🏷️ v1.6.3 — 2026-09-09（点了重试，重跑的却不是刚失败的那次）

> 一条扫描失败了，卡片上写着「可重试」。可这个库同时还排着一条守护扫描——点下重试，
> 重跑的是那条还没开跑的，用的也是它的参数。你当初特意勾的「强制」，就这么没了。

#### 改动
- **重试端点改按任务标识寻址**：`POST /api/system/tasks/{任务键}/retry` 换成
  `POST /api/system/tasks/{任务 id}/retry`，与同一段路径上的禁用 / 启用两条对齐。
  任务键是同一个任务历次运行共用的一个串，认得出「哪件事」、认不出「哪一次」。
- **重试重放的是这个任务最近一条跑完的运行**。排队中与运行中的都还没跑完，身上没有可重放的
  东西——刚失败那次若是**强制**扫描，重试出来的仍然是强制扫描。
- **一次都还没跑完的任务，重试会明说「没有可重试的运行」**（404），而不是拿一条还在跑的运行
  将就着再发起一次。这个任务压根不存在时说的仍是「任务不存在」，两句话不混用。

#### 说明
- 界面上不用做任何事：任务中心与系列详情页的重试按钮都已改发任务标识，而重试按钮本来就只在
  最近那次运行已经跑完时才画得出来。
- **直接调用这条 API 的脚本要改**：路径里那一段从任务键换成了任务 id（列表接口里的 `task_id`），
  且对一个只有在跑 / 排队运行的任务重试，返回从 202 变成 404。

---

### 🏷️ v1.6.3 — 2026-09-09（扫描每次都报那十几个数，却一个也聚不起来）

> 「这个库最近十次扫描平均处理了多少归档？」——答不出来。那十几个数扫描收尾时每次都报，
> 只是报进了**重启入参**那张表，成了一批字符串；而指标之所以有自己一张表，就是为了能聚。

#### 改动
- **单库扫描收尾的十三个数改报进指标。** 十个计数（发现 / 跳过 / 处理 / 打开的归档数、哈希文件数、
  排队封面数、失败归档数、改名重连数、过期系列统计数、格式过滤数）与三个时长（IO 等待、暂停、耗时）
  从此和别的任务的指标住在同一张表里，读起来也一样。同一个文件里，重建缩略图的写法本来就是对的，
  这次是让单库扫描跟上。
- **扫描报文不再第三次上报那四个描述性值**（存储画像、卷键、归档打开并发、封面并发）。发起声明与
  **上限**表里已经各有一份，而报文这一路解析的是同一条存储策略，值必然相同。运行详情的参数面板
  因此不再堆着与声明重复的项，「重启入参那张表里只有真的重启入参」这句话也重新为真。

- **发现数与跳过数第一次有了名字。** 这两个数此前只在参数面板里以原始键名露过面，指标面板
  根本不认它们；现在和别的指标一样，各占一格、带中英文标签。

#### 说明
- 升级不用做任何事，界面上也**看不出断层**：运行详情里的「存储 IO」这次改成了「先读指标、
  读不到再退回参数」，指标面板本来就是这个口径。因此升级前落下的扫描运行，那些数照样显示
  在原来的位置。

---

### 🏷️ v1.6.3 — 2026-09-09（曲线贴着零，卡片却写着「300/min」）

> 一条正被暂停的运行，运行卡片上写着「300/min」，下面那条吞吐曲线却贴着零。
> 两个数都是对的——它们量的本来就不是同一件事，可载荷里它们叫同一个名字。

#### 改动
- **吞吐曲线上那个每分钟的数改名为 `throughput_per_minute`。** 它量的是**自上一个点以来那一段**
  的吞吐，分母是墙上时间——暂停那几段一条都没处理，因此如实是 0，那正是曲线要显示的东西。
  运行卡片上的 `rate_per_minute` **一个字不动**：那是这次运行至今的平均速率，分母里扣掉了暂停。
  两个数都保留，界面上的曲线与卡片画出来一模一样。

#### 说明
- 升级不用做任何事：改的是接口上那个字段的名字，而它唯一的消费方是本仓自己的前端；
  已经记下的采样点一个不丢，老的曲线照旧画得出来。

---

### 🏷️ v1.6.2 — 2026-09-08（Windows 上，日志文件谁都动不了）

> 服务已经停下来了，日志文件却还被占着——想把它删掉、挪走或者换个日志目录，
> Windows 只回一句「文件正被另一个进程使用」。

#### 修复
- **日志文件的句柄现在有人负责关掉。** 启动时打开的那个 `manga_manager.log`，进程里此前没有任何
  释放它的路径，只能等整个进程退出、由操作系统收回。现在停机流程走到最后会显式关掉它，此后的日志
  只走控制台，也不会再有一行迟到的日志把这个文件重新打开。这在 Linux 与 macOS 上只是少留一个句柄，
  在 Windows 上是「这个文件删不掉、移不走」与「删不掉的目录」之间的区别。

---

### 🏷️ v1.6.2 — 2026-09-07（滑到底，列表就不肯再往下加载了）

> 审阅收件箱的列表滑到底会自己接上下一屏。可它偶尔就是不接——反复滑到底，
> 条数纹丝不动，得先滑回上面再滑下来才肯继续。

#### 修复
- **AI 分组审阅与元数据审阅的无限滚动不再会停在当前页。** 「已经加载了多少条」这个翻页游标
  此前要等列表画上屏幕之后才更新；浏览器若恰好在这两步之间派发列表底部那个哨兵的可见性回调，
  翻页就会拿着上一页的游标重发已经加载过的那一页——取回的条目全被去重丢掉，条数不变，
  而哨兵仍停在视口里、浏览器不会再派发第二次，列表就此停住。游标与哨兵的观察器现在与列表
  在同一次提交里落地，中间不再留缝。

---

### 🏷️ v1.6.2 — 2026-09-07（它到底是在跑，还是卡住了？）

> 进度条停在 62% 已经十分钟了。是这个库的文件特别大，还是它其实早就卡死了？
> 界面上没有任何东西答得出这个问题——你只能盯着那个数字，等它动一下。

#### 改动
- **运行详情页多了一条吞吐曲线**：每 10 秒给在跑的运行记一个点（处理了多少条、那一段跑多快），
  连起来就是这次运行的节奏。停滞的那一段自己贴着零走，不必再盯着进度条猜。
- **曲线不说谎**：有采样点的地方才连线，没有点的地方**断开**——丢过点、过了保留期、
  重启前后的那些空档，一律不画一条穿过去的直线。暂停期间照样取点，那几段是**平的**：
  它确实什么都没产出，而那是真的，不是没观测到。
- **曲线上那个吞吐是「刚才这一段」的**，不是这次运行至今的平均速率。平均值在卡住时只会缓慢下滑，
  而这条曲线存在的理由就是让「是不是卡住了」一眼看得出。
- **采样过期时界面明说**：吞吐采样只留 7 天（比运行本身短），过期之后运行记录还在、曲线没了——
  详情页会把这句话说出来，而不是把剩下的点连成一条看起来完整的线。
- **取点间隔可以在设置里改**（默认 10 秒）：调小曲线更细、落的行更多。它只影响曲线的疏密——
  进度、终态与速率那几个数一个都不看采样，采样丢一个点也不会让它们跟着错。
- **顺手修好详情页上几处显示成 `{count}` 的文案**：失败明细的条数、「还有 N 条未列出」、
  事件流里的阶段名与批量丢弃的本数，从前都把占位符原样印在了界面上。

#### 说明
- 采样和事件一样不走推送通道，打开详情页时才去取；一次最多画最近 2000 个点。
- 只有**活动态**的运行会被取点：排队中的还没开跑，终态的不会再动。

---

### 🏷️ v1.6.2 — 2026-09-07（`failed_archives: 7`，是哪 7 个？）

> 一次扫描跑了一夜，任务中心告诉你失败了 7 个归档。是哪 7 个？为什么？点「查看日志」，
> 打开的是一个空列表。而「这次为什么这么慢」同样答不出——只知道现在在生成封面。

#### 改动
- **每次运行有自己的阶段时间线**：读元数据那段跑了 40 分钟还是 40 秒、什么时候切过去的，
  详情页一行一段写着，段长由相邻两次阶段切换相减得出。
- **失败明细写出是哪个文件、为什么**：扫描打不开的归档、读不出页目录的归档、生成不出封面的书，
  各自带着路径与原因落在那次运行上。一次运行最多列 500 条，超出的只累加计数，
  收尾时写一句「还有 N 条未列出」——几千个失败不会把界面拖垮。
- **「查看日志」不再是空列表**：它打开的是**这一次运行自己的事件流**（阶段切换、条目失败、
  暂停/恢复/取消/被合并、运行级告警四类），旁边留一个「原始日志」入口，按这一次运行过滤全局日志。
- **整理页那个「查看日志」跳得准了**：从前按任务键跳，同一个库连着扫三次的日志混在一起；
  现在直接跳到最近那一次运行自己的日志。

#### 说明
- 事件是**显式发出**的四类，不是把日志自动搬过来——与你无关的技术噪音不会出现在这里。
- 事件不走推送通道，打开详情页时才去取。

---

### 🏷️ v1.6.2 — 2026-09-06（「扫描完成」的时候，一半的书还没有封面）

> 进度条走到 100%、任务中心写着「资料库扫描完成」，你点进书库，一整排书还是灰的。
> 扫描确实完成了——它从来就不等封面，而封面还在后台一张一张地生成。

#### 改动
- **「扫描完成」开始说真话。** 扫描在归档处理完就结束，封面生成成为**它自己的一条运行**，
  每个资料库一条，在任务中心占一行，从排队一直走到完成。
- **可以只让出一部分磁盘**：封面那条运行能单独暂停、单独取消，而扫描照跑不误。
- **封面运行也受槽位管**：它和别的后台工作排同一个队，不会绕过并发上限自己开跑。
- **重启之后封面接着补**：被打断的封面生成自动重新排队，把那个库里还缺封面的书重新做一遍；
  它不改磁盘上的书、也不花钱，因此进了「无人值守也能自己跑」的名单。
- **缩略图重建的进度条不再在最后一段静止**：它的第二阶段从此是另一条运行，
  分母回归单阶段，也不再需要把两件事拼成一根条子来避免过早 100%。
- **删掉一个资料库时，挂在它上面的运行一并取消**——包括新出现的封面生成，
  判据改成「这条运行挂在哪个库上」，不再是一份需要人记得补的任务名单。

---

### 🏷️ v1.6.2 — 2026-09-06（丢掉一帧，进度条就停在那儿）

> 后台工作的进度是推给浏览器的，而这条通道满了就丢帧。丢掉的那一帧要是「完成」，
> 任务中心会一直写着 87%，直到 15 秒后的下一次轮询才想起来去问一句。

#### 改动
- **丢帧之后界面自己纠正。** 每一帧都带着「我前面那一帧是哪一帧」，任务中心一发现接不上，
  当场把实况区与任务清单整份重拉一次——不再停在一个过期的进度上等轮询。
- **实况区那几个数由后端说了算**：槽位占用、活动数、排队数与「全部暂停」的闸门状态单独推一帧过来，
  浏览器不再拿手上那份可能缺着一条的列表自己数。
- **上限改了、闸门关了，界面当场就知道**：把并发上限从 2 调到 5，或者在盘上一件事都没有的时候按下
  「全部暂停」，从前都要等下一次有任务动静才看得出来。
- **轮询从 15 秒放宽到 60 秒**：纠正丢帧的活已经由上面那条接过去了，定时重拉只留作兜底。

---

### 🏷️ v1.6.2 — 2026-09-06（重启之后逐条点重试）

> 服务一重启，正在跑的后台工作全被盖成「中断」，等人一条条点。半夜断个电，无人值守的 NAS
> 第二天早上什么也没干——它在等你登录。

#### 改动
- **重启之后扫描自己接着跑。** 资料库扫描、系列扫描、重建与清理缩略图、书籍指纹重建与低优先级
  回填、文件身份重建、KOReader 进度对账与匹配刷新，被重启打断之后自动重新排队，
  发起方写着「恢复」——没人需要登录去点重试。
- **改磁盘内容或花钱的那些不会自己重跑**：外部库扫描与传输、ComicInfo 回写、刮削、AI 分组、
  清理资料库一律停在「中断」，要不要再来一次由你说了算。
- **你按下暂停或取消之后断的电，重启也不会把它叫起来**：那两下的意思就是「停」。
- **恢复出来的是新一次运行**，被中断的那条原样留着：这次断在哪、跑了多少，回头仍然看得到。
- **恢复照样排队**：一次重启接上十条也不会同时开跑，槽位上限管着它们。
- **可以整个关掉**：「资料库与扫描」设置里新增「重启后自己接着跑」开关，默认开；
  关掉之后被打断的运行只标中断，一条都不会自动发起。

---

### 🏷️ v1.6.2 — 2026-09-06（拔掉的移动硬盘，每小时白转一遍盘）

> 挂在被拔掉的移动硬盘上的那个库，守护扫描每小时试一次、每小时失败一次。没有任何刹车：
> 任务中心被同一条失败刷屏，而每一次都白转一遍盘。想让它停下来，只能去把那个库删掉。

#### 改动
- **连败之后自动发起的间隔自己拉长。** 第一次失败之后等 2 小时，再失败等 4 小时、8 小时、
  16 小时，最长 24 小时——那块坏盘不再每小时被叫醒一次。
- **连败 6 次就停发。** 任务清单上那一行标红，并写明它连败了几次、最后一次的错误是什么，
  这样你知道要去修什么，而不是只看到一个红点。
- **修好之后不必等退避走完**：手动发起一次，或者成功一次，连败次数与退避当场清零。
- **可以直接禁用某个任务的自动发起**，任务清单每一行都有这个开关。禁用之后定时与监听不再为它
  发起，**手动发起照旧可用**——它关掉的是「自己跑」，不是「能跑」。
- **退避与禁用都只挡发起**：一条已经在跑的运行不会被它们打断，也不会被改状态。
- **倍率、封顶小时数与停发阈值三个数可在「资料库与扫描」设置里改**，改完对下一次自动发起生效。

---

### 🏷️ v1.6.2 — 2026-09-06（运行历史只进不出，一年之后数据库把自己压垮）

> 每条后台工作都建一次**运行**之后，历史只涨不减：按 5 个库、每小时一次守护扫描粗算，
> 运行每年约 4.4 万行、运行事件约 44 万行、吞吐采样约 260 万行。这是个单机 SQLite，
> 没有任何东西会把旧的清掉。

#### 改动
- **运行历史开始自动清理。** 每个任务留最近 20 次终态运行、一条终态运行最多留 90 天
  （两者取先到者），运行事件随运行一起删，吞吐采样只留 7 天——过了期运行还在，曲线没了。
- **清理本身是一条看得见的运行**，每天跑一次，标着「串联」。它什么时候跑的、清掉了多少条运行 /
  多少条事件 / 多少个采样点，在任务中心里读得到，也记着那一次用的是哪三个阈值。
- **正在跑的、暂停的、取消中的与排在队里的运行永远不会被清理带走**，阈值调得再紧也一样。
  清理也不会清掉它自己正在跑的那一条。
- **三个阈值可在「资料库与扫描」设置里改**，下一次清理即生效，不必重启。
  要留得更久就把数字调大；三个数都至少为 1，「一条都不留」不是任何人想要的意思。

---

### 🏷️ v1.6.2 — 2026-09-06（半夜硬盘在转，任务中心一片空白）

> 定时守护扫描、文件监听器派生的扫描与清理、建库后的首扫都不建任务行：它们一律不报进度，
> 于是你听见盘响、机器变卡，界面上什么也没有——也没有任何东西可以暂停或取消。
> 守护扫描撞上手动扫描时还会被静默跳过，你永远不知道那次自动扫描没跑。

#### 改动
- **自动发起的工作也出现在任务中心。** 定时守护扫描、文件变动触发的扫描与清理、
  建库后的首扫各自建一条**运行**，带进度、带阶段、带失败原因——半夜听见盘响时，界面上终于有东西。
- **它们各自标出发起方**：定时、监听、串联。你据此知道该去改哪个设置，而不是只知道盘在转。
- **自动发起的运行可暂停、可取消**，与手动发起的没有区别。要用机器时能让它让路。
- **守护扫描撞上手动扫描不再整轮跳过**：它排在队里，手动那次收尾就接上去。
  同一个库连着到点几次，后来的那些**合并**进排队那一条并计数，列表里不会堆出一串一样的运行。
- **实况区把你刚发起的那一条排在最前。** 自动运行从此持续产生，而在跑的那条每报一帧就把自己
  顶到最上面；现在手动发起的一组钉在前面，组内仍是「最近有动静的在最上面」。
- 删除资料库时，它那条排着的清理运行同样一并取消。

#### 修复
- **同一个库上的两次扫描不再互相拒绝。** 此前扫描器自己拦着「这个库已经在扫了」，
  与任务那一处的准入判据不同：重建缩略图会因此把一个被跳过的库当作成功——它已经删光了缩略图、
  清空了封面路径，于是那一整库的书从此没有封面，要等下一次强制扫描才回来。
  准入现在只剩任务那一处，冲突走队列。
- **自动扫描的日志带上了任务键与运行标识**，「查看日志」按运行过滤点开不再是空的。

---

### 🏷️ v1.6.2 — 2026-09-06（守护扫描撞上手动扫描就整轮跳过，用户永远不知道它没跑）

> 冲突靠丢弃：同一件事已经在跑时，后来的那次发起被静默拒掉，等下一个 tick 再碰运气。
> 同时也没有任何并发上限——十几类后台工作可以一起开满，把机器压垮。

#### 改动
- **冲突不再丢弃，撞上了就排队。** 同一个任务已有活动运行时，后来的那次发起进**排队中**，
  等前一条收尾就接上去，不再回一个「已在运行」把它扔掉。
- **重复的自动发起合并成一条。** 已经有一条排队中的运行时，再来的并进那一条并计数，
  卡片上写着「已合并 N 次发起」——列表里不会堆出一串一模一样的排队项。
- **有了全局并发上限**，默认同时 2 条，超出的留在排队中等放行。实况区那一格因此从「活动 n」
  变成「槽位 n/N」，排队条数也在旁边。
- **上限可在「资料库与扫描」设置里改**（1–16）。改动对**新的放行**生效，不打断已经在跑的。
  它按单一全局数字限，不按磁盘卷分开算：代价是多盘用户会看到一条运行在排队，而它要等的那块盘
  是空的——这是为了「槽位 2/2」这句话说得清楚而做的取舍。
- **「全部暂停」现在也按得住队列。** 排队中的运行没有开跑、没有闸门可按，此前它们会在你按下
  暂停之后照样一条条接上去跑。现在闸门一关，队列不放行、新发起的也先排队，「全部恢复」一并放开。
  实况区会写出「全部暂停中」，那个恢复按钮因此不会在唯一能放开队列的位置上灰掉。
- **排队中的运行可以直接取消**，进已取消——不必等它开跑再停它。它从未占过槽位。
- **重试一个正在跑的任务不再回一个「已在运行」**：那次重试同样进排队，等它收尾就接上去。
  「什么叫已经在跑」从此只有一个答案，而那个答案不再把你按下的这一次丢掉。
- 排队中的运行不再显示一个公元 1 年的「开始时间」：它还没开跑，那一格干脆不出现，
  速率与预计剩余时间同理。

#### 修复
- **暂停、继续、取消改为按运行寻址**。同一个任务此刻可以有两条仍会变化的运行（一条在跑、一条排队），
  按任务键寻址时「最近那一次」在两者之间来回跳——你按下的是排队那张卡片上的取消，动到的可能是
  正在跑的那条。重试仍然作用在任务上，行为不变。
- **删除资料库时，它排在队里的那次扫描也一并取消**，不再在几分钟后自己开跑。
- 存储 IO 面板的扫描 / 封面速率不再被一条刚排上的运行顶掉：排队中的运行还没开跑，
  它答不出速率，而它的序号恰恰是最新的——此前那两个数会在有运行排队时静默变成 0。

---

### 🏷️ v1.6.2 — 2026-09-06（任务中心是一条平铺列表，刚点的那次扫描转眼被顶下去）

> 任务中心把每一次**运行**平铺成一行，按时间倒序排。同一个库扫过十次就是十行，而用户刚手动点下的
> 那一次混在里面，与半年前那次长得一模一样。「这次是不是比上次慢」也答不出——两次运行不挨在一起，
> 要自己在列表里找。守护扫描每天还会产出上百条，那条手动发起的会被彻底淹掉。

#### 改动
- **任务中心改成两层。** 上半是**现在**：在跑的与**排队中**的运行常驻置顶，带槽位占用与
  「全部暂停 / 全部恢复」，不受下面那排筛选影响——它答的是「我的盘现在在干什么」，那是个全局问题。
- **下半是任务清单**：一个**任务**一行，写着上次结果与它是什么时候跑的；展开那一行才列出它的
  **历次运行**，同一个库的两次扫描从此并排可比。历次运行是展开时才去取的，列表本身一条都不带。
- **每条运行标出发起方**：手动、定时、监听、串联还是恢复。半夜听见盘响时，这一格答的正是
  「这活是谁叫来的」。
- **重试挪到任务行上**，一个任务一个按钮：它新起一次运行，被重试的那一条原样留着。
  暂停、继续、取消仍然作用在运行上，画在运行卡片里。
- **筛选语义写在界面上**：类型、作用域与目标 ID 筛任务本身，状态与关键词筛它最近一次运行；
  两个输入框「打完再查」的既有约定未变。
- **中断的运行不再显示成「刚刚」**。那一行的相对时间在**终态**下改读收尾时刻——重启把「最后一次
  被写」的时刻盖成了重启时刻，而用户要看的是它断掉前最后一次上报是什么时候。
- 顶部原先那五格计数（活跃 / 暂停 / 失败 / 完成 / 中断）撤掉：它们数的是当前筛选下的那一页，
  从来不是全局的答案。实况区的活动数与排队数才是。
- 「有没有运行被暂停」这个答案从存储 IO 诊断接口挪进了任务中心自己的实况帧——它是一个关于运行的
  事实，不该挂在存储诊断的响应上。

#### 后续
- **槽位占用今天只显示活动数**：并发上限尚未生效，界面因此不画分母。上限一旦可配，这一格自动变成
  「槽位 n/N」。
- **排队中的运行今天不会产生**，界面留着它的位置：队列开闸后它会直接出现在实况区里。
- **连败次数与「已停发」标红同理**：这两样的写入方尚未存在，因此界面上一个都不会出现，
  而不是画一个恒为零的计数。

---

### 🏷️ v1.6.2 — 2026-09-06（中断的任务连处理速率都没有，那条记录是残废的）

> 服务重启会把还在跑的任务批量标成**中断**，而这类记录不显示「处理速率」这一项。当初去掉它的理由是
> 任务停在哪一秒没有任何地方记下过，与其编一个数出来不如不显示。可那个时刻其实一直被记着：进度每隔
> 一小段就落盘一次，那一列本身就是心跳——只是重启时的那一笔批量盖章把它连同结束时刻一起写成了重启
> 时刻，于是整段停机时长都落进了分母。同一版里把任务与**运行**分家时，那笔转写已改成拿心跳当结束
> 时刻；本版把速率这一项还给中断的运行：一个跑了 10 分钟、服务停了一夜的扫描，显示的是它断掉前那
> 一刻的速率，而不是六十分之一。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **中断的运行重新下发处理速率。** 分母取「最后一次心跳减开始时刻」，停机的那一段落在分母之外——
  它与完成、已取消、失败三种终态从此是同一条口径。暂停过的那几段照旧从分母里扣掉。
- **从未上报过进度的中断运行仍然不显示速率。** 它的心跳还停在开始时刻，分子与分母都是零，那是真的
  没有数据。前端在这一项缺席时照旧整格不渲染，而不是回落成 `0/min`：那看着像「一分钟一条都没跑」。

#### 后续
- **「预计剩余时间」仍然不发给中断的运行**，与另外三种终态一致：任务已经停了，剩余时间无从谈起。
  中断也仍然不是失败，可重试的判据不变。

---

### 🏷️ v1.6.2 — 2026-09-06（按下「暂停后台 IO」，任务还写着「运行中 62%」却一动不动）

> 系统里有两套互不相干的暂停。一套是每条任务自己的**暂停闸门**：任务体停在下一个可中断点，
> 状态如实变成**已暂停**。另一套挂在存储调度器上，只让**磁盘作业**在取令牌前阻塞，从不改任务
> 状态——而设置页里那个按钮走的正是后一套。按下之后盘确实安静了，任务中心却还写着「运行中 62%」，
> 进度条一动不动。术语表里也只登记了前一套，后一套一个字都没有。

#### 修复
- **暂停从此只有一个意思。** 任务中心顶部新增「全部暂停 / 全部恢复」，它把每一条运行逐个按下
  那一个暂停闸门，状态如实变成**已暂停**——不再有「运行中却不动」这一幕。
- **不可暂停的运行在界面上明说**。ComicInfo 回写这类每本书都是一次原子替换的工作没有可中断点，
  它们在列表里标着「不可暂停」，按钮旁边也写明全部暂停不影响它们。
- **「暂停原因」重新有话可说**：一条运行是被它自己那个暂停键按下的，还是被「全部暂停」按下的，
  展开详情就能看到；恢复之后这一行随即消失。

#### 改动
- **设置页里的「暂停后台 IO / 恢复后台 IO」按钮撤掉了**，对应的两个端点一并移除。存储调度器的
  后台暂停降为内部机制，只服务于「阅读时降载」——那条策略本身逐字未变。
- 任务中心顶部原先那格「后台 IO：已暂停 / 可运行」也随之撤掉：它报的是那个内部开关，
  而不是任务在不在跑。

#### 后续
- **不可暂停的运行从此真的不受暂停影响。** 存储调度器那条路本来连它们也一起挡住，这是把两套
  暂停收成一个概念的已知代价：换来的是状态不再说谎。
- **「全部恢复」认状态不认暂停原因**：单独暂停的那条运行也会被它一起放行。

---

### 🏷️ v1.6.2 — 2026-09-06（点一下重试，正在看的那条记录当场消失）

> **任务键**是任务表的主键、写入走 upsert，一个键在库里永远只有一行。上周那次扫描花了多久、
> 扫出多少、失败了哪些，重试一次就没了；同一个库的两次扫描无从对比。而用户点下重试的那一刻，
> 他刚才正在看的那条**中断**记录就消失了——重试和「删掉再来一次」在库里是同一件事。

#### 修复
- **重试是新一次运行，上一次原样留着。** 任务与**运行**从此是两个概念：任务是身份（某个目标上的
  某类工作），运行是它的一次具体执行，一次一行。任务中心因此会出现同一个任务的多条记录，
  各是一次运行，各带自己的进度、耗时与结果。
- **「因服务重启而中断」这句话，英文界面上终于是英文。** 它此前是一句写死在后端的中文，
  绕过了整套多语言，非中文用户在那里读到的是中文。同一句话此前还被同时写进「失败原因」栏，
  而**中断**并没有出错——那一栏现在是空的。

#### 改动
- **「同一件事不会同时跑两遍」改由数据库保证**，不再靠内存里的一张表判定。判据因此只有一处，
  也不再随进程重启而失忆。
- **同一个资料库的两个外部库会话不再能并发扫描或传输。** 此前它们能并存只是因为任务键里恰好带了
  会话 id，不是设计——而同一块盘上同时跑两个传输本来就在互相抢。
- **任务详情里那几个累计指标改从指标那一路读**（此前它们同时被复制成一份字符串塞在参数里）。

#### 后续
- **升级后任务清单从空开始。** 任务中心从此读新表，升级前那些历史记录不会转过来，旧表连同它们
  一起丢弃：旧表一个任务只留一行，转过来也只是给每个任务补一条孤零零的运行。资料库的扫描模式
  与间隔不在那张表里，第一个守护 tick 之后清单自己长回来，丢的只是「上次成功是什么时候」。
- **界面暂时还是一条平铺列表**：同一个任务的多条运行并排列着，两层结构与运行详情页要等后续版本。
- **全局并发上限本版不生效**，后台任务仍可同时全开；上限、排队与槽位占用一起在后续版本落地。

---

### 🏷️ v1.6.2 — 2026-09-06（任务详情里的「查看日志」，点开是空的）

> 那个按钮的实现是拿 `task_key=<键>` 在日志文件里搜子串。而全仓只有 4 处日志带这个字段，
> 而且全部是任务引擎自身的故障——落盘失败、序列化失败、panic、重试失败；任务体自己一行都不带。
> 于是它对绝大多数任务返回空列表：一次扫描为什么失败，日志文件里明明写着，就是过滤不出来。

#### 修复
- **任务体沿途的日志自动带上任务键。** 启动入口把任务键放进交给任务体的 ctx，日志这一侧包一层
  读 ctx 的 handler，在写出前把它附成属性——不必在每个写日志的地方手写一遍。资料库扫描、
  重建缩略图与刮削三类任务因此都能按自己的任务键把日志过滤出来，扫描器、元数据源与图片处理
  沿途的行一并带上。

#### 后续
- **不属于任何任务的扫描日志仍不带任务键。** 守护扫描、watcher 派生扫描与建库首扫今天不属于
  任何任务，它们的 ctx 里没有键可取。同一段扫描器代码，带不带只由这次跑在谁的 ctx 上决定。
- **写日志多了一条约定**：跑在任务体路径上的日志要用带 ctx 的调用（`slog.InfoContext(ctx, …)`
  一族）。包级的 `slog.Info` 交给 handler 的是一个空 ctx，写成那样的行取不到任务键——不报错，
  只是在「查看日志」里过滤不到。
- 资料库扫描仍会经过几行不带任务键的日志：系列统计刷新的告警，以及归档层的 RAR 条目跳过与
  ComicInfo 非 UTF-8 编码声明。它们所在的包本次没有改。

---

### 🏷️ v1.6.2 — 2026-09-06（单库刮削、AI 分组与 ComicInfo 回写，在任务中心挂错了地方）

> 一个任务作用在哪个对象上（系统 / 某个资料库 / 某个系列），从前是引擎从**任务键**的字符串里
> 猜的：任务类型名里有 library 二字就判库级、有 series 就判系列级，再把键按下划线切开、末段能
> 解析成整数就当那个对象的 id。而这三个任务的类型名叫 `scrape`、`ai_grouping`、`write_comicinfo`，
> 两个字都不带，于是它们被判成系统级、却带着一个库 id 或系列 id。资料库详情页按（作用域，id）
> 找「这个库最近一次任务」，这三条一条都找不到。

#### 修复
- **这三个任务挂回它们真正作用的对象上**：单库刮削与 AI 分组挂到那个资料库，ComicInfo 回写挂到
  那个系列。全库刮削仍是系统级——它本来就作用在整个系统上。

#### 改动
- **任务的身份由启动点声明，引擎不再反解。** 类型、作用域、作用域 id 与**变体**四项一次填齐，
  漏填是编译错误而不是一个悄悄兜底的零值。
- **同一个类型下的多条跑法由变体区分。** 书哈希重建分前台重建与低优先级回填、刮削分全库与单库，
  **重启函数**按（类型，变体）分发；重试因此回到它自己那条跑法，不再按任务键分一次。

#### 后续
- **任务键怎么拼一个字没动**，六个任务控制端点仍按它寻址。
- 升级前留下的刮削与书哈希重建历史记录没有变体可读，它们的重试按钮会消失——重试资格按当前的
  重启函数注册表现算，不照抄落盘那一列。重新发起一次即可，新起的任务不受影响。

---

### 🏷️ v1.6.2 — 2026-09-06（五个后台任务的详情里，那块并发徽章报的是别的任务的数）

> 「有效 worker 数 / 归档打开并发 / 存储档位 / 卷」这块徽章是给**资料库扫描**设计的：它答的是
> 「扫这条库路径会起几个 worker」。但文件身份重建、低优先级哈希回填、KOReader 书籍指纹重建、
> KOReader 匹配刷新、缩略图重建这五个任务也各带了一块——取的是全局默认存储策略加当前扫描档位，
> 算的仍是「假如现在扫一次库会起几个 worker」。这五个任务前四个是逐本顺序循环，一次只有一本书在
> 读盘，任何 ≥1 的并发上限都约束不到它们；缩略图重建虽然驱动扫描，但它逐库扫、每个库用自己的策略，
> 而徽章上钉死的是全局默认那一份，只有在没有任何按库策略条目时才碰巧对上。

#### 改动
- **这五个任务的详情里不再显示并发徽章。** 报的数字没有对应的实物，撤掉比报一个错的强。资料库扫描
  与系列扫描两处逐字不变——它们传的是真实库路径，那个数就是扫描器真会起的 worker 数。

#### 后续
- **这五个任务并不是没人管着。** 它们的读盘一直由**磁盘作业**按工种裁定上限（归档打开／哈希／封面
  三项），撤掉的只是那块与它们无关的扫描徽章。本次没有改动那条通路。
- 有效 worker 数从此只有一份公式，由扫描器导出，任务面板调它而不是照着复述一遍。两份实现此前逐条
  等价，但没有任何东西守着这条等价：哈希收窄的判据一旦改口径，复述的那份不会跟着变，面板照旧报旧数，
  两边都不报错。
- 缩略图重建的「逐库各报各的上限」不在本次范围内：任务声明在起跑那一刻就把上限快照下来，没有
  运行期更新的通路。

---

### 🏷️ v1.6.1 — 2026-09-05（英文界面上，只有一本书的系列写着「1 books」）

> 复数守卫是按**写法**判的：凡是词条里出现字面 `{{count}}` 就要求写成 `one=…|other=…` 模板。
> 可计数的变量并不都叫 count——`{{books}}`、`{{pages}}`、`{{groups}}`、`{{volumes}}` 这一整类它一条
> 都看不见，于是「1 books」「1 vols · 1 books」「1 pages in total」照样渲染到界面上。
> 中文那侧的禁用词守卫用的是纯子串匹配，「动态规则合集」在「动态」与「合集」中间插一个字就绕过去了。

#### 修复
- **复数守卫改看渲染结果。** 把每条英文词条的所有插值变量填 1，交给真正的翻译函数渲染，结果里出现
  「1 加可数名词复数」即变红。判据从此与变量名无关，新增词条默认落进守卫；不修的必须按 key 登记
  理由，且登记项若不再命中也变红——清单不会悄悄失效。
- **一条文案里的多个计数各自变形。** 整条 `one=…|other=…` 模板只认 count 一个变量，而「1 groups,
  1 books total」这类有两个独立计数。新增行内写法 `{{名字#one=…/other=…}}`，各按自己的值选形态；
  段间用 `/` 分隔，避开模板本身的 `|`。取数前剥掉千分位，因此传格式化字符串的调用点一处没改。
- **比值按分母定形态**：「Read 1 / 1 book」——英语里 `X / Y` 的单位跟着分母走。
- **中文禁用词改按可插字的形态判**，「动态…合集」这类复合词写成带间隔的模式；「宇宙」「范围」这类
  要看上下文的按 key 登记豁免并写明理由，不一刀切。
- **英文侧「dynamic smart collections」收敛为「smart collections」**：dynamic 与 smart 语义重复，
  而智能书架的英文名就是 Smart Collection，中文侧已归位，英文一并对齐。

#### 后续
- 豁免里那张「以 s 结尾却不随数变形」的词表（series、progress、status 等）是按词收的。将来文案里
  出现别的第三人称单数动词会误红一次，加词即可——这是判据默认拦截换来的代价。
- `series.header.volumeSummary` 与 `seriesSummary` 在前端查不到调用点，疑似死词条；本次只改对了
  它们的复数形态，没有删除。

---

### 🏷️ v1.6.1 — 2026-09-05（任务中心里列着的那条任务，点重试说不存在；清掉的任务刷新又回来）

> 后台任务的编排上有四处各漏了一条。重试的库回退把「按任务键找那一条」写成了「搜一把再从前 20 条里挑」，
> 任务键互为子串时目标被同族键挤到页外；「清除终态任务」与异步落盘各走各的，一批已经换出待写集合的快照
> 会把刚删掉的行写回来；任务列表的筛选谓词只判了「只在内存里」那一支，被内存快照盖过的库记录一条都没判；
> 停机时先放行全部暂停闸门、再逐个取消 ctx，两段之间被放行的任务拿着还没取消的 ctx 回去干活。

#### 修复
- **重试的库回退改成按任务键的身份查找。** 不再设页大小，能不能找到与同族键有多少条无关：
  `scan_series_1` 之于 `scan_series_1xx`、`scan_library_` 之于 `cleanup_library_` 这类互为子串的键之间，
  重启后满屏的中断任务点哪条都能重试，不会再收到「任务不存在」。
- **清除与异步落盘串到同一条线上。** 清除先清内存与待写集合，再等在途那批写完才删库。删掉的行此后
  不会被写回来，用户刷新一下不会又冒出几条刚清掉的任务。
- **任务列表的五条筛选谓词收进一处，在合并之后统一判一次。** 库记录被内存快照盖过之后同样要过筛选——
  按「已完成」筛不会再混进正在运行的任务；将来加一条筛选条件也只有一处要改，两支不会再分叉。
- **停机改成逐个任务「先取消、后放行」，与单任务取消同一个顺序。** 「全部放行」与「全部取消」之间
  那段窗口没有了——那期间被放行的暂停任务能过可中断点、取存储令牌、跑完一整个任务体，任务越多窗口越宽。
- **改名重连的清理用例不再看机器快慢。** 「扫描去抖窗口持续后移时清理不抢跑」这条子用例靠的是真实墙钟：
  后台协程要比 tick 更快地刷新去抖窗口，再跟一个 500ms 的实时窗口竞速。负载一重协程被饿着，用例就报
  「清理抢跑了」——那是机器慢不是代码错。现在时刻由用例给、每一拍也由用例驱动，判据只看派发逻辑。

#### 后续
- 重试的库回退仍是 `LIKE %key%` 回来再逐条比对：任务筛选没有「按键精确匹配」这一条，要加它得同时动
  `TaskFilters` 与那条 SQL。命中量由「一个任务键在库里只有一行」约束住，回来的只是那几条兄弟键。
- 清除在等在途落盘写完期间占着落盘那条线，最多多等一个落盘批次；任务表的锁不受影响，进度回调与任务
  列表照常。

---

### 🏷️ v1.6.1 — 2026-09-05（同一个系列，资料库页说最近读的是第 1 卷，看板说是最后一卷）

> 「这个系列最近读的是哪一本」有两套实现：资料库页的「最近阅读的系列」用窗口函数按阅读时间取每个
> 系列的第一行，看板与系列页的「继续阅读」读派生表里存好的那一本。后者的排序末位收在书 id 上，
> 前者只按时间排。而「把整个系列标记为已读」只取一次当前时间、整批共用，时间戳因此必然打平——
> 打平之后前者由查询计划挑一行，两处于是对同一个系列给出不同的书。

#### 修复
- **两条按时间取最近一本的窗口排序补上末位唯一键。** 全局进度与每用户进度各一条，都收在书 id 上，
  与派生表那一侧同一个口径：整系列标记已读之后，两处一致指向最后一本。
- **顺带补齐健康报告的「最近一次任务」。** 同样是窗口取第一行，而任务的 updated_at 只有秒精度，
  同一秒内的多条任务此前由查询计划挑一条；末位改为跟任务中心列表一致收在 sequence 与主键 key 上。
- **「最近阅读的系列」这份列表本身也补了末位键。** 整库标记已读会让所有系列的时间戳一起打平，
  卡片顺序与 LIMIT 截断此前都是任意的。
- **守卫扩到窗口函数。** 分页那套守卫只扫 `LIMIT ? OFFSET ?`、且只看外层排序，看不见子查询窗口里
  的排序键。新增一条扫 `sql/query.sql` 与包内手写 SQL 的用例，要求每个窗口的 ORDER BY 以唯一键收尾，
  允许的唯一键逐个登记——「在分区内唯一」静态判不出来，只能由人写下来。

#### 后续
- 末位键取的是书 id（入库顺序），不是卷序 `sort_number`。两套实现现在一致，但「最后一本」严格说是
  「最后入库的一本」；重扫或补卷之后二者可能不同。
- 「整系列标记已读」仍然整批共用一个时间戳，没有改成逐本递增。逐本递增会编造一段没发生过的阅读
  时间线，而且 KOReader 同步、离线补传与迁移仍会送来打平的时间戳——末位键是必需的那一半。

---

### 🏷️ v1.6.1 — 2026-09-05（默认的「只填空字段」，永远清不掉带标题的提案）

> 审阅收件箱批量处置的默认模式是「只填空字段」。对一个刚扫进来、什么都没填的系列点下去，简介、
> 出版社、状态、评分、标签、作者六个字段都写进去了，这条提案却以「部分应用」留在收件箱里、只剩
> 标题一行；再点一次得到「无变更」，怎么点都清不掉，用户只能改用「全部应用」或者拒绝它。根因是
> 标题的「当前值」为了展示会在标题列为空时回落到系列名（扫描给的目录名），判「空不空」也用了同一
> 份值——标题于是恒为非空，而几乎每条刮削提案都含标题。

#### 修复
- **「空不空」只认系列的标题列，目录名不算。** 展示与判空分成两个口径：列表里那一格仍回落到目录名
  （总得有一行字给用户看），裁决只认真正写进标题列的内容。一个全新系列的提案现在一次就能全部应用
  并关单，不会再留一行标题挂在收件箱里。
- **想让目录名一直当标题的，仍由锁定字段挡住。** 锁了标题的系列，标题连队都不入，其余字段照常补齐；
  手工填过标题的系列，这个模式照旧不碰它。

---

### 🏷️ v1.6.1 — 2026-09-05（切了资料库、换了清单，界面上列的还是上一个的东西）

> 「换选中项就重新取数」这个形状在前端出现了十几处，每处各自手写世代号，于是漏得五花八门：整理工作台
> 一道防护也没有；阅读清单只护住了成功那条；两个审阅收件箱护了成功、漏了失败，而失败那条恰好会清空
> 列表；智能视图的列表连响应属于哪个资料库都不复核。慢网下用户看到的是同一件事——界面上的标题、下拉框
> 是新选的那个，底下列的却是上一个的内容，且没有任何报错。

#### 修复
- **世代号收进 `useLatestRequest` 这一个产地。** 它把成功、失败、收尾三条路径一起把关：`run` 领一个新
  世代并作废在飞的旧请求，`follow` 只跟当前世代（会被后发的作废，但不作废别人），`invalidate` 用在
  选中项被清空、没有后继请求的地方。调用方写不出「护了 `then` 忘了 `catch`」的形状，转圈也只由当前
  世代关掉——迟到的失败提前关掉新请求的转圈同样是串台。失败之后显示什么仍由各处自己定，四处的语义
  本就不同。
- **整理工作台换资料库时，先丢掉上一个库的报告，迟到的响应整份作废。** 连切两个库不会再出现「下拉框
  写着甲库、列表列的是乙库的问题」。失败不清空——可见性与聚焦触发的重取失败时，当前库那份仍然是真的。
- **阅读清单右栏的失败路径补齐。** 切清单当场清空右栏，取不到成员时落到空列表加一条报错，不再把上一个
  清单的系列原样留着冒充新清单的成员，也不再往控制台扔一条没人接的 rejection。
- **两个审阅收件箱的失败路径认世代号。** 换了资料库或关键词之后，旧条件那份请求失败只清它自己那一代；
  新条件已经取回并渲染出来的提案不会被整份抹掉，界面不会毫无征兆地退回「当前没有待审核的…」。
- **智能视图列表不再跨资料库串数据。** 路由是 `library/:libId`、组件不卸载，展开面板后立刻切库时，甲库的
  响应不会写进乙库的面板，套用一条也就不会把甲库的筛选条件打到乙库的网格上。「只取一次」按资料库各记
  一次，切回去重新展开会再取。
- **顺带收掉三处同形的缺口**：标签与作者的联想取数各记一个世代号（250 毫秒防抖挡不住在途请求）；外部库
  会话的轮询响应回来时若已换库就丢弃；智能书架的快照预览在防抖窗口内改名字时，先发的那份预览不再盖掉
  后发的，转圈也不再被它提前关掉。

#### 后续
- 已经写对的那几处（`useLibrarySeries`、`useCollectionSeries`、`useSeriesContext`、`useSeriesScraping`、
  任务中心与日志页、阅读器的系列上下文）仍是各自手写的世代号，本轮没有一并迁到 `useLatestRequest`。
- 智能视图面板开着切资料库时，只会用该库自己的本地缓存填上，服务端列表要等折叠再展开才重取。

---

### 🏷️ v1.6.1 — 2026-09-05（选了 AI 放大或换个重采样滤镜，画面没变，还每页多损一次画质）

> 图像管线有两处「声称做了、其实没做」，同一个根因：缓存键与 ETag 编码的是「请求了什么」，
> 而不是「实际做了什么」。选了 waifu2x 或 realcugan 而引擎没装、不在 PATH 或跑挂了时，服务端不报错，
> 交出一张没放大、却又被重新有损编码过的图，并按 AI 的缓存键存进内存 LRU 与磁盘缓存；ETag 由同一个键
> 导出，用户后来把引擎装好，凡是看过的页浏览器直接 304，永远还是那张没放大的图。另一处是高分屏 +
> 适应宽度或条漫：档位会取到 2048 或 3072，而漫画页原宽通常 1600 上下，缩放库在这一档不放大、原样
> 返回，随后却仍按 format 重编码一次（原始格式这一档落到 JPEG 质量 85）。用户把六个重采样滤镜挨个
> 选一遍，画面逐字节完全一样，还每页白丢一次画质、白付一次完整解码 + 编码，并把整页大小的文件写进
> 磁盘缓存。

#### 修复
- **AI 放大没做成必须说出来，不再吞成成功。** 引擎不可用时交出源字节而不是一次有损重编码，并把没能
  应用的滤镜名报给 HTTP 层：这份字节不进内存 LRU 也不进磁盘缓存，ETag 另算一份，响应带上
  `X-Image-Fallback`。引擎装好之后，看过的页会真的重新取一次。没有改成报错——AI 放大是增强而不是
  必需，整页加载失败比看到一张没放大的图更糟。用户显式点的格式、质量、裁切与滤镜不是一回事，
  AI 那一步塌了它们照做，但这一趟仍然不算 AI 产物。
- **档位够不着源图时整条管线跳过，按原始字节透传。** `fit=inside` 是「框」语义：框装得下源图就不放大，
  六个插值核本就无从生效，此时解一次码再编一次码只是白丢画质。封面与缩略图不带 `fit=inside`，走的是
  「画布」语义——目标尺寸就是输出尺寸，比源图大也照样放大，这条短路认不到它们。
- **透传的结果不进缓存。** 不论是框够不着源图，还是目标格式本就与源一致，交出的都是整页原图的副本，
  存下来只是白占内存与磁盘，而页图缓存本就只该收派生图。
- **处理失败回退原始字节那条路同样另算 ETag。** 临时错误恢复之后，浏览器不会再拿旧 ETag 一直 304。
  回退分支的身份要出图之后才算得出来，因此条件请求在出图之后再判一次，至少不把整页字节再发一遍。
- **缓存版本号递增到 v4**：存量条目（含已被污染的那些「按 AI 键存的非 AI 图」）整体失效、重算一次，
  旧文件由 `enforcePageCacheBudget` 按最旧优先回收；等不及的用管理端「清空页缓存」立刻抹掉。

性能账如实记（Apple M1，1600x2300 的页取 `w=3072&fit=inside&filter=lanczos3`，冷缓存单次请求）：
PNG 页 339.5ms → 23.2ms、单次分配 35.1MB → 8.9MB；JPEG 页 230.9ms → 21.6ms、21.5MB → 8.2MB。
两档都回到了不带任何参数的原始字节透传基线（PNG 23.3ms、JPEG 21.5ms）。真正缩得进框的档位一分钱没省，
成本仍是 f9141d9 记的那一档。

#### 后续
- 阅读器界面不提示「你选的 AI 放大这次没生效」，只在响应头与服务端日志里说。每页弹一次是噪音；要提示
  该由设置面板在检测到引擎不可用时统一给，那是另一条。
- 透传的响应仍按请求参数导出 ETag，因此换个滤镜浏览器会重下一份逐字节相同的图。要免掉这次重下，得让
  304 的判据一律等到出图之后再算，本轮只对回退分支这么做。

---

### 🏷️ v1.6.1 — 2026-09-05（转个屏或拖一下窗口，正在看的那一页就永久转圈）

> 阅读器按显示尺寸的档位向服务端要图，档位随窗口尺寸、适应模式、双页、条漫/翻页而变。页图缓存却把
> 档位无条件算进自己的身份，而档位只有选了六个重采样滤镜之一时才会写进请求地址——默认滤镜下档位一变，
> 整份缓存连同 Object URL 一起清掉，换来的却是一模一样的地址，白清一轮。清空又挂在页面层的一条 effect 上，
> 注册在预热当前页那条之后：同一轮里先预热、后清空，当前页刚发出的请求被判成迟到丢弃，此后再没有任何
> 依赖变化会把它补发。用户看到的就是转屏、拖窗口跨过 256 的倍数、进出全屏、切适应模式、切双页、条漫与
> 翻页互切之后，正在看的那一页一直转圈，后面几页反而有图（它们压在 300 毫秒的定时器里，在清空之后才跑），
> 只有手动翻一页才恢复。条漫下不白屏，但整屏的图会从本地 blob 退回网络地址重下一遍。

#### 修复
- **缓存的身份就是请求地址。** 地址里的 query 只有一处产地，缓存换不换以它的结果为准，而不是以「哪几个
  参数变了」为准。档位、画质这些只在某些滤镜下才进地址的参数，因此不会在其余滤镜下凭空作废一整份缓存。
- **作废在取缓存那一刻当场完成，而不是靠一条 effect 去清。** 它因此是「当前状态的函数」：调用方一拿到某本
  书的缓存，里面的条目必定属于当前参数，谁先谁后跑都收敛到同一结果，也就不存在与预热抢跑的可能——下次
  有人在中间插一个 hook 也不会把顺序改坏。撤销 Object URL 与清空显示中的地址同处一次提交，不会留下指向
  已撤销地址的 `<img>`。
- **代际按书各算。** 共用一个计数器时，预加载下一本书触发的作废会把当前这本刚发出的请求也判成迟到，
  换一条路复现同一个永久转圈。
- **跨系列换书时，新系列的上下文还没回来就先把上一个系列的书丢掉。** 两个系列都有「第 1 卷」时（极常见）
  交集非空，顶栏的卷内章节列表在整段请求期间都亮着，点进去跳到另一个系列的书。

#### 后续
- 参数真的换了一套时，当前页仍会闪一下转圈——那一页的字节确实变了，必须重取。把旧图留到新图到达再撤销
  可以免掉这一闪，代价是多留一代 Object URL 活着，本轮取简单的那一侧。
- devicePixelRatio 变化（把窗口拖到另一块缩放比例不同的屏幕上）不触发换档，那是另一条，本轮不动。

---

### 🏷️ v1.6.1 — 2026-09-05（普通账号还能从另外三处读端点拿到服务器上的绝对路径）

> 上一轮只堵了 `/api/libraries` 一扇门。资料库路径是书籍路径的前缀，而 `/api/books/{seriesId}`、
> `/api/book-info/{id}`、`/api/series/{libraryId}`、`/api/series/info/{id}`、`/api/series/search`、
> `/api/series/{id}/context` 这些端点把数据库整行直发，行里带着 `path`；`/api/books/duplicates`
> 连同体积与 file_hash 一起发，界面上它只给管理员，后端却按「读方法一律放行」放行了任意账号；
> OPDS 资料库列表每个条目的描述文字直接就是宿主机绝对路径，任何站点账号在阅读器里打开就能看到。
> 一个只该看漫画的普通账号据此能还原出服务器上完整的目录结构。

#### 修复
- **净化改在 JSON 出口统一做，不再逐个端点记得裁。** 非管理员的响应一律先过一遍按角色的净化，
  路径字段值裁掉、字段留着；能不能保留由鉴权中间件在识别出管理员时打的标记决定，拿不到标记
  （首启直通、阅读协议、直接调处理器）一律按普通用户处理。新增端点因此默认就是安全的——这次的
  缺口正是「逐个 handler 裁、漏挂一处」造成的。前端契约与 `cmd/tsgen` 的生成物都不变。
- **重复文件列表整条端点收成管理员专属。** 它本就是管理员的去重工作流：要按绝对路径 + 体积 +
  file_hash 判断留哪一份，写侧「移除书籍」早已是管理员专属，读侧不得更宽。管理员照旧看得到路径，
  面板不受影响。
- **OPDS 资料库列表的描述文字换成系列数。** 单纯置空会让每个条目空着一行；OPDS 只有阅读这一种
  用法，路径对读者没有用处，系列数对管理员同样是这张列表上最有用的信息，两种角色不分叉。
- 另加一条清扫用例遍历路由树上**全部** GET 端点，用普通账号各请求一次，断言响应体里不出现宿主机
  路径。漏挂一处不会再无声通过。

#### 后续
- 整理页的健康问题列表对普通用户回显路径，是现行的可见行为（非管理员分支里就在渲染），改动需要
  产品裁决，本轮原样保留。读不到字节时的错误提示里的路径同理——它要说清「是哪个盘掉了」。
- SSE 订阅的角色在建连那一刻定死，管理员降级后旧连接仍会收到管理员帧，那是另一条，本轮不动。

---

### 🏷️ v1.6.1 — 2026-09-05（写回 ComicInfo，把 ComicInfo.xml 放在子目录的归档里原有的字段抹掉了）

> 读取与回写对「这本书的 ComicInfo 是哪一条」给的答案不一样：读取按文件名匹配、任意层级都认，
> 回写只认根目录那条全名相等的。ComicTagger 与若干打包工具会把它放在 `Scans/ComicInfo.xml`——
> 这种归档回写时没有基底可合并，于是从一份空文档开始，结果另存成根目录的第二份 ComicInfo.xml，
> 而读取又优先根目录那份。用户视角下 Characters / Year / ScanInformation / AgeRating 连同原本的
> Series 一起消失，归档里则悄悄多出一份。回写是就地改写且不留备份，这些字段只能从原始文件拿回。

#### 修复
- **回写认读取选中的那一条，并把合并结果写回它所在的路径。** 判据统一到读取那一侧，而不是反过来
  把读取收紧成只认根目录：收紧会让本来能读出内嵌元数据的归档突然变成「这本书没有元数据」，那是把
  一个丢部分字段的问题换成一个丢全部字段的问题。归档里一条都没有时，才在根目录新建。
- **多条命中时的取舍是确定性的**：层级浅的优先（根目录那条总是胜出），同层按名字字典序。判据不看
  归档里的条目顺序——同一份归档换个工具重打包，顺序就变了，选中的条目会跟着变。
- **不是基底的那些同名条目原样留下，不删也不改。** 本项目没有依据判定它属于这本书还是随卷附带的
  别的东西；删除不可逆也没有备份，而留着最多是多一份陈旧副本，读取与回写认的始终是同一条。
- **大小写变体按原名写回**：`scans/comicinfo.XML` 仍是那个名字，不会被改名成规范拼写而多出一份。

#### 后续
- 已经被这个问题改坏的归档不会自动复原。它们现在是「根目录一份新的、子目录一份原始的」，读写都认
  根目录那份；把根目录那份删掉，子目录里的原始元数据即可重新生效。
- rar/cbr 的读取在多条命中时取流里的第一条，与 zip 的浅层优先不完全一致。RAR 是前向只读流，无法先
  枚举再挑选；它不可写，不存在读写各挑一条而写岔的风险，故本轮不动。
- 回写仍不留备份，与上一轮的判断一致。

---

### 🏷️ v1.6.0 — 2026-09-03（阅读器的六个重采样滤镜真正生效：把显示尺寸下发给服务端）

> Lanczos3 / Bicubic / Mitchell / Lanczos2 / B-Spline / Catmull-Rom 是缩放用的插值核，不是一次独立
> 操作。上一版已经把「有核无尺寸」识别成无操作、改回原始字节透传，代价是这六项选下来画面确实完全一样。
> 缺的那一环是目标尺寸——只有浏览器知道容器多大，服务端补不出来。这一版把它补上：阅读器按适应模式
> 算出目标尺寸并下发，服务端在「原图 → 目标尺寸」这一大步上真正跑重采样，插值核的差别落到字节上。

#### 新增
- **阅读器按适应模式下发目标尺寸**：适应宽度只发宽、适应高度只发高、适应屏幕两条边一起发（服务端按
  框等比缩，不拉伸也不放大）；条漫按宽铺满，只发宽。原始尺寸不缩放，因此不发尺寸——那一档下这六个
  滤镜本就无事可做，设置面板会直接说明并指路到三个适应模式。
- **尺寸按 256 的倍数向上取档**：容器 1100 与 1250 都请求 1280，命中同一份缓存；图略大于显示尺寸，
  浏览器再做一次小幅缩小，画质损失可忽略。高 DPI 屏按物理像素要图，DPR 采纳上限 2、单边上限 3072。
- **档位化在服务端再夹一次**，缓存键记的是取档之后的尺寸：目标尺寸是外部输入，不能只信前端，否则同
  一页会在每个窗口宽度上各留一份缓存。
- **`fit=inside` 这一档的语义是「框」**：等比缩进框内、不放大。封面与缩略图不带它，仍按画布精确缩放。
- 顺带修好 B-Spline 与 Catmull-Rom 只给一条边时交出整页空白——底层的 Fit 对缺边直接返回空图，另一条
  边现在按源图纵横比补齐。
- 代价如实记账（Apple M1，1600x2300 的页，取 1280 档，冷缓存单次请求）：PNG 页 22.7 ms → 339.7 ms，
  JPEG 页 20.9 ms → 213.6 ms。只有选了这六个滤镜之一才付；同一页同一档第二次起走缓存。

---

### 🏷️ v1.6.0 — 2026-09-03（普通账号打开侧边栏，就拿到了服务器上每个资料库的绝对路径）

> `/api/libraries` 对已登录用户一律开放——普通账号的侧边栏、仪表盘、整理页都靠它拿资料库的
> id 与名字。但响应里还带着 `path`，那是**宿主机上的绝对路径**：一个只该看漫画的账号据此就能
> 拼出服务器的目录结构。守卫没漏挂，漏的是字段这一层。

#### 修复
- **`path` 按角色裁掉**：只有管理员拿得到真值——新建/编辑资料库本就是管理写，编辑弹窗要把它填
  回去；普通用户界面一处都不读它。字段本身保留并置空，前端契约不变。取不到用户时按普通用户
  处理，与事件流同口径。

---

### 🏷️ v1.6.0 — 2026-09-03（OPDS/Mihon 搜索翻页，同名系列可能重复出现或整本消失）

> 协议搜索的两条分页查询以「标题（不分大小写）」收尾排序，末位没有唯一键。同名系列之间谁先谁后
> 由查询计划决定，翻页就可能在页边界重复或漏掉条目。现有的守卫用例只扫 `sql/query.sql`，
> 而这两条是 Go 里的内联字符串；另一条手写守卫的覆盖面写的是「两处」，包里实际有四处。

#### 修复
- **两条查询的 `ORDER BY` 补上 `s.id` 兜底**，排序恢复全序。
- **守卫用例改成扫源码**：包里每一处 `LIMIT ? OFFSET ?` 都被找出来核对末位唯一键，覆盖面从两处
  扩到四处；排序由 Go 函数拼出的那些必须登记后逐一过子句，新增一处却不登记就直接变红。

---

### 🏷️ v1.6.0 — 2026-09-03（在任务中心搜索框打「scan」，四个字符发了四次请求，结果还可能是「sca」的）

> 任务中心与日志页的搜索框每敲一个字符就发一次查询（日志页每次还带 `limit=300`），慢网下响应
> 乱序时，最后落地的可能是半截关键词那一次的结果，而输入框里已经是完整的词。附带地，任务中心
> 15 秒轮询的定时器随取数函数身份不断重建，打字期间永远不到点。
>
> 两处 UI 本来就摆着回车与「查询」/「刷新」按钮——本意是打完再查。

#### 修复
- **改成按需查询**：输入框里的内容与生效条件分开存，只有回车或按下按钮才提交。任务中心的
  「目标 ID」输入框同理。SSE 增量帧也按已提交的条件判去留，与列表里那批任务同一把尺子。
- **两处取数都加世代号**：响应回来时世代号对不上就整份丢弃，迟到的旧结果盖不掉新结果。

---

### 🏷️ v1.6.0 — 2026-09-03（连点两个阅读清单，标题是新的、列出来的是上一个的系列）

> 阅读清单切换后的取数没有任何防护：没有世代号、没有 AbortController、没有 cleanup。慢网下快速
> 连点两个清单，先发的响应后到就会盖掉已经切过去的那一份。合集页右栏是同一个交互形状，那边做了
> 世代号，这边没有。
>
> 阅读器里另有一处形状不同但症状相似的：取系列上下文的请求**在发出之前**就把「已经取过这个系列」
> 写死，失败路径不回滚。于是碰上一次网络抖动之后，同一系列内再怎么换书都不会重取，顶栏的章节
> 列表按钮永久消失，直到整页刷新——且没有任何报错。

#### 修复
- **阅读清单右栏照合集页的形状加世代号**：整份覆盖右栏的两条取数（切换清单、加完系列后的重取）
  都只认最新一次的响应。
- **阅读器的系列上下文标记兼作世代号**：取失败时退回标记，同一系列内换一本书就会重取；响应回来时
  系列已经换过则整份丢弃。

---

### 🏷️ v1.6.0 — 2026-09-03（一次扫描失败，侧边栏任务气泡画着绿色对勾说「所有任务已完成」）

> 资料库扫描失败后，收起的任务气泡显示**绿色对勾 + 「所有任务已完成」**——不展开就以为一切正常。
> 只要气泡里已无活动态任务、且剩下的终态里有一个不是「完成」，终态气泡那 20 秒存活期一直是错的。
> 反过来把唯一一个任务暂停掉，折叠条又说「1 个任务进行中」并持续转圈，展开后同一个任务却标着
> 「已暂停」，同一处 UI 自相矛盾。
>
> 折叠条只按「有没有活动态任务」二选一：有就转圈报数，没有就绿对勾报「已完成」，四种终态不作区分。

#### 修复
- **折叠条先看活动态、再按严重度收口。** 还有活动态任务就报活动态计数；都进了终态就在
  失败 > 中断 > 已取消 > 完成里挑一种作结论，只有全是「完成」才画绿对勾。图标改与列表条目
  共用一套：终态各画各的，活动态里没有推进中的（全被暂停）改画暂停符——转圈表示还在推进。
- **文案改口径。** 活动态含运行中、已暂停、取消中三种，「进行中」是它的禁用词，英文 running
  更是「运行中」这一个状态的名字（气泡展开后它就译作 Running）。改称「N 个活动任务」/
  「N active tasks」。清空按钮的中文同理改「清除终态任务」——它清掉的是四种终态，不止「已完成」。

---

### 🏷️ v1.6.0 — 2026-09-03（英文界面上，「1 day」紧挨着「Longest streak 1 days」）

> 统计页同一张卡的上下两行，大字写「1 day」、小字写「Longest streak 1 days」；仪表盘同一个
> 活跃天数，热力图标题是「Active 1 day in the last 7」，卡片副标题却是「Active 1 days in the
> last 7」。藏书数、字段数、合集数、端点数……凡是数值为 1 的地方都在照复数渲染。
>
> 复数模板（`one=…|other=…`）这套机制是有的，但 94 条带 `{{count}}` 的英文词条里只有 9 条用上了。

#### 修复
- **45 条计数后面跟可变形名词或动词的词条迁移成复数模板**，覆盖排查里点名的全部「1 books」式渲染。
- **另 40 条按两类留在原样**：series 这种英语单复数同形的名词，以及计数后面根本没有可变形词的
  （滑块与设置项的当前值、以形容词或过去分词收尾的）。两类都写成用例里的具名清单，逐条记下理由。
- **加守卫用例**：凡带 `{{count}}` 的英文词条都必须是合法复数模板，例外只能来自那两张清单；
  清单里的 key 消失、或反过来写成了模板，同样变红。将来新增词条漏写模板不会再溜到界面上。

---

### 🏷️ v1.6.0 — 2026-09-03（同一个资料库，界面上有「资源库」「书库」「资料库」三种叫法）

> `CONTEXT.md` 定的词是**资料库**，中文界面上却是 106 处「资源库」、3 处「书库」、2 处「资料库」；
> **智能书架**在界面上一律叫「智能合集」（禁用词），而同目录的代码注释用的是「智能书架」；
> 审核中心的说明把**提案**与**候选**正好用反了——元数据变更建议就是提案，AI 分组给出的合集成员
> 建议才是候选，文案却写成「集中处理元数据候选和 AI 分组提案」。

#### 修复
- **资料库归一。** 「资源库」「书库」全部改为「资料库」；其中的「外部资源库」改为 `CONTEXT.md`
  的**外部库**，而不是顺手改成「外部资料库」——外部库不在任何资料库目录内，本来就是另一个词。
- **智能书架归位**：来源标签、编辑与删除弹窗、快照说明与空态一并改口；顺带把 collections 目录里
  几处还写着「智能合集」的注释对齐。
- **提案与候选各归各位**：审核中心说明改为「集中处理元数据提案和 AI 分组候选」，元数据审核页的
  「元数据候选」改为「元数据提案」，系列详情对照列的「建议值」改为「提案值」。
- **加守卫用例**：中文词条里出现「书库」「资源库」「智能合集」「动态合集」「进行中」即变红。
  「建议」「候选」要看上下文，不一刀切。

---

### 🏷️ v1.6.0 — 2026-09-03（阅读器里换本书，离线面板还挂着上一本的下载态）

> 点「缓存本书」下载一本长书，然后继续往下翻——翻到末页会自动跳到下一本，也可以从卷内章节列表
> 直接切。切过去之后新书的离线面板写着「正在缓存…」，分子是**上一本**的已下载页数、分母却是新书
> 的总页数，进度条给出一个毫无意义的百分比；「缓存本书」与「移除」两个按钮全部禁用，一本长书下完
> 要几分钟，这几分钟里用户对当前这本书什么也做不了。上一本的下载失败（配额不足、页图 404、
> 会话过期 401）时，错误红字也挂在新书的面板上。
>
> 下载态各存一份单值，只有写回缓存状态那一处比对了「现在读的还是不是发起时那本」。

#### 修复
- **下载态与删除态按书分格存**：面板读的是当前这本书那一格，换书之后新书的面板是干净的；
  切回原来那本仍看得见它在下载、下到第几页，失败的红字也还在它自己那儿。下载在换书后继续跑完
  是有意的——用户点「缓存本书」要的就是它下完，所以「换书就清空」是另一种撒谎。
- **读回离线状态也认发起时那本书**：A→B→A 快切时先发后回的那次不会再拿别的书的状态覆盖当前这本。

---

### 🏷️ v1.6.0 — 2026-09-03（离线书架上连删两本，删掉的那本会爬回来；删除途中下好的书反而消失）

> 在离线书架上点完第一本的删除、紧接着点第二本，刷新后其中一本又回到列表里，写着「0%，0 / N 页」，
> 点「打开阅读器」却什么也读不到——盘上的字节已经删干净了，索引里却留着完整的 `urls` 与下载令牌。
> 反过来，删除某本书的这段时间里另一本刚好下载完，那本下好的书会从书架上凭空消失、字节却留在盘上：
> 「缓存大小」照样有占用，而「清空离线缓存」因为书目为空是灰的，用户只剩显式登出这一条出路。
>
> `deleteOfflineBook` 在开头定格了一份书目索引的快照，删字节要跨好几段 await，收尾又把这份过期
> 快照整份写回去——期间别的书的删除与下载收尾全被盖掉。删一本几百页的书要几百次 `cache.delete`
> 加一次全量扫描，窗口是几百毫秒到秒级。

#### 修复
- **删除只改自己那一格**：字节删完之后，读索引、摘掉这本书、写回连成一段没有 await 的同步动作，
  与下载收尾同一条口径。顺序也钉死为「先删字节、后摘索引」——反过来的话，字节删到一半失败就留下
  索引说没有、盘上还在的孤儿，那时这本书在书架上已经看不见，单本删除再也够不着它；而这个顺序下
  失败只是「删了一半」，书还在书架上，用户能再点一次。
- **孤儿字节有了回收入口**：「清空离线缓存」的可用与否改看盘上实际占用，而不是书目条数；书目为空
  而字节仍在时，空态里直接说明还留着多少、该点哪里回收。
- **一次只准删一本**：书架上的删除按钮改成只要有删除在跑就全部禁用，不按各自那本单独判。

---

### 🏷️ v1.6.0 — 2026-09-03（AI 分组的候选合集里删过一个系列，这条候选就再也应用不了）

> 审阅中心里点「应用此合集」只换回一句「服务器错误」，反复点都一样；点整条审阅的应用同样 500，
> 而且这条审阅里其他本来没问题的候选合集一条都建不出来。用户唯一的出路是驳回。
>
> 触发条件是审阅生成之后、应用之前，候选点名的某个系列从库里消失了——重扫清理会这么干。
> `ai_grouping_review_collections.series_ids` 是一串裸 ID，没有外键，那些悬空 ID 插进
> `collection_series` 就撞上 `series` 外键（`INSERT OR IGNORE` 不抑制外键错误），整个事务回滚。
> 读侧早把「系列已被删除」当正常情形跳过，写侧却撞外键。

#### 修复
- **应用时在事务内滤掉已被删除的系列**，用剩下的建合集——与读侧口径一致。
- **一条候选的系列全没了就不建空合集**：单条应用回 409 并说清缘由，这条候选留在待应用等用户驳回；
  整批应用只跳过它自己，同一审阅里其他候选照建，审阅也因此不收尾；整批一条都建不出来时回 409。
- **候选合集的 `series_ids`、`series` 与 `series_count` 三者一律只讲还在的系列**：不会再出现
  「2 个系列」却只列出 1 个，编辑草稿也不会把那个既看不见也点不掉的悬空 ID 原样写回去。

---

### 🏷️ v1.6.0 — 2026-09-03（在 AI 分组审阅里处置一个候选合集，收件箱塌回第一屏）

> 往下滚动加载了好几屏（比如 40 条），选中第 30 条，对它下面某个候选合集点「应用」「拒绝」或编辑后
> 「保存」，动作成功了，左栏却瞬间缩回只剩前 20 条，右栏详情跳回第 1 条审阅——用户被踢回队首，
> 得重新滚回刚才的位置。
>
> 三个动作收尾都重新拉第一页并整份替换列表，选中项不在新的第一页里就落到队首。

#### 修复
- **处置单个候选合集只就地更新列表**：被处置的那条按接口回执落状态（一条审阅里最后一个候选处置完，
  审阅跟着落定），已加载的那几页重取后按 id 就地覆盖，条数、顺序与选中项都不变——与资料库页的
  `refreshLoadedPages` 同一条线。

---

### 🏷️ v1.6.0 — 2026-09-03（重试后台哈希回填，起的是另一条任务）

> 任务中心里那条由扫描收尾自动串联的**哈希回填**失败或中断后，点「重试」回 202，但那一条原地不动，
> 任务中心里多出一条标题一模一样的新任务在跑——而且是前台档：大批次、无批间停顿，正是低优先级回填
> 刻意避开的抢盘方式，匹配模式也从钉死的二进制哈希变成跟着当前配置走。
>
> 任务重试的注册表按**任务类型**分发，而 `rebuild_book_hashes` 这个类型下有两条**任务键**：维护页
> 发起的前台重建，以及扫描收尾串联的低优先级回填。注册项把任务本身丢掉了，于是无论用户点的是哪一条，
> 重启的都是前台那条。刮削那个类型同样是一类多键，它是按键分发的。

#### 修复
- **哈希重建的重启函数按任务键分回各自那条启动点**：回填重试回回填（沿用原来的发起理由、压低的批次
  与钉死的二进制哈希），前台重建重试回前台重建。
- **重试准入认的是活动态而不只是运行中。** 取消中与已暂停的任务同样占着运行槽位，此前对它们按重试
  会放行，只在重启函数恰好回到同一条任务键时才被下游闸门兜住——一类多键的类型上兜不住。

---

### 🏷️ v1.6.0 — 2026-09-03（暂停一小时去吃饭，回来速率掉到八分之一，ETA 从 2.6 小时变成 18 小时）

> 扫一个大库，中途暂停、稍后恢复，任务中心里的处理速率就从 60/min 掉到 8.6/min，ETA 从「约 2.6 小时」
> 变成「约 18.3 小时」——任务实际一点没变慢。数字从恢复那一帧起失真，一路失真到终态。
>
> 速率与 ETA 的分母是「开始时刻到此刻」，中间不扣任何暂停：等用户回来的那一小时被整段算成了在干活。

#### 修复
- **暂停时长从速率与 ETA 的分母里扣掉。** 引擎在每次离开暂停（恢复、取消、暂停中直接收尾）时把那一段
  折进任务的累计暂停时长，随任务落盘、读回后仍然算得对。它与 IO 面板上的 `paused_ms` 不是一回事：
  那个是磁盘作业为阅读让路而等掉的时长，期间任务本身仍在跑。
- **暂停中被取消的任务不再带着「暂停原因：手动暂停」进入取消中**：闸门在取消那一刻已被放行。

---

### 🏷️ v1.6.0 — 2026-09-03（服务重启后，中断的任务显示的是它停下前那句话）

> 服务重启后，任务中心里那条**中断**任务的消息行显示的是它停下前的「已暂停」或「正在扫描 vol01.zip」，
> 而「任务因服务重启而中断，可重试」一次都不会出现。若任务是在已暂停状态下被重启中断的，详情面板里
> 还挂着一行「暂停原因：手动暂停」。
>
> 重启恢复那笔批量 UPDATE 只盖了状态、消息与时间，任务参数一个字没动，而上一轮活动态的展示字段全在
> 参数里：文案码、文案占位参数、暂停原因与暂停时刻、可暂停/可恢复。前端按文案码优先渲染，那句中断
> 文案因此永远走不到。

#### 修复
- **转成中断时一并清掉上一轮的展示态**：文案码与它的占位参数、暂停原因、暂停时刻、可暂停/可恢复，
  以及可取消。
- **进度、阶段、当前条目、累计指标与重启函数要读回的入参一概留着**：中断是可重试的终态，用户要知道
  它断在哪，重试也要拿得回原始入参。
- **任务句柄的三条写入通道统一认活动态**：此前「加指标」那条只在运行中放行，暂停中与取消中收到的
  `io_wait_ms`／`paused_ms`／`hashed_files` 这些累加值被直接丢掉，且不会补回来。
- **总数未知的任务收尾后不再画那条来回跑的不定进度条**：它一个数字都答不出，只说「还在动」。

---

### 🏷️ v1.6.0 — 2026-09-03（AVIF 页开自动裁边，整页花屏，清缓存前刷新也不恢复）

> 页面是 AVIF 的书，打开阅读器的「自动裁边」后整页颜色错乱、糊成一片；坏字节还进了内存与磁盘页缓存，
> 刷新拿到的仍是同一张花屏。四条同时成立才会碰上：开了自动裁边、输出落在 avif、没给缩放尺寸、
> 且裁切框的左上角恰好落在 (0,0)——也就是页面只有右边或下边有留白。
>
> 裁切得到的子图会继承**父图**的行步长，而 avif 编码器对 `*image.RGBA` 直接把像素缓冲整段读走，
> 按「一行的字节数就是步长」解释，于是逐行错位。裁切后本有一道归一化专门防这件事，它的判据却只看
> 图像起点在不在 (0,0)：裁切框落在左上角时起点是干净的、步长不是，正好从判据底下漏过去。
> 绝大多数漫画页是 JPEG，解出来的像素类型走的是编码器的另一条安全通路，所以一直没被发现。

#### 修复
- **归一化的判据改成同时看起点与行步长**，行间有空隙的缓冲一律先重绘成紧凑的一张再交给编码器。
  喂给 AI 放大引擎的中间图走同一道归一化，同样不再花屏。
- **归一化的画布类型按源图选**，顺带把四边都有留白那条常见裁边路径也修快了：同一张 900x1300 的页，
  JPEG 源从 41.8 ms 降到 22.7 ms（每页分配次数 120 万降到 10 万），PNG 源从 39.2 ms 降到 33.6 ms。
- **页缓存键加了一位转码结果版本号。** 缓存键此前只描述请求，描述不了「这版代码会转出什么字节」，
  已经写坏的条目不会自行失效——浏览器侧的 ETag 也是从缓存键导出的。版本号一进，存量坏图整体失效、
  重算一次即可，旧文件由磁盘缓存的预算回收自然清走，不需要手动清空缓存目录。

---

### 🏷️ v1.6.0 — 2026-09-03（阅读器里选 Lanczos3 之类的图像滤镜，画面与不选逐字节相同，CPU 却白付）

> 阅读器设置里的 Lanczos3 / Bicubic / Mitchell / Lanczos2 / B-Spline / CatmullRom，选了之后画面与不选
> **逐字节相同**，但每页都要多付一次完整的解码 + 重编码，还丢掉了原始字节透传。
>
> 这些滤镜是重采样用的插值核，只在缩放时才有意义。阅读器按 CSS 把图缩到容器大小，从不向服务端下发目标
> 尺寸，服务端于是按源尺寸「重采样」一次——而同尺寸重采样在底层库里就是原样返回。

#### 修复
- **没有目标尺寸时不再假装加工**：这类请求识别为无操作，整条解码-重编码链直接跳过，原始字节透传。
  给了 `w`/`h` 的请求（封面与缩略图）滤镜照旧生效。
- **这类请求不再当作派生图写进缓存**，此前缓存下来的其实是一整张原始页图。
- 阅读器里这六个滤镜目前只剩浏览器侧的缩放质量提示（`image-rendering`）这一层作用，彼此等价。
  是否保留、或改成只在缩放场景下出现，是待定的产品决定，本次不动界面。

---

### 🏷️ v1.6.0 — 2026-09-03（离线读完的那一卷，联网补传后「继续阅读」还是停在更早读过的那一卷）

> 服务器时区不是 UTC 时，凡是走过离线队列补传的阅读进度都会错位：离线读完第 5 卷、联网补传后，看板与
> 系列页的「继续阅读」仍停在更早在线读过的第 3 卷；年度/月度回顾还会把同一次阅读劈成两段——「翻过的页」
> 算进 10 月、「读完的书」算进 9 月。库内「最近阅读的系列」的顺序同理错乱。
>
> last_read_at 落库的是一串带时区的墙钟文本，而所有排序与期间筛选都对这一列做 SQL 文本比较。在线写入
> 落的是服务器本地墙钟，补传却把客户端报上来的 ISO 8601 原样落库——那是 UTC。UTC+8 下同一瞬间的两种
> 写法差 8 小时，补传那条要比在线那条晚 8 小时以上才抢得回位置。TZ=UTC 的容器碰巧两种写法同格式，不受影响。

#### 修复
- **外部报上来的时刻一律先归一到服务器本地时区再落库。** 归一收在数据访问层的进度写入口，
  离线补传、单用户全局进度、KOReader 与今后任何客户端都走同一道口子，前端继续发标准的 ISO 8601（带 Z）
  是对的，不必也不该改。
- **已经写坏的行在启动时改回本地墙钟**，并重算派生的「继续阅读」与系列统计。判据是文本里有没有
  Go 时刻串的单调钟后缀：本服务自己写的时刻必带它，客户端报上来的不带——真正跑在 UTC 的服务器因此
  不会被改坏，它的行本来就正确，改写结果也与原文逐字相同。
- **在线写入的文本一个字节都没变**，新旧行之间的比较不受影响；归一只对不在本地时区的值动手。

---

### 🏷️ v1.6.0 — 2026-09-03（扫描等级设成 fast 后改一个文件名，这本书的页数与封面就归零且再也补不回来）

> fast_scan 不打开归档，页数与封面它一个都读不出来。扫描器本来有一道保留：读不出来就沿用库里那份。
> 可这道保留是按**路径**去查旧值的，而改名恰恰是路径变了——改名重连保住了 books.id，却正好绕开了这半边。
> 于是改名后的书页数变 0、封面变空；只要还停在 fast 档位，之后每次扫描又因修改时间与大小没变而跳过它，
> 永不自愈。阅读进度百分比、读完判定与系列总页数一并算错。切回其它扫描等级才能修回来。

#### 修复
- **「该不该保留」的判据从「这条路径的旧值是多少」改成「这一趟到底开没开归档」**，并且落在入库那一步：
  开过归档的扫描写页数与封面，没开的那趟根本不碰这两列。改名的书写的是改名重连刚改挂过去的那一行，
  判据因此不再受路径变化影响。
- **判据不看读出来的值是不是空的。** 归档真被换成一页都没有的版本时，页数照样归零——「读出来是 0」
  与「压根没读」是两回事，混在一起会让系列统计一直挂着一个再也不存在的页数。
- **fast 档位仍然只跳过没变的文件**，没有因此退化成每次全量重读。

---

### 🏷️ v1.6.0 — 2026-09-03（自己换过的书封面，点一次「重新扫描该系列」就变回自动封面）

> 在书详情页上传封面、或指定某一页作封面之后，只要点一次「重新扫描该系列」或「强制全量读取」，封面就退回
> 自动生成的第一页缩略图。「重新扫描该系列」这个按钮看起来无害，发出去的却是强制扫描，所以这不是边角场景。
>
> 自动缩略图按「路径 + 修改时间 + 大小」命名，用户设的封面按图片内容命名，两个名字永不相等，扫描于是认不出
> 哪一张是人设的：自动那张还在盘上就把封面改回自动那张，不在了就把封面清空、再重新生成一张。

#### 修复
- **用户设的封面带上封面锁**，扫描入库一律不得改写它。这是书这一侧的锁定字段，与系列元数据上那套
  「用户要保住的内容靠锁挡」是同一个意思。
- **锁只由「设为封面 / 上传封面」置上。** 扫描自己从不置锁，没被动过的书照旧跟着文件走——归档内容换了，
  自动封面跟着换。
- **「重建缩略图」会把锁解开。** 那个任务把缩略图文件连同用户上传的那张一并删光，锁留着只会让这本书的
  封面永远空着。

#### 后续
- **升级之前设过的封面还没有锁。** 库里已有的 cover_path 分不出是自动生成的还是人设的——两者都只是一串
  哈希文件名，唯一能拿来猜的就是「自动封面按路径+修改时间+大小命名」这条约定，而它认错时会把一张**过期的
  自动封面**永久钉死在那本书上，且悄无声息。所以升级不做回填：这些封面下一次强制扫描仍会被冲掉一次，
  重新设一次即可永久保住。

---

### 🏷️ v1.6.0 — 2026-09-03（写入 ComicInfo 到文件，把归档里原有的字段抹掉了）

> 「写入 ComicInfo 到文件」自述的是提升数据可迁移性，实际是换软件就丢：回写从不读归档里已有的那份
> ComicInfo.xml，而是拿本项目建模的结构体重新生成一份整个换掉。一份 ComicTagger 打好标的 28 元素文档
> 回写后只剩 13 个——出版日期、其余署名、阅读方向、分级、角色、扫描信息全没了。这些字段本项目既不显示
> 也不给编辑，用户无从知情；写入是原子替换且不留备份，只能从原始文件重新拿回。
>
> 连本项目自己已经建模的字段也保不住：Manga / Web / Rating 一个都不填，`omitempty` 于是把它们从输出里
> 删掉；这一卷没有嵌字或翻译时，Letterer / Translator 同样蒸发。
>
> 还有一处是往用户文件里写**错误数据**：`Count` 是 ComicRack 的「本系列共几卷」，回写却拿「资料库里收了
> 几卷」去填——只收藏了 3 卷时，原本正确的 `Count=20` 被改成 3。

#### 修复
- **回写改成节点级合并，不再整份重建。** 归档里已有的 ComicInfo.xml 当基底，本项目只覆盖自己确有值的
  元素；其余元素连同原有顺序、注释、命名空间声明与 `<Pages>` 子树原样留下。「本项目管哪些字段」不再由
  某个函数的填写清单界定，而由这次写入的值是否非空界定——填不出值的字段自然由归档原值兜住。
- **本项目里为空的字段保留归档原值，不清空。** 本项目不提供「清除该字段」这个意图：空既可能是没刮到、
  也可能是用户删过，两者不可区分，而误留可以再改一次，误删不可逆也没有备份。
- **不再写 `Count`。** 本项目没有「本系列共几卷」这个数据，原文件有就留着，没有就不加；导出的
  ComicInfo.xml 同样不再带这个字段。
- **新增的元素按 ComicInfo.xsd 的 sequence 顺序插入。** 乱序会让按 schema 校验的阅读器读不出内容。
- **原有文档不是 UTF-8 或语法有误时拒绝写入，归档保持原样。** 本项目不带转码器，硬改写会把原有的中日文
  正文变成一串替换字符。单本回写返回 415，整系列回写按「跳过」计，不算失败。
- **前端二次确认改口径**：说明这是合并写入、只覆盖本项目管理的字段，并点明不可撤销且不留备份。

#### 后续
- 回写仍不留备份。合并之后原有字段的损失已经为零，备份的收益随之变小，而它要连带定清理策略与磁盘占用，
  属于另一个决定，本轮不做。
- 本项目仍不建模出版日期、分级、角色这些字段——本轮的目标是不丢用户已有的数据，不是让本项目支持它们。

---

### 🏷️ v1.6.0 — 2026-09-03（收件箱里批量「只填空字段」，把用户手写的简介盖掉了）

> 「只填空字段」是收件箱批量条的默认模式，它的承诺是不覆盖系列上已有的数据。判「空不空」看的却是提案
> **入队瞬间**写进字段行的那份当前值快照，而快照此后没有任何路径会刷新。于是有两条路都能让它变成覆盖：
> 入队之后用户在系列详情页手工填了简介、出版社或评分，快照仍是空的；同一个系列上有两条提案（换个数据源
> 再刮一遍就有），一次全选应用，后一条按自己那份空快照，把前一条刚写进去的值盖掉。
>
> 收件箱的 diff 面板展示的也是这份快照：用户看到「当前值：(空)」，其实那个字段早就填好了。

#### 修复
- **「空不空」改按系列此刻的值算。** 与锁定字段同一个口径——那一条本来就是每次裁决按系列当前状态重算的，
  同一个流程里不该再有第二种口径。
- **「当前值」在提案模块里收敛成唯一定义。** 入队写进字段行的、裁决判空用的、收件箱与系列详情页展示的，
  都出自同一处；将来多一个字段却忘了给它当前值，用例会变红。
- **集合字段的「空」是「系列上一个成员都没有」。** 标签与作者的写入是整体替换：系列上有 3 个标签、提案给
  5 个，写进去等于先把原来那 3 个删掉，因此「只填空字段」跳过它；一个成员都没有时照写。
- **批量应用仍是逐条各自一次事务**，前一条写进系列的值对后一条立即可见——这正是「不覆盖已有数据」在一次
  全选里也成立的前提。
- **收件箱与系列详情页展示的当前值一并改成实时算的。** 只修写入侧的话，用户会看到一个「当前值：(空)」却在
  应用时被跳过的字段。收件箱一页跨多个系列，标签与作者一次批量取回，不逐个系列查。

---

### 🏷️ v1.6.0 — 2026-09-03（提案字段挂着锁徽章，点应用却照样被写进系列）

> 老库里可能留着「入队瞬间已锁定」的字段行快照——那时的版本会把已锁定的字段照样入队，并在行上记一个
> 锁定标记。收件箱与系列详情页把这个标记与系列当前的锁定字段取或之后再渲染，应用那边却只认当前的锁定
> 字段：用户看到锁徽章、以为点应用不会动它，点下去它被写进了系列。反过来，用户把该字段解锁之后，徽章
> 还是一直挂着，锁定计数也一直算它。新装的库不会有这种行。

#### 修复
- **展示与应用统一到「只认系列当前的锁定字段」。** 行上的标记是入队瞬间的快照，而锁定字段根本不会入队，
  新行恒为未锁定，留在老行上的那些只是陈旧数据。反过来统一（展示与应用都取或）意味着老库里那些字段
  永远应用不了、解锁也没用，只能驳回——那不是用户要的。
- **启动时把老行上遗留的锁定标记清掉。** 语句幂等；留着它，下一个读到的人会把陈旧数据当成一条裁决规则。

---

### 🏷️ v1.6.0 — 2026-09-03（资料库根本身是软链时，扫描报「完成」却一本书都不入库）

> 把资料库根填成一个指向目录的符号链接（`~/Manga -> /Volumes/ext/Manga`，或迁移之后在原地留一条链），
> 建库校验会通过——它用 `os.Stat`，跟进软链后确实是目录。但遍历一层都不下降：`filepath.WalkDir` 对自己的
> 起点也只做 `lstat`，拿到的是链接本身而不是目录，于是回调把它当软链攒起来准备事后跟进；跟进那一步解析出
> 真实目录，却撞上遍历开头**已经用同一个真实目录登记过的那笔去重记录**，直接返回。结果是回调一次都没被
> 调用、错误为空，扫描当作成功收尾：用户看到「扫描完成」，`discovered_archives` 是 0，整库内容静默不可见。
>
> 同一个形状还有另外两处出口：**系列目录是软链**时（多盘位 NAS 把外置盘目录软链进库根，正是被鼓励的组织
> 方式），系列详情页的「重新扫描该系列」起点就是这条链，于是永远「0 本新增」；**新建的软链系列目录**被扫描
> 观察者看见后走的也是这条遍历，注册到 0 个目录，而一个目录都没注册上时监听还不报错——用户以为热重载开着。
>
> 边界：清理用 `os.Stat` 判存在、它跟进软链，所以换成软链根**不会**误删已入库的书，后果只是内容不可见与
> 热重载失效。数据库结构与线上契约均未改动。

#### 修复
- **交给遍历的起点先解链，报出去的路径再改写回调用方那一侧。** 去重登记的仍是解析后的真实目录，所以指回
  起点的软链照旧被挡在去重集合外，不会走第二遍；而调用方看到的路径仍落在它给的根之下——库归属、系列派生
  与 `books.path` 都依赖这一点，报真实路径会让这些书归属到库外，删库与清理都定位不到它们。
- **没有改成「起点不登记」或「跟进时跳过去重」。** 那两种同样能让软链根扫得到，但会把已修的重复入库放回来：
  前者让 `<库根>/self -> <库根>` 这类指回起点的链把根这一层的散装归档再入库一遍，后者让两个链接指向同一
  目录时那批文件被走两遍。两侧的用例现在都在仓库里，改回任何一种都会变红。
- **解不开链时按原路径继续，不报错。** 断链、权限不足、以及 Windows 上解析失败的路径都退回原来的行为，
  由遍历自身的错误回调处置——与扫描「宁可少扫不可误删」的既有姿态一致。

---

### 🏷️ v1.6.0 — 2026-09-03（外部库路径填成软链就能绕过「不得与资料库根重叠」这道闸）

> 外部库不得落在资料库根之内：传输出去的副本会被下一次扫描收编成重复书籍，用户还得手动去重。这道闸只比
> **字面路径**，而外部库路径填成符号链接是常态（`/mnt/external`、macOS 的 `/tmp/...`、NAS 挂载点）。链接
> 目标落在库根内时字面上毫无关系，闸就放行了，会话正常建立，副本物理落进库根。
>
> 同一个「这是不是同一个目录」的问题，扫描侧早已按解链之后判定，外部库侧没有——两端口径不一致。

#### 修复
- **重叠判定改为字面与解链后各判一次，任一成立即算重叠。** 字面那次不能省：库内一条指向库外的链同样在扫描
  的遍历范围里，传进去的副本照样会被收编。
- **解不开链时只剩字面那次比对，不报错。** 「填一个待创建的目录」是正常情形，不该因为 `EvalSymlinks` 失败
  而被拒。库行指向一块已经拔掉的盘时同理。
- **未共用一个跨包的判定函数。** 两侧问的不是同一个问题：扫描侧要的是遍历去重用的目录身份（配合 `os.SameFile`
  在大小写不敏感的文件系统上定夺），外部库侧要的是两条路径的包含关系。共用的只有「尽力解链、解不开就原样
  交回」这一句，为它提一个公共包不划算。

---

### 🏷️ v1.6.0 — 2026-09-03（OPDS/Mihon 侧的站点口令可以被无限次在线猜）

> 网页登录侧，同一个账号连错 5 次即锁定，且跨来源 IP 生效。协议侧（OPDS/Mihon）用的是同一个
> 站点口令、同一条校验路径，失败计数却只按**来源 IP** 分一格：换 IP 猜同一个账号，一次都不会被
> 拦。更要命的是校验成功后会把整格 IP 计数**整条删掉**——攻击者手上只要有任意一个有效账号（一个
> 普通家庭成员账号就够），在单个 IP 上每猜几次穿插一条自己的正确凭据，计数就永远归零，于是不换
> IP、不用代理池也能无限次猜管理员的口令。
>
> 同一格还带来反向的误伤：一台阅读器存着过期口令把这格打满，同一出口 IP 后面的其它家庭成员跟着
> 一起吃 429。

#### 修复
- **失败计数改按三把尺子分格**：`(来源 IP, 用户名)` 挡单机爆破，也让「一台设备存着过期口令」只锁
  它自己那一格；`用户名` 跨来源 IP 生效，挡换 IP 打同一个账号；`来源 IP` 只作口令校验的 CPU 闸门。
- **一次成功只清它证明了的那两格**：这台设备为这个账号存的口令、以及这个账号本身。共享的 IP 闸门
  不再被任何一次成功清零——否则穿插一条有效凭据就能把它擦干净。
- **协议侧的用户名格与网页登录的刻意分开**：协议客户端会拿保存的旧口令自动重试，共用就意味着用户
  自己的阅读器能把他锁在网页端门外，而网页端正是他唯一能把口令改回来的地方。
- **没带凭据的请求不再计入失败**：HTTP Basic 本就是「先吃一个 401、再带凭据重试」，那一步一次口令
  校验都不跑，把它算成失败等于把协议自身的握手当成攻击。

#### 升级提示
- **无需迁移，可直接升级或回滚**：不动表结构、数据与接口契约。协议侧此后会出现按账号的 429 锁定
  （此前只按来源 IP）；阅读器换上正确口令后，第一次成功即解除。

---

### 🏷️ v1.6.0 — 2026-09-03（后台任务的完整快照经实时事件流推给了每一个登录用户）

> 任务列表接口只对管理员开放，普通账号请求它拿到的是「仅管理员可执行此操作」。可**同一份任务
> 记录**还有第二条出口：全站实时事件流把每一帧任务快照原样广播给所有在线连接。快照里带着作用域
> 显示名、任务参数与失败原因，而失败原因常常是一句带宿主机**绝对路径**的系统错误
> （`/srv/private-manga/资料库A/秘密.cbz: permission denied`）。于是普通成员只要开着任意一个页面，
> 管理员跑的每一个后台任务都会把服务器上的目录结构送进他的浏览器——那条 403 等于没有。
>
> 事件流不能整条改成管理员专属：普通用户界面靠它收「管理员扫完库了，你这边的列表该刷新了」这类
> 帧，关掉就是拿一个泄露换一个功能故障，还会让前端反复重连一个必然 401 的端点。

#### 修复
- **事件按角色分档投递**：订阅登记时带上这条连接的角色，任务快照走「仅管理员」这一档，刷新类
  事件仍投给所有人。普通用户的实时刷新一如既往，任务快照一帧也收不到。

#### 升级提示
- **无需迁移，可直接升级或回滚**：不动表结构、数据与接口契约。普通账号此后收不到任务进度帧——
  他们本就无权查看任务，界面上也没有对应入口。

---

### 🏷️ v1.5.1 — 2026-09-01（监听器停机可能在它刚派出去的扫描仍在跑时就返回）

> `FileWatcher.Stop` 的契约是「返回即代表事件循环与本 watcher 派出去的 `ScanLibrary` /
> `CleanupLibrary` 都已退出」——优雅关闭正是靠它保证没人再往一个即将关掉的 store 里写。可它等的
> 那个 `WaitGroup` 只在事件循环一侧被加人，加人处由 `fw.mu` 罩着，`Wait` 却在锁外。关掉停机信号
> 并不足以让事件循环立刻停手：`select` 在停机信号与轮询节拍同时就绪时随机挑一支，于是「计数刚
> 归零、Stop 开始等」与「节拍到点、又派出一份工作」会撞在一起。撞上时 Stop 立刻返回，被它漏掉的
> 那次扫描/清理仍在正在关闭的 store 上跑；这对无序的读写也可能被运行时判成 `WaitGroup` 误用而
> 直接 panic。
>
> 窗口只有一次派发那么宽，生产的 2 秒轮询下极难撞上，因此表现为进程退出时偶发的写入报错或崩溃。

#### 修复
- **Stop 先与事件循环在 `fw.mu` 上握一次手，再去 `Wait`**：拿到锁即证明没有派发正在进行，新增的
  `stopping` 标志置上之后 `dispatchDueLocked` 也不会再往 `inFlight` 里加人。加人与等待之间因此有了
  确定的先后，Stop 返回时不可能还剩下漏网的扫描或清理。

#### 升级提示
- **无需迁移，可直接升级或回滚**：不动表结构、数据与接口契约，改的只是停机路径上的同步。

---

### 🏷️ v1.5.1 — 2026-09-01（智能书架固化的重名查重在事务外，被抢先一步就能建出第二个同名合集）

> 「哪里都不许出现两个同名合集」这条不变量有三条写入路径。建合集与 AI 分组应用都把查重放进了
> 写入的那个事务里，**智能书架固化**这条没跟上：它先查一次重，再另开事务建合集。两者之间的窗口
> 没关——另一个标签页（或另一个人）恰在这一瞬间用同一个名字建号或固化，两笔各自查重都通过，
> 列表里于是并排出现两个同名合集，用户分不清哪个是哪个。这条路径的注释一直写着「不能只在
> preview 端点提示，否则会得到两个同名合集」，防的正是这个结局，只是防线短了一截。
>
> 固化请求不带名字时回退到智能书架自己的名字，那条回退路径没去首尾空白：查重时裁、落库时不裁，
> 两头判的不是同一个字符串。书架名在它自己的写入口已经裁过，因此要库里存着一个带空白的旧书架名
> 才踩得到，但这条路径的口径本身就是错的。
>
> 固化弹窗对 `409` 没有任何交代：响应被静默吞掉，弹窗不关也不提示，用户只会反复点「创建快照」。

#### 修复
- **查重移进 `ExecTx`**，与建合集、AI 分组应用同一个写法：store 的 DSN 带 `_txlock=immediate`，
  `BeginTx` 即取写锁，并发的固化与建号因此被串行化，不会各自读到「不存在」再各建一个同名合集。
  `collections.name` 上没有唯一约束兜底，这道串行化就是这条不变量在固化入口的全部保障。撞名
  整笔回滚并返回 `409`，成员一条也不会留下。
- **事务外那次查重删掉**：同一件事判两次不多一分保障——它读的是随时会过期的旧快照——留着反而让
  下一个读代码的人以为窗口已经关上。preview 端点那次查重不动：它是只读的建议性提示，本就不写库。
- **回退到书架名时也去首尾空白**，与请求带名字时同口径。
- **固化弹窗收到 `409` 时提示重名并保持打开**，用户改个名字就能重试。预览里那句「仍可继续创建
  快照，但它会作为独立合集出现」与服务端行为不符（提交会被拒），改成提示换个名字。

#### 升级提示
- **无需迁移，可直接升级或回滚**：本次不动表结构与数据，接口契约也不变——撞名此前此后都是 `409`，
  变的是它现在挡得住并发。

---

### 🏷️ v1.5.1 — 2026-09-01（离线下载收尾的最后一段仍会把刚删掉的书写回索引，僵尸书重现）

> 「下载中删掉的书又复活成读不了的书」那条修复只堵到了收尾检查那一步：检查通过之后还要清扫这本书
> 名下的陈旧缓存键，而清扫要先列一遍整个 Cache Storage 再逐个删，缓存大时这段不短。用户恰好在这段
> 时间里删掉这本书（或点「清空全部离线书」），收尾最后那句写回不问归属，把整条记录连同 urls 与
> 下载令牌一起塞回索引——字节已经被删除清掉了。离线书架上于是又留下一本读不了的书，点开进不到
> 阅读界面。窗口比上一条窄，但触发条件一样日常：下载快跑完时点删除。清扫本身不会挖走并发重下刚
> 写下的页——页图的缓存键去掉了 query，而画质、格式、滤镜、自动裁边全都只落在 query 上，换个画质
> 重下同一本书得到的是同一批键，被作废的那次清扫保留的正是新下载写下的那些。

#### 修复
- **收尾改为「只更新当前索引里仍带着自己令牌的那条」**，而不是把下载开始时那份记录整条覆盖回去。
  只补一次归属检查不够——检查与写回之间还隔着一次索引重读，仍留着窗口；现在读、判、写连成一段
  中间不等待任何异步操作的动作，删除与「清空全部」都插不进去，作废时改为如实回报「这本书不在本机」
  并把本次写下、当前索引没有认领的字节删掉。
- **收尾最后读回状态时再判一次归属**。这一步同样要等 Cache Storage，中间被删掉的话，此前会拿一个
  按本次下载凑出来的「已缓存」状态交给阅读器，界面把刚删掉的书显示成还在本机。现在这种情况一律
  回报「不在本机」，界面回到「未缓存」。

#### 升级提示
- **无需迁移，可直接升级或回滚**：纯前端逻辑，不动表结构，也不动任何接口契约。
- **已经中招的僵尸条目不会自愈，要手动清一次。** 修复只堵住新的下载，本机索引里已有的那条记录
  照旧留着：离线书架仍会列出这本书（已缓存页数是实时数，所以它显示成 0/N 而不是满格），点开读不了。
  在离线书架上把这本书**删掉**即可清干净（索引与残留字节一起清），需要的话再重下一次；也可以用
  「清空全部离线书」一次清完。

---

### 🏷️ v1.5.1 — 2026-09-01（系列元数据保存：链接写失败被吞掉，空版本号把并发校验静默关掉）

> 手工保存系列元数据这一笔事务里，「先清空、再重建」的三块只有两块守住了自己那段注释。标签与
> 作者每个错误都向上返回让 `ExecTx` 回滚，链接那块的 `ClearSeriesLinks` 与 `LinkSeriesLink`
> 却把错误丢给了 `_`：清空成功而重建失败时事务照样提交，用户的链接被静默清空、接口还返回
> `200`。同一个函数里的并发校验则是选择性的——`expected_version` 是空串就整段跳过，而唯一的
> 前端入口发的是 `formVersionRef.current || ''`。详情载入失败、时序没赶上、将来某个新入口忘了
> 带，请求照发、服务端照收，校验静默关闭，退回后写覆盖先写，界面上那句「有人改过了」再也不会
> 出现——用户以为自己受着保护。

#### 修复
- **链接的清空与重建改为向上返回错误**，与同一段里的标签、作者同口径：任一条写不进去就整笔
  回滚，接口报错而不是回 `200`。`series_links` 上没有唯一约束，重复链接本来就是合法写入，
  这一改不会把原本能过的保存变成 `500`；空 name / 空 url 仍按老规矩静默跳过。
- **`expected_version` 改为三态**：字段缺席仍是明示的「不参与并发控制」，脚本与旧客户端照旧
  放行；带了字段就必须带真版本，**空串返回 `400`**。空串只会来自「本该带版本却没拿到」的调用
  方，放行等于把防护栏静默关掉。
- **前端拿不到版本就不保存**：详情页的保存先要版本，没有则弹错误提示让用户刷新重试，不再把
  空串发出去。

#### 升级提示
- **无需迁移，可直接升级或回滚**：本次不动表结构与数据。
- **接口行为有变**：`PUT /api/series/info/{seriesId}` 在 `expected_version` 为空串时，由静默
  跳过校验改为 `400`。不参与并发控制的脚本请**整个省掉这个字段**，不要传空串。

---

### 🏷️ v1.5.1 — 2026-09-01（阅读清单增/删/排三个入口对「目标不存在」给出三种结局）

> 同一个资源的三个兄弟接口，对着一个不存在的 id 分别返回 500、200、200。加系列时不校验清单
> 在不在场，不存在的 `listId` 直接撞 `reading_list_items` 的外键，兜底成 `500`——同一个请求里
> 两个 id，系列错了报 `404`，清单错了报服务端故障。删条目与重排的 SQL 都是 `:exec`，丢掉影响
> 行数：删一个不属于这个清单的 `itemId` 返回 `200 {"status":"removed"}`，重排里混进一个别的
> 清单的 `itemId` 则那条 UPDATE 静默 no-op、整批仍返回 `200 {"status":"reordered"}`。
> 前端把这两个 `200` 当成改动已保存，把条目划掉、把顺序换过来，刷新后原样回弹。
> 重排入口自己的注释早就写过这个毛病，只是它只在清单这一层挡住了，没挡条目这一层。

#### 修复
- **「清单不存在」三处统一返回 `404`**。加系列不再靠外键兜底：清单与系列都先查在场，缺哪个报
  哪个的 `404`。外键那条 `500` 兜底保留，兜的是真正的异常。
- **删除条目影响 0 行返回 `404`**，与删合集同口径。这条 `DELETE` 分不清「条目早就没了」和
  「这个 `itemId` 属于别的清单」，回 `200` 就等于对后一种情况谎报成功。
- **重排遇到不属于本清单的条目返回 `404` 并整批回滚**。只覆盖清单里的一部分条目仍然合法
  （并发新增会让前端手里的快照少一条），没送到的条目保留原 `sort_order`。
- **加系列的两次在场校验与插入合进同一个事务**。store 的 DSN 带 `_txlock=immediate`，
  `BeginTx` 即取写锁，因此「查到在场」与「插入」之间不再有别人删掉清单或系列的窗口。
- **前端不再无条件当作成功**：移除失败时条目留在原位，重排失败时顺序退回去，两者都弹出错误提示。

#### 升级提示
- **无需迁移，可直接升级或回滚**：本次不动表结构与数据。
- **接口状态码有变**：`POST /api/reading-lists/{listId}/items` 在清单不存在时由 `500` 改为
  `404`；`DELETE /api/reading-lists/{listId}/items/{itemId}` 与
  `POST /api/reading-lists/{listId}/items/reorder` 在目标条目不属于该清单时由 `200` 改为 `404`。
  把删除的 `200` 当成「反正已经没了」的第三方脚本需要改判。
- OPDS 与 Mihon 侧只读阅读清单，不受影响。

---

### 🏷️ v1.5.1 — 2026-09-01（建合集不去首尾空白、不查重名，AI 分组应用同样漏查）

> 「哪里都不许出现两个同名合集」这条不变量，重命名与快照固化两条路径都在维护，唯独**建合集
> 这个正门**没有：请求只挡了真空串，`"   "` 直接建出一个在列表里看不出名字的合集，`" 科幻"`
> 与 `"科幻"` 并存成两条记录，`Sci-Fi` 与 `sci-fi` 也一样。重命名路径的注释声称与固化路径
> 共用同一判定，而这条不变量在入口处就是破的。
>
> 同一个漏洞在 AI 分组审核的候选合集应用路径上也在：候选名由 AI 给出，落地的却是普通合集，
> 一次应用就能把一个与既有合集同名（甚至同一批里两条互相同名）的合集放进列表。

#### 修复
- **建合集与重命名同口径**：名称先去首尾空白再判空，纯空白名返回 `400`；重名返回 `409`，
  与重命名、快照固化共用 `CollectionNameExists` 那条判定（SQL 为 `name = ? COLLATE NOCASE`，
  即 ASCII 大小写不敏感）。
- **查重与插入放进同一个事务**。store 的 DSN 带 `_txlock=immediate`，`BeginTx` 即取写锁，
  两个并发建号请求因此被串行化，不会各自读到「不存在」再各插一条同名合集。
- **AI 分组应用候选合集时同样查重**，判定落在事务内的 SQL 上，因此整批应用时先建的那几条也
  算数——同一批里两条同名候选，第二条会被挡下。撞名整批回滚并返回 `409`，用户改名或驳回那条
  候选后重来。
- **描述字段的首尾空白一并裁掉**（建合集与重命名两处）。此前 `"   "` 会落成一个非 `NULL`
  却渲染为空的描述，绕过了「空描述存 `NULL`」这条约定。

#### 升级提示
- **无需迁移，可直接升级或回滚**：本次不动表结构与数据。
- **库里已有的带空白名或重名合集不会被自动清理**——服务分不清它是这个缺陷的产物还是用户
  有意为之。可用
  `SELECT id, name FROM collections WHERE name <> TRIM(name) OR EXISTS (SELECT 1 FROM collections o WHERE o.id <> collections.id AND o.name = collections.name COLLATE NOCASE);`
  找出来，逐条改名或删除。
- 查重比的是**库里存着的名字**，不会先 `TRIM` 一遍。若库里遗留一条名为 `" 科幻"` 的合集，
  新建 `"科幻"` 仍然建得进去；把遗留的那条改名后即可恢复一致。
- 作品群（`system_franchise`）合集也在查重范围内，且它不可人工改名。若 AI 给出的候选名与某个
  作品群重名，应用会被拒——改候选名即可。

---

### 🏷️ v1.5.1 — 2026-09-01（用户名存不存在能从登录耗时上看出来；仅大小写不同的两个账户共用一个失败计数桶）

> 两处都出在「账户身份的口径」上。
>
> 其一，网页登录与阅读协议（OPDS/Mihon）的 Basic 鉴权用的是同一个写法：账户查不到时拿到的是
> 零值 `User`，空口令哈希在 bcrypt 看来格式非法，于是**一次 KDF 都不跑**就返回；命中的用户名
> 则要走完整轮 bcrypt。两条分支的开销差一个数量级，而 bcrypt 慢是**故意**的——正因为慢，
> 这个差就足以把「这个用户名存不存在」变成一个可观测的事实（用户名枚举）。协议那条更暴露：
> 客户端每个请求都带凭据。
>
> 其二，账户按用户名**字节精确**判重（`Alice` 与 `alice` 是两个账户，收藏、阅读进度、离线授权
> 全按 `user_id` 分家），登录失败计数的分桶键却折叠了大小写。于是两个独立账户共用一个桶：
> 对着其中一个连续失败，另一个跟着被锁在门外。`CreateUser` 上那句「大小写冲突由调用方预检」
> 的注释描述的是一个不存在的机制——两个建号入口都没有预检，而且精确匹配的查询本就挡不住变体。

#### 修复
- **口令校验的开销不再随用户名是否存在而变。** 账户查不到时改用一个进程启动时现算的占位哈希
  走完同一次比对，其 cost 与真实账户的哈希取自同一个常量，不会各自漂移。网页登录与协议 Basic
  鉴权收敛到同一个校验入口，两边同口径。
- **登录失败计数按精确用户名分桶**，与账户身份同一把尺子。仅大小写不同的两个账户互不牵连，
  同一个用户名连续失败仍照常锁定。

#### 升级提示
- **无需迁移，可直接升级或回滚**：本次不动表结构与数据。
- 用户名的口径正式定为**字节精确**：`Alice` 与 `alice` 依旧是两个独立账户（此前即如此，本次
  只是把限流分桶也拉回同一口径）。为什么不改成大小写不敏感、以及那条路上的升级风险，
  记在 `docs/adr/0003`。
- 协议侧用不存在的用户名发起的请求，现在也会消耗一次 bcrypt。按来源 IP 的失败限流（5 分钟内
  10 次失败即锁定）本就在这条路径上，成本仍然有界；把该限流关小或让反向代理不透传真实客户端
  IP，会同时削弱这道防护。

---

### 🏷️ v1.5.1 — 2026-09-01（AI 分组审核的候选合集可能被应用两次，收尾那条还不报新建合集 id）

> 「应用候选合集」的待应用检查在事务外做，事务内没有对应守卫：两个请求只要都读到同一份
> 待应用快照——两个标签页、双击穿透按钮的禁用、或「整条审核应用」与「单条候选合集应用」
> 撞车——就会各建一个同名合集。先建的那个还会被后写的 `created_collection_id` 顶掉，
> 从此在审核记录里无迹可寻，只能在合集列表里认出来。元数据提案那条裁决通路早有这道
> 事务内 CAS，AI 分组这条没有。
>
> 同一个函数里还有第二处：新建合集的 id 在「本条是最后一条待应用」的提前 return 之后才被
> 记下，于是收尾那一条永远报不出 id——而「整条审核只有一条候选合集」恰恰是最常见的形态，
> 应用完提示会变成「已创建合集 #」，点不到刚建出来的东西。

#### 修复
- **一条候选合集只可能被应用一次。** 状态推进改为事务内 CAS，抢先失败时整批回滚，
  已建的合集与成员一并撤销。单条与整条审核两个入口同口径返回 `409`，与它们各自的前置检查
  是同一个结局：「已经被别人处理过了」对用户就是一件事，刷新后重来即可。
- **应用成功必带新建合集的 id**，含只有一条候选合集的审核。

#### 升级提示
- 修复只挡住新的重复，**已经建出来的重复合集不会被自动清理**——服务分不清它是这个缺陷的
  产物还是用户自己建的同名合集。可疑对象是同名、`source_type = 'ai_grouping'`、且未被任何
  审核记录引用的那一个（失联的先建者）：

  ```sql
  SELECT id, name, created_at FROM collections
  WHERE source_type = 'ai_grouping'
    AND id NOT IN (SELECT created_collection_id FROM ai_grouping_review_collections
                   WHERE created_collection_id IS NOT NULL);
  ```

  审核随资料库删除后，其名下的合集也会落进这张表，所以请照着结果在合集列表里逐个确认再删，
  不要直接批量删除。

---

### 🏷️ v1.5.1 — 2026-09-01（强制改密只在浏览器一侧执行，协议客户端不受约束）

> 「管理员分配初始口令、用户首次登录必须改密」这条约束只在浏览器会话那条鉴权路径上执行。
> 阅读协议（OPDS / Mihon）走的是另一条 HTTP Basic 路径，它不看这个标志；KOReader 同步链
> 用的是账户自己的同步密钥，也从不过问所绑定站点账号的状态。结果是：多用户部署下，尚未
> 完成首登改密的账号可经协议侧绕过该约束——它本该只能去改密，实际却能长期读取全库，Mihon
> 那侧还能写回阅读进度。
>
> 约束早写在代码注释里，却只在一条路径上落地。**现在三条非浏览器链路同口径拒绝**，且读写
> 一并拒绝：初始口令的分发方式本就在这条约束的假设之外，只拦写操作等于默认「读全库」无所谓。
>
> 拒绝的原因得能在客户端看出来。Basic 鉴权的响应体多数阅读器不显示，所以 OPDS / Mihon 的
> `401` 把原因写进 `WWW-Authenticate` 的 realm——阅读器的口令弹窗会显示这行字；用 `401` 而不是
> `403`，是因为用户改完密码后在同一个弹窗里填新口令就恢复了，而 `403` 在阅读器上是条死路。
> KOReader 没有「换个凭据重试」的语义，返回 `403` 并在消息里说明，同时在设置页的 KOReader
> 诊断里落一条可查的失败记录，免得表现成「某台设备忽然不同步了」。

#### 修复
- **未完成首登改密的账号不再能经 OPDS / Mihon 读取书库或写回阅读进度。** 返回 `401`，真实原因
  写在 `WWW-Authenticate` 的 realm 里。
- **绑定到这类账号的 KOReader 同步账户一并停用**，返回 `403`；未绑定站点账号的自助注册账户
  不受影响（其进度本就回落全局，不归属任何账号）。

#### 升级提示
- 如果你站点里有账号从建好起就没在网页端改过密码、却一直用 OPDS / Mihon / KOReader 在读，
  升级后这些客户端会立刻失效。恢复办法是**用同一个账号登录网页端、按提示完成改密**，再把新
  口令填回阅读器；KOReader 的同步密钥不变，改密后自动恢复。管理员可在设置 → 用户管理里看到
  哪些账号还标着「待首次登录改密」。

---

### 🏷️ v1.5.1 — 2026-09-01（`-config` 指向不存在的目录，首启以一句临时文件名退出）

> 把 `-config` / `MANGA_MANAGER_CONFIG` 指向父目录尚不存在的位置——容器卷子路径、
> `/etc/manga/config.yaml` 之类——首次启动生成默认配置会失败，屏幕上只有一句
> `open /etc/manga/.config.yaml.tmp-...: no such file or directory`：一个随机临时文件名，
> 既看不出问题出在配置目录不存在，也不知道该去建哪个目录。退出之后还在**当前工作目录**
> 留下一个空的 `data/`。
>
> 生成默认配置这条路径从不建配置文件自己的父目录，却无条件建一个写死的 `./data`。那个
> `./data` 是默认 `database.path` / `cache.dir` 的父目录在 cwd 下的一份手抄件——配置指向
> 别处时它就是个没人用的空目录，而真正该建的目录一直没人管，于是原子写在建同目录临时
> 文件那一步就失败。
>
> **两个目录各归其主。** 生成默认配置只建配置目录，权限 `0700`，与那份含明文密钥的
> `config.yaml` 的 `0600` 配套；目录已存在时不改权限，不去动用户自己摆好的共享目录。
> 数据目录改由服务启动时按 `database.path` 的真实取值创建——sqlite 只开文件、不补建目录，
> 这一层本就需要有人负责，按真实取值建也顺带让绝对路径的 `database.path` 首启即可用。

#### 修复
- **`-config` 指向父目录不存在的位置时，首启会把配置目录建出来并生成默认配置。** 建不出来
  时报的是「配置目录 X 不存在且无法创建：<原因>」，而不是一个原子写的临时文件名。
- **生成默认配置不再在当前工作目录留下多余的空 `data/`。**

---

### 🏷️ v1.5.1 — 2026-09-01（提案收件箱的「锁定字段数」徽章恒为 0）

> 那枚琥珀色徽章从来没出现过：用户在收件箱列表里看不出哪些提案含被锁的字段，点进去却看到
> diff 面板给字段老老实实打着锁标记。同一个响应体里两个数自相矛盾，后果是批量应用后收到
> 一串 `locked_skipped`，事前完全无从预判。
>
> 徽章数来自 SQL 对 `metadata_review_fields.locked` 的聚合，而那一列是入队瞬间的快照。自从
> 「锁定字段归用户、扫描只读不写」定下来，锁定字段根本不入队，这一列对新行恒为 `FALSE`，
> 也没有任何 UPDATE 会改它——聚合结构性地只能数出 0。锁标记走的是另一条路：按系列**当前**的
> `locked_fields` 现算，用户随时开合的锁因此都算得进去。
>
> **口径统一在 Go 侧，不是在 SQL 里 join 现算。** 现算要在 SQL 里把 `locked_fields` 那串逗号
> 分隔的字段名重新拆一遍、再逐个匹配，等于给同一条规则造第二份实现——正是这次出错的形态。
> 收在 Go 侧则是两个计数都数眼前那批字段视图，与 diff 面板画锁标记读的是同一份数据，想不一致
> 都难。代价是零次额外查询：系列的锁定集本来就随收件箱那行一起选出来，字段行本来就为了渲染
> diff 批量取回，分页的列表接口一次查询都不多。`field_count` 一并归位，免得下一个人照着 SQL
> 里那半边的写法再数一遍。
>
> `metadata_review_fields.locked` 保留：老提案的行里可能真留着 `TRUE`，读路径与当前锁定集取或
> 后仍认它，锁只会让字段更不可写。它的语义（快照、恒为假、别拿来聚合）写在列定义上。

#### 修复
- **收件箱列表的「锁定字段数」徽章数得出锁了。** 包括入队之后用户才加的锁——那正是入队快照
  做不到的事。全被锁住的提案现在事前就显示成「锁定 N / 共 N」，与批量应用后的 `locked_skipped`
  对得上。

---

### 🏷️ v1.5.1 — 2026-09-01（智能书架个个写着「无筛选条件」，列表里分不清谁是谁）

> 合集页左栏的筛选芯片从来没显示出来过：芯片组件读的是 `activeTag`、`readState` 这些字段，
> 而 `/api/collection-views` 的列表项一个筛选字段都不带，芯片数组恒为空，只剩「无筛选条件」。
> 条件信息只以 `tag=Action    read=reading` 这种拼接串出现在 description 里。
>
> **响应形状选了嵌套而不是铺平。** 列表项是手工合集与智能书架共用的一个结构，把十一个只对智能书架
> 有意义的字段铺进去，等于让每个消费者自己记住哪些字段配哪种 kind；现在它们收进可选的
> `smart_filter`，出现即代表这是智能书架，手工合集的 JSON 一个字段都不多带。这个对象直接复用
> 书架成员响应里已有的 `SmartFilter`，前端因此只有一份筛选条件的表示，不会再各写一份而漂移。
>
> 顺带补上同一响应里缺失的 `view_id`：左栏靠它认选中项，缺了它每一行都判定为「选中」。

#### 修复
- **智能书架列出它实际的筛选条件。** 标签、作者、连载状态、首字母、阅读状态、评分区间、进度区间、
  加入天数都显示成人话；左栏窄，最多平铺三项，其余折叠成「+N 项筛选」，折叠掉的挂在 title 上。
  排序不算筛选条件——默认的「名称正序」不占芯片，非默认的排在最后单独一枚。
- **排序芯片不再把词条键甩给用户。** 词表原本按 `created_at`、`last_read_at` 这类键写，与后端认可的
  九个取值只对上两个，其余七个会把 `collections.smartChip.sort.volumes` 原样显示出来；现在两个语言
  包都按后端的九个取值补齐。
- **连载状态芯片认得别名。** 状态取值来自刮削源，`publishing`、`已完结` 这类别名原本一律漏出原始键；
  现在归一到全站共用的状态词条，认不出的取值原样显示，不谎报成「未知」。

---

### 🏷️ v1.5.1 — 2026-09-01（普通用户看到一排管理动作，点哪个都吃 403）

> 上一批只补了整页入口与路由，页面内部的动作按钮全都照旧渲染给所有人。系列详情页尤其明显：编辑
> 元数据、刮削、重扫、打开目录、写回 ComicInfo、加入合集、系列关系增删改、元数据提案的采纳/驳回、
> 失败任务重试——这些在后端 `authorize` 里一律要管理员（改写方法只对 `isRegularWritablePath` 里的
> 每用户操作放行，失败任务重试更落在 `/api/system/` 下连读都要管理员）。普通用户面前是一排看着能点
> 的按钮，点下去只换回一句泛化的失败提示。
>
> **呈现方式选了隐藏而不是禁用。** 这些动作里大半是图标按钮，禁用后没有地方承载「为什么点不动」，
> 触屏上连 tooltip 都出不来；而且普通用户在本项目里是纯读者，系列元数据、合集、阅读清单、收藏标记
> 都是站点级共享数据（这几张表都没有 `user_id`），这些动作对他不是「暂时不能做」而是「本来就不归他
> 管」——隐藏才是这个语义。做法也与上一批的整理工作台一致。
>
> 后端权限判定未改动，本批只补前端，管理员看到的一切照旧；普通用户该能做的（阅读进度、书签、
> 系列短评、导出与下载）也一概不动。

#### 修复
- **系列详情页的管理动作只对管理员渲染。** 快捷动作条只留下导出 ComicInfo；书卡菜单去掉写回归档与
  上传封面，保留导出、下载与复制识别码；侧栏的系列关系退成一份可跳转的只读列表，元数据提案与失败
  任务仍然看得到，只是不再给采纳/驳回与重试。
- **审核中心整页归管理员。** 那一屏只有裁决提案这一件事，采纳与驳回都要管理员，于是侧边栏入口、
  首页的待办角标一并只对管理员出现，路由套上 `RequireAdmin`。
- **合集页、阅读清单页保留浏览，收起管理动作。** 新建、改名、删除、固化快照与成员增删都要管理员；
  作品群原本就有的只读语义不受影响。
- **资料库页的批量操作栏按角色裁剪。** 收藏/取消收藏、加入合集、批量编辑、传输只对管理员出现；
  标记已读/未读走每用户的进度端点，普通用户照旧可用。卡片上的刮削、重扫与收藏同样收起，
  已收藏的系列仍以一个静态心形标出来。
- **阅读器里「把当前页设为封面」只对管理员出现。** 书签、进度与下载不受影响。

---

### 🏷️ v1.5.1 — 2026-09-01（普通用户在侧边栏点得进「任务与日志」，进去整屏 403）

> 侧边栏把「任务与日志」摆给所有人，路由也没设防，但那一屏要的四个接口——`/api/system/tasks`、
> `/api/system/logs`、`/api/system/performance`、`/api/system/storage-io`——在后端 `isAdminOnlyPath`
> 里连读都要管理员。普通用户点进去换回四个 403，看到的是一屏加载失败，像系统坏了而不是没权限。
> 紧挨着的「系统设置」两道守卫（隐藏入口 + 路由守卫）都在，「任务与日志」两道都漏了。
>
> 后端的权限判定未改动，本批只补前端的守卫，管理员看到的一切照旧。

#### 修复
- **「任务与日志」的入口只对管理员渲染，路由也套上 `RequireAdmin`。** 隐藏入口挡的是「点得到」，
  路由守卫挡的是直接输 URL 与旧书签；`/logs`、`/organize/tasks` 这两条兼容路由重定向到 `/ops`
  之后同样被挡下。
- **被挡下时说明原因。** 从前是无声跳回首页，用户只会以为链接坏了；现在跳回首页并提示这是管理员页面。
- **应用外壳不再替普通用户探测 `/api/system/capabilities`。** 它只喂给建库/改库表单，而表单本就是
  管理员专属；普通用户每加载一次页面都白吃一个 403。
- **整理工作台上「后端一定会拒」的动作不再摆给普通用户。** 刮削、重扫、重建身份索引、KOReader 对账、
  去重移除与「查看来源任务」都要管理员；健康报告本身仍然人人读得到。

---

### 🏷️ v1.5.1 — 2026-09-01（滑动续期只续了服务端，天天在用的用户仍在第 30 天被踢下线）

> 会话声明的是「30 天有效期 + 滑动续期」，服务端也确实在续：距上次活跃超过 1 小时的请求会把
> `sessions.expires_at` 推到 30 天后。但会话 Cookie 全仓只在登录时下发过一次，浏览器那份的 `Max-Age`
> 因此永远停在登录那一刻。结果是每天都在用的用户，服务端会话好好地活着，浏览器却在第 30 天自己把
> Cookie 扔了——表现为毫无征兆地退回登录页。**「会话过期不再删本机离线数据」那条修复只降低了被踢下线
> 的代价，用户仍要重新登录**；续期对客户端真正生效才是根治。
>
> **升级后不需要重新登录。** 续期用的就是请求里带上来的那个会话令牌，不轮换、不重建会话，服务端的
> 会话记录也照旧有效。现有用户升级后第一次「距上次活跃超过 1 小时」的请求，就会把浏览器里那份 Cookie
> 顶成新的 30 天。只有那些 Cookie 已经过期、已经被退回登录页的用户才需要再登一次。
> 数据库结构、接口契约与 Cookie 的属性均未改动。

#### 修复
- **滑动续期同时下发 Cookie。** 服务端推后 `expires_at` 的那一次请求，响应里带上同一个令牌、同一套属性
  （`Path=/`、`HttpOnly`、`SameSite=Lax`，`Secure` 仍按 `server.cookie_secure` 与可信代理判定）的
  `Set-Cookie`，把浏览器那份的有效期一起推后。客户端与服务端的到期时刻由同一个判断驱动，不再分叉。
- **下发跟着续期的节奏走，每会话每小时至多一个响应头。** 沿用既有的「距上次活跃超过 1 小时才续」阈值，
  没到阈值的请求一如既往不写库、也不下发；不另设「剩余有效期低于某某才下发」的第二个阈值——那只会
  让客户端的到期时刻落后服务端好几天，正是本条修复要消灭的分叉。
- **续期落库失败时不下发。** 服务端没续成却把浏览器的 Cookie 延了 30 天，只会把一次无声失效换成更迷惑的
  失效：用户拿着一个看起来还没过期的 Cookie 撞 401。
- **取页/封面/缩略图这类图片响应照样下发。** 阅读期几乎只有图片请求，把它们排除等于在最该续期的场景里
  继续哑火；这些端点是 `private, max-age=0, must-revalidate`，共享缓存不会替别的用户存下这个 `Set-Cookie`。
  事件流（SSE）在建连的那组响应头里下发；长连接建立后不再经过鉴权中间件，续期靠的是同一浏览器的其他请求。
- **被拒的响应不顺手续期。** 未登录的 401、CSRF 不通过的 403、必须改密时被挡下的请求都在续期之前返回，
  不带 `Set-Cookie`；阅读协议（OPDS / Mihon）走 HTTP Basic，本就不使用会话 Cookie。

---

### 🏷️ v1.5.1 — 2026-09-01（删号删不干净：书签永久堆积，KOReader 设备账号继续指向死用户，同步静默失效）

> 删除一个用户后，`sessions` 与 `user_*` 每用户进度表都由外键 `ON DELETE CASCADE` 清干净了，但两处漏网：
> `reading_bookmarks.user_id` 与 `koreader_accounts.user_id` **都没有指向 `users` 的外键**（后者由迁移
> `ensureColumn` 后加，加不了外键）。前者只是垃圾堆积——`AUTOINCREMENT` 不复用 id，旧书签不会泄漏给新账号；
> 后者却是活的故障：`GetKOReaderAccountUserID` 仍返回死用户 id，进度投影去写 `user_book_progress` 时撞外键
> 失败，而这条失败只写了一行日志，设备侧照样收到 ok。用户以为同步正常，实际一条进度都没落进应用。
>
> **两列都挂不了真外键**：它们的 `0` 是有效哨兵——书签的 0 表示「尚未启用多用户」的历史全局数据，设备账号
> 的 0 表示**未归属**，而 `users` 里不存在 id=0 的行，真外键会当场拒收这些值；书签那列改成可空也不行，
> SQLite 的 `UNIQUE(user_id, book_id, page)` 视 NULL 互不相等，写入书签的 `ON CONFLICT` upsert 会失效。
> 因此改用 `AFTER DELETE ON users` 触发器给出等价的自动级联：新的删除路径同样自动受益，不必重建表，
> `users.id` 由 `AUTOINCREMENT` 生成恒大于 0，也就永远碰不到哨兵行。
>
> **升级注意**：只新增一个触发器，**没有表结构变更、不重建任何表、不需要停机或备份还原**，旧库首次启动
> 即自动补上。**库里已有的孤儿数据**由迁移一次性清理：`user_id` 既不为 0、又在 `users` 里找不到的书签、
> KOReader 设备账号，以及该账号名下的 `koreader_progress` 与 `koreader_sync_events` 全部删除。这些数据的
> 主人已不存在，任何界面都读不到它们。清理每次启动重放，级联触发器在位时不会再产生新孤儿，故此后为无操作。
>
> **被删用户的 KOReader 设备**下次同步会收到 401，需要在设备上重新注册并由管理员指派归属。

#### 修复
- **删号级联到书签与 KOReader 设备账号。** 触发器 `trg_users_ad_purge_owned` 删掉该用户的书签，并删掉他名下的
  KOReader 设备账号连同其 `koreader_progress` / `koreader_sync_events`——与管理员手动删账号（`DeleteKOReaderAccount`）
  口径一致。设备账号选择**删除**而不是解绑成未归属：它是一份能通过鉴权的凭据，删号必须一并吊销；解绑后设备
  仍能登录，其进度还会顺着 `user_id=0` 的回落路径写进全局进度，等于换一种方式继续污染。
- **其他用户与哨兵数据不受影响。** 触发器与一次性清理都显式排除 `user_id = 0`，未归属的设备账号与历史全局
  书签原样保留；在世用户的书签、设备账号与进度不动。
- **进度投影失败不再静默。** KOReader 推送与拉取时若进度匹配到书却写不进去，除日志外还会落一条状态为
  `progress_apply_failed` 的同步事件。账户列表与设备诊断把「状态不在 `ok` / `progress_regressed` 之列」的事件
  当作最新错误展示，这次失败因而在界面上可见。设备侧仍按 kosync 语义收到 ok：规范记录本身已存下，回报错误
  只会让设备无谓重试，救不回这次写入。

---

### 🏷️ v1.5.1 — 2026-09-01（大小写不敏感的文件系统上，库内软链仍会让同一批文件重复入库）

> 上一条「库内软链指向同库真实目录时重复入库」的修复只在**链接目标的写法与真实目录名大小写完全一致**时
> 生效。macOS（APFS）与 Windows（NTFS）默认大小写不敏感，`ln -s "series alpha" "Alpha (link)"` 这种把目标
> 写成另一种大小写的链照样通、指的仍是 `Series Alpha` 那个目录，但去重认不出来：遍历的去重身份取的是
> `filepath.EvalSymlinks` 解析出的**路径字符串**，而它逐段解析软链却保留调用方写的大小写，普通遍历登记的
> 是 `Series Alpha`、软链解析出的是 `series alpha`，两个字符串不相等，去重落空。后果与上一条相同：磁盘上
> 的一个文件变成两本书、两个系列，`book_count` 翻倍，去重、统计与阅读进度各算各的。Windows 上绝对目标里
> 的盘符大小写（`D:\` 与 `d:\`）机理相同，一并盖住。Linux 上常见的大小写敏感文件系统不受此问题影响，
> 那里 `/Data` 与 `/data` 本就是两个不同目录，修复后它们**仍然**各扫各的。数据库结构与线上契约均未改动。
>
> **已经因此重复入库的用户**：新的扫描不会再造出重复，但旧的那一份不会自己消失——链接路径在磁盘上仍然
> 存在，清理判定它没有缺失。要清干净，可以把库内那条软链删掉（或移出库根）之后对该资料库执行一次清理；
> 想留着这条链当组织视图的话，就在界面上直接删掉多出来的那个系列——它的路径是链接那一侧的那个。被删掉的
> 那份上如果记过阅读进度会一并消失，真实目录那份不受影响。

#### 修复
- **遍历的去重身份从「路径字符串」换成「这是不是同一个目录」。** 解析后的路径折叠大小写只用来**分桶**，
  同桶的候选再逐个用 `os.SameFile` 定夺。大小写不敏感的文件系统上，`Series Alpha` 与 `series alpha` 落进
  同一个桶且确是同一个目录，第二条路径被跳过；大小写敏感的文件系统上两者同样落进同一个桶，但 `os.SameFile`
  会说它们不是一个目录，两棵都照走——折叠若用来判等，那里就会漏扫一整棵树。没有引入「探测文件系统是否
  大小写敏感」这类平台判断，文件系统自己怎么回答，去重就怎么算。
- **仍然不用 inode/设备号做键，也没有把去重退化成线性比对。** `syscall.Stat_t` 的 `Dev`/`Ino` 是 Unix-only，
  而 `build.sh` 要交叉编译出 Windows 产物；`os.SameFile` 两边都在，只是进不了 map，所以把它放在桶内使用。
  只有互为别名或只差大小写的路径才会同桶，几万个目录的资料库里桶长仍是 1，`os.Stat` 也只在同桶时才做。
- **上一条修复守住的四种情形不变**：链→链的菱形、a 与 b 互指的环、链→同库真实目录（大小写相同）、以及
  两个资料库各自软链到同一块外置盘的同一个目录时互不相干。两条路径都通时留下来的仍是**真实目录**那条。

---

### 🏷️ v1.5.1 — 2026-09-01（一行超长日志把日志页整个打成 500，管理员在最需要日志时反而看不到日志）

> 元数据源（AniList / MangaDex / Bangumi）遇到非 2xx 时，会把上游响应体**不截断**地写进日志——而
> CDN / WAF 拦截时回的常是一整页 HTML 错误页，几十上百 KB。这样的一行落盘后，日志查看端点用的
> `bufio.Scanner` 会在默认 64KB 上限处中止整趟扫描并报错，端点直接回 500：从这一行落盘起，到日志轮转
> 掉为止，日志页什么都读不出来——包括本来能解释这次失败的那几条。同一行返回给用户的错误串却老老实实
> 走了截断，日志与错误串两套标准不一致，正是问题的来源。数据库结构未改动。

#### 修复
- **日志页不再被单行坏数据打死。** 读取侧改成自己逐行读：超过 16KB 的行截断并在行尾标上
  `…(line truncated by viewer)`，然后继续读后面的行。选降级而不是把上限调大——调大只是把悬崖挪远，
  且救不了已经躺在文件里的行。**日志文件中已有的超长行现在能正常读**：那一行以截断形态呈现（不是静默
  丢弃），它前后的日志全部照常返回，统计口径也照常计入。
- **制造侧不再写出超长日志行。** 五家 Provider（AniList / MangaDex / Bangumi / MyAnimeList /
  Comic Vine）的「上游非 2xx」分支统一走一个出口，由它先截断再脱敏，并把同一份结果交回去拼错误串——
  日志行与用户看到的错误串从此不可能再各用一套标准。配套加了一条扫包目录的护栏测试，禁止新 Provider
  把响应体直接拼进 `slog`。

---

### 🏷️ v1.5.1 — 2026-09-01（多用户下仪表盘的「近 7 天活跃 N 天」显示的是全体用户的活跃度）

> 仪表盘里那个数字紧挨着活动热力图（就印在热力图标题下方），可两者不同源：热力图早已按用户拆分，
> 活跃天数却仍在统计全站的阅读活动。新注册的用户一页没读，面板上却写着「近 7 天活跃 N 天」，而他自己
> 的热力图一格不亮——那个 N 是别人翻书的天数，属于跨用户泄露。同一份统计里的已读书本数本就按用户改写，
> 只有活跃天数没跟上；系列总数、藏书总数、总页数与各资料库体积是库级统计，本就该全站一个数，不受影响。
> 数据库结构未改动，历史数据无需迁移。

#### 修复
- **登录后的「近 7 天活跃天数」只统计当前用户自己的阅读日。** 它现在与正下方的活动热力图读同一张每用户
  活动表、用同一个「一天」的口径（服务器本地日历日），两处的数对得上。未启用多用户的单机部署照旧走全局
  统计，显示不变。

---

### 🏷️ v1.5.1 — 2026-09-01（LLM 刮削给每个状态正确的系列都多产一条「连载中 → unknown」的垃圾提案）

> 三家 LLM provider（Ollama、OpenAI Responses、OpenAI Chat Completions）在交出刮削结果之前，就把模型
> 给的状态过了一道「认不出就落 unknown」的兜底：模型漏了 `status` 字段（本地小模型的常态）、写成别名表
> 里没有的形态（繁体「連載中」、`serialization`）、或按提示词允许的取值老实填了 `unknown`，交出来的都
> 是 `unknown`。提案侧本有一条明确约定——数据源没给状态就留空，由「空提案不入队」丢弃，Bangumi /
> AniList / MAL / Comic Vine 都照办——只有这三家在上游就把空值折没了。后果是每次 LLM 全库刮削，每个
> 已有正确状态的系列都多出一条「连载中 → unknown」的提案，用户要手动逐条驳回；一旦误点应用（或用
> all 模式批量应用），正确状态就被抹成 unknown。数据库结构未改动。
>
> **收件箱里已经堆着的旧提案不会自动消失。** 本次改动只保证不再产生新的，旧的仍需人工清理：差异只有
> status 一条的整条驳回即可（收件箱勾选后可批量驳回，一次至多 100 条）；同一条提案里还夹着有用字段的，
> 改用「只补空缺」模式应用——它跳过当前值非空的字段，已有的正确状态不会被覆盖。已经被写成 unknown 的
> 系列需要在详情页手工改回：服务端没有留下它被覆盖前的值。

#### 修复
- **LLM 交出的状态只报模型确实给了、且我们认得的那些。** 三家 provider 统一走同一个数据源侧出口：没给、
  认不出、以及模型自己说 `unknown`，三种都留空——它们说的都是「数据源不知道」，不是一个能覆盖系列现有
  状态的事实。提案被接受后写进系列的那条路径仍保留「认不出就落 unknown」的兜底：那里用户已经裁决了这个
  字段要写，留空没有意义。
- **状态别名表补上繁体、日文与英文变体。** 「連載中」「已完結」「完結」「休載中」「serialization」
  「releasing」「on hiatus」「discontinued」等现在能被认成对应的状态码，而不是白白留空；大小写、`-`、
  `_` 与多余空白也一并归一。仍然认不出的写法照旧留空，绝不折成 unknown。

---

### 🏷️ v1.5.1 — 2026-09-01（作品群合集能被人工编辑和删除，改动在下一次重建时被静默丢弃）

> 作品群是由系列之间的关系连通推导出来的，不由人工建立。但 `/api/collections` 这份「把系列加进哪个
> 合集」的候选清单不按 `source_type` 过滤，把作品群合集也列了出来；写入端点同样不看 `source_type`。
> 两条后果都是静默的：往作品群里加系列返回 200、成员数 +1，下一次重建按连通分量做成员差集时把它删掉，
> 用户全程没有任何提示；删除作品群返回 200，下一次重建把它原样建回来，但 **id 变了**。第二条更严重
> ——合集 id 是对外暴露的，Mihon 的 `/mihon/collections/{id}/series` 与 OPDS 的 `/opds/collections/{id}`
> 都按它取数，id 漂移会让客户端书库里记下的条目与用户站内收藏的合集链接集体失效。数据库结构未改动。
>
> **库里已有的脏数据不需要迁移。** 被人工加进作品群的系列会在下一次重建时自然收敛掉——那正是这些
> 改动本来就会遭遇的结局，闸门只是把它提前到写入的那一刻并明确告知。被人工删掉的作品群同样已经在
> 之后的某次重建里换着新 id 建回来了，那次 id 漂移已经发生、无从追溯，重建流程会继续按稳定键
> （连通分量的最小系列 id）维持它此后的身份不变。升级后不必做任何清理动作。

#### 修复
- **作品群合集的四个写入端点一律返回 403。** 加系列、移除系列、改名、删除都被挡下，且响应说明它是
  从系列关联推导出来的。要改动作品群的成员，改系列之间的关联即可，重建会跟着走。
- **作品群不再出现在「加入合集」的候选列表里。** `/api/collections` 只返回可人工编辑的合集；合集页
  仍照常列出作品群，那条路径走的是 `/api/collection-views`。

#### 改动
- **作品群在合集页上以只读形式呈现。** 能看能进、成员网格照常展示——「这个系列的相关作品」是有价值的
  浏览视角，隐藏掉等于丢功能；但标题旁多一枚「只读」徽标，删除、改名与逐个成员的移除入口都不再给出。
- **一次性固化的合集不受影响。** 智能书架快照（`smart_snapshot`）与 AI 分组（`ai_grouping`）落地后
  归用户所有，没有任何流程会回头覆盖它们，增删改一如既往。

---

### 🏷️ v1.5.1 — 2026-09-01（接受提案时，刮削源建议**去掉**的标签与署名错误的作者一个都删不掉）

> 收件箱的 diff 面板按「当前值 → 提案值」的替换语义渲染，系列详情页的手工保存也是先清空再重建，
> 唯独接受提案那条写入路径只做 upsert + `INSERT OR IGNORE`，从不清空旧关联。同一个字段，两条写入
> 路径两种语义。系列上已有的标签/作者比刮削源给出的多是所有数据源的常态——Bangumi/AniList 给出的
> 标签集与用户手上那份很少完全一致——于是删除方向的改动全部落空，提案却被关单成「已应用」。
> 后果是三重的：界面报成功而标签一个没少；来源沿革记下的是提案值而不是系列的真实内容，审计链说谎；
> 系列的当前值永远追不上提案值，下一轮刮削同一个源又生成一条一模一样的提案，定时全库刮削会让用户
> 反复看到、反复「应用」同一条。数据库结构与线上契约均未改动。
>
> **已经被错误关单的历史提案：重新刮削一次即可补救，没有自动迁移。** 那些提案已是终态，服务里没有
> 重放入口；但正因为系列没收敛到提案值，同一个数据源再刮一次会照原样重新生成这条提案（收件箱里
> 可能已经堆着一条），这次「应用」就会真正生效。沿革里那些与系列内容对不上的旧记录会在该字段下次
> 被写入时覆盖掉，不作追溯修复。

#### 修复
- **接受提案时 tags 与 authors 整体替换。** 写完之后系列上的这两个集合等于提案值：提案里没有的标签
  被删掉，署名错误的作者被换掉。同一份刮削数据第二次跑不再生成重复提案。
- **来源沿革记的是系列的真实内容。** 那串文本按落库口径去重后写下，与系列上实际存在的标签、作者逐字一致。
- **标签与作者的写入错误不再被吞掉。** upsert、关联、外链的任何一处失败都整体回滚，不会再出现
  「标签没落库、沿革却记下了、提案照样关单成已应用」这种三方说法互相矛盾的结果。

#### 改动
- **锁与「补空」是替换语义下保住用户手工内容的两道口子。** 锁住 tags 或 authors 时整个字段跳过，
  既不写也不清空；「只补空缺」模式下这两个字段只有在系列上本来就没有内容时才参与写入，因此删不掉东西。
  归档内嵌 ComicInfo 的扫描增补不受影响——它按卷累积，本来就不是提案。

---

### 🏷️ v1.5.1 — 2026-09-01（智能书架命中数超过一页时，剩下的成员点进去永远看不到）

> 右栏只发一次不带 limit/offset 的请求，拿到一页就停；计数又用的是「这一页的条数」，
> 响应里的命中总数被丢掉。于是左栏写 42、右栏写 30，另外 12 个既没有翻页控件也没有加载更多，
> 谁都够不着——正是智能书架计数那份 doc 里明令要避免的分家。手工合集一次取完，所以不受影响，
> 两类合集行为不一致更容易被当成数据坏了。数据库结构与线上契约均未改动。

#### 修复
- **智能书架的成员能翻完了。** 右栏首屏仍只取一页，底部给出「加载更多」按 offset 往后追加，
  直到把命中的成员取全。几万个命中的书架也不会一次全灌进页面。
- **右栏计数改报命中总数。** 没加载完时显示「已加载 30 / 共 42 个系列」，加载完显示「42 个系列」，
  两种写法里的总数都与左栏同源。
- **慢网下切换合集不再张冠李戴。** 先点 A 后点 B、A 的响应后到时，整份丢弃而不是覆盖 B 的成员网格；
  此前只有标题受保护，网格会变成 A 的。

#### 改动
- **智能书架的「每页大小」不再兼任端点的截断上限。** 书架配置里的 `page_size` 只当「不指定时用哪个每页
  大小」的默认值；单次响应的体量由端点自己的上限（100）把关，`limit` 不再被 30/50/100 白名单吞掉，
  配置值为 0 的老书架也会退回默认值而不是返回空列表。

---

### 🏷️ v1.5.1 — 2026-09-01（会话过期一次，本机下载好的离线书与还没回传的阅读进度被整份删掉）

> 会话失效有三条路都指向「当前没有用户」，但只有一条是换人。前端把三者混作一谈：状态探测答
> `authenticated:false` 与 401 兜底都按「登出」处置，把 owner 标记、书目索引、缓存字节与待回传的进度队列
> 一并清空。而这两条恰恰是同一个人最常撞上的——30 天到期、管理员重置密码、他在另一台设备上改了密码
>（后端会踢掉该用户的全部会话）——下次打开页面即触发，用自己的账号重新登录后本机数据已经没了。
> 换人隔离本来就由「登进来的是不是同一个人」那条判定兜住，在「没有用户」这一步再清一次只多买到
> 「登出后设备再断网」这一个窄场景。数据库结构与线上契约均未改动。
>
> **已经丢过数据的用户没有恢复路径。** 缓存字节与进度队列都只在浏览器本地（Cache Storage 与
> localStorage），清空是就地删除，服务端从未收到过那些进度。已下载的书需要联网重下；那段没回传的
> 进度只能靠用户自己记得读到哪一页，手动翻回去。

#### 修复
- **会话过期与 401 不再删本机的离线数据。** 这两条只清登录态、回到登录页，离线书目、缓存字节与待回传
  队列原样留着：同一个人重新登录后队列继续回传，下载好的书也还在。
- **换人隔离改由「谁登进来了」单点判定。** 对账入口不再接受「没有用户」这个参数，真正换成另一个用户
  登录时照旧把上一个人的队列、书目索引与缓存字节清干净。
- **登出前先尽力把进度队列回传上去。** 登出这一刻会话仍然有效，是队列最后一次能上行的机会；传不掉的
  （断网时登出）随后照清——留着它，下一个在这台设备上登录的人会被自动当成自己的进度传上去。

#### 改动
- **离线放行的判据说明补齐。** 该判据从来只看本机的 owner 标记与书目索引、不看会话是否有效，会话过期前
  同样放行；过期后放出的仍是这台设备上这个 owner 自己下载的字节，没有多放出任何东西。

---

### 🏷️ v1.5.1 — 2026-09-01（UTC+8 时区里「当前连续」恒为 0，月初凌晨的阅读不算进本月回顾）

> 阅读活动按**服务器本地日历日**记账（这样「今天读了多少」才是用户所在的那一天），但几处读取仍按 UTC
> 日历日取「今天 / 本年」。两套日历在本地日与 UTC 日错开的那几个小时里分裂：UTC+8 的当地 00:00–08:00、
> UTC-5 的当地 19:00–24:00。数据库结构与线上契约均未改动，历史数据无需迁移。

#### 修复
- **连续阅读天数在非 UTC 时区不再恒为 0。** 统计页的「当前连续」按 UTC 日历日判断末次活动是不是今天/昨天，
  本地日领先 UTC 日时算出的间隔是 -24 小时、落后时是 48 小时，两侧都被当成断档；旁边的「最长连续」只比较
  相邻活动日、不涉及今天，所以一直是对的。现在「今天」与写入侧同取本地日历日。
- **月初/元旦凌晨打开回顾不再是空的。** 年度/月度回顾在调用方没指定年份时按 UTC 取默认年，UTC+8 的元旦
  凌晨会退回去年、UTC-5 的除夕深夜会提前跳到明年；月份边界同理，本地已跨月时按月查询捞不到刚写入的行。
- **热力图右端补回今天那一格。** 前端网格按 UTC 今天收尾，UTC+8 当地 00:00–08:00 读的书在图上没有格子可落。
  网格终点改取本地今天，格子内部的日期推进仍用 UTC 坐标，日期与星期几才不会错行。

#### 改动
- **「一天」的口径收进单一入口。** 新增服务器本地日历日的统一来源（今天、近 N 天下界、回顾期年月边界），
  读写两侧都从这里取日期，不再各自调用 `time.Now()` 决定时区口径。

---

### 🏷️ v1.5.1 — 2026-09-01（一边改名一边往库里拷新书，改名那本的阅读进度还是会丢）

> v1.5.0 修掉的是「同一个库的清理与扫描**同一轮到期**」那条路径：清理会被取走、接在扫描之后串行。
> 本次补的是另一条。两条排期由不同事件刷新——扫描由 `Create|Write`、清理由 `Remove|Rename`——因此会
> 分叉：库里只要还有持续写入（最典型的就是一边改名一边往库里拷 `.cbz`），扫描的去抖窗口就不断后移、
> 本轮永远不到期，串行取走的那段控制流根本走不到，而独立的清理派发照常把清理单独放出去，赶在改名重连
> 之前把旧行当成「文件已消失」删掉，阅读进度、书签、合集归属、阅读清单条目随 `ON DELETE CASCADE` 一起没。
> 同源的还有两条：清理撞上一次已派发、仍在跑的扫描（重连是扫描**末尾**才写的），以及同轮扫描失败后
> 清理只被推迟一个窗口、下一轮就单独跑掉。数据库结构与线上契约均未改动。

#### 修复
- **清理的判据从「本轮有没有扫描要跑」换成「这个库有没有未了结的改名重连」。** 三条信号任一成立就继续
  等下去：该库还有排期中、尚未派发的扫描；监听器有已派发未返回的该库扫描；别处（任务面板的「扫描资料库」）
  发起的扫描正在跑。等待期间这条清理留在排期里、时间戳原样不动，下一轮重判。
- **同轮扫描失败时，清理与扫描一起重新排期。** 只把清理放回去，下一个去抖窗口会因为「这个库没有排期中的
  扫描」而判定安全并直接删行；连扫描一起放回，才守得住「清理永远跟在一次成功的扫描之后」。

#### 改动
- **一条清理最多被推迟 2 分钟。** 从第一个删除/重命名事件起算，等过上限就不再干等，改为主动为该库派发一次
  扫描（越过扫描自己的 5 秒去抖）、把清理接在它之后串行。这条不牺牲安全——清理仍在一次**成功**的扫描之后
  ——代价是这次扫描可能读到一个还在拷贝中的半成品归档，下一次扫描会自愈。唯一没有上限的等待是「该库的扫描
  持续失败」：那种情形下删行正是要防的那种丢数据，宁可让幽灵记录一直留着。

---

### 🏷️ v1.5.1 — 2026-09-01（每改一次列表排序，服务端日志就多一条 ERROR）

> 服务端日志里反复出现 `cursor sort "name_asc" does not match request sort "created_asc"`：前端把
> `name_asc` 排序下算出的游标发给了 `created_asc` 的请求，后端拒绝并返回 400，那一次列表请求整个失败。
> 用户几乎察觉不到——前端的世代保护把这个 400 丢掉，随后正确的请求覆盖了结果——但每改一次排序就往日志里
> 写一条 ERROR。根因在前端：取数与「改筛选后重置页码」是两个 effect，React 按注册顺序执行，取数的先跑，
> 它手里的页码还没重置、游标还是上一个排序算出来的，于是发出一次注定被拒的请求，重置才随后生效。后端一侧
> 则是把「客户端手里的游标过期了」当成了异常。数据库结构与线上契约均未改动。

#### 修复
- **游标缓存跟着查询作用域走，作废的游标发不出去。** 缓存下来的「第 N 页起点游标」只在「除页码外的
  整套查询条件」（资料库、每页数量、筛选、关键词、排序）不变时才有效，作用域一变就读不到旧游标，
  改排序那一轮只会发出不带游标的请求。这条判据不依赖任何 effect 谁先谁后，往页面里再插一个 hook 也不会
  把它弄坏。
- **游标过期时列表照常出结果。** `/api/series/search` 收到用不了的游标（排序已换、串坏了、载荷不合法、
  或该排序本就不支持游标）时忽略它，按 `page` 走 offset 分页，并在响应里发回一个属于当前排序的新游标。
  手动改过的地址、分享出去的旧链接、浏览器前进后退都会产生过期游标，这是可预期的正常输入，不该让整页失败。

#### 改动
- **日志级别按「谁出的错」定。** 过期或无效的游标降到 `Debug`，不再往运维日志里刷 ERROR；服务端自身故障
  （SQL 执行失败等）仍然记 `Error` 并返回 500，不会被降级路径一起吞掉。

---

### 🏷️ v1.5.1 — 2026-09-01（存储掉线后点开漫画只有黑屏，看不到任何提示）

> 一块外置盘被拔掉，那块盘上整个资料库（57565 个系列）的书全部读不出来。用户点开任何一本，
> 阅读器**一直停在加载态**——全屏深色底加一个永远转不完的圈，没有任何文字提示；服务端日志里也只有
> HTTP 中间件那一条 `status=500`，运维同样看不出是哪个盘掉了。两侧各有一处断点：前端的
> `readerLoading` 除了 `loading` 还叠了「页清单是否属于当前这本书」，而失败路径上后者永远补不上，
> 于是加载态恒真、两套主题都先判它再判 `loadError`，现成的错误界面一次也渲染不到；后端 `getPagesByBook`
> 把底层的 `err` 整个丢弃，连一行 `slog` 都没有，「文件不存在」还是「归档损坏」的信息在这里断掉。
> 本次不做存储的自动检测与恢复，只让失败说清楚发生了什么。数据库结构未改动。

#### 修复
- **取页失败不再把用户留在黑屏上。** 只要有 `loadError` 就退出加载态，阅读器改为渲染错误面板
  （标题、说明、「重试加载」与「返回系列」两个按钮）。同一处断点也压着「归档里没有页」那条既有提示，
  一并恢复。Comimi 主题原先只有一行未翻译的 `Error:`，改为与默认主题共用同一块面板。

#### 改动
- **读不到书的字节时，失败按四类下发。** 先探测资料库根目录再看单条路径——存储离线时库内每条路径都会
  「看起来不存在」，不先探根就会把整块盘掉线误判成这一本被删了。判定沿用扫描器既有的原则：只有明确的
  `IsNotExist` 才算消失，权限与 IO 错误另算一类。四类各有状态码：**存储离线 503**（依赖的存储暂时
  不可用而非服务器内部错误，附 `Retry-After`）、**单文件缺失 404**、**归档损坏/加密/空档 422**、
  **路径权限或 IO 错误 500**。响应体在原有的 `error` 之外增加 `reason` 与资料库 ID / 名称 / 路径，
  老客户端只读 `error` 仍然可用。取页清单、取页图、整卷下载三条端点共用这套判定；封面不在其列——
  它读的是缓存目录里的缩略图，不随藏书所在的卷一起掉线。
- **服务端为每一次这类失败留一条可诊断日志。** 统一 msg `Book storage read failed`，带
  `op`（哪条端点）、`reason`、`status`、`book_id`、`library_id`、`library_name`、`library_path`、
  `path` 与底层错误，运维一眼能看出是哪个资料库、哪条路径、什么错。
- **界面按分类说人话。** 存储离线会指名道姓：「资料库「dmzj」（G:\dmzj）现在读不到。这块存储可能已被
  拔出、盘符变了或网络路径断开——把它接回来再重试。」文件缺失、归档损坏、权限错误各有各的说法，
  两个语言的词条都已补齐。

---

### 🏷️ v1.5.1 — 2026-09-01（进系列详情后，「返回资源库」第一次点击没反应）

> 从资料库点进一个系列，再点左上角的「返回资源库」，第一次点击**没有任何反应**，要点第二次才回得去；
> 浏览器自带的后退键同样要按两次。根因在资料库卡片：卡片本身就是一个 `<Link>`，而它的 `onClick` 里又做了
> 一次程序化跳转，一次点击于是往历史栈压了**两条**指向同一个详情页的记录。返回按钮走的是「回退一步」，
> 第一步只退掉了重复的那条，落回详情页自己，用户看起来就是「没反应」。同一个根因还让 Ctrl 点击 / 中键
> 点击卡片在开出新标签页的同时，把当前标签页也一起带去了详情页。资料库的筛选、排序与页码不受影响，
> 数据库结构与线上契约均未改动。

#### 修复
- **卡片的普通点击只由 `<Link>` 负责导航。** 卡片的 `onClick` 只在多选模式下拦下默认导航、改成切换选中；
  普通点击不再另走一次 `navigate`。历史栈恢复成一次点击一条，浏览器后退与页面返回都是按一次就动，
  Ctrl / 中键的「在新标签页打开」也回到只开新标签、当前页不动。
- **「返回资源库」直达资料库，不再回退一步。** 按钮的落点改为由系列的 `library_id` 直接算出。按钮写着
  「返回资源库」，而「上一页」未必是资料库——从搜索结果、关系图、合集、继续阅读进到详情页时，回退一步
  会把用户送去别处；历史栈有多深也不是详情页单个组件担保得了的事，这次的重复条目就是例证。改成直达
  之后，从哪个入口进来都落在该系列所属的资料库，深链、新标签页打开、刷新后直接点返回同样成立。
- **返回后资料库的浏览状态仍在。** 筛选、排序、页码由 `useLibraryFilters` 从 URL 与
  `library:{id}:settings` 恢复，直达 `/library/{id}` 会把它们重新写回地址栏，用户回到的还是离开前那一屏。

---

### 🏷️ v1.5.0 — 2026-08-31（修掉 golang.org/x/image 的已披露漏洞）

> 纯依赖升级，无功能变更、无数据库改动，升级无需额外步骤。

#### 依赖
- **`golang.org/x/image` v0.44.0 → v0.45.0**，修掉 GO-2026-6222。这条漏洞在本仓的可达路径上
  （`internal/images` 用它解 webp），`govulncheck` 因此报「你的代码受影响」而不只是「依赖里有」。
  升级后 `govulncheck ./...` 报 0 个漏洞。

---

### 🏷️ v1.5.0 — 2026-08-31（快速扫描首扫的书页数为 0，改回正常档位也补不上）

> 用 `scanner.scan_profile: fast_scan` 做首扫的书，`page_count` 是 0，而且**粘住**：用户把档位改回默认的
> `metadata_scan` 再扫，这些书仍然被跳过，页数与封面永远补不上，只有强制扫描能修。后果是这批书的进度
> 百分比、读完判定与系列已读统计一律算不出来，用户改回正常档位重扫，看起来「扫了但没用」。原因是增量
> 扫描的跳过判据只有「文件没变」这一条：fast 档位不打开归档，它入库的书页数本就是 0、封面为空，而文件的
> mtime 与大小与磁盘完全一致，于是换了档位的下一次普通扫描照样把它当成「无事可做」。修好后跳过要同时
> 满足两条——文件没变，**且**当前档位补不出这本书缺的数据。**已经存着 0 页数的用户**：升级后对该资料库
> 跑一次普通扫描即可，不需要强制扫描，页数与封面会自动补上（前提是档位已改回 `metadata_scan` 之类会打开
> 归档的档位；停在 `fast_scan` 上则维持原样，那个档位本就不读页数）。数据库结构与线上契约均未改动。

#### 修复
- **增量跳过的判据挂上当前档位的能力。** 缺页数就重读、不看档位，会把 `fast_scan` 变成每次全量重读，那个
  档位随之失去意义；因此只有当前这次扫描**补得上**那份缺失数据时才不跳过：会打开归档的档位遇到
  `page_count` 为 0 就重读，会读元数据的档位遇到 `cover_path` 为空就重读，`fast_scan` 两样都补不出，缺着
  也继续跳过。整库扫描与单系列扫描同口径。
- **纳入判据的是页数与封面这两样。** 它们由扫描本身产出，扫描不补就没有第二条路。内容哈希不在其中——
  缺哈希的书由扫描收尾发起的低优先级哈希回填任务负责补，那条路已经通了。
- **数据已齐的书照旧被跳过，增量扫描的速度不变。** 代价只落在真的缺数据的书上：内容为空或读不出页的
  坏档页数恒为 0，会在每次普通扫描里被重读一次——数量有限，换来的是这批书一旦修好就能自愈。

---

### 🏷️ v1.5.0 — 2026-08-31（库内软链指向同库内的真实目录时，同一批文件重复入库）

> 资料库里如果有一条软链指向**同一个库内**的真实目录——按作者、按状态做二次组织时很自然会这么建，例如
> `<库根>/Alpha (link) -> <库根>/Series Alpha`——同一批文件会以两条路径各入库一次：磁盘上的一个文件变成
> 两本书、两个系列，`book_count` 翻倍，去重、统计与阅读进度各算各的。原因是遍历的去重集合只登记递归入口
> （库根，以及每一条被跟进的软链目标），普通子目录从不进去，于是真实目录那一棵被普通遍历走过之后仍不算
> 「走过」，软链再把它走一遍。文档鼓励的那种「软链指向库**外**的外置盘目录」不受影响；两条软链指向同一
> 目录的菱形、以及 a 与 b 互指的环，从前就已经挡住了。修好后这类链被跳过，留下来的是**真实目录**那条路径。
> 数据库结构与线上契约均未改动。**已经重复入库的用户**：新的扫描不会再造出重复，但旧的那一份不会自己
> 消失——链接路径在磁盘上仍然存在，清理判定它没有缺失。要清干净，可以把库内那条软链删掉（或移出库根）
> 之后对该资料库执行一次清理；想留着这条链当组织视图的话，就在界面上直接删掉多出来的那个系列——它的路径
> 是链接那一侧的那个。被删掉的那份上如果记过阅读进度会一并消失，真实目录那份不受影响。

#### 修复
- **遍历把每一个走过的真实目录都登记进去重集合，不再只登记递归入口。** 身份取 `filepath.EvalSymlinks`
  解析出的真实路径，而不是 inode/设备号：后者要 `syscall.Stat_t` 的 `Dev`/`Ino`，Windows 上没有对应物，
  而 `build.sh` 要交叉编译出 Windows 产物。去重集合仍是每趟遍历现建、作用域只到这一趟，因此两个资料库
  各自软链到同一块外置盘的同一个目录时互不相干，谁也不会把对方的内容整个吞掉。
- **软链目录攒到本层走完之后再跟进。** 本层的真实目录到那时已经全部登记在案，指回同一棵树的软链才认得
  出来。这个次序同时定死了两条路径都通时留下来的是真实目录那条，与链接名的字典序无关：留链接那条的话，
  用户哪天删掉这个随手建的组织视图，整个系列在下次扫描时就跟着没了。

---

### 🏷️ v1.5.0 — 2026-08-31（`/` 要按 Shift 才打得出的键盘布局上，搜索快捷键打不开）

> 德语 QWERTZ 的 `Shift+7`、法语 AZERTY 的 `Shift+:` 这类要按 Shift 才能打出 `/` 的布局上，按 `/` 打不开
> 全局搜索，只会开关快捷键帮助面板——这些用户等于完全用不上搜索快捷键。原因是帮助面板除了认 `?` 这个
> 字符，还顺带认「Shift 加 `/`」这个组合，而 `KeyboardEvent.key` 给出的是**字符**、不是物理键：上述布局
> 打出 `/` 时事件正是 `key` 为 `/` 且 `shiftKey` 为真，于是先被面板那一支吃掉，走不到搜索。美式 QWERTY
> 不受影响——那里 `Shift+/` 打出的字符本来就是 `?`。修好后 `/` 在任何布局上都打开搜索，`?` 照旧开关帮助
> 面板。纯前端改动，数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **快捷键帮助面板只认 `?` 这个字符，不掺 shiftKey。** 用户真打出问号时 `key` 就是 `?`，无论他的布局要不要
  按 Shift、按的是哪个物理键，认字符这一条本身已经足够；再叠一个「Shift 加 `/`」的判断只会误伤那些拿
  Shift 打 `/` 的布局。资源库页的 `/` 聚焦搜索本就只认字符，不受这个问题影响。

---

### 🏷️ v1.5.0 — 2026-08-31（英文界面里计数为 1 的地方语法不对）

> 界面语言切到 English 后，凡是「数字 + 名词」的文案，计数为 1 时名词仍是复数：设置页的
> `1 issues need attention`、系列详情页的 `1 books` 与 `1 pages`、仪表盘的 `Active 1 days in the last 7`、
> 元数据审核的 `1 fields`、资料库工具栏的 `1 results in this library`。原因是词条渲染只做变量替换，
> 名词的复数形式被写死在英文词条里，没有任何一处按计数选形态；作者早先给任务气泡手工写成
> `1 task(s) running` 绕开了这个问题，那是从前唯一的应对方式。中文不受影响——中文本来就没有复数变化。
> 修好后英文按计数取正确形态，`task(s)` 这类将就写法一并去掉。词条 key 一条没增没减，两份语言表仍逐条
> 对齐；数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **词条渲染按 `Intl.PluralRules` 选复数形态。** 形态写在词条**值**里、分段标以分类名
  （`one=…|other=…`），不另立 `_one`/`_other` 这类后缀 key：后缀会让两份语言表的 key 集合按语言分叉，
  而中文只有一种形态，跟着补空壳 key 纯属负担。分类由浏览器原生的 `Intl.PluralRules` 按当前语言算出，
  不是「等于 1 取单数」——换成有 few/many 的语言这套写法照样成立。没有分段的词条走原路径原样返回，
  因此中文维持单一形态，其余上千条未涉及复数的词条一行不用改。
- **英文侧先迁移计数确实能取到 1 的那几条。** 设置页待修正项、系列话数与页数、仪表盘已读册数与活跃天数、
  连续阅读天数、元数据审核字段数、资料库结果数，外加改回正常写法的任务气泡。其余含计数占位符的英文词条
  沿用单一形态，机制已经就位，按需逐条迁移即可。

---

### 🏷️ v1.5.0 — 2026-08-31（系列元数据的并发编辑互相静默覆盖）

> 在系列详情页编辑元数据期间，如果服务端的值被别的途径改了——刮削应用了一条提案、另一个浏览器标签页
> 保存了、另一个用户改了——按下保存会把对方的改动整个盖掉，双方都收不到任何提示。保存是「先清空再
> 重建」的全量替换，因此对方新加的标签、作者与链接会被整批抹掉，不只是简介被覆盖。字段锁挡的是刮削器
> 那类自动来源，从不挡用户自己这次保存，所以锁上也拦不住。修好后，编辑期间服务端被改过时保存会被拒，
> 弹窗与用户敲进去的内容原样留着——不会一按保存就没了——并提示有人改过；用户看过提示后再点一次「仍要
> 保存」，即以自己这一份为准覆盖。数据库结构未改动，升级无需额外步骤；接口只是各多了一个可选字段，
> 不带它的调用方行为与从前一致。

#### 修复
- **系列元数据的手工保存带版本回验，冲突时拒绝而不是照写。** 版本取的是「编辑器管辖的那些字段」此刻
  的内容指纹，不是库里新加的一列自增号：改这些内容的写入方不止一处（手工保存、刮削应用提案、批量编辑、
  扫描增补），没有一个共同的写入口能保证「谁写了谁加一」，漏掉任何一处，那条路径下的覆盖就仍然是静默的。
  指纹由读路径算出，任何来源改了内容，用户手里那份版本自然作废。它刻意只覆盖编辑器管辖的字段——收藏、
  阅读进度、卷数页数与封面这些派生统计不算数，否则用户读完一本书就存不下正在写的简介。校验与写入落在
  同一次事务里，两个同时按下的保存不会双双通过检查。
- **保存的基线版本与表单内容同进同出。** 表单这份内容是从哪一版服务端数据长出来的记在一处，编辑期间的
  后台刷新既不重置表单，也不把这个基线换成新版本——换了就等于替用户认领了别人的改动，冲突检测形同虚设。

---

### 🏷️ v1.5.0 — 2026-08-31（中断的任务显示的处理速率被整段停机时长稀释）

> 任务中心里，**中断**状态的任务显示的「处理速率」是个被系统性压低的数：一个跑了 10 分钟、服务停了
> 一夜才重启的扫描任务，会显示成实际速率的约六十分之一。原因是速率按「开始时刻到结束时刻」算，而中断
> 任务的结束时刻是服务**下次启动**时才盖上去的，整段停机时长都被算进了分母、当成了在干活；停机越久，
> 这个数越离谱。其余三种终态（完成、已取消、失败）的结束时刻由任务引擎在任务体返回的那一刻当场盖上，
> 一直是准的；运行中、已暂停、取消中三种活动态量的是「从开始到此刻」，也不受影响。修好后中断任务不显示
> 速率这一项——它究竟停在哪一秒，进程被强杀的那一刻就没有任何地方记下过。计数、百分比、开始与结束时刻
> 照常显示，重试也不受影响。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **中断任务不再下发处理速率。** 服务下次启动时的那一笔批量盖章把 `finished_at` 与 `updated_at` 一起
  写成了重启时刻，库里因此换不出第二个可信的分母：任务停在哪一秒从来没被记录过，而重启可以发生在任意久
  之后。与其显示一个编出来的速率，不如把这一项去掉——这与四种终态都不发「预计剩余时间」同源，理由同样是
  那个数无从谈起。前端相应地在这一项缺席时整格不渲染，而不是回落成 `0/min`：那看着像「一分钟一条都没
  跑」，是另一种谎。

---

### 🏷️ v1.5.0 — 2026-08-31（存储 IO 面板里同一块盘裂成两行，后台排队数与暂停原因落在空行上）

> 「存储 IO 诊断」面板里同一块盘会出现两行：一行有并发数、没有读者也没有排队，另一行读者数、后台排队
> 数与暂停原因都在，却显示 0 并发、0 上限。资料库卡片上标的卷键只对得上那条空行，于是用户想弄清
> 「后台在等谁、为什么停着」时读到的是假数据——明明有作业在排队也显示成 0。触发条件是卷键含大写字母：
> macOS 的外置盘（`/Volumes`）、家目录里的资料库（`/Users`）都属于这一类，全小写的卷键（`/mnt`、
> `/var`）不受影响。限流本身一直是对的，并发上限、阅读优先与暂停都照常生效，只是面板上的数字串了行。
> 修好后面板报出的卷键与资料库卡片上的那个逐字一致。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **观测快照按调用方传进来的卷键归拢。** 卷键在发放存储令牌那一层被按两套口径加工：限流桶键把它转成
  小写，读者数、后台排队数与可暂停作业数这三张表却按原样存，快照于是拿小写的键去查原样键的表，同一块
  盘裂成两行，计数与暂停原因全落在其中一行上。现在归一收在申领令牌的入口一处，桶键与三张表共用同一个
  键；卷键在这一层只是一个不透明身份，大小写这类归一属于推导它的存储策略那一层——只有那里知道所在平台
  的文件系统区不区分大小写，而面板要显示的正是用户配置里的那个写法。

---

### 🏷️ v1.5.0 — 2026-08-31（无限滚动下做批量操作，前面几屏的卡片纹丝不动）

> 资料库切到无限滚动、往下滚过几屏之后，回头勾选前面某一屏里的系列点「标记已读」或「批量编辑」，
> 服务端其实已经改完了，但界面上那几屏的进度条与标签一点没动——只有最靠近底部的那一屏会跟着更新。
> 用户据此以为操作失败，往往会再点一次。触发条件只有一个：无限滚动模式下被操作的系列不在最后一屏；
> 分页模式一次只显示一页，一直是对的，单张卡片上的收藏按钮也不受影响。此前只能手动刷新整个页面
> 才看得到真实状态，修好后不必再刷。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **列表刷新的覆盖范围跟着屏幕上显示的范围走。** 无限滚动把多屏结果累积在同一个列表里，而批量操作、
  刮削、重新扫描之后的静默重取只取了当前页码那一屏，前面几屏因此停在旧数据上。现在无限滚动下的刷新
  会把已累积的每一屏都重取回来，按 id 就地更新，列表的条数与顺序不变；分页模式屏幕上只有当前页，
  仍然只重取当前页并整页替换，好反映新增与删除。刷新走的是 offset 分页，不依赖也不改写向前滚动用的
  游标链，接着往下滚不受影响。

> 用不支持 OPDS-PSE 的传统 OPDS 客户端浏览书目时，条目里那条充当封面/预览的「首页」图片链接取回的
> 是第 2 页；只有一页的归档更直接拿到 404，在书架上显示成破图。触发条件是客户端读取书目 feed 里的
> 第二条获取链接，与藏书内容无关，每一本书都是这样。支持 PSE 的阅读器（KOReader 等）用的是同一条目
> 里的流式链接，翻页与阅读进度一直是对的，不受这个问题影响；整卷下载也一直正常。修好后客户端刷新
> 一次书目即可，藏书不必重扫。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **书目里的「首页」链接按 OPDS 的页码口径下发。** OPDS 页图路由的页码是 OPDS-PSE 规定的 0 基下标
  （`pages/0` 就是第一页），而这条固定链接写成了 1 基的 `pages/1`，于是稳定地偏一页；单页归档没有
  第 2 页，于是 404。两套下标口径此前各写各的：路由与 PSE 流式模板按 0 基，这条链接按 1 基。现在
  链接的生成与请求的换算收在同一处，页号不再由调用点各自拼写。

---

### 🏷️ v1.5.0 — 2026-08-31（任务停下来了，百分比还停在上一帧，已停的任务还在倒数「剩余时间」）

> 任务中心里一条刚跑完的任务，计数与百分比会互相矛盾：`refresh_koreader_matching` 完成时显示
> `2 / 2` 却配着 `50.0%`——那个百分比是收尾前最后一次进度上报留下的。同一处还有第二个症状：
> 失败、中断、已取消的任务旁边照样挂着一个「预计剩余时间」，而它们已经不会再动了；对可重试的
> 中断任务尤其误导，看上去像是还在跑，用户因此不会去点重试。两个症状同源，都是任务收尾那一帧
> 没有重算派生字段。修好后旧任务不必重跑：百分比在任务列表读回时就按计数重算。数据库结构未改，
> 接口字段没有增删（终态不再下发 `eta_seconds`），升级无需额外步骤。

#### 修复
- **任务的百分比与速率跟着当帧计数重算。** 任务表此前有九条写入路径，百分比、速率、ETA 这几个
  派生字段靠每条路径各自记得算，而收尾的那两条（完成 / 已取消、失败）恰好没算，于是终态那一帧
  原样带着上一帧的数字。现在派生字段收口到任务表的唯一写入出口上，写入即重算，九条路径没有一条
  再有机会漏；连带修好的还有终态那一帧的平均速率——它此前同样是收尾前最后一帧的陈值。
- **已经停下的任务不再显示「预计剩余时间」。** 完成、已取消、失败、中断四种终态一律不再算 ETA：
  任务不会再推进，剩余时间无从谈起。停下来的任务要回答的是「做完了多少」（计数与百分比）和
  「花了多久」（详情面板里的开始与结束时刻），这两样都还在。运行中、已暂停、取消中的任务照旧
  显示 ETA，一点没变。

---

### 🏷️ v1.5.0 — 2026-08-31（下载中删掉的书又复活成读不了的 100%，改画质重下则把页数算成两倍）

> 一本已下载过的书，改了画质再点「缓存本书」，下载还在跑时点旁边的「删除」（按钮当时仍可点）：
> 下载跑完后这本书会重新出现在书架上，显示已缓存、100%，但离线打开读不了——删除时清掉的页清单
> 与书籍信息不会再下一遍，阅读器拿不到页清单。同一条「重下同一本书」的路上还有第二个症状：改过
> 画质、格式、滤镜或自动裁边之后再下一次，页数按两套 URL 重复计数，进度条冲到 200%，磁盘占用
> 实打实翻倍，而这多下的一套字节根本读不到——Service Worker 读页图时忽略查询参数，命中的始终是
> 先存下的那一份。改 N 次偏好翻 N 倍。修好后已下载的书不必重下：页数按页路径去重，进度条立刻
> 回到正确值；但此前重复下载多占的那份磁盘要重下一次这本书（或删掉它）才回收得了。数据库结构与
> 线上契约均未改动，升级无需额外步骤。

#### 修复
- **下载收尾前先确认自己还算数。** 下载开始时给这本书的索引条目盖一个本次下载的令牌，每下一件
  之前和收尾时都比对一次；对不上就说明这次下载已被作废——用户删了这本书、换用户清空了索引、或
  另一次下载接管了它。作废时立即停手不再耗流量，并把本次已写下、且当前索引没有认领的字节删掉，
  然后如实回报「这本书不在本机」，界面据此回到「未缓存」。被删掉的书不会再被收尾写回索引。
- **下载期间禁用删除按钮。** 与上一条是两件事：禁用只是让用户点不到，而收尾仍可能与换用户对账等
  别的路径撞上，所以作废检查照做。
- **页图按不带 query 的页路径落盘，一页一份字节。** 页图地址里的画质、格式、滤镜只是同一页的不同
  渲染，彼此可替代——Service Worker 读图正是忽略查询参数命中的。带 query 落盘就让同一页存下多份
  互不可达的字节：计数把它们各算一页，读取只取其中一份。现在请求仍按用户选的画质发出，落盘统一
  归到页路径上，重下覆盖同一批键；已缓存页数也按页路径去重，改过画质的老书立刻显示正确的进度。
  重下时还会清掉这本书名下不属于本次下载的键，把此前重复占用的磁盘还给用户。

---

### 🏷️ v1.5.0 — 2026-08-31（断网后刷新一次，离线书架和下载好的书全被挡在登录页外）

> 在线时把书下载到离线书架，之后断网（飞机、地铁）刷新页面或从 PWA 图标冷启动，打开「离线书架」
> 或某本已下载的书，看到的都是登录页——而登录同样需要网络，用户无路可走，离线阅读事实上不可用。
> 触发条件是断网加一次刷新或冷启动；只有「在线登录后保持标签页不刷新、断网再走站内跳转」这一条
> 窄路读得到离线书。这次放行的隔离保证到这个程度：共享设备上换过账号之后，新用户无论从界面点还是
> 直接输 URL 猜书号，都读不到上一个人下载的书，换人时那些缓存字节也会被删掉；但放行判据全部来自
> 本地（书目索引与归属标记都在 `localStorage` 里），能打开开发者工具改它的人——也就是这台设备的
> 持有者本人——伪造得出来。纯前端挡不住这一类使用者，真要隔离得靠系统账户或浏览器配置分开。
> 数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **连不上后端时放行离线书架与本机已下载的书。** 鉴权闸门此前只认「有没有登录用户」，而登录态探测
  （`GET /api/auth/status`）是普通 API，Service Worker 明确不接管它——断网时这个请求直接失败，
  探测被当成未登录，闸门于是把人送去同样需要网络的登录页，连预缓存好的离线书架页都进不去。现在
  探测失败时区分「后端答了错误码」与「根本没走到后端」（`backendUnreachable`），只有后者才进入
  离线态。后端答 4xx/5xx 一律照旧走登录页：它能应答就轮不到离线态，而且此时 Service Worker 的
  阅读回退也救不了场——它只在请求抛错时才回落缓存，错误码是原样透传的。
- **离线放行逐本认，不是一张通行证。** 放行范围只有离线书架与 `/reader/<已下载的书>` 两条路由，
  且要求本机存在归属标记、书号确实在当前用户的书目索引里；书号是可枚举的小整数，认「这台设备上
  有人下过东西」等于把所有书号一起放开。其余页面在离线态下仍回登录页——没有后端也没有内容可看。
  在线时的判定一点没松：未登录、须改密、管理员专属页面的行为全部照旧。
- **换用户时把上一个人的缓存字节也删掉。** 归属对账原先只清书目索引与待同步队列，已下载的书页
  留在 Cache Storage 里；Service Worker 的离线回退不经任何服务端鉴权，这些字节是设备上唯一还能
  泄露内容的东西。现在换人与登出都顺带整份删除离线书缓存。删除是异步的、可能失败，所以它只是清扫：
  隔离由同步清空的书目索引和按索引逐本放行的闸门判据保证。

---

### 🏷️ v1.5.0 — 2026-08-31（跨页选择后转移到外部资源库，报了成功却什么都没转）

> 在第 1 页勾选若干系列、翻到第 2 页再点「传输到外部资源库」，界面弹出绿色提示「所选系列已全部存在
> 于外部资源库」，确认框不打开，传输根本没有发起——而那些系列其实一本都不在外部资源库里。触发条件是
> 管理员开着外部资源库会话，且选中的系列里有不在当前页的（批量选择是跨页保留的，选择栏专门区分
> 「已选择 N 项 · 当前页 M 项」）。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **发起传输前按 id 补查跨页选中的系列。** 外部资源库覆盖表只装当前页的系列——每次拉取都整份替换成
  当前页的结果，系列列表同样只有当前页。于是第 1 页选中的那些系列，「共几本」与「已有几本」双双算成
  0，「需复制」跟着是 0，一路落进「已全部存在」那条分支。现在只把不在覆盖表里的选中项单独问一次
  后端，已在表里的不重问——翻一页不会变成整份选择集的全量重查。
- **状态问不到时不给「已全部存在」的结论。** 「需复制 0」能出自两种情形：所选系列确实都在外部资源库
  里，或者根本没问到它们的状态。现在只有每个选中系列的覆盖都问到了才提示「已全部存在」；有任何一个
  问不到就照常打开确认框交给用户决定，补查请求失败则提示「无法确认所选系列在外部资源库中的状态，
  请重试」。信息不足时绝不静默跳过用户的操作、还报一条成功。

---

### 🏷️ v1.5.0 — 2026-08-31（KOReader 一开始同步，管理界面就整片 500）

> 只要有任意一台 KOReader 设备成功推上第一条阅读进度，整个 KOReader 管理面就永久报错：设置页的
> KOReader 面板、账号列表、连接中心三处同时白屏，对应 `GET /api/system/koreader`、
> `GET /api/system/koreader/accounts`、`GET /api/system/client-connections` 三个接口一律 500。
> 改配置的 `POST /api/system/koreader` 同样报「保存失败」——配置其实已经写进库里，只是它末尾复用
> 读取接口回响应。触发条件是 `koreader_progress` 表里存在任意一行，同步本身自始至终正常工作。
> 数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **聚合出来的时间列按文本读回再解析。** SQLite 驱动只在结果列有声明类型（`DATETIME`）时才把库里
  存的时间文本转成 `time.Time`，而账号列表的 `last_used_at` 与统计的 `latest_sync_at` 都是
  `MAX(updated_at)` 包在标量子查询里算出来的——声明类型在表达式列上不存在，驱动原样返回字符串，
  扫进 `sql.NullTime` 直接报 `unsupported Scan`，整个查询连同它服务的三个接口一起失败。
  进度表为空时 `MAX(...)` 返回 NULL，`sql.NullTime` 收得下，所以此前一直看不出问题。现在这两列
  与设备诊断的 `latest_sync_at` 一样，先按 `sql.NullString` 读回，再交给同一个时间解析函数。

---

### 🏷️ v1.5.0 — 2026-08-31（取消后台任务后，任务中心不再把进度显示成满格）

> 取消一个后台任务，任务中心当场把它的进度写成满格：1000 本的资料库扫到第 30 本按下取消，界面显示
> `1000 / 1000`、`100.0%`，看起来像整库都扫完了。触发条件是取消任何一个在任务声明里报了总数的
> 任务——资料库扫描、指纹重建、外部库传输、KOReader 匹配刷新都算。已经落库的历史记录不做回填，
> 升级后新取消的任务才显示真实条目数。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **已取消的任务停在真正处理到的条目数。** 终态写入处对**完成**与**已取消**一视同仁，一律把已处理
  条目数补到总数，而它正是已取消任务唯一的写入处：一本都没读的那 970 本就这样被算成了做完，
  「做完了多少」这个数因此答错。现在补齐只发生在**完成**这一条上，**已取消**与**失败**、**中断**
  一样停在任务停下时真正处理到的那个数，上例显示 `30 / 1000`、`3.0%`。补齐对**完成**仍是必要的
  ——`rebuild_index`、`cleanup_library`、`ai_grouping` 这类任务把总数声明成阶段数却从不推进计数，
  靠它才显示成 1 / 1。

---

### 🏷️ v1.5.0 — 2026-08-31（重启服务后新起的后台任务重新出现在任务中心第一页）

> 重启服务后新发起的任务——扫描、重建索引、清理封面都算——在任务中心里一条都看不到，只有一屏重启
> 前的旧记录：任务确实在跑，界面上却像没起来。触发条件是重启前 `tasks` 表已攒够超过一页（50 条）
> 的记录，一次大库扫描就足够。同源的第二种表现与重启无关：一个长时间不上报进度的大库扫描，会被
> 后来陆续跑完的短任务一条条挤出第一页。数据库结构与线上契约均未改动，升级无需额外步骤；升级后
> 序号从库里已有的最大值接着发，历史记录不受影响。

#### 修复
- **任务序号跨重启单调递增。** 序号是任务中心的主排序键，由内存里的任务引擎发放，而引擎每次启动
  都从 0 重新数；任务表又没有行数上限（内存表那 200 条上限裁不到它，库里的记录只有用户手动清理
  才删）。于是重启后新任务的序号远小于重启前那几千条历史，被一路排到后面，翻不到。现在引擎在装配
  期从库里已用掉的最大序号接上。
- **活动态任务恒排在第一页最前。** 序号只在任务有更新时才递增，一个长时间不上报进度的任务会被后来
  的短任务超过——而它恰恰是用户正等着看的那一个。任务中心的定序因此改为活动态（运行中、已暂停、
  取消中）优先，其后才按最近活动降序；历史任务之间的相对顺序不变。

---

### 🏷️ v1.5.0 — 2026-08-31（扫描 cbr/rar 藏书不再把每本整卷解压一遍）

> 扫描一个 cbr/rar 藏书时，默认档位会为每本变化的书探测一次 `ComicInfo.xml`，而这次探测顺带把整卷
> 图片页全部解压了出来——扫描器紧接着就关掉归档，这份缓存一次都用不上。本该只读几十 KB 的条目头，
> 实际把整个归档从盘上读了出来：一个 24 MB / 60 页的 CBR，未命中的探测耗时 93.4ms、解压并缓存 60 个
> 条目共 24,576,000 字节，修复后是 372.8µs、0 个条目 / 0 字节；命中的探测从 9.9ms、7 个条目 /
> 2,457,639 字节降到 174.8µs、1 个条目 / 39 字节。机械盘与外置盘上 5000 本 CBR 的库，一次扫描因此
> 少读上百 GB，内存侧也不再为每个归档撑起最大 64 MiB 的会话缓存（还要乘以并发 worker 数）。阅读
> 路径的预取与缓存不受影响，顺序读全 60 页仍是 92.6ms → 97.3ms 的同一量级。数据库结构与线上契约
> 均未改动，升级无需额外步骤。

#### 修复
- **元数据探测与阅读取页各走各的扫描。** rar 是前向只读流，两者此前共用同一个前滚函数：它为顺序
  阅读预取途经的图片页，于是只要目的是探测元数据，整卷页字节也照解不误——注释写着要避免的正是这件
  事，代码却在做。现在探测单开一个临时 reader 逐条目头前进，只解压宽松匹配命中的那一个条目，途经
  条目由 `rr.Next()` 零解压跳过；前滚预取只服务 `ReadPage`，顺序阅读的滑动窗口缓存一如既往。
- **探测元数据不再把正在阅读的会话游标打回开头。** 探测此前无条件从头重开归档，读者的下一页因此
  要重新前滚一遍。临时 reader 不碰会话游标，边读边刮元数据不再拖慢翻页。

---

### 🏷️ v1.5.0 — 2026-08-31（带搜索词的资料库链接刷新后不再被弹回第 1 页）

> 在资料库搜索框输入关键词、翻到第 3 页，按 F5 或把地址栏链接分享给别人打开：页面先正确加载第 3
> 页，约 300ms 后自己跳回第 1 页并重发一次请求，看起来像链接坏了。同一处守卫在相反方向也会出错：
> 某个资料库在本机的第一次访问（浏览器禁用或隔离本地存储时则是每次访问），翻到第 3 页后第一次改
> 排序、每页数量或任一筛选，页码不回到第 1 页，且旧排序下算出的游标被带进新查询，那一页显示的是
> 错位、跳过的结果。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **页码与游标的重置只认用户操作，不再靠数水合轮数来避让。** 守卫此前是一个「跳过水合那一轮」的
  开关，可水合到达页面的轮数并不固定：带 `q` 的深链要两轮（先是筛选项，300ms 后才轮到防抖出来的
  关键词），首访且本地无存档时则一轮都不改。挡少了就把深链里的页码冲回第 1 页，挡多了就白吃掉用户
  的第一次操作。现在判据落在状态自己身上——`useLibraryFilters` 只在公开 setter 被调用时记一笔用户
  改动，`useResetPageOnFilterChange` 只认这一笔，水合分几轮到达都与它无关。
- **反向的两条行为保持不变。** 深链 `?page=3` 仍停在第 3 页；从 A 库切到 B 库仍恢复 B 库存档里的
  页码，且切库之后第一次改筛选照样回到第 1 页并清空游标。

---

### 🏷️ v1.5.0 — 2026-08-31（编辑元数据时，后台任务完成不再冲掉没保存的输入）

> 打开系列元数据编辑弹窗，改了简介、加了标签还没点保存，此时任一后台任务完成——扫描、刮削、封面
> 重建都算——编辑框里的内容就被静默换回服务端版本。弹窗还开着，用户不一定立刻发现，回头点保存，
> 存下去的是服务端那份，用户在编辑期间点过的字段锁也一并被抹掉。数据库结构与线上契约均未改动，
> 升级无需额外步骤；已经被冲掉的输入没有留存副本，需要重新填一遍。

#### 修复
- **表单重置同时看「是否在编辑」与「是否换了系列」。** 任务的进度与完成事件会推动 `refreshTrigger`，
  系列上下文随之静默重取，`series`/`tags`/`authors`/`links` 换成新引用（内容可以一模一样），表单
  重置 effect 就跟着跑，把用户正在写的内容盖掉。现在编辑态下只有换了系列才重置：同一系列的后台
  刷新不再动编辑框，非编辑态仍照旧跟随服务端最新值。
- **编辑期间切到别的系列，表单跟着换成新系列的值。** 「表单里这份内容属于哪个系列」记在 ref 里（与
  `useSeriesContext` 判断切换同一套写法），与新到达的 `series.id` 不符即重置——不会因为「正在编辑」
  就把上一个系列的简介与标签留在框里，跟着被保存到新系列头上。

---

### 🏷️ v1.5.0 — 2026-08-31（快速切换系列时，详情页不再挂着上一个系列的内容）

> 在关系图、合集或作品群里连点两个系列，第一个系列的 `/context` 还没回来就跳到了第二个：地址栏
> 是系列 B，简介、书列表、标签与提案却全是系列 A 的——A 的响应晚到一步，把 B 的内容整个盖掉了。
> 页面上还没有任何加载指示，用户不知道自己看的是上一个系列，在这一页上做批量已读，进度就写到了
> A 的书上——这是真的写错数据，且从界面上看不出来。切系列瞬间点保存也会把 A 的 title/summary/tags
> 打到 `PUT /api/series/info/{B 的 id}`。数据库结构与线上契约均未改动，升级无需额外步骤；已经被
> 写错的阅读进度与元数据没有留存副本，需要人工改回。

#### 修复
- **系列上下文按世代号收口，迟到的响应不再写页面。** `/context` 在发起时取一个世代号，写内容、写
  错误、清加载态三条路径都只认最新一次请求（与 `useLibrarySeries`、`useSeriesScraping` 同一套写
  法）。连点系列时 A 的响应到得再晚，也只会被丢弃。
- **切系列时先清空上一个系列的内容，并显示加载态。** 加载态此前由 `!series && books.length === 0`
  推断，而 effect 里读到的是上一轮渲染的闭包值——切系列时它还是上一个系列的非空值，于是加载态直接
  为 false。现在「当前内容属于哪个系列」记在 ref 里，与新的 `seriesId` 不符即判为切换：清空内容、
  显示加载指示；同一系列的刷新仍然静默，不闪加载态。
- **切系列窗口内的保存不再落到新系列 id 上。** 保存以 `series` 非空为前提，而 `series` 在切换瞬间
  已被清空，直到新系列的上下文到达才重新有值，那段「id 是 B、内容是 A」的窗口就此不存在。

---

### 🏷️ v1.5.0 — 2026-08-31（保存的智能视图不再丢掉高级筛选条件）

> 在资料库里设好「未读 + 评分≥8 + 最近 30 天加入」，存成智能视图，之后应用它——这三个条件被静默
> 清空，只剩标签、作者、状态、首字母与排序，结果集比保存时大得多，视图看上去像是坏了。保存按钮的
> 启用条件本来就把高级筛选算在内，于是只设了高级筛选、没设标签作者的那一次，存出来的是一个条件
> 完全为空的视图。后端 `smart_filters` 的六列与 `UpsertSmartFilterRequest` 一直都收这些字段，丢
> 的是前端这一侧。数据库结构与线上契约均未改动，升级无需额外步骤。但此前存下的视图，库里那六列本
> 来就是空的，升级不会把它们凭空补回来：需要重新设好高级筛选，再**用原来的名字存一次**——同名保存
> 会就地覆盖那条视图，不会多出一条。没有重存的旧视图按「这六维都不筛选」应用，与升级前表现一致。

#### 修复
- **保存视图时把六个高级筛选维度一起发给后端。** 阅读状态、评分区间、进度区间、加入天数此前根本
  没有进过请求体，落库的那条视图从一开始就是残缺的——应用时的清空只是这件事的显影。现在
  `saveSmartFilter` 收下当前的 `AdvancedFilters`，六个维度与标签、作者一样是视图的组成部分。
- **读回与应用时把六个维度还原成筛选状态。** 从后端读回的行经 `normalizeRemoteSmartFilter` 补齐
  缺省，应用时经 `smartFilterToSnapshot` 落回 `AdvancedFilters`。缺省一律补 `null` 而不是留空：
  「这一维不筛选」判的是 `!== null`，`undefined` 会被当成设过，凭空多出一个不可见的筛选条件。
- **「一条视图由哪些维度组成」只由一处回答。** 这份字段清单此前在保存、旧数据迁移、应用三处各写
  一份，只有其中一份漏了高级筛选，前端就此与后端的六列漂移。现在三处都问
  `smartFilterRequestBody` 与 `smartFilterToSnapshot`，新增筛选维度时不必再重新想一遍。
- **保存失败后不再在视图列表里留下幽灵条目。** 保存是乐观插入的，请求失败时只弹了提示、没有回滚，
  留下的条目带着客户端 id，后端并不认识它：用户去删只会拿到 404，再被删除那侧的回滚原样放回来，
  只能刷新页面才消得掉。现在保存失败与删除失败一样会把列表还原。

---

### 🏷️ v1.5.0 — 2026-08-31（页数未知的书，阅读进度不再被钉死在第 1 页）

> 用快速扫描首次入库的书页数记作 0。此后在阅读器里读到第 42 页，上报返回 200「Progress updated」，
> 落库的却是第 1 页：下次打开这本书从头开始，「继续阅读」、系列已读统计、读完判定跟着一起错。同一个
> 页码改走离线队列补传反而写得对——同一份输入，两条端点结果不一致。数据库结构与线上契约均未改动，
> 升级无需额外步骤：已被写成第 1 页的进度没有留存副本，需要重新翻到原处上报一次。这些书的页数本身
> 仍要等一次强制扫描才补得上（普通扫描因文件未变而跳过），但在那之前进度已能正常记录。

#### 修复
- **页数未知时不再把进度夹成第 1 页。** 单本进度端点先把页码夹到 `page_count` 上界、再把小于 1 的
  抬回 1。`page_count` 为 0 表示页数未知，不是「这本书只有 0 页」，于是任何页码都先被夹成 0、再被
  抬成 1，永远落在第 1 页。现在上界只在页数已知时才生效，页数未知的书按用户报的页码原样记录；
  页数已知的书照旧夹到上界，小于 1 的页码照旧归一化为 1。
- **「把用户报的页码夹进本书合法范围」只由一处回答。** 这条边界此前由单本进度、批量进度同步、阅读
  书签三条写入路径各写一份字面量，只有单本那份漏了「页数未知」的判断，同一份输入于是在两条端点上
  给出不同结果。现在三处都问 `clampPageToBook`，日后新增写入点不必再重新想一遍。

---

### 🏷️ v1.5.0 — 2026-08-31（缩略图选 AVIF 不再把封面生成拖成小时级）

> 在设置页「媒体」里把缩略图格式选成 AVIF 之后，生成一张 400px 封面要 55 秒，同一张图换成
> WebP 只要 60 毫秒——慢了约 480 倍。千本规模的库首次扫描，封面阶段从分钟级变成小时级：扫描
> 显示早就完成了，封面却整夜一张一张往外冒，封面 worker 全程占满 CPU。阅读页带 `?format=avif`
> 取图、AI 放大把 AVIF 中间态落盘也走同一条编码路径，同样中招。现在同一张封面 115 毫秒编完。
> 数据库结构与线上契约均未改动，升级无需额外步骤：已经生成的 AVIF 封面本身是完好的文件，原样
> 保留，不需要重建；此后新生成的封面体积比编码库的默认档还小两成左右。

#### 修复
- **AVIF 编码不再掉进最慢档。** 编码参数只填了质量，档位（`Speed`）留空。这个字段的 Go 零值是
  `0`，而在 libavif/aom 里 `0` 恰恰是**最慢**的一档，不是「没指定」——编码库对质量判的是
  `<= 0` 才回落默认值，对档位判的却是 `< 0`，于是零值被当成「用户显式要求最慢档」原样送进
  编码器。两个字段对零值的处理不一致，正是踩空的地方。现在档位一律显式给出。
- **档位取 8，是耗时与体积曲线的拐点。** 实测同一张 400px 封面：最慢档 71 秒 / 11250 字节，
  8 档 99 毫秒 / 13149 字节，编码库默认的 10 档 23 毫秒 / 15250 字节。从 10 降到 8，体积省掉
  约两成而耗时仍在百毫秒级；再往下降到 7 及以下，耗时逐档翻倍，体积却只再省个位数百分比。
  缩略图每本书一张、批量生成，速度权重更高，但也不必把 AVIF 本来的体积优势全部让掉。
- **色度取样同样显式给出。** `ChromaSubsampling` 的 Go 零值是 4:4:4，而编码库的默认值是
  4:2:0——又一处「零值不等于未指定」。交付给客户端的封面与页图取 4:2:0，同档位下比 4:4:4 又小
  又快；AI 放大只喂给外部引擎、不外发的中间态取 4:4:4 加满质量，保住细节。
- **「AVIF 该用什么参数」只由一处回答。** 这套参数此前在两个调用点各写一份字面量，两处都漏了
  档位。现在封面/页图与放大中间态各自问 `avifDeliveryOptions` 与 `avifIntermediateOptions`，
  日后新增调用点不必再重新想一遍，也不会再漏掉某个字段。

---

### 🏷️ v1.5.0 — 2026-08-31（清理未引用的封面不再顺手删光页图磁盘缓存）

> 跑一次「清理未引用的封面 / 清理缩略图」任务，整个页图磁盘缓存连同 `<cache.dir>/pages/` 目录
> 一起被删光。`cache.dir` 有默认值且会被强制补齐，所以只要开着页图磁盘缓存，这条路径必然踩中。
> 数据库结构与线上契约均未改动，升级无需额外步骤：被误删的页图缓存没有留存副本，首次重新翻阅
> 时会重新解码转码一遍，之后恢复正常。

#### 修复
- **清理缩略图不再删掉页图磁盘缓存。** 缩略图目录就是 `cache.dir` 本身，页图磁盘缓存是它下面的
  `pages/` 子目录；清理器按「不在 `cover_path` 集合里就删」逐文件判定，页图缓存文件一条也不在
  那个集合里，于是整棵子树被删干净，收尾移除空目录时连 `pages/` 自己也没保住。现在清理遍历跳过
  这些子目录，被引用的封面照旧保留、未被引用的照旧清掉。
- **「cache.dir 下哪些不是缩略图」只由一处回答。** 这条边界此前由重建缩略图与清理缩略图两条
  路径各记一份，后者漏了，误删就此发生。现在缩略图目录、页图缓存目录与两者的包含关系都收进
  `config.ThumbnailDir` / `config.PageCacheDir` / `config.NonThumbnailDirs`，各清理路径只问它；
  日后新增缓存子目录只需登记一次，不会再漏掉某一条。

---

### 🏷️ v1.5.0 — 2026-08-31（手改的系列标题不被扫描打回目录名）

> 系列里只要有一本书带 `ComicInfo.xml`，一次重新解析（强制扫描、该书 mtime/size 变了、该系列
> 新增一卷）就会把用户在详情页手改的标题打回目录名，A-Z 索引的首字母跟着回退；同时把用户为放行
> 刮削而解开的 `title` 锁重新锁死，此后刮削永远写不进标题。数据库结构与线上契约均未改动，升级
> 无需额外步骤：库里已被扫描锁上的 `title` 保持原样，但现在在详情页解锁一次就一直有效，不会再被
> 下一次扫描锁回去；已经被打回目录名的标题没有留存副本，需要重新填一次。

#### 修复
- **手改的系列标题不再被扫描打回目录名。** 扫描把归档内嵌的 `ComicInfo` 增补进系列时，
  `summary`、`publisher`、`status`、`language`、`rating` 都过了一道过锁函数，唯独 `title` 绕开它、
  无条件写成目录名。判据不只是锁：扫描能给 `title` 的唯一值就是目录名，而目录名已经原样存在
  `name` 列里——库里一旦有 `title`，扫描就不带来任何新信息。现在扫描只给还没有 `title` 的系列用
  目录名兜个默认值，已有的标题原样保留；新系列首次入库仍然取目录名。
- **解锁过的 `title` 不会被扫描重新锁上。** 增补分支里有一句无条件的「系列名默认始终锁定」，
  并把重组后的锁写回库中，用户主动解开的锁于是被扫描悄悄撤销；此后写入器里的
  `if !locked["title"]` 永不成立，刮削与 AI 提案都写不进标题。锁定字段是用户在详情页开合的开关，
  归用户所有：扫描只读它来决定自己能写哪些字段，不再写它。目录名与默认锁只是新系列建行时的初值。
- **A-Z 索引的首字母跟着实际标题走。** 增补分支固定按目录名重算 `name_initial`，用户把标题改成
  中文后，系列仍留在按目录名算出的字母下。现在首字母由实际写入的标题推出，与人工编辑、刮削写入
  两条路径口径一致。

---

### 🏷️ v1.5.0 — 2026-08-31（取消掉的任务，气泡不再永久钉在侧边栏）

> 取消任何一个后台任务后，它的气泡会一直转着 spinner 留在左下角：既不自动消失，也不被
> 「清除已完成」清掉，连关闭按钮都不给，用户只能刷新页面才赶得走它。服务重启后转入中断的
> 任务同样如此。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **取消掉的任务，气泡会自己消失，也关得掉、清得掉。** 后端写进任务状态的是 `cancelled`
  （双 l），侧边栏气泡四处判断却都写成 `canceled`（单 l），永远匹配不上：终态延时移除不安排、
  「清除已完成」跳过它、图标落到转圈那一档、关闭按钮不渲染——一个拼写错误同时造成四种后果，
  是因为同一份终态判断在气泡 hook 与组件里各抄了一遍。现在终态与活动态的判定收进
  `utils/taskStatus`，`isTerminalTaskStatus` 与 `isActiveTaskStatus` 互补，气泡与任务中心都只问它。
- **服务重启后中断的任务，气泡同样赶得走。** `CONTEXT.md` 定义的终态有四种，气泡只认三种，
  中断不在内，于是中断的气泡与被取消的一样永久留在侧边栏。现在四种终态齐全；中断另给琥珀色
  警示图标，不与失败共用红叉——它不是失败，任务体没出错，只是没跑完，可重试。
- **进度条右侧显示的是状态文案，不是词条 key。** 总数未知（`total == 0`）时那一格渲染
  `taskBubble.status.<状态>`，而 `cancelled`、`cancelling`、`interrupted` 三个词条两份语言表里
  都没有，用户看到的是词条 key 本身。现在三个词条在 zh-CN 与 en-US 同时补齐，后端任何状态都
  到不了的死词条 `taskBubble.status.canceled` 一并删除。
- **一个任务正在取消时，气泡头部不再显示「所有任务已完成」。** 侧边栏把活动态只算成运行中与
  已暂停，而取消中也属于活动态：任务体还在收尾，计数却已经归到已完成那一侧。现在活动态含
  运行中、已暂停、取消中三种，与任务中心的口径一致。

---

### 🏷️ v1.5.0 — 2026-08-31（弹窗里打字，焦点不再被抢到关闭按钮上）

> 全局搜索弹窗与「新增/编辑资料库」表单里打字，打到一半焦点会跳到右上角的关闭按钮，后续按键
> 全部丢失，空格还会直接把弹窗关掉；扫描进行中即使不打字，焦点也会随进度推送被反复夺走。
> 数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **弹窗里打字，焦点不会再被抢到头部的关闭按钮上。** 共享弹窗壳 `ModalShell` 把 `onClose`、
  `closeOnEsc` 放进了 effect 的依赖数组，而调用方普遍传内联箭头（`onClose={() => setOpen(false)}`），
  每次外壳渲染都是新引用，effect 随之卸载重装：卸载时把焦点还给打开弹窗的那个元素，重装时再用
  `requestAnimationFrame` 把焦点抢回弹窗的第一个可聚焦元素——也就是头部的关闭按钮。而搜索词与
  资料库表单值都是外壳的 state，在弹窗里打字必然让外壳重渲染，于是每敲一下就把焦点抢走一次；
  搜索响应返回、SSE 推扫描进度同样触发重渲染，不打字也会被夺走。现在这两个入参改由 ref 持有，
  effect 只依赖 `open`，弹窗从打开到关闭之间只装一次；聚焦逻辑也先判焦点是否已在弹窗内。
- **打开弹窗时，焦点直接落在第一个输入框，而不是关闭按钮。** 头部在正文之前渲染，「第一个可聚焦
  元素」永远是关闭按钮，用户每次都得先点一下输入框才能打字。现在优先取第一个输入类控件，没有
  才退回第一个可聚焦元素——焦点仍然必须进弹窗，读屏软件与键盘导航不受影响。
- **多层弹窗叠加时，一次 Esc 只关掉最上面那层。** 每个挂载中的弹窗都往 `document` 上装自己的
  keydown，谁都没有「我是不是最顶层」的判定，一次 Esc 会把所有层一起关掉，Tab 也会被下层的
  焦点陷阱拽回它自己的面板。现在弹窗打开时登记进一个模态栈，键盘只由栈顶那层响应。
- **多层弹窗叠加再经历一次重渲染，关闭后页面滚动能恢复。** 锁滚动前的 `body.style.overflow`
  由每层各记一份，而 React 重渲染时先跑完所有 cleanup 再跑所有 setup，后装的那层会把已经是
  `hidden` 的值当成原值记下来，此后无论怎么关弹窗，整页滚动都卡在 `hidden`。现在原值由模态栈
  在栈从空变满时记一次，栈空时才还原。
- **弹窗打开时，全局快捷键整体让位。** 应用外壳与资源库页的快捷键只判「事件目标是不是可编辑
  元素」，而弹窗里的焦点常停在按钮上，判不出来：按 `/` 会再叠一个搜索框，按 `g`+`s` 会直接路由
  跳走、把弹窗留在新页面上，在资源库页按 `e` 会在弹窗背后切换批量选择模式。现在两处都先问模态栈
  有没有弹窗打开。

---

### 🏷️ v1.5.0 — 2026-08-31（卷视图里的「全选」不再选中整个系列）

> 系列详情从卷列表点进某一卷后，批量选择的「全选」会选中整个系列的书，用户以为只标了这一卷，
> 实际把整个系列都标成了已读。数据库结构与线上契约均未改动，升级无需额外步骤；已经被误标的
> 阅读进度，在同一处重新框选后「标为未读」即可改回来。

#### 修复
- **在某一卷的视图里点「全选」，只选中这一卷的书。** 卷视图（`?volume=...`）只渲染当前卷的书，
  底部选择栏却渲染在这个分支之外、与整页共用，而「全选」取的是系列全部书的 ID，与当前卷无关；
  接着点「标为已读」，`POST /api/books/bulk-progress` 就带上了整个系列的每一本——写错的是数据
  范围，页面上还看不出来。现在全选的范围等于页面此刻渲染的那批书：在卷视图里就是这一卷。
- **点完「全选」后，按钮文案翻成「取消全选」。** 可选总数按「卷数 + 独立书数 + 全部书数」算，
  独立书被算两遍、卷又额外加一遍，永远大于全选实际选中的数量，于是 `allSelected` 始终为假、
  文案不翻转，用户无从判断自己到底选中了什么。现在可选总数与全选实际选中的那批书同源。

---

### 🏷️ v1.5.0 — 2026-08-31（并发刮削不再把候选写串系列）

> 资料库页对一个系列点了刮削、响应还没回来时又对另一个系列点一次，弹窗里的候选与「当前值」
> 对比列可能属于前一个系列。数据库结构与线上契约均未改动，升级无需额外步骤；已经因此生成的
> 错误提案在提案中心拒绝即可。

#### 修复
- **资料库页并发刮削，弹窗里的候选与对比列不再串到另一个系列上。** 卡片只禁用发起刮削的那一颗
  按钮，别的卡片照常可点，于是 A 的取候选请求在飞时用户仍可以对 B 再点一次。取候选的三个请求
  与弹窗里的重搜此前都没有世代判定，谁最后返回谁就写进弹窗状态：B 先返回把弹窗指向 B，A 后返回
  再把 A 的详情、标签与候选盖上去，用户挑一条应用就给 B 生成了一条由 A 的候选拼出来的提案。
  现在取候选与重搜共用一个世代号，只有最新一次的响应能写弹窗状态、能清加载态、能弹错误提示。

---

### 🏷️ v1.5.0 — 2026-08-31（fast 档位的强制扫描不再清空页数与封面）

> `scanner.scan_profile` 设为 `fast_scan` 时，任何强制扫描都会把整库每一本书的页数清零、封面抹掉，
> 且此后不会自愈。数据库结构与线上契约均未改动，升级无需额外步骤；已经被清空的藏书要切到
> `metadata_scan` 这类打开归档的档位再强制扫描一次才能补回来——fast 档位没有页数与封面的来源。

#### 修复
- **`fast_scan` 档位下的强制重扫、重建搜索索引、重建缩略图，不再把整库的页数清零、封面抹掉。**
  fast 档位不打开归档，页数与封面只能沿用已入库的旧值，而扫描开头那份已入库快照此前只在非强制
  扫描下填充，于是强制扫描里「保留旧页数/封面」那条分支永远拿不到旧值，入库时把 `page_count`
  写 0、`cover_path` 写空。这三条路径都以强制扫描发起，而被清空之后 fast 档位既不打开归档也不排
  封面任务，后续的增量扫描又因 mtime+size 没变而跳过这些书，页数与封面再也回不来。现在这份快照
  无论是否强制扫描都完整填充；强制扫描仍然不吃增量跳过——跳不跳过由遍历里那处独立的守卫决定。

---

### 🏷️ v1.5.0 — 2026-08-31（改名重连不再被同轮的库清理抢跑）

> watch 模式下给一本书改名，阅读进度会丢。数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **监听模式下改名一本书，阅读进度、书签、合集归属与阅读清单条目不再丢失。** 改名会产生
  Rename(旧名) + Create(新名) 两个事件，分别给这个库排期一次清理与一次扫描。此前两者共用同一个
  去抖窗口并在同一次 tick 里并发派发，而清理只做 stat、比要走完整棵树并在末尾才写改名重连的扫描
  快得多，于是稳定抢先把改名前那一行当成「文件已消失」删掉，挂在这本书上的记录随之级联消失——
  改名重连在 watch 模式下等于不存在。现在同一个库的清理接在该库这次扫描之后串行；扫描没跑成时
  不清理，改为重新排期等下一个窗口，宁可让幽灵记录多留一会儿也不冒删错的风险。

---

### 🏷️ v1.5.0 — 2026-08-31（分页排序补齐末位唯一键）

> 十处 `LIMIT/OFFSET` 分页的 `ORDER BY` 在排序键平局时没有区分先后的末位键，行序由查询计划决定。
> 排序键不平局时行序逐字不变；数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **提案中心、AI 分组提案、合集、阅读清单、智能书架，以及 OPDS / Mihon 的系列分页，排序末位
  统一补上唯一键。** 这些分页此前止步于置信度、时间、`sort_order` 或名称——都可能整批相等：
  提案是批量入库的，同一批置信度与时间逐字相同；OPDS / Mihon 按 `COLLATE NOCASE` 比名称，
  大小写不同即算相等。平局行之间谁先谁后此前由查询计划决定，翻页因此可能在页边界重复或漏掉
  条目。补上末位唯一键后，同一批数据的翻页与一次性取数逐位相同。

---

### 🏷️ v1.5.0 — 2026-08-31（资料库翻页不再把同一条目发两遍）

> 按加入时间或更新时间排序翻页时，第 1 页的最后一个条目会再次出现在第 2 页开头。
> 数据库结构与线上契约均未改动，升级无需额外步骤。

#### 修复
- **按「最近更新」「最近加入」排序翻页，不再重复条目、也不再漏掉与翻页边界同一秒的条目。**
  这两个排序的翻页从第 2 页起走键集游标，边界谓词把上一页末行的时间当参数与 `created_at` /
  `updated_at` 比大小。这两列由 `CURRENT_TIMESTAMP` 写入，存的是 `2026-05-01 12:00:00` 这样的
  文本，而驱动会把 `time.Time` 参数写成 `2026-05-01 12:00:00 +0000 UTC`——SQLite 比的是文本，
  同一时刻的两种写法既比不出相等、前者还总是排在后者之前，于是倒序把边界行又发了一遍、
  正序则把与边界同一秒的行整批跳过。现在参数按列的存储格式绑定。按名称、收藏、册数、卷数、
  页数排序的翻页不受此问题影响。

---

### 🏷️ v1.5.0 — 2026-08-31（任务体干活的资格收进一个句柄）

> 后台**任务**的任务体干活所需的三样资格——写这个任务的进度、在可中断点问一句**暂停闸门**、
> 发起一次**磁盘作业**——收进一个交下来的**任务句柄**。除下面这一条外，任务的进度、文案、
> **终态**与并发徽章逐字不变；配置结构、数据库结构与线上契约均未改动，升级无需额外步骤。

#### 改动
- **KOReader 的指纹重建不再把被暂停闸门或存储令牌挡下的书计入「已哈希文件数」。** 那些书一个
  字节都没读。此前该任务与文件身份重建对同一个指标给出不同答案——后者是在读盘出错的检查之后
  才 +1——现在两处口径一致：只数真正被读过的书。慢盘上排队与暂停最多，这个数字与实物的偏差
  也最大，而它是任务面板上用户唯一能看到的吞吐量。

---

### 🏷️ v1.5.0 — 2026-08-31（后台磁盘作业收进单一入口）

> 后台**任务**每动一次磁盘，此前都要自己抄一遍同一套仪式：解析存储策略 → 按工种挑并发上限 →
> 申领**存储令牌** → 过**暂停闸门** → 干活 → 归还令牌 → 把等待与暂停的耗时折进指标。全仓八个
> 取用点各一份，`scanner` 与 `api` 还各自维护了一份取令牌的辅助方法与一份逐字相同的上限公式。
> 本批把这套仪式整个收进新的 `internal/diskwork`：调用方交出「干哪一类活、字节落在哪」和一个
> 闭包，其余全部由模块承担。八个取用点逐个转换完毕，旧接口在同一批里删除；另有一处从来就没抄过
> 这套仪式的读盘（KOReader 的书籍指纹重建）一并收进来，见下。
>
> 配置结构、数据库结构与线上契约均未改动，升级无需额外步骤。

#### 改动
- **每个工种能并发几个，改由工种自己决定，不再取决于发起它的是哪个子系统。** 此前同一个工种在
  两个包里会拿到两个不同的上限——`identity_hash` 在扫描器里是 min(扫描并发, 哈希并发)，在维护
  任务里是 min(哈希并发, 归档打开并发)，而它根本不打开归档；`metadata_scan` 同样分叉。现在按
  「这个工种到底在干什么」裁定：读归档元数据用归档打开并发、算文件指纹用哈希并发、构建封面用
  min(归档打开并发, 封面并发)、写缓存用封面并发。
  - **影响面只有手工把某个库的四项并发配成不同正值的部署。** 四种存储档位的内置值一个都不受
    影响：默认档与 SSD 档四项全为零（本就不限流、不排队），外置硬盘档与网络存储档四项全为一，
    新旧公式在它们上面结果完全相同。
- **按下暂停后，后台不再继续往盘上写缩略图。** 此前从上一次暂停检查到缩略图落盘之间隔着整个
  图片转码，暂停在这一段是不生效的——用户按下暂停，盘上仍会继续多出文件。现在写文件之前必过
  一次闸门。
- **存储策略的解析源统一成「字节落在哪」。** 此前有五处按**资料库根**解析——扫描器的归档打开与
  两处指纹取这次扫描的库根，维护子域的两处指纹回填取那本书所属资料库的路径——现在一律按真正被
  读写的那个文件的路径解析。
  存储策略走最长前缀匹配，因此只有**配了比库根更深的策略条目**时，这几处生效的档位才会变；
  只按库根配策略的部署不受影响。缓存目录的写入另有一条规则：卷键仍由缓存目录本身决定，而 IO
  策略在它与藏书同在一块盘上时服从藏书那一侧——它通常落不进任何资料库的前缀，却和藏书抢同一
  块盘。
- **慢盘上，KOReader 的书籍指纹重建此后为阅读让路。** 这个任务逐本读完整个文件算指纹，此前
  全程不取令牌——外置硬盘档与网络存储档下，用户一边翻页一边跑指纹重建，盘被两边一起抢。现在
  它和其余磁盘作业同形：过闸门、取令牌，因而遵守「为阅读让路」与「只在空闲时干重活」两项设置，
  等待与暂停的耗时也进了任务面板。匹配刷新任务的第一阶段就是这次重建，一并受益。
  默认档与 SSD 档不限流，不受影响。
- **慢盘上「等令牌等了很久」现在九处都会记日志。** 此前只有封面构建与缓存写入两处会留下记录，
  扫描、指纹与 ComicInfo 回写卡在令牌上是无声的——而它们才是慢盘上真正会堵住的那几处。日志带
  工种、路径、存储档位、卷键与等待毫秒；等了很久最终被取消的那次申领也会留下记录。缩略图落盘
  自己那条慢日志不变，它另有一半在计写入耗时。

#### 架构
- 新建 `internal/diskwork`，位于 `config`、`storageio`、`taskcontrol` 三个叶子包之上，由
  `scanner`、`api` 与 `koreader` 共用。对外只有一个入口：交出一份**磁盘作业**声明和一个闭包。
- **三条契约由结构而不是调用方的记性保证**：闸门必然先于令牌，被暂停的作业不会攥着令牌把别人
  堵死；令牌的归还不依赖闭包走哪条出口，闭包 panic 时同样已归还；能并发几个只由工种决定。
  相应地，两处为「提前归还 + 兜底归还」手写的幂等布尔、一处为「取到令牌之后再看一眼取消」
  手写的 `select` 一并消失。
- **等待与暂停的耗时是返回值而不是副作用**，模块不持有也不上报任何指标；取用点上只剩一行
  「把它折进我的指标」，此前逐处手写的耗时折算与 `nil` 守卫沉进两个包各自的那一个方法里。
- **令牌的持有区间钉死在真正的 IO 上。** 归档打开那一处此前握着令牌多跑了一段纯 CPU 的路径
  解析、复合哈希与排序号提取，ComicInfo 回写那一处多跑了一段聚合与序列化——在慢盘上这些都在
  虚占归档打开的并发额度。
- **两份一模一样的指纹回填循环合成一处。** 低优先级的全量哈希回填此前在 `api` 里重抄了一遍
  KOReader 的**指纹**重建（数缺口 → 按游标切批 → 读一遍文件 → 回填 `file_hash`）；本批抹平了
  两者最后一处差异——取不取令牌——之后，它收成一个薄适配器：批大小、批间停顿与匹配模式作为
  选项交给 `koreader`，`api` 只留自己的任务指标与节奏常量。坏书那条警告日志的文案随之统一成
  一条（「Failed to fingerprint book」）。
- 前台的阅读取页**不是**磁盘作业，仍直接向调度器申领：它不过暂停闸门、上下文刻意去掉取消、
  耗时进请求诊断而非任务指标，收进来只会换得一个「这几件事都反着来」的开关。
- 删除两个包各自的取令牌辅助方法（含 api 那份里没有任何调用点的封面构建死分支），以及那条从
  扫描器内部伸手进未导出方法、靠固定时长 `sleep` 去测 `storageio` 自身排队语义的用例——该包
  已有一条等价用例。扫描器包内不再有任何用例触碰取令牌的内部。
- **新增覆盖**：模块的契约用例压在唯一的新接缝（构造点）上，注入新建的调度器与桩配置函数，
  无数据库、无文件树、无扫描器，覆盖四个工种的上限、短路、闸门先于令牌、取消、归还的必然性
  （闭包返回错误与闭包 panic 两条路径）与 `Stats` 如实返回。另补上三组此前**零覆盖**的失败
  出口：归档打开失败与页目录读取失败、封面那一页读不出、指纹算不出来时的分页游标推进——它们
  正是本次删掉手写归还闭包之后唯一可能漏掉令牌或卡死游标的地方。KOReader 的书籍指纹重建另有
  三条：哈希令牌被占满时它不该动手、前台正在读这块盘时它该让路、每本读盘的实况要落到任务面板的
  存储 IO 那一行。

---

### 🏷️ v1.5.0 — 2026-08-31（元数据提案独立成子域）

> 元数据提案的入队、裁决与读取从 `internal/api` 整体搬进新的 `internal/proposal`。
> 绝大部分是内部改动，用户可见的只有下面两条。无数据库改动，升级无需额外步骤。

#### 改动
- **批量处理时「已被别人抢先」的条目不再报成失败。** 批量应用与批量拒绝的响应各新增一个
  conflict 桶，收「这条提案已经不是待裁决」这一种结局——最常见的情形就是另一个标签页、
  另一个人或上一次操作已经处理过它们。此前它们混在 failed 里，于是一堆并没有坏掉的东西
  会让整条汇总提示变红。现在 failed 只收真故障（查询报错、写入失败、提案查不到），
  提示的严重度也只看 failed。两个语种的批量结果文案各加了一项「已被处理 N 项」。
  - 单条应用与单条拒绝的 409 语义不变。
- **打开有多条待裁决提案的系列时不再随提案条数发起额外查询。** 此前系列详情页在提案列表上
  逐条取字段行（N 条提案 = N 次查询），收件箱那条路径早就是批量取。两处现在同一条通路。

#### 架构
- 新建 `internal/proposal`，承载提案子域的全部规则：入队去重（对待裁决提案与最近的拒绝记录
  逐字比对）、按**锁定字段**过滤、应用与拒绝，以及三条读路径（按系列列出、
  收件箱分页、待裁决计数）。元数据写入器一并迁入，那条把事务句柄递出去的 hook 参数随之消失。
- **每一种结局都是结果值而不是哨兵错误。** 入队的五种（已入队 / 复用既有提案 / 无差异 /
  差异全被锁 / 此前已拒绝）、应用的六种、拒绝的三种各由一个分类表达，`error` 只留给故障。
  四个哨兵错误与 api 侧四个 handler 里的 `errors.Is` 一并删除——此前「良性结局不退化成
  500」全靠「每个哨兵都必须被识别到」这条纪律撑着，漏一个，用户看到的就是「服务器错误」
  而不是「先去解锁字段」。被抢先无论是前置检查发现的还是事务内 CAS 撞上的，都是同一个分类。
- 「锁定状态按**当前**值算」从视图映射里的一个 `||` 迁进模块，成为字段上的终值。它是一条
  裁决规则而不是渲染细节：它防的是「先入队、后加锁」的字段没有锁徽章、用户点了应用却被
  静默丢弃。
- 模块只声明自己要用的查询，字段行只暴露批量版——那条 N+1 因此在包内写不出来。
- **`internal/api` 与提案表之间立了一条源码扫描守卫**（`TestAPIDoesNotQueryProposalTables`）。
  符号名不写死，从 sqlc 生成物里按 SQL 反推，新加一条打提案表的查询会自动纳入；不开白名单。
  它存在是因为编译器在这里拦不住：api 仍握着全量的 `Store`（收窄经评估不做，见 v1.4.0），
  「顺手查一下提案表」永远编译得过。
- **故障路径的报错更诚实了**（成功响应逐字未变）。此前单条应用遇到数据库故障会报
  404「提案不存在」或「系列不存在」——一次数据库抖动被说成「这条东西没了」，用户会去找一件
  其实还在的东西。现在只有真的查不到才回 404，其余故障回 500。相应地：
  - 收件箱三条查询原先各配一句 500 文案，统一为 `Failed to list metadata reviews`。
  - 单条应用的两句文案（`Failed to load review fields`、`Series not found`）并入
    `Failed to apply metadata review` 与 `Metadata review not found`。

---

### 🏷️ v1.4.1 — 2026-07-30（工具链与依赖升级）

> 纯维护版本，无功能变更、无数据库改动。v1.4.0 的产物是这批升级**之前**的代码。
> 从 v1.4.0 升级无需任何额外步骤（v1.4.0 本身的两条升级须知见下一段）。

#### CI
- **七个 GitHub Action 全部升到原生 node24。** GitHub 已弃用 Actions runner 上的 node20，
  此前有**四个** action 还在 node20（GitHub 的弃用告警只点了其中两个，另外两个是逐个查
  各自 `action.yml` 的 `runs.using` 才发现的），靠 `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24`
  被强制降级运行——CI 能过，但等 node20 真从 runner 上移除时会集体失效。
  - `golangci-lint-action` v7.0.1 → v9.3.0 · `upload-artifact` v5.0.0 → v7.0.1
    · `download-artifact` v6.0.0 → v8.0.1 · `action-gh-release` v2.6.2 → v3.0.2
    · `setup-node` v6.5.0 → v7.0.0 · `setup-go` v6.5.0 → v7.0.0
  - 逐条核对过跨大版本的破坏性变更对本仓用法的影响。其中 `download-artifact` v8 把
    「下载哈希不匹配」从警告改为**报错**——对发布流水线是净收益（我们本来就产出
    `SHA256SUMS.txt` 供自建者校验）。
  - `FORCE_JAVASCRIPT_ACTIONS_TO_NODE24` **保留不删**：所有 action 现已原生 node24，
    它因此变成安全网而非必需项——将来某次依赖升级若又引入 node20 的 action，
    它能让其继续跑，而不是等 runner 移除那天 CI 突然全红。已补注释写清这一点。

#### 依赖
- **Go 依赖 7 项**：`modernc.org/sqlite` 1.51.0 → 1.55.0（内嵌 SQLite 版本随之变化，
  因此单独验过迁移、FTS5 gram 索引、部分唯一索引与 RAR 夹具）、`golang.org/x/crypto`
  0.39.0 → 0.54.0（bcrypt 在鉴权路径上）、`x/image` 0.43.0 → 0.44.0、
  `go-chi/chi` 5.3.0 → 5.3.1、`rardecode` 2.2.3 → 2.3.0、`gen2brain/avif` 0.4.4 → 0.6.0。
- **前端依赖 21 项**，含四个大版本：`eslint` 9 → 10、`@vitejs/plugin-react` 5 → 6、
  `vite` 7 → 8、`@types/node` 25 → 26，以及 `@yui540/comimi` 0.5 → 0.18（阅读器的
  Comimi 主题）。前端高危漏洞从 **7 个降到 2 个**。
  - **TypeScript 暂留在 6**：`typescript-eslint` 目前没有任何版本支持 TS 7
    （最新 8.65.0 的 peer 仍是 `typescript <6.1.0`），强行升级会让 `npm ci` 直接
    ERESOLVE 失败。等上游支持后再单独升。
  - 剩下的 2 个高危漏洞是同一条——react-router 的 RSC 模式 CSRF 绕过
    ([GHSA-qwww-vcr4-c8h2](https://github.com/advisories/GHSA-qwww-vcr4-c8h2))。
    **对本仓不可达**（我们用的是最朴素的 `BrowserRouter`，没有 RSC 与 server actions），
    且**没有修复版可升**（通告范围 7.12.0–8.2.0，而 npm 上最新就是 7.18.2；
    `npm audit` 建议的「修复」是降到 7.11.0）。
- ⚠️ **待人工确认**：`comimi` 0.5 → 0.18 的运行时行为（手势、默认设置、菜单）无法用类型
  检查覆盖，建议在阅读器的 Comimi 主题上过一眼。它是**可选**主题，默认主题不受影响。

#### 修复
- eslint 10 默认启用了 `preserve-caught-error` 与 `no-useless-assignment`，报出 4 处真问题：
  登录 / 初始化 / 改密三处 `throw new Error(...)` 把原始的 axios 错误整个丢掉了
  （状态码与响应体这些排查要用的信息全没了），改为挂到 `cause` 上；
  另有一处读不到的变量初值。

---

### 🏷️ v1.4.0 — 2026-07-30（全量代码审计的逐批修复）

> 对整个代码库做了一次系统性体检并逐批修复，共 62 个提交。每条修复都配了回归测试，
> 高危项做了**反向验证**（临时回退修复、确认用例变红）；部分方案在对抗式复核后被判为
> 「不做」并在下面写明理由。
>
> **升级须知（两条，务必先读）：**
>
> 1. **不可回滚到 v1.4.0 之前的二进制。** `metadata_review_fields.status` 这一列已被删除
>    ——它是死数据（唯一写入点硬编码 `'pending'`，全仓无 UPDATE，且读路径只查 pending
>    审核，写进别的值也永远读不出来）。旧版二进制的 SELECT/INSERT 显式带这一列，
>    启动后会报 `no such column`。升级前请备份数据库。
> 2. **首次启动后 franchise 合集的链接会失效一次。** 这类系统合集改用稳定自然键后，
>    存量的无键行会被换成带键新行（id 变化）。如果你在 Mihon/OPDS 客户端里按 id 收藏过
>    franchise 合集、或在站内存了合集链接，需要重新添加一次；之后就不会再变了。
>    **手工创建的合集完全不受影响。**
>
> **对外行为变更：**
>
> - 元数据审核：对已处于终态的记录重复 apply/reject 由 200 变为 **409**。
> - 多用户站点新注册的 KOReader 设备在被管理员指派之前，其同步进度不计入任何用户
>   （此前会被静默记到 id 最小的管理员名下）。
> - 普通用户不再看到资料库增删改与系统设置的入口（后端一直是管理员专属，前端此前照样
>   渲染，点了只会吃 403）。
> - 批量应用元数据的响应新增 `partial` 桶。
> - 设置页「保存本分区」不再连带提交其他分区未保存的草稿；反过来保存后也不再抹掉它们。
>
> 下面按主题列出本次的全部改动。

## 更早的版本

- [2026-08](docs/changelog/2026-08.md) — 1 条
- [2026-07](docs/changelog/2026-07.md) — 95 条
- [2026-06](docs/changelog/2026-06.md) — 3 条
- [2026-05](docs/changelog/2026-05.md) — 58 条
- [2026-04](docs/changelog/2026-04.md) — 42 条
