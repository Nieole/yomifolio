package api

// apiMessages 按 locale 提供直接经 HTTP 响应下发的用户可见文案。
var apiMessages = map[string]map[string]string{
	"zh-CN": {
		"auth.token_required":              "需要有效的访问令牌",
		"library.validation.name_required": "名称不能为空。",
		"library.validation.path_required": "路径不能为空。",
		"library.validation.path_missing":  "路径不存在或不可访问。",
		"library.validation.path_not_dir":  "这里只能选择目录。",
		"library.validation.interval_min":  "扫描间隔至少为 1 分钟。",
		"library.validation.formats_empty": "至少保留一个受支持的扫描格式。",
		"library.validation.path_in_use":   "这个目录已经被其他资源库使用。",
		"library.scan.force_coalesced":     "这个库已经排着一次扫描，本次强制重扫并入了那一次——而那一次不是强制的。想要强制重扫，请等它跑完之后再点一次。",

		"maintenance.initials_rebuilt":              "首字母索引重建完成",
		"maintenance.search_index_rebuilt":          "搜索索引已在线重建，并已触发全库重新建立索引。",
		"maintenance.thumbnails_rebuilding":         "当前的所有缩略图缓存已彻底撕毁，后台已发起全量静默遍历来重制封面。",
		"maintenance.cover_cleanup_started":         "已在后台启动无效封面资源清理任务。",
		"maintenance.file_identity_rebuild_started": "文件身份索引重建已启动",
		"config.saved":                          "配置已保存；生效范围见设置结果。",
		"recommendations.ai_grouping_submitted": "AI 分组审核任务已提交至后台",

		"auth.login_required":           "请先登录。",
		"auth.csrf_invalid":             "会话校验失败，请刷新页面后重试。",
		"auth.forbidden":                "没有权限执行此操作。",
		"auth.admin_required":           "仅管理员可执行此操作。",
		"auth.password_change_required": "请先修改初始密码后再继续。",

		"ai_grouping.collection.series_gone": "这条候选合集里的系列都已从库中删除，建不出合集，请驳回它。",
	},
	"en-US": {
		"auth.token_required":              "A valid access token is required",
		"library.validation.name_required": "Name cannot be empty.",
		"library.validation.path_required": "Path cannot be empty.",
		"library.validation.path_missing":  "Path does not exist or is not accessible.",
		"library.validation.path_not_dir":  "Only a directory can be selected here.",
		"library.validation.interval_min":  "Scan interval must be at least 1 minute.",
		"library.validation.formats_empty": "Keep at least one supported scan format.",
		"library.validation.path_in_use":   "This directory is already used by another library.",
		"library.scan.force_coalesced":     "This library already has a scan queued, so the forced rescan was merged into it — and that one is not a forced scan. To force a rescan, wait for it to finish and trigger one again.",

		"maintenance.initials_rebuilt":              "Rebuilt initial letters successfully",
		"maintenance.search_index_rebuilt":          "Search index rebuilt online; a full re-index has been triggered.",
		"maintenance.thumbnails_rebuilding":         "All thumbnail caches were cleared; a full background sweep is regenerating covers.",
		"maintenance.cover_cleanup_started":         "Started a background task to clean up orphaned cover assets.",
		"maintenance.file_identity_rebuild_started": "File identity index rebuild started",
		"config.saved":                          "Configuration saved; see the settings result for when changes take effect.",
		"recommendations.ai_grouping_submitted": "AI grouping review task submitted to the background",

		"auth.login_required":           "Please sign in first.",
		"auth.csrf_invalid":             "Session validation failed — please refresh and try again.",
		"auth.forbidden":                "You do not have permission to perform this action.",
		"auth.admin_required":           "Only an administrator can perform this action.",
		"auth.password_change_required": "You must change your initial password before continuing.",

		"ai_grouping.collection.series_gone": "Every series in this proposed collection has been deleted from the library, so nothing can be created — reject it.",
	},
}

// messageTables are every message table apiText reads. A family whose refusals have their own texts
// keeps them in its own table beside its refusal table and adds it here; a key lives in one table.
var messageTables = []map[string]map[string]string{apiMessages, sharedRefusalMessages, identificationMessages, runMessages, libraryMessages, accountMessages, settingsMessages, readerMessages, relationMessages, readingListMessages, koreaderMessages, mcpAdministrationMessages, relocationMessages, externalMessages, collectionMessages, seriesEditMessages}

// apiText 返回给定 locale 的 API 响应文案；未知 locale/key 回退 zh-CN，再回退 key 本身。
// 语义与 opdsText 一致。
func apiText(locale, key string) string {
	for _, table := range messageTables {
		if s, ok := table[locale][key]; ok {
			return s
		}
	}
	for _, table := range messageTables {
		if s, ok := table["zh-CN"][key]; ok {
			return s
		}
	}
	return key
}
