package api

import (
	"net/http"

	"yomifolio/internal/organize"
)

// readingListRefusals answers the reading list use cases' refusals. A list, member or series that
// is not there is never answered as done: the page would show a change the server did not make.
var readingListRefusals = refusalTable{
	{err: organize.ErrPublicListDenied, status: http.StatusForbidden, code: "admin_required", message: "auth.admin_required"},
	{err: organize.ErrReadingListMissing, status: http.StatusNotFound, code: "reading_list_not_found", message: "reading_list.not_found"},
	{err: organize.ErrReadingListItemMissing, status: http.StatusNotFound, code: "reading_list_item_not_found", message: "reading_list.item_not_found"},
	{err: organize.ErrReadingListSeriesMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: organize.ErrReadingListNameRequired, status: http.StatusBadRequest, code: "reading_list_name_required", message: "reading_list.name_required"},
	{err: organize.ErrReadingListItemsRequired, status: http.StatusBadRequest, code: "invalid_reading_list_order", message: "reading_list.invalid_order"},
	{err: organize.ErrReadingListTooManyItems, status: http.StatusBadRequest, code: "invalid_reading_list_order", message: "reading_list.invalid_order"},
}

// readingListMessages are the texts of the reading list refusals.
var readingListMessages = map[string]map[string]string{
	"zh-CN": {
		"reading_list.not_found":      "阅读清单不存在，可能已被删除。",
		"reading_list.item_not_found": "这个系列已不在这份阅读清单里。",
		"reading_list.name_required":  "阅读清单的名称不能为空。",
		"reading_list.invalid_order":  "排序要列出 1 到 1000 个清单条目。",
	},
	"en-US": {
		"reading_list.not_found":      "The reading list does not exist; it may have been deleted.",
		"reading_list.item_not_found": "This series is no longer in the reading list.",
		"reading_list.name_required":  "The reading list name cannot be empty.",
		"reading_list.invalid_order":  "A new order lists 1 to 1000 entries of the list.",
	},
}
