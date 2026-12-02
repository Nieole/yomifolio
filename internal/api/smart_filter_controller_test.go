package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
)

func smartFiltersPath(libraryID int64) string {
	return "/api/libraries/" + strconv.FormatInt(libraryID, 10) + "/smart-filters/"
}

func smartFilterPath(id int64) string {
	return "/api/smart-filters/" + strconv.FormatInt(id, 10)
}

func TestSmartFilterLifecycle(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, _, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)

	var created SmartFilter
	admin.call(http.MethodPost, smartFiltersPath(lib.ID), map[string]any{
		"name": "Unread long series", "activeTag": "Action", "activeStatus": "ongoing", "readState": "unread",
		"minRating": 7.5, "maxRating": 9.5, "minProgress": 0, "maxProgress": 20, "addedWithinDays": 30,
		"sortByField": "updated", "sortDir": "desc", "pageSize": 50,
	}, http.StatusCreated, &created)
	if created.ID == 0 || created.LibraryID != lib.ID || created.Name != "Unread long series" {
		t.Fatalf("unexpected created smart filter: %+v", created)
	}
	if created.ActiveTag == nil || *created.ActiveTag != "Action" || created.SortByField != "updated" || created.SortDir != "desc" || created.PageSize != 50 {
		t.Fatalf("unexpected created smart filter fields: %+v", created)
	}
	if created.ReadState == nil || *created.ReadState != "unread" || created.MinRating == nil || *created.MinRating != 7.5 || created.MaxProgress == nil || *created.MaxProgress != 20 || created.AddedWithinDays == nil || *created.AddedWithinDays != 30 {
		t.Fatalf("unexpected advanced smart filter fields: %+v", created)
	}

	// Saving under a name the library already uses replaces that filter's conditions: an upsert,
	// answered as a creation.
	var replaced SmartFilter
	admin.call(http.MethodPost, smartFiltersPath(lib.ID), map[string]any{"name": "Unread long series", "activeAuthor": "Author A", "sortByField": "name", "sortDir": "asc", "pageSize": 30}, http.StatusCreated, &replaced)
	if replaced.ID != created.ID || replaced.ActiveTag != nil || replaced.ActiveAuthor == nil || *replaced.ActiveAuthor != "Author A" {
		t.Fatalf("expected the save to replace filter %d's fields, got %+v", created.ID, replaced)
	}

	var patched SmartFilter
	admin.call(http.MethodPut, smartFilterPath(created.ID), map[string]any{"name": "Author rule", "activeTag": "Action", "readState": "reading", "minProgress": 10, "maxProgress": 90, "sortByField": "books", "sortDir": "desc", "pageSize": 100}, http.StatusOK, &patched)
	if patched.ID != created.ID || patched.Name != "Author rule" || patched.ActiveTag == nil || *patched.ActiveTag != "Action" || patched.SortByField != "books" || patched.PageSize != 100 {
		t.Fatalf("unexpected patched smart filter: %+v", patched)
	}
	if patched.ReadState == nil || *patched.ReadState != "reading" || patched.MinProgress == nil || *patched.MinProgress != 10 || patched.MaxProgress == nil || *patched.MaxProgress != 90 || patched.MinRating != nil {
		t.Fatalf("unexpected patched advanced smart filter: %+v", patched)
	}

	var items []SmartFilter
	admin.call(http.MethodGet, smartFiltersPath(lib.ID), nil, http.StatusOK, &items)
	if len(items) != 1 || items[0].ID != created.ID {
		t.Fatalf("expected one smart filter, got %+v", items)
	}

	var deleted SmartFilterRef
	admin.call(http.MethodDelete, smartFilterPath(created.ID), nil, http.StatusOK, &deleted)
	if body := admin.call(http.MethodGet, smartFiltersPath(lib.ID), nil, http.StatusOK, nil); deleted.ID != created.ID || strings.TrimSpace(string(body)) != "[]" {
		t.Fatalf("deleted=%+v, filters after delete %s", deleted, body)
	}
}

