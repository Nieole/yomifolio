/**
 * 本文件由 cmd/tsgen 自动生成，请勿手工编辑。
 * 它以 Go 后端的响应结构体为单一事实源生成前端契约类型，防止手写类型与后端漂移。
 * 重新生成：`go run ./cmd/tsgen`；CI 会校验其与源一致。
 */

export interface AddReadingListItemRequest {
  series_id: number;
  note: string;
}

export interface AdjudicationResult {
  accepted: boolean;
  proposal_id: number;
  mode: string;
  reason: string;
  status: string;
}

export interface Author {
  name: string;
  role: string;
}

export interface AuthorView {
  id: number;
  name: string;
  role: string;
}

export interface AwaitingCategory {
  category: string;
  class: string;
  series: number;
}

export interface AwaitingPage {
  items: AwaitingSeries[];
  total: number;
  next_offset?: number;
  categories: AwaitingCategory[];
}

export interface AwaitingSeries {
  series_id: number;
  library_name: string;
  directory_name: string;
  title: string;
  book_count: number;
  cover_book_id: number;
  identification: SeriesIdentification;
}

export interface BookView {
  id: number;
  series_id: number;
  name: string;
  title: string | null;
  volume: string;
  page_count: number;
  last_read_page: number | null;
  is_read: boolean;
  has_cover: boolean;
}

export interface CandidateExclusionRequest {
  candidate_id: string;
}

export interface CandidatePickRequest {
  candidate_ids: string[];
}

export interface CleanupResult {
  retry_request_key?: string;
  id: string;
  operation_id: string;
  actor: Subject;
  created_at: string;
  outcome: string;
  undo_unavailable: boolean;
  materials: MaterialResult[];
  replayed: boolean;
}

export interface Conclusion {
  source: string;
  entry_id: string;
  entry_url: string;
  title: string;
  original_title: string;
  aliases: string[];
  confirmer: Confirmer;
  confirmed_at: string;
  reason: string;
  proposal_id: number;
}

export interface Confirmer {
  kind: string;
  user_id: number;
  user_name: string;
  credential_id: string;
  credential_name: string;
}

export interface CorrectionBasis {
  field: string;
  replaced: FieldSourceRecord;
}

export interface CoverSelection {
  book_id: number;
  page: number;
  quality_compared: boolean;
  reason: string;
}

export interface CoverState {
  book_id: number;
  path: string;
  locked: boolean;
  automatic: boolean;
}

export interface CreateReadingListRequest {
  name: string;
  description: string;
}

export interface CreateRelationRequest {
  target_series_id: number;
  relation_type: string;
}

export interface Credential {
  id: string;
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
  revoked: boolean;
}

export interface Escalation {
  id: number;
  category: string;
  class: string;
  reason: string;
  clue?: string;
  raised_by: Confirmer;
  raised_at: string;
}

export interface EvidenceCandidate {
  id: string;
  source: string;
  entry_url: string;
  title: string;
  original_title?: string;
  authors?: string[];
  year?: number;
  summary?: string;
  signals: EvidenceSignals;
}

export interface EvidenceComicInfo {
  series?: string;
  authors?: string[];
  year?: number;
}

export interface EvidenceLocalClues {
  directory_name: string;
  book_count: number;
  file_names: string[];
  comic_info?: EvidenceComicInfo;
}

export interface EvidencePacket {
  fetched_at: string;
  local: EvidenceLocalClues;
  queries: string[];
  searches?: EvidenceSearch[];
  sources: EvidenceSource[];
  candidates: EvidenceCandidate[];
}

export interface EvidenceSearch {
  query: string;
  searched_at: string;
  added: string[];
  dropped?: number;
}

export interface EvidenceSignals {
  title_matches: boolean;
  author_matches?: boolean;
  source_volumes: number;
  local_books: number;
}

export interface EvidenceSource {
  source: string;
  status: string;
}

export interface ExcludedCandidate {
  source: string;
  entry_id: string;
  entry_url: string;
  title: string;
  user_id: number;
  excluded_at: string;
  proposal_id: number;
}

export interface FieldAudit {
  field: string;
  changed: boolean;
  reason: string;
  sources: FieldEvidence[];
  formula?: string;
}

export interface FieldEffect {
  field: string;
  scope: string;
}

export interface FieldEvidence {
  candidate_id: string;
  source: string;
  metadata: SourceFacts;
}

export interface FieldSourceRecord {
  value: string;
  source: string;
  source_url: string;
  confidence: number;
  proposal_id?: number;
  operation_id?: string;
}

