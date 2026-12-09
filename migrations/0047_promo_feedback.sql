-- What the artist did with a promo draft, kept so the agent that writes the next
-- one can learn from it (shared/promoFeedback.ts).
--
--   original_content  the text the agent first wrote, set once, when the artist
--                     first changes `content`; null on a draft nobody has edited
--   edited_at         when that first change was made
--   reject_reasons    comma-separated ids from REJECT_REASONS, on a rejected draft
--   reject_note       the artist's own words about why, on a rejected draft
--
-- Additive and nullable, with no default and no backfill: null says the artist
-- did nothing, which is true of every row that exists today. The deployed Worker
-- never names these columns, and a rejected status needs no schema change (the
-- column is free text).
ALTER TABLE promo_drafts ADD COLUMN original_content TEXT;
ALTER TABLE promo_drafts ADD COLUMN edited_at TEXT;
ALTER TABLE promo_drafts ADD COLUMN reject_reasons TEXT;
ALTER TABLE promo_drafts ADD COLUMN reject_note TEXT;