func TestSmartFilterRefusals(t *testing.T) {
	c, admin, rootDir := collectionRoutes(t)
	lib, _, _ := seedBookFixture(t, c.store, rootDir, "Library A", "Series Alpha", "Alpha 01.cbz", 12)
	var first, second SmartFilter
	admin.call(http.MethodPost, smartFiltersPath(lib.ID), map[string]any{"name": "First"}, http.StatusCreated, &first)
	admin.call(http.MethodPost, smartFiltersPath(lib.ID), map[string]any{"name": "Second"}, http.StatusCreated, &second)

	const (
		invalidZH  = "智能书架的条件不对：名称 1 到 80 个字；评分在 0 到 10 之间、进度在 0 到 100 之间，下限不能高于上限；新增天数在 1 到 3650 之间；每页 30、50 或 100 条；阅读状态与排序只能选界面给出的选项。"
		invalidEN  = "The smart collection's conditions are invalid: a name of 1 to 80 characters; ratings within 0 to 10 and progress within 0 to 100, the lower bound not above the upper; added within 1 to 3650 days; 30, 50 or 100 per page; a read state and an order the interface offers."
		notFoundZH = "智能书架不存在，可能已被删除。"
		notFoundEN = "The smart collection does not exist; it may have been deleted."
	)
	type refusalCase struct {
		name, method, path string
		body               any
		status             int
		code, zh, en       string
	}
	cases := []refusalCase{
		{"list a missing library", http.MethodGet, smartFiltersPath(999999), nil, http.StatusNotFound, "library_not_found", "资料库不存在。", "Library not found."},
		{"save into a missing library", http.MethodPost, smartFiltersPath(999999), map[string]any{"name": "x"}, http.StatusNotFound, "library_not_found", "资料库不存在。", "Library not found."},
		{"edit a missing filter", http.MethodPut, smartFilterPath(999999), map[string]any{"name": "x"}, http.StatusNotFound, "smart_filter_not_found", notFoundZH, notFoundEN},
		{"delete a missing filter", http.MethodDelete, smartFilterPath(999999), nil, http.StatusNotFound, "smart_filter_not_found", notFoundZH, notFoundEN},
		{"rename onto a taken name", http.MethodPut, smartFilterPath(second.ID), map[string]any{"name": "First"}, http.StatusConflict, "smart_filter_name_taken", "这个资料库里已有同名的智能书架，请换一个名字。", "This library already has a smart collection with this name; choose another name."},
		{"library ids are validated", http.MethodGet, "/api/libraries/bad/smart-filters/", nil, http.StatusBadRequest, "invalid_id", "参数无效：ID 不是有效的编号。", "Invalid parameter: the ID is not a valid number."},
		{"bodies are validated", http.MethodPost, smartFiltersPath(lib.ID), "{", http.StatusBadRequest, "invalid_body", "参数无效：请求内容的格式不对。", "Invalid parameter: the request body is malformed."},
	}
	for _, invalid := range []struct{ name, body string }{
		{"missing name", `{"sortByField":"name","sortDir":"asc","pageSize":30}`},
		{"invalid sort", `{"name":"bad","sortByField":"path","sortDir":"asc","pageSize":30}`},
		{"invalid dir", `{"name":"bad","sortByField":"name","sortDir":"sideways","pageSize":30}`},
		{"invalid page size", `{"name":"bad","sortByField":"name","sortDir":"asc","pageSize":999}`},
		{"invalid read state", `{"name":"bad","readState":"dropped","sortByField":"name","sortDir":"asc","pageSize":30}`},
		{"invalid rating range", `{"name":"bad","minRating":9,"maxRating":3,"sortByField":"name","sortDir":"asc","pageSize":30}`},
		{"invalid progress range", `{"name":"bad","minProgress":101,"sortByField":"name","sortDir":"asc","pageSize":30}`},
		{"invalid added window", `{"name":"bad","addedWithinDays":0,"sortByField":"name","sortDir":"asc","pageSize":30}`},
	} {
		cases = append(cases,
			refusalCase{"save with " + invalid.name, http.MethodPost, smartFiltersPath(lib.ID), invalid.body, http.StatusBadRequest, "smart_filter_invalid", invalidZH, invalidEN},
			refusalCase{"edit with " + invalid.name, http.MethodPut, smartFilterPath(first.ID), invalid.body, http.StatusBadRequest, "smart_filter_invalid", invalidZH, invalidEN},
		)
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			answer := admin.refused(tc.method, tc.path, tc.body, tc.status, tc.code)
			if answer.ZH != tc.zh || answer.EN != tc.en {
				t.Fatalf("%q / %q", answer.ZH, answer.EN)
			}
		})
	}
}
