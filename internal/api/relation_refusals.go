package api

import (
	"net/http"

	"yomifolio/internal/organize"
)

// relationRefusals answers the relation use cases' refusals.
var relationRefusals = refusalTable{
	{err: organize.ErrRelationSelf, status: http.StatusUnprocessableEntity, code: "relation_self", message: "relation.self"},
	{err: organize.ErrRelationTargetMissing, status: http.StatusNotFound, code: "series_not_found", message: "series.not_found"},
	{err: organize.ErrRelationMissing, status: http.StatusNotFound, code: "relation_not_found", message: "relation.not_found"},
	{err: organize.ErrRelationTypeRequired, status: http.StatusBadRequest, code: "relation_type_required", message: "relation.type_required"},
}

// relationMessages are the texts of the relation refusals.
var relationMessages = map[string]map[string]string{
	"zh-CN": {
		"relation.self":          "系列不能和自己建立关联。",
		"relation.not_found":     "这条关联不存在，可能已被删除。",
		"relation.type_required": "关联类型不能为空。",
	},
	"en-US": {
		"relation.self":          "A series cannot be related to itself.",
		"relation.not_found":     "This relation does not exist; it may have been deleted.",
		"relation.type_required": "The relation type cannot be empty.",
	},
}
