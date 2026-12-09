-- Where a promo draft will be posted: instagram, facebook or website (a post on
-- the artist's site that also goes out as the newsletter email). Nullable with no
-- default and no backfill: a draft written before this column has no stated
-- channel, and null says so. Additive: the deployed Worker never names it, and
-- the vocabulary is held in shared/promoChannels.ts, not in the database.
ALTER TABLE promo_drafts ADD COLUMN channel TEXT;