export interface FranchiseRelation {
  id: number;
  source_series_id: number;
  target_series_id: number;
  relation_type: string;
  source_series_name: string;
  target_series_name: string;
  source_cover_path: string;
  target_cover_path: string;
}

export interface FranchiseState {
  desired_version: number;
  applied_version: number;
  available: boolean;
  stale: boolean;
  status: FranchiseStatus;
  last_error?: string;
  next_retry_at_ms?: number;
}

export type FranchiseStatus = "current" | "pending" | "failed";

export interface IdentificationBasis {
  entries: IdentifiedEntry[];
  placeholder_title?: boolean;
  superseded_proposals: number[];
  retracted?: IdentifiedEntry;
}

export interface IdentificationPrefetchRequest {
  library_id?: number;
}

export interface IdentificationResearchRequest {
  query: string;
  wait_ms?: number;
}

export interface IdentifiedEntry {
  candidate_id: string;
  entry_url: string;
}

export interface IssuedCredential {
  id: string;
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
  revoked: boolean;
  token: string;
}

export interface LibraryRelocationProtection {
  library_id: number;
  operation_id: number;
  plan_id: number;
  facts_digest: string;
  anomaly_count: number;
  scan_mode: string;
  scan_interval: number;
  scan_formats: string;
}

export interface Link {
  name: string;
  url: string;
}

export interface MaintenanceNotice {
  message: string;
}

export interface MatchEvidence {
  summary: string;
  query: string;
  user_id: number;
  credential_id: string;
  identity_confirmed: boolean;
  edition_confirmed: boolean;
  fields: Record<string, FieldEvidence>;
}

export interface MaterialResult {
  key: string;
  outcome: string;
}

export interface MetadataProvenanceView {
  field_name: string;
  label: string;
  value: string;
  source: string;
  source_url: string;
  confidence: number;
  updated_at: string;
}

export interface MetadataReviewFieldView {
  name: string;
  label: string;
  current: string;
  proposed: string;
  confidence: number;
  locked: boolean;
  source: string;
  source_url: string;
}

export interface MetadataReviewResponse {
  reviews: MetadataReviewView[];
  provenance: MetadataProvenanceView[];
}

export interface MetadataReviewView {
  id: number;
  series_id: number;
  provider: string;
  source_url: string;
  source_id: number;
  source_query: string;
  summary: string;
  confidence: number;
  status: string;
  raw_payload: string;
  created_at: string;
  updated_at: string;
  applied_at?: string;
  rejected_at?: string;
  fields: MetadataReviewFieldView[];
}

export interface NotFoundVerdict {
  searched_sources: string[];
  confirmer: Confirmer;
  concluded_at: string;
  reason: string;
}

export interface Operation {
  undo_unavailable?: boolean;
  cleaned_by?: string;
  adjudication?: AdjudicationResult;
  identification?: IdentificationBasis;
  correction?: CorrectionBasis;
  cover_selection?: CoverSelection;
  relation?: RelationChange;
  old_cover_material?: string;
  new_cover_material?: string;
  version: number;
  id: string;
  request_key: string;
  actor: Subject;
  series_id: number;
  library_id: number;
  kind: string;
  parent_id?: string;
  created_at: string;
  outcome: string;
  reason: string;
  before: State;
  after: State;
  fields: FieldAudit[];
  undone_by?: string;
  applied: boolean;
  replayed: boolean;
}

export interface OwnerIdentification {
  identification: SeriesIdentification;
  replaced?: Conclusion;
  lifted_exclusion?: boolean;
  retraction_id?: string;
  operation_id?: string;
}

export interface OwnerIdentificationRequest {
  result: SeriesMetadata | null;
}

export interface OwnerIdentified {
  identification: SeriesIdentification;
  operation_ids: string[];
}

export interface OwnerReview {
  user_id: number;
  user_name: string;
  reviewed_at: string;
}

export interface OwnerWithdrawal {
  identification: SeriesIdentification;
  withdrawn: Conclusion;
  retraction_id?: string;
  operation_id?: string;
}

export interface Page {
  operations: Operation[];
  next_before?: number;
}

export interface PageCacheCleared {
  path: string;
  cleared_files: number;
  cleared_bytes: number;
}

export interface PageCacheStats {
  path: string;
  file_size: number;
  file_count: number;
}

export interface PrefetchLaunch {
  run_id?: number;
  series: number;
}

export interface Publication {
  saved: boolean;
  published: boolean;
  version: string;
  immediate: string[];
  next_operation: string[];
  restart_required: string[];
}

export interface ReadingListItemRef {
  id: number;
}

