package api

import (
	"net/http"

	"yomifolio/internal/organize"
)

// collectionRefusals answers the hand-made collection use cases' refusals. A franchise is derived
// from series relations: its edits are refused rather than undone by the next rebuild.
var collectionRefusals = refusalTable{
	{err: organize.ErrCollectionNotFound, status: http.StatusNotFound, code: "collection_not_found", message: "collection.not_found"},
	{err: organize.ErrCollectionMemberNotFound, status: http.StatusNotFound, code: "collection_member_not_found", message: "collection.member_not_found"},
	{err: organize.ErrCollectionSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: organize.ErrCollectionReadOnly, status: http.StatusForbidden, code: "collection_read_only", message: "collection.read_only"},
	{err: organize.ErrCollectionNameRequired, status: http.StatusBadRequest, code: "collection_name_required", message: "collection.name_required"},
	{err: organize.ErrCollectionNameTaken, status: http.StatusConflict, code: "collection_name_taken", message: "collection.name_taken"},
	{err: organize.ErrCollectionMembersRequired, status: http.StatusBadRequest, code: "invalid_collection_members", message: "collection.invalid_members"},
	{err: organize.ErrCollectionTooManyMembers, status: http.StatusBadRequest, code: "invalid_collection_members", message: "collection.invalid_members"},
}

// smartFilterRefusals answers the smart collection saves' refusals.
var smartFilterRefusals = refusalTable{
	{err: organize.ErrSmartFilterNotFound, status: http.StatusNotFound, code: "smart_filter_not_found", message: "smart_filter.not_found"},
	{err: organize.ErrLibraryNotFound, status: http.StatusNotFound, code: "library_not_found", message: "library.not_found"},
	{err: organize.ErrSmartFilterInvalid, status: http.StatusBadRequest, code: "smart_filter_invalid", message: "smart_filter.invalid"},
	{err: organize.ErrSmartFilterNameTaken, status: http.StatusConflict, code: "smart_filter_name_taken", message: "smart_filter.name_taken"},
}

// smartCollectionRefusals answers reading a smart collection and snapshotting it into a hand-made
// collection, which can collide with a taken name or find a member gone as it copies.
var smartCollectionRefusals = refusalTable{
	{err: organize.ErrSmartFilterNotFound, status: http.StatusNotFound, code: "smart_filter_not_found", message: "smart_filter.not_found"},
	{err: organize.ErrSmartSnapshotEmpty, status: http.StatusConflict, code: "smart_snapshot_empty", message: "smart_filter.snapshot_empty"},
	{err: organize.ErrCollectionNameTaken, status: http.StatusConflict, code: "collection_name_taken", message: "collection.name_taken"},
	{err: organize.ErrCollectionNameRequired, status: http.StatusBadRequest, code: "collection_name_required", message: "collection.name_required"},
	{err: organize.ErrCollectionSeriesNotFound, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: organize.ErrCollectionNotFound, status: http.StatusNotFound, code: "collection_not_found", message: "collection.not_found"},
}

// collectionMessages are the texts of the collection and smart shelf refusals. A taken collection
// name is in sharedRefusalMessages: AI grouping and snapshots create collections too.
var collectionMessages = map[string]map[string]string{
	"zh-CN": {
		"collection.not_found":        "合集不存在，可能已被删除。",
		"collection.member_not_found": "这个系列已不在这个合集里。",
		"collection.read_only":        "作品群由系列关系推导而来，不能手动修改。",
		"collection.name_required":    "合集的名称不能为空。",
		"collection.invalid_members":  "一次要加入 1 到 1000 个系列。",
		"smart_filter.not_found":      "智能书架不存在，可能已被删除。",
		"smart_filter.invalid":        "智能书架的条件不对：名称 1 到 80 个字；评分在 0 到 10 之间、进度在 0 到 100 之间，下限不能高于上限；新增天数在 1 到 3650 之间；每页 30、50 或 100 条；阅读状态与排序只能选界面给出的选项。",
		"smart_filter.name_taken":     "这个资料库里已有同名的智能书架，请换一个名字。",
		"smart_filter.snapshot_empty": "这个智能书架现在一个系列都没有，没有可固化的成员。",
	},
	"en-US": {
		"collection.not_found":        "The collection does not exist; it may have been deleted.",
		"collection.member_not_found": "This series is no longer in the collection.",
		"collection.read_only":        "A franchise is derived from series relations and cannot be edited by hand.",
		"collection.name_required":    "The collection name cannot be empty.",
		"collection.invalid_members":  "An addition lists 1 to 1000 series.",
		"smart_filter.not_found":      "The smart collection does not exist; it may have been deleted.",
		"smart_filter.invalid":        "The smart collection's conditions are invalid: a name of 1 to 80 characters; ratings within 0 to 10 and progress within 0 to 100, the lower bound not above the upper; added within 1 to 3650 days; 30, 50 or 100 per page; a read state and an order the interface offers.",
		"smart_filter.name_taken":     "This library already has a smart collection with this name; choose another name.",
		"smart_filter.snapshot_empty": "This smart collection holds no series right now, so there is nothing to snapshot.",
	},
}
