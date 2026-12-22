-- When a candidate was last followed to its programme page, and why it was left.
ALTER TABLE catalog_candidates ADD COLUMN promote_checked_at TEXT;
ALTER TABLE catalog_candidates ADD COLUMN promote_note TEXT;
