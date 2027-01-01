package database

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestMigrateAppliedGroupingCollections(t *testing.T) {
	path := filepath.Join(t.TempDir(), "library.db")
	if err := Migrate(path); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string) {
		t.Helper()
		if _, err := db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	exec(`
INSERT INTO libraries(id,name,path) VALUES (1,'Shelf','/browser');
INSERT INTO series(id,library_id,name,path) VALUES (1,1,'Aurora','/browser/a'),(2,1,'Solstice','/browser/b');
INSERT INTO ai_grouping_reviews(id,library_id,status) VALUES (1,1,'pending'),(2,1,'applied');
INSERT INTO collections(id,name,description,source_type,source_review_id,sort_order) VALUES
 (41,'Celestial','Curated sky','ai_grouping',1,7),(42,'Orbit','','ai_grouping',2,8),
 (43,'Station','','manual',NULL,9),(44,'Cycle','','system_franchise',NULL,10),(45,'Scene','','smart_snapshot',NULL,11);
INSERT INTO collection_series(collection_id,series_id,sort_order) VALUES (41,2,3),(41,1,8);
INSERT INTO ai_grouping_review_collections(review_id,name,status,series_ids,created_collection_id) VALUES
 (1,'Sky','applied','[1]',41),(1,'Unused','pending','[2]',NULL),(1,'Rejected','rejected','[1]',NULL),
 (1,'Empty','pending','[]',NULL),(2,'Orbit','applied','[2]',42);
INSERT INTO smart_filters(library_id,name) VALUES (1,'Smart');
 `)
	check := func(query, want string) {
		t.Helper()
		var got string
		if err := db.QueryRow(query).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%s: got %q, want %q", query, got, want)
		}
	}
	for _, step := range []struct{ edit, collections, detail, unused string }{
		{"", "41:manual,42:manual,43:manual,44:system_franchise,45:smart_snapshot", "Celestial:Curated sky:7", "pending"},
		{`UPDATE collections SET name='New sky' WHERE id=41;
 INSERT INTO collections(id,name,source_type,source_review_id) VALUES(46,'Unused','ai_grouping',1);
 UPDATE ai_grouping_review_collections SET status='applied',created_collection_id=46 WHERE name='Unused';`,
			"41:manual,42:manual,43:manual,44:system_franchise,45:smart_snapshot,46:manual", "New sky:Curated sky:7", "applied"},
		{"", "41:manual,42:manual,43:manual,44:system_franchise,45:smart_snapshot,46:manual", "New sky:Curated sky:7", "applied"},
	} {
		if step.edit != "" {
			exec(step.edit)
		}
		if err := Migrate(path); err != nil {
			t.Fatal(err)
		}
		check(`SELECT group_concat(id||':'||source_type ORDER BY id) FROM collections`, step.collections)
		check(`SELECT group_concat(series_id||':'||sort_order ORDER BY sort_order) FROM collection_series WHERE collection_id=41`, "2:3,1:8")
		check(`SELECT name FROM smart_filters WHERE library_id=1`, "Smart")
		check(`SELECT c.name||':'||c.description||':'||c.sort_order FROM collections c JOIN ai_grouping_review_collections r
 ON c.source_review_id=r.review_id AND c.id=r.created_collection_id WHERE r.name='Sky' AND r.status='applied'`,
			step.detail)
		check(`SELECT status FROM ai_grouping_review_collections WHERE name='Unused'`, step.unused)
		check(`SELECT group_concat(name||':'||status ORDER BY name) FROM ai_grouping_review_collections WHERE created_collection_id IS NULL AND name!='Unused'`, "Empty:pending,Rejected:rejected")
	}
}