export interface ReadingListItemView {
  id: number;
  reading_list_id: number;
  series_id: number;
  sort_order: number;
  note: string;
  created_at: string;
  updated_at: string;
  series_name: string;
  series_title: string;
  book_count: number;
  cover_path: string;
  next_book_id: number;
  read_books: number;
  completed_books: number;
  total_books: number;
}

export interface ReadingListMembership {
  id: number;
  reading_list_id: number;
  series_id: number;
  sort_order: number;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface ReadingListRef {
  id: number;
}

export interface ReadingListSummary {
  id: number;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  item_count: number;
}

export interface ReadingListView {
  id: number;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Refresh {
  areas?: RefreshArea[];
  library_id?: number;
  series_id?: number;
}

export type RefreshArea = "catalog" | "collections" | "organize" | "reviews" | "stats" | "reading-lists";

export type RefusalCode = "admin_required" | "archive_unreadable" | "candidate_unavailable" | "external_root_overlap" | "external_root_unresolvable" | "file_missing" | "internal" | "invalid_awaiting" | "invalid_body" | "invalid_id" | "invalid_query" | "invalid_reading_list_order" | "invalid_research" | "invalid_search_cursor" | "library_busy" | "library_delete_cancelled" | "library_delete_failed" | "library_not_found" | "library_unavailable" | "no_conclusion" | "no_retryable_run" | "not_a_note" | "not_identifiable" | "not_pending" | "note_not_found" | "path_unreadable" | "reading_list_item_not_found" | "reading_list_name_required" | "reading_list_not_found" | "relation_not_found" | "relation_self" | "relation_type_required" | "relocation_anomalies_require_confirmation" | "relocation_check_queued" | "relocation_conflict" | "relocation_persistence_failed" | "relocation_plan_not_ready" | "relocation_protected" | "relocation_required" | "relocation_stale_plan" | "run_not_cancelable" | "run_not_controllable" | "run_not_found" | "run_not_pausable" | "run_not_paused" | "run_not_running" | "series_not_found" | "storage_offline" | "task_already_running" | "task_not_found" | "task_not_retryable";

export interface RefusalDetails {
  archive_unreadable: StorageFailure;
  file_missing: StorageFailure;
  path_unreadable: StorageFailure;
  storage_offline: StorageFailure;
}

export interface RelationChange {
  id: number;
  source_series_id: number;
  target_series_id: number;
  relation_type: string;
}

export interface RelocationDetail {
  ordinal: number;
  kind: string;
  record_type: string;
  record_id: number;
  source_path: string;
  target_path: string;
  reason: string;
  expected_size: number;
  actual_size: number;
  modified_ns: number;
  run_id?: number;
  run_status?: string;
  can_cancel: boolean;
  conflict_record_type?: string;
  conflict_record_id?: number;
  policy_before?: RelocationPolicy;
  policy_after?: RelocationPolicy;
}

export interface RelocationDetails {
  items: RelocationDetail[];
  total: number;
  offset: number;
  limit: number;
}

export interface RelocationOperation {
  purpose?: string;
  protection_id?: number;
  scan_mode?: string;
  scan_interval?: number;
  scan_formats?: string;
  id: number;
  plan_id: number;
  library_id: number;
  run_id: number;
  status: string;
  source_root: string;
  target_root: string;
  series_count: number;
  book_count: number;
  code: string;
  updated_at: string;
  accept_anomalies: boolean;
  protected: boolean;
}

export interface RelocationPlan {
  purpose?: string;
  protection_id?: number;
  id: number;
  library_id: number;
  library_name: string;
  library_root: string;
  source_root: string;
  target_root: string;
  run_id: number;
  operation_id?: number;
  commit_run_id?: number;
  status: string;
  series_count: number;
  book_count: number;
  blocker_count: number;
  anomaly_count: number;
  policy_count: number;
  anomaly_counts: Record<string, number>;
  samples: RelocationDetail[];
  created_at: string;
  updated_at: string;
  protection?: LibraryRelocationProtection;
}

export interface RelocationPolicy {
  storage_profile: string;
  io_policy: StorageIOPolicy;
}

export interface RelocationRestoration {
  protection: LibraryRelocationProtection | null;
  accepted: RelocationPlan | null;
  check: RelocationPlan | null;
}

export interface RelocationSourceRoots {
  library_root: string;
  records_outside_current_root: boolean;
  candidates: string[];
}

export interface ReorderReadingListItemsRequest {
  item_ids: number[];
}

export interface ResearchResult {
  series_id: number;
  query: string;
  status: string;
  run_id?: number;
  added: string[];
  dropped?: number;
  packet?: EvidencePacket;
}

export interface Restrictions {
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
}

export interface RunControl {
  run_id: number;
}

export interface RunEvent {
  at: string;
  kind: string;
  phase?: string;
  item?: string;
  reason?: string;
  action?: string;
  code?: string;
  detail?: string;
  count?: number;
}

export interface RunEventsResponse {
  run_id: number;
  events: RunEvent[];
  phases: RunPhaseSpan[];
  omitted_failures?: number;
  truncated?: boolean;
}

export interface RunLimits {
  scan_profile?: string;
  scanner_workers_configured?: number;
  scanner_workers_effective?: number;
  storage_profile?: string;
  volume_key?: string;
  scan_concurrency?: number;
  archive_open_concurrency?: number;
  cover_concurrency?: number;
  hash_concurrency?: number;
  pause_background_when_reading: boolean;
  idle_only_heavy_tasks: boolean;
  disable_same_disk_page_cache: boolean;
}

export interface RunLive {
  active: number;
  queued: number;
  slots: number;
  paused: boolean;
  paused_all: boolean;
  runs: RunSnapshot[];
}

export interface RunLiveSummary {
  active: number;
  queued: number;
  slots: number;
  paused: boolean;
  paused_all: boolean;
}

export interface RunPhaseSpan {
  phase: string;
  started_at: string;
  duration_ms: number;
  current?: boolean;
}

export interface RunPush {
  sequence: number;
  prev: number;
  run?: RunSnapshot;
  live?: RunLiveSummary;
}

export interface RunSample {
  at: string;
  current: number;
  throughput_per_minute: number;
}

export interface RunSamplesResponse {
  run_id: number;
  samples: RunSample[];
  retention_days: number;
  expired?: boolean;
  truncated?: boolean;
}

export interface RunSnapshot {
  run_id: number;
  task_id: number;
  type: string;
  scope: string;
  scope_id?: number;
  variant?: string;
  scope_name?: string;
  trigger?: string;
  status: string;
  message: string;
  message_code?: string;
  message_params?: Record<string, string>;
  error?: string;
  current: number;
  total: number;
  percent?: number;
  rate_per_minute?: number;
  eta_seconds?: number;
  can_cancel: boolean;
  can_pause: boolean;
  can_resume: boolean;
  retryable: boolean;
  paused_at?: string;
  pause_reason?: string;
  coalesced_count?: number;
  phase?: string;
  current_item?: string;
  effective_limit?: RunLimits;
  metrics?: Record<string, number>;
  labels?: Record<string, string>;
  params?: Record<string, string>;
  started_at?: string;
  updated_at: string;
  finished_at?: string;
}

export interface RunsCleared {
  removed: number;
}

export interface RunsPaused {
  paused: number;
}

export interface RunsResumed {
  resumed: number;
}

export interface SearchHit {
  id: string;
  score: number;
  fields?: SearchHitFields;
}

export interface SearchHitFields {
  id: string;
  title: string;
  series_name: string;
  type: string;
  cover_path: string;
}

export interface SearchResult {
  hits: SearchHit[];
  total_hits: number;
  max_score: number;
  has_more: boolean;
  next_cursor: string;
}

export interface SeriesAuthor {
  Name: string;
  Role: string;
}

export interface SeriesContextResponse {
  series: SeriesView;
  books: BookView[];
  tags: TagView[];
  authors: AuthorView[];
  links: SeriesLinkView[];
  volumes: SeriesVolumeSummary[];
  relations: SeriesRelation[];
  metadata_review: MetadataReviewResponse;
  metadata_summary: SeriesMetadataSummary;
  failed_tasks: RunSnapshot[];
  failed_task_summary: SeriesFailedTaskSummary;
  continue: SeriesContinue;
  metadata_version: string;
}

export interface SeriesContinue {
  next_unread_book_id?: number;
  last_read_book_id?: number;
  last_read_page?: number;
  last_read_at?: string;
  total_books: number;
  read_books: number;
  total_pages: number;
  read_pages: number;
}

export interface SeriesFailedTaskSummary {
  count: number;
  latest_at?: string;
}

export interface SeriesIdentification {
  series_id: number;
  library_id: number;
  status: string;
  conclusions: Conclusion[];
  excluded_candidates: ExcludedCandidate[];
  not_found?: NotFoundVerdict;
  escalations?: Escalation[];
  owner_review?: OwnerReview;
  evidence?: EvidencePacket;
}

export interface SeriesLinkView {
  id: number;
  name: string;
  url: string;
}

export interface SeriesMetadata {
  MatchEvidence?: MatchEvidence;
  Title: string;
  OriginalTitle: string;
  Aliases?: string[];
  Summary: string;
  Publisher: string;
  Status: string;
  CoverURL: string;
  SiteRating?: SiteRating;
  Rating: number;
  Tags: string[];
  TagVotes?: TagVote[];
  Authors: SeriesAuthor[];
  SourceID: number;
  SourceURL: string;
  Provider: string;
  Confidence: number;
  ReleaseDate: string;
  VolumeCount: number;
}

export interface SeriesMetadataSummary {
  pending_review_count: number;
  provenance_count: number;
}

export interface SeriesRelation {
  id: number;
  target_series_id: number;
  target_series_name: string;
  relation_type: string;
}

export interface SeriesRelationCreation {
  outcome: SeriesRelationOutcome;
  id: number;
}

export type SeriesRelationOutcome = "created" | "exists";

export interface SeriesRelationRef {
  id: number;
}

export interface SeriesView {
  id: number;
  library_id: number;
  name: string;
  title: string | null;
  summary: string | null;
  publisher: string | null;
  status: string | null;
  rating: number | null;
  language: string | null;
  locked_fields: string | null;
  name_initial: string;
  path: string;
  created_at: string;
  updated_at: string;
  is_favorite: boolean;
  volume_count: number;
  book_count: number;
  total_pages: number;
}

export interface SeriesVolumeSummary {
  name: string;
  book_count: number;
  total_pages: number;
  read_pages: number;
  cover_book_id: number | null;
  book_ids: number[];
}

export type ServerEventName = "refresh" | "run_snapshot" | "run_live";

export interface SiteRating {
  value: number;
  scale: number;
}

export interface SourceFacts {
  Title: string;
  OriginalTitle: string;
  Aliases?: string[];
  Summary: string;
  Publisher: string;
  Status: string;
  CoverURL: string;
  SiteRating?: SiteRating;
  Rating: number;
  Tags: string[];
  TagVotes?: TagVote[];
  Authors: SeriesAuthor[];
  SourceID: number;
  SourceURL: string;
  Provider: string;
  Confidence: number;
  ReleaseDate: string;
  VolumeCount: number;
}

export interface State {
  authors: Author[];
  cover?: CoverState;
  title: string | null;
  summary: string | null;
  publisher: string | null;
  status: string | null;
  rating: number | null;
  tags: string[];
  links: Link[];
}

export interface StorageFailure {
  library_id: number;
  library_name: string;
  library_path: string;
  path: string;
}

export interface StorageIODiagnosticsResponse {
  cache_dir: string;
  cache_volume: string;
  libraries: StorageIOLibraryResponse[];
  same_disk_caches: number;
  scheduler: StorageIOSchedulerState[];
  recent_scan_archive_open_rate: number;
  recent_cover_archive_open_rate: number;
  recent_thumbnail_write_ms: number;
}

export interface StorageIOLibraryResponse {
  id: number;
  name: string;
  path: string;
  volume_key: string;
  storage_profile: string;
  io_policy: StorageIOPolicy;
  cache_on_same_volume: boolean;
  disable_same_disk_page_cache: boolean;
  heavy_background_concurrency: number;
}

export interface StorageIOPolicy {
  scan_concurrency: number;
  archive_open_concurrency: number;
  cover_concurrency: number;
  hash_concurrency: number;
  pause_background_when_reading: boolean;
  idle_only_heavy_tasks: boolean;
  disable_same_disk_page_cache: boolean;
}

export interface StorageIOSchedulerState {
  volume_key: string;
  active: number;
  limit: number;
  reader_active: number;
  reader_waiting: number;
  background_waiting: number;
  background_paused: boolean;
  pause_reason?: string;
}

export interface Subject {
  user_id: number;
  credential_id: string;
}

export interface SystemCapabilitiesResponse {
  supported_scan_formats: string[];
  supported_scan_profiles: string[];
  supported_log_levels: string[];
  supported_storage_profiles: string[];
  default_scan_formats: string;
  default_scan_interval: number;
  supported_llm_providers: string[];
  supported_llm_api_modes: string[];
}

export interface TagView {
  id: number;
  name: string;
}

export interface TagVote {
  name: string;
  votes: number;
}

export interface TaskAutoLaunch {
  task_id: number;
  disabled: boolean;
}

export interface TaskRetry {
  task_id: number;
}

export interface TaskSummary {
  task_id: number;
  type: string;
  scope: string;
  scope_id?: number;
  variant?: string;
  scope_name?: string;
  disabled: boolean;
  fail_streak: number;
  last_success_at?: string;
  backoff_until?: string;
  stall_reason?: string;
  last_run?: RunSnapshot;
}

export interface UpdateRelationRequest {
  relation_type: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
  severity: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

