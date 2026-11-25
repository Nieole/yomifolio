/**
 * 本文件由 cmd/tsgen 自动生成，请勿手工编辑。
 * 它以 Go 后端的响应结构体为单一事实源生成前端契约类型，防止手写类型与后端漂移。
 * 重新生成：`go run ./cmd/tsgen`；CI 会校验其与源一致。
 */

export interface Operation {
  undo_unavailable?: boolean;
  cleaned_by?: string;
  adjudication?: AdjudicationResult;
  evidence?: EvidenceRef;
  relation?: RelationChange;
  cover_selection?: CoverSelection;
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

export interface AdjudicationResult {
  accepted: boolean;
  proposal_id: number;
  mode: string;
  reason: string;
  status: string;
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

export interface MaterialResult {
  key: string;
  outcome: string;
}

export interface CoverSelection {
  book_id: number;
  page: number;
  quality_compared: boolean;
  reason: string;
}

export interface RelationChange {
  id: number;
  source_series_id: number;
  target_series_id: number;
  relation_type: string;
}

export interface CoverState {
  book_id: number;
  path: string;
  locked: boolean;
  automatic: boolean;
}

export interface EvidenceRef {
  kind: string;
  id: number;
}

export interface Page {
  operations: Operation[];
  next_before?: number;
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

export interface FieldAudit {
  field: string;
  changed: boolean;
  reason: string;
  sources: FieldEvidence[];
  formula?: string;
}

export interface Subject {
  user_id: number;
  credential_id: string;
}

export interface Conclusion {
  source: string;
  entry_id: string;
  entry_url: string;
  source_title: string;
  original_name: string;
  aliases: string[];
  confirmer: string;
  confirmer_user_id: number;
  credential_id: string;
  reason: string;
  confirmed_at: string;
}

export interface ExcludedCandidate {
  source: string;
  entry_id: string;
  entry_url: string;
  origin: string;
  created_at: string;
}

export interface SeriesIdentification {
  series_id: number;
  status: string;
  owner_reviewed_at?: string;
  not_found_sources?: string[];
  identifications: Conclusion[];
  excluded_candidates: ExcludedCandidate[];
}

export interface ResearchStarted {
  run_id: number;
  series_id: number;
  query: string;
  status: string;
}

export interface LocalClues {
  directory_name: string;
  book_count: number;
  file_names: string[];
  comicinfo_series?: string;
  comicinfo_writer?: string;
  comicinfo_year?: number;
}

export interface CandidateSignals {
  title_matches: boolean;
  author_match: string;
  source_volumes: number;
  local_books: number;
}

export interface EvidenceCandidate {
  entry_id: string;
  entry_url?: string;
  cover_url?: string;
  title: string;
  original_title?: string;
  authors: string[];
  year?: number;
  volumes?: number;
  summary?: string;
  signals: CandidateSignals;
}

export interface SourceEvidence {
  source: string;
  status: string;
  candidates: EvidenceCandidate[];
}

export interface ResearchRecord {
  query: string;
  at: string;
}

export interface EvidencePacket {
  series_id: number;
  fetched_at: string;
  queries: string[];
  local: LocalClues;
  sources: SourceEvidence[];
  researches?: ResearchRecord[];
}

export interface PendingReport {
  id: number;
  category: string;
  blocks_identification: boolean;
  reason: string;
  reporter_user_id: number;
  credential_id: string;
  created_at: string;
}

export interface PendingItem {
  series_id: number;
  library_id: number;
  name: string;
  title: string;
  status: string;
  recheck_reason?: string;
  reports: PendingReport[];
  identifications: Conclusion[];
  evidence?: EvidencePacket;
}

export interface PendingPage {
  items: PendingItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface PendingOutcome {
  series_id: number;
  status: string;
  item?: PendingItem;
}

export interface FieldEvidence {
  candidate_id: string;
  source: string;
  metadata: SourceFacts;
}

export interface SourceFacts {
  Title: string;
  OriginalTitle: string;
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

export interface SiteRating {
  value: number;
  scale: number;
}

export interface SeriesAuthor {
  Name: string;
  Role: string;
}

export interface TagVote {
  Name: string;
  Count: number;
}

export interface Link {
  name: string;
  url: string;
}

export interface Author {
  name: string;
  role: string;
}

export interface Restrictions {
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
}

export interface Credential {
  id: string;
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
  revoked: boolean;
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

export interface ScrapeApplyIdentified {
  success: boolean;
  outcome: string;
  identification: SeriesIdentification;
}

export interface SearchResult {
  hits: SearchHit[];
  total_hits: number;
  max_score: number;
  has_more: boolean;
  next_cursor: string;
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

export interface RunLiveSummary {
  active: number;
  queued: number;
  slots: number;
  paused: boolean;
  paused_all: boolean;
}

export interface RunLive {
  active: number;
  queued: number;
  slots: number;
  paused: boolean;
  paused_all: boolean;
  runs: RunSnapshot[];
}

export interface RunPush {
  sequence: number;
  prev: number;
  run?: RunSnapshot;
  live?: RunLiveSummary;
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

export interface RunPhaseSpan {
  phase: string;
  started_at: string;
  duration_ms: number;
  current?: boolean;
}

export interface RunEventsResponse {
  run_id: number;
  events: RunEvent[];
  phases: RunPhaseSpan[];
  omitted_failures?: number;
  truncated?: boolean;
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

export interface ValidationIssue {
  field: string;
  message: string;
  severity: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export interface FieldEffect {
  field: string;
  scope: string;
}

export interface Publication {
  saved: boolean;
  published: boolean;
  version: string;
  immediate: string[];
  next_operation: string[];
  restart_required: string[];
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

export interface StorageFailureResponse {
  error: string;
  reason: string;
  library_id: number;
  library_name: string;
  library_path: string;
  path: string;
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

export interface RelocationPolicy {
  storage_profile: string;
  io_policy: StorageIOPolicy;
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

export interface RelocationSourceRoots {
  library_root: string;
  records_outside_current_root: boolean;
  candidates: string[];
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

export interface RelocationRestoration {
  protection?: LibraryRelocationProtection;
  accepted?: RelocationPlan;
  check?: RelocationPlan;
}

