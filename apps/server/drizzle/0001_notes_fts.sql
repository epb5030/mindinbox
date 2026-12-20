-- Full-text search over notes (custom migration; drizzle-kit cannot model FTS5).
--
-- `notes` uses a text primary key, so its implicit rowid is not stable across
-- VACUUM. Rather than an external-content FTS table keyed on rowid, this keeps
-- its own copy of the text keyed on note_id, maintained by triggers.
CREATE VIRTUAL TABLE `notes_fts` USING fts5(
	note_id UNINDEXED,
	user_id UNINDEXED,
	raw_text,
	tokenize = 'porter unicode61 remove_diacritics 2',
	prefix = '2 3'
);
--> statement-breakpoint
INSERT INTO `notes_fts` (note_id, user_id, raw_text) SELECT id, user_id, raw_text FROM `notes`;
--> statement-breakpoint
CREATE TRIGGER `notes_fts_after_insert` AFTER INSERT ON `notes` BEGIN
	INSERT INTO `notes_fts` (note_id, user_id, raw_text) VALUES (new.id, new.user_id, new.raw_text);
END;
--> statement-breakpoint
CREATE TRIGGER `notes_fts_after_delete` AFTER DELETE ON `notes` BEGIN
	DELETE FROM `notes_fts` WHERE note_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER `notes_fts_after_update` AFTER UPDATE OF raw_text, user_id ON `notes` BEGIN
	DELETE FROM `notes_fts` WHERE note_id = old.id;
	INSERT INTO `notes_fts` (note_id, user_id, raw_text) VALUES (new.id, new.user_id, new.raw_text);
END;
