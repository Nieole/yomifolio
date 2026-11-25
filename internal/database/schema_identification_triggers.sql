-- Executed whole, not split on semicolons, because trigger bodies hold several statements.
-- A proposal decided on the review page feeds identification in the same transaction: applying
-- confirms its source for a human, rejecting excludes its entry. Only metadata sources count, and an
-- entry is the source_id, else the source_url (the history derivation's rules).
CREATE TRIGGER IF NOT EXISTS metadata_review_decision_identifies AFTER UPDATE OF status ON metadata_reviews
WHEN lower(trim(OLD.status))='pending' AND NEW.status='applied'
 AND lower(replace(trim(NEW.provider),' ','')) IN ('bangumi','anilist','mangadex','myanimelist','comicvine')
 AND (NEW.source_id>0 OR trim(NEW.source_url)<>'')
BEGIN
 INSERT OR IGNORE INTO series_identifications(series_id,source,entry_id,entry_url,source_title,original_name,aliases,confirmer,reason,confirmed_at)
 VALUES(NEW.series_id, lower(replace(trim(NEW.provider),' ','')),
  CASE WHEN NEW.source_id>0 THEN CAST(NEW.source_id AS TEXT) ELSE trim(NEW.source_url) END,
  CASE WHEN trim(NEW.source_url)<>'' THEN trim(NEW.source_url) WHEN lower(replace(trim(NEW.provider),' ',''))='bangumi' AND NEW.source_id>0 THEN 'https://bgm.tv/subject/'||NEW.source_id ELSE '' END,
  CASE WHEN json_valid(NEW.raw_payload) THEN COALESCE(json_extract(NEW.raw_payload,'$.Title'),'') ELSE '' END,
  CASE WHEN json_valid(NEW.raw_payload) THEN COALESCE(json_extract(NEW.raw_payload,'$.OriginalTitle'),'') ELSE '' END,
  '[]', 'human', 'applied metadata proposal #'||NEW.id, COALESCE(NEW.applied_at,CURRENT_TIMESTAMP));
END;
CREATE TRIGGER IF NOT EXISTS metadata_review_rejection_excludes AFTER UPDATE OF status ON metadata_reviews
WHEN lower(trim(OLD.status))='pending' AND NEW.status='rejected'
 AND lower(replace(trim(NEW.provider),' ','')) IN ('bangumi','anilist','mangadex','myanimelist','comicvine')
 AND (NEW.source_id>0 OR trim(NEW.source_url)<>'')
BEGIN
 INSERT OR IGNORE INTO series_excluded_candidates(series_id,source,entry_id,entry_url,origin,created_at)
 VALUES(NEW.series_id, lower(replace(trim(NEW.provider),' ','')),
  CASE WHEN NEW.source_id>0 THEN CAST(NEW.source_id AS TEXT) ELSE trim(NEW.source_url) END,
  CASE WHEN trim(NEW.source_url)<>'' THEN trim(NEW.source_url) WHEN lower(replace(trim(NEW.provider),' ',''))='bangumi' AND NEW.source_id>0 THEN 'https://bgm.tv/subject/'||NEW.source_id ELSE '' END,
  'rejected_proposal', COALESCE(NEW.rejected_at,CURRENT_TIMESTAMP));
END;
