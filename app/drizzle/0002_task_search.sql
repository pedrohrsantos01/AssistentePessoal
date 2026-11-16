-- Slice 6 (tasks), REQ-TAR-009 / Q204: local task search index (spec/00 §13.7). Local only, never synced;
-- rebuilt from the task projection. Documents keep the normalized text (no diacritics, case folded, emoji kept)
-- of title, notes and tag names of every non-deleted task; subtasks point to their parent as owner.
-- FTS5 is built into the bundled expo-sqlite (SQLITE_ENABLE_FTS5); the trigram tokenizer gives substring search.

CREATE TABLE task_search_documents (
 doc_id INTEGER PRIMARY KEY,
 account_id TEXT NOT NULL REFERENCES account_storage(account_id),
 task_id TEXT NOT NULL, owner_id TEXT NOT NULL,
 source TEXT NOT NULL CHECK(json_valid(source)), text TEXT NOT NULL,
 UNIQUE(account_id,task_id)
);
--> statement-breakpoint
CREATE INDEX task_search_owner ON task_search_documents(account_id,owner_id);
--> statement-breakpoint
CREATE VIRTUAL TABLE task_search USING fts5(text, content='task_search_documents', content_rowid='doc_id', tokenize='trigram');
--> statement-breakpoint
CREATE TRIGGER task_search_insert AFTER INSERT ON task_search_documents BEGIN
 INSERT INTO task_search(rowid,text) VALUES(new.doc_id,new.text);
END;
--> statement-breakpoint
CREATE TRIGGER task_search_delete AFTER DELETE ON task_search_documents BEGIN
 INSERT INTO task_search(task_search,rowid,text) VALUES('delete',old.doc_id,old.text);
END;
--> statement-breakpoint
CREATE TRIGGER task_search_update AFTER UPDATE ON task_search_documents BEGIN
 INSERT INTO task_search(task_search,rowid,text) VALUES('delete',old.doc_id,old.text);
 INSERT INTO task_search(rowid,text) VALUES(new.doc_id,new.text);
END;
