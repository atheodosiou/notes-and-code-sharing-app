-- Full-text search over title, body, code and tags.
-- Kept in sync by the server on every write (see services/search.ts).
CREATE VIRTUAL TABLE `items_fts` USING fts5(
  `item_id` UNINDEXED,
  `title`,
  `body`,
  `code`,
  `tags`,
  tokenize = 'unicode61 remove_diacritics 2'
);
