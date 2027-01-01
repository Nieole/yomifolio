/**
 * 本文件由 cmd/tsgen 自动生成，请勿手工编辑。
 * 它以 Go 后端的响应结构体为单一事实源生成前端契约类型，防止手写类型与后端漂移。
 * 重新生成：`go run ./cmd/tsgen`；CI 会校验其与源一致。
 */

export interface Account {
  id: number;
  username: string;
  role: AccountRole;
  display_name: string;
  must_change_password: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountCreateRequest {
  username: string;
  password: string;
  role?: AccountRole;
  display_name: string;
}

export type AccountDeleted = Record<string, never>;

export type AccountRole = "admin" | "regular";

export interface AccountUpdateRequest {
  display_name: string;
  role?: AccountRole;
}

export interface ActivityDay {
  date: string;
  page_count: number;
}

export interface AddReadingListItemRequest {
  series_id: number;
  note: string;
}

export interface AddSeriesToCollectionRequest {
  series_ids: number[];
}

export interface AdjudicationResult {
  accepted: boolean;
  proposal_id: number;
  mode: string;
  reason: string;
  status: string;
}

export interface AuthStatus {
  setup_required: boolean;
  authenticated: boolean;
  user?: Account;
  csrf_token?: string;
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

export interface BookCatalogueItem {
  id: number;
  series_id: number;
  library_id: number;
  library_name: string;
  series_name: string;
  name: string;
  title: string;
  volume: string;
}

export interface BookCataloguePage {
  items: BookCatalogueItem[];
  total: number;
}

export interface BookCover {
  cover_path: string;
}

export interface BookReadingTime {
  book_id: number;
  book_name: string;
  book_title: string;
  series_id: number;
  series_name: string;
  total_seconds: number;
}

export interface BookRemoval {
  removed: number;
  trashed: number;
  failed: number;
}

export interface BookRemovalRequest {
  book_ids: number[];
  move_to_trash: boolean;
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
  file_modified_at: string;
}

export interface BookmarkDeleted {
  bookmark_id: number;
}

export interface BrowserSession {
  user: Account;
  csrf_token: string;
}

export interface BulkEditSeriesRequest {
  series_ids: number[];
  add_tags: string[];
  remove_tags: string[];
  status: string | null;
  publisher: string | null;
}

export interface BulkSyncProgressItem {
  book_id: number;
  page: number;
  updated_at?: string;
  fact_id?: string;
}

export interface BulkSyncProgressRequest {
  items: BulkSyncProgressItem[];
}

export interface BulkSyncProgressResult {
  updated: number;
  results: BulkSyncProgressResultItem[];
}

export interface BulkSyncProgressResultItem {
  book_id: number;
  status: SyncStatus;
  page?: number;
}

export interface BulkUpdateBookProgressRequest {
  book_ids: number[];
  is_read: boolean;
  occurred_at?: string;
  operation_id?: string;
}

export interface BulkUpdateSeriesProgressRequest {
  library_id?: number;
  series_ids: number[];
  is_read: boolean;
  occurred_at?: string;
  operation_id?: string;
}

export interface BulkUpdateSeriesRequest {
  library_id?: number;
  series_ids: number[];
  is_favorite: boolean | null;
}

export interface CandidateExclusionRequest {
  candidate_id: string;
}

export interface CandidatePickRequest {
  candidate_ids: string[];
}

export interface CleanupInput {
  request_key: string;
  operation_id: string;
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

export interface ClientConnectionEndpoint {
  key: string;
  category: string;
  client_type: string;
  label: string;
  url: string;
  path: string;
  description: string;
  enabled: boolean;
  health: string;
  auth_note: string;
  diagnostics: string[];
  requests: ClientEndpointRequestDiagnostics;
}

export interface ClientConnectionStatus {
  opds_enabled: boolean;
  mihon_enabled: boolean;
  koreader_enabled: boolean;
  koreader_account_count: number;
  koreader_enabled_accounts: number;
  koreader_match_mode: string;
}

export interface ClientConnectionsResponse {
  base_url: string;
  endpoints: ClientConnectionEndpoint[];
  status: ClientConnectionStatus;
}

export interface ClientEndpointRequestDiagnostics {
  total: number;
  success: number;
  warnings: number;
  errors: number;
  slow: number;
  last_seen?: string;
  last_status: number;
  last_duration_ms: number;
  last_path: string;
  recent: ClientEndpointRequestSnapshot[];
}

export interface ClientEndpointRequestSnapshot {
  time: string;
  method: string;
  path: string;
  status: number;
  duration_ms: number;
  remote_ip: string;
}

export interface CollectionMemberRef {
  collection_id: number;
  series_id: number;
}

export interface CollectionMembersAdded {
  added: number;
}

export interface CollectionRef {
  id: number;
}

export interface CollectionSelectionRequest {
  series_ids: number[];
}

export interface CollectionSelectionResult {
  added: number;
  existing: number;
  unavailable: number;
}

export interface CollectionSeriesItem {
  series_id: number;
  series_name: string;
  cover_path: string | null;
  book_count: number;
  added_at: string;
}

export interface CollectionSummary {
  id: number;
  name: string;
  description: string;
  cover_url: string;
  sort_order: number;
  series_count: number;
  source_type: string;
  source_review_id?: number;
  created_at: string;
  updated_at: string;
}

export interface CollectionView {
  view_id: string;
  numeric_id: number;
  kind: CollectionViewKind;
  name: string;
  description: string;
  library_id?: number;
  library_name?: string;
  series_count: number;
  source_type: string;
  source_review_id?: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  smart_filter?: SmartFilter;
}

export type CollectionViewKind = "collection" | "smart";

export interface ComicInfoTarget {
  id: number;
  name: string;
  volume: string;
}

export interface ComicInfoWriteRequest {
  targets: ComicInfoTarget[];
}

export interface ComicInfoWriteStart {
  run_id: number;
  task_key: string;
  total: number;
}

export interface ComicInfoWritten {
  book_id: number;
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

export interface Config {
  mcp: MCPConfig;
  server: {
    host: string;
    port: number;
    allowed_origins: string[];
    trusted_proxies: string[];
    cookie_secure: string;
  };
  database: {
    path: string;
  };
  library: {
    paths: string[];
    storage_profile: string;
    io_policy: StorageIOPolicy;
    storage_policies: LibraryStoragePolicy[];
  };
  cache: {
    dir: string;
    page_disk_cache_enabled: boolean;
    page_disk_cache_max_bytes: number;
  };
  logging: {
    level: string;
  };
  scanner: {
    workers: number;
    scan_profile: string;
    thumbnail_format: string;
    waifu2x_path: string;
    realcugan_path: string;
    archive_pool_size: number;
    max_ai_concurrency: number;
  };
  tasks: {
    run_slots: number;
    retain_runs_per_task: number;
    retain_terminal_run_days: number;
    retain_sample_days: number;
    sample_interval_seconds: number;
    backoff_factor: number;
    backoff_max_hours: number;
    backoff_stop_after: number;
    resume_after_restart: boolean | null;
  };
  ollama: {
    endpoint: string;
    model: string;
  };
  llm: {
    provider: string;
    api_mode: string;
    base_url: string;
    request_path: string;
    endpoint: string;
    model: string;
    api_key: string;
    timeout: number;
  };
  scrapers: {
    mal_client_id: string;
    comicvine_api_key: string;
  };
  identification: {
    source_intervals_ms: SourceIntervals;
    source_priority: string[];
    tags: TagPolicy;
  };
  protocols: {
    opds: {
      enabled: boolean;
    };
    mihon: {
      enabled: boolean;
    };
  };
  koreader: {
    enabled: boolean;
    base_path: string;
    allow_registration: boolean;
    match_mode: string;
    path_ignore_extension: boolean;
  };
}

export interface ConfigRejection {
  validation: ValidationResult;
}

export interface Confirmer {
  kind: string;
  user_id: number;
  user_name: string;
  credential_id: string;
  credential_name: string;
}

export interface ContinueReadingItem {
  series_id: number;
  series_name: string;
  book_id: number;
  book_name: string;
  book_title: string | null;
  cover_path: string;
  last_read_page: number | null;
  last_read_at: string | null;
  page_count: number;
}

export interface CorrectionBasis {
  field: string;
  replaced: FieldSourceRecord;
}

export interface CoverPageRequest {
  page: number;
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

export type CoverageStatus = "missing" | "partial" | "complete";

export interface CreateCollectionRequest {
  name: string;
  description: string;
}

export interface CreateKOReaderAccountRequest {
  username: string;
}

export interface CreateReadingListRequest {
  private: boolean;
  name: string;
  description: string;
}

export interface CreateRelationRequest {
  target_series_id: number;
  relation_type: string;
}

export interface CreatedCollection {
  id: number;
  name: string;
}

export interface Credential {
  id: string;
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
  revoked: boolean;
}

export interface CredentialRevoked {
  revoked: boolean;
}

export interface DashboardStats {
  total_series: number;
  total_books: number;
  read_books: number;
  total_pages: number;
  active_days_7: number;
  library_sizes: LibrarySize[];
}

export interface DirectoryEntry {
  name: string;
  path: string;
}

export interface DirectoryListing {
  current: string;
  parent: string;
  dirs: DirectoryEntry[];
  drives?: DirectoryEntry[];
}

export interface DuplicateBook {
  id: number;
  name: string;
  path: string;
  size: number;
  page_count: number;
  file_hash: string;
  series_id: number;
  series_name: string;
}

export interface DuplicateGroup {
  file_hash: string;
  books: DuplicateBook[];
}

export interface DuplicateGroups {
  groups: DuplicateGroup[];
}

export type EmptyLibraryState = "missing" | "unscanned" | "empty" | "incomplete" | "scanning";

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

export interface ExternalSeriesCoverage {
  series_id: number;
  series_name: string;
  external_match_count: number;
  external_total_count: number;
  external_sync_status: CoverageStatus;
}

export interface ExternalSession {
  session_id: string;
  library_id: number;
  external_path: string;
  ignore_extension: boolean;
  status: string;
  failure: ScanFailure | null;
  scanned_files: number;
  matched_books: number;
  unmatched_files: number;
  total_books: number;
  created_at: string;
  updated_at: string;
}

export interface ExternalSessionInput {
  external_path: string;
  ignore_extension: boolean;
}

export interface ExternalSessionStart {
  session: ExternalSession;
  task_key: string;
}

export interface ExternalTransferInput {
  series_ids: number[];
}

export type ExternalTransferOutcome = "queued" | "already_present";

export interface ExternalTransferStart {
  outcome: ExternalTransferOutcome;
  series_count: number;
  missing_books: number;
  existing_books: number;
  task_key?: string;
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

export interface FolderItem {
  name: string;
  directory: boolean;
  book_id: number;
  series_id: number;
}

export interface FolderPage {
  empty_library?: EmptyLibraryState;
  page?: number;
  focus_book_id?: number;
  folder?: string;
  items: FolderItem[];
  total: number;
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
  next_retry_at_ms?: number;
}

export type FranchiseStatus = "current" | "pending" | "failed";

export interface HealthIssue {
  type: string;
  severity: string;
  library_id: number | null;
  library_name: string;
  series_id: number | null;
  series_name: string;
  book_id: number | null;
  book_name: string;
  path: string;
  detail: string;
  count: number;
  last_run_id: number | null;
}

export interface HealthIssueSummary {
  type: string;
  severity: string;
  count: number;
}

export interface HealthReport {
  summary: HealthIssueSummary[];
  issues: HealthIssue[];
  limit: number;
}

export interface HistoryBook {
  id: number;
  name: string;
  at: string;
  read: string | null;
  marked: string | null;
}

export interface HistoryPage {
  total: number;
  items: HistorySeries[];
}

export interface HistoryRemoved {
  book_id: number;
}

export interface HistorySeries {
  id: number;
  name: string;
  library: string;
  completed: boolean;
  books: HistoryBook[];
}

export interface HomeLayout {
  modules: string[];
}

export interface HomeLayoutRequest {
  modules?: string[];
  reset?: boolean;
}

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

export interface InitialScanResult {
  admitted: boolean;
  run_id?: number;
  status?: string;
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

export interface KOReaderAccountDeleted {
  message: string;
}

export interface KOReaderAccountResponse {
  id: number;
  username: string;
  sync_key: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  latest_error: string | null;
}

export interface KOReaderDeviceConflictItem {
  id: string;
  source_table: string;
  progress_id: number | null;
  type: string;
  severity: string;
  username: string;
  device: string;
  device_id: string;
  document: string;
  normalized_key: string;
  book_id: number | null;
  matched_by: string;
  status: string;
  message: string;
  percentage: number;
  updated_at: string;
  suggestion: string;
}

export interface KOReaderDeviceDiagnosticsResponse {
  summary: KOReaderDeviceDiagnosticsSummary;
  devices: KOReaderDeviceItem[];
  conflicts: KOReaderDeviceConflictItem[];
}

export interface KOReaderDeviceDiagnosticsSummary {
  device_count: number;
  healthy_devices: number;
  attention_devices: number;
  total_records: number;
  matched_records: number;
  unmatched_records: number;
  conflict_count: number;
  error_conflict_count: number;
}

export interface KOReaderDeviceItem {
  key: string;
  username: string;
  device: string;
  device_id: string;
  health: string;
  total_records: number;
  matched_records: number;
  unmatched_records: number;
  latest_sync_at: string | null;
  latest_document: string;
  latest_matched_by: string;
  latest_error: string | null;
  match_methods: KOReaderMatchMethodItem[];
  suggestion: string;
}

export interface KOReaderMatchMethodItem {
  method: string;
  count: number;
}

export interface KOReaderProgressReset {
  message: string;
  id: number;
  username: string;
  document: string;
}

export interface KOReaderSyncStats {
  configured: boolean;
  has_password: boolean;
  has_valid_sync_key: boolean;
  username: string;
  account_count: number;
  enabled_account_count: number;
  total_books: number;
  hashed_books: number;
  unmatched_progress_count: number;
  matched_progress_count: number;
  latest_sync_at: string | null;
}

export interface KOReaderSystemResponse {
  enabled: boolean;
  base_path: string;
  allow_registration: boolean;
  match_mode: string;
  path_ignore_extension: boolean;
  path_match_depth: number;
  account_count: number;
  enabled_account_count: number;
  latest_error: string | null;
  stats: KOReaderSyncStats;
}

export interface KOReaderUnmatchedItem {
  id: number;
  document: string;
  normalized_key: string;
  device: string;
  device_id: string;
  percentage: number;
  updated_at: string;
  suggestion: string;
}

export interface LLMTestRequest {
  provider: string;
  api_mode: string;
  base_url: string;
  request_path: string;
  endpoint: string;
  model: string;
  api_key: string;
  prompt: string;
}

export interface LLMTestResult {
  response: string;
}

export interface LibraryConflict {
  task_id?: number;
  scope?: Scope;
  scope_id?: number;
  library_ids?: number[];
  can_cancel_for_library: boolean;
  run_id?: number;
  library_id: number;
  status?: RunStatus;
  can_cancel: boolean;
  reason: string;
}

export interface LibraryDeletion {
  cancellation_requested?: number[];
  cancellation_failed?: number[];
  exited_runs?: number[];
  conflicts?: LibraryConflict[];
  deleted: boolean;
  library_id: number;
  warnings?: string[];
  drain_timed_out?: boolean;
  watcher_restored?: boolean;
}

export interface LibraryInput {
  name: string;
  path: string;
  scan_mode: string;
  koreader_sync_enabled?: boolean;
  scan_interval: number;
  scan_formats: string;
}

export interface LibraryIssue {
  field: string;
  message: string;
}

export interface LibraryIssues {
  issues: LibraryIssue[];
}

export interface LibraryOccupancy {
  conflicts: LibraryConflict[];
}

export interface LibraryOrder {
  order: number[];
  pinned_count: number;
}

export interface LibraryPreview {
  items: Placement[];
  checked: number;
  sampled: boolean;
}

export interface LibraryPreviewInput {
  path: string;
  scan_formats: string;
}

export interface LibraryRelocationProtection {
  library_id: number;
  operation_id: number;
  plan_id: number;
  anomaly_count: number;
  scan_mode: string;
  scan_interval: number;
  scan_formats: string;
}

export interface LibraryRemovalImpact {
  library_id: number;
  name: string;
  path: string;
  relocation_protected: boolean;
  series: number;
  books: number;
  custom_fields: number;
  progress: number;
}

export type LibraryRunOutcome = "started" | "coalesced";

export interface LibraryRunStart {
  run_id: number;
  outcome: LibraryRunOutcome;
  message?: string;
}

export interface LibrarySaveResult {
  id: number;
  name: string;
  path: string;
  scan_mode: string;
  koreader_sync_enabled: boolean;
  scan_interval: number;
  scan_formats: string;
  created_at: string | null;
  saved: boolean;
  watching: string;
  initial_scan?: InitialScanResult;
  refresh_requested: boolean;
  warnings: string[];
}

export interface LibrarySize {
  library_id: number;
  library_name: string;
  total_size: number;
}

export interface LibraryStoragePolicy {
  path: string;
  storage_profile: string;
  io_policy: StorageIOPolicy;
}

export interface LibraryView {
  pinned: boolean;
  id: number;
  name: string;
  path: string;
  scan_mode: string;
  koreader_sync_enabled: boolean;
  scan_interval: number;
  scan_formats: string;
  created_at: string | null;
  relocation_protected: boolean;
}

export interface Link {
  name: string;
  url: string;
}

export interface LogEntry {
  time: string;
  level: string;
  msg: string;
  raw: string;
}

export interface LogSummary {
  total: number;
  by_level: Record<string, number>;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LogsResponse {
  items: LogEntry[];
  summary: LogSummary;
}

export interface MCPConfig {
  public_url: string;
  allow_lan_http: boolean;
}

export interface MaintenanceNotice {
  message: string;
}

export interface MaintenanceTarget {
  id: number;
  name: string;
  library_id: number;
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

export interface MetadataMatch {
  found: boolean;
  provider: string;
  title: string;
  summary: string;
  publisher: string;
  cover_url: string;
  rating: number;
  tags: string[];
  source_id: number;
  source_url: string;
  confidence: number;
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

export interface MetadataProvider {
  id: string;
  name: string;
  description: string;
}

export interface MetadataReviewApplication {
  review_id: number;
  outcome: MetadataReviewOutcome;
  applied_fields: string[];
  remaining_fields: string[];
}

export interface MetadataReviewBatch {
  review_ids: number[];
  mode: MetadataReviewMode;
}

export interface MetadataReviewBatchResult {
  mode: MetadataReviewMode;
  total: number;
  applied: number[];
  partial: number[];
  rejected: number[];
  skipped: number[];
  conflict: number[];
  failed: number[];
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

export interface MetadataReviewInboxItem {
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
  applied_at: string | null;
  rejected_at: string | null;
  fields: MetadataReviewFieldView[];
  library_id: number;
  library_name: string;
  series_name: string;
  series_title: string;
  cover_book_id: number;
  field_count: number;
  locked_field_count: number;
}

export interface MetadataReviewInboxPage {
  items: MetadataReviewInboxItem[];
  total: number;
  limit: number;
  offset: number;
}

export type MetadataReviewMode = "all" | "fill_empty";

export type MetadataReviewOutcome = "applied" | "partial" | "locked_skipped" | "no_changes";

export interface MetadataReviewRejection {
  review_id: number;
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
  applied_at: string | null;
  rejected_at: string | null;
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

export interface PageView {
  number: number;
}

export interface PasswordChangeRequest {
  current_password: string;
  new_password: string;
}

export interface PasswordChanged {
  user: Account;
  csrf_token: string;
  password_committed: boolean;
}

export interface PasswordCommitted {
  password_committed: boolean;
  login_required: boolean;
}

export interface PasswordReset {
  password_committed: boolean;
  user: Account;
}

export interface PasswordResetRequest {
  password: string;
}

export interface PeriodStats {
  pages: number;
  read_seconds: number;
  active_days: number;
  books_touched: number;
  books_completed: number;
  top_series: PeriodTopSeries[];
}

export interface PeriodTopSeries {
  series_id: number;
  series_name: string;
  pages: number;
}

export interface PersonalFavoriteRequest {
  favorite: boolean | null;
}

export interface Placement {
  path: string;
  series: string;
  volume: string;
  conflict: boolean;
}

export interface PrefetchLaunch {
  run_id?: number;
  series: number;
}

export type ProgressOutcome = "updated" | "unchanged";

export interface ProgressReportResult {
  outcome: ProgressOutcome;
}

export interface Publication {
  saved: boolean;
  published: boolean;
  version: string;
  immediate: string[];
  next_operation: string[];
  restart_required: string[];
}

export interface ReadMarkResult {
  selection?: SelectionResult;
  updated: number;
  committed_book_ids: number[];
  warnings: number;
}

export interface ReadMarksIncomplete {
  committed_book_ids: number[];
}

export interface ReadingBookmark {
  id: number;
  book_id: number;
  page: number;
  note: string;
  created_at: string;
  updated_at: string;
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
  private: boolean;
  id: number;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  item_count: number;
}

export interface ReadingListView {
  private: boolean;
  id: number;
  name: string;
  description: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ReadingStreak {
  current: number;
  longest: number;
}

export type ReadingTimeRecorded = Record<string, never>;

export interface ReadingTimeRequest {
  seconds: number;
}

export interface ReadingTimeStats {
  total_seconds: number;
  top: BookReadingTime[];
}

export interface RecentSeries {
  personal_favorite?: boolean;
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
  book_sort_mode: SeriesBookSortMode;
  cover_path: string | null;
  recent_book_id: number;
  last_read_at: string | null;
  last_read_page: number | null;
}

export interface RecentSeriesList {
  items: RecentSeries[];
}

export interface Recommendation {
  relation_type?: string;
  source_series_name?: string;
  series_id: number;
  reason: string;
  title: string;
  cover_path: string;
}

export interface Refresh {
  areas?: RefreshArea[];
  library_id?: number;
  series_id?: number;
}

export type RefreshArea = "catalog" | "collections" | "organize" | "reviews" | "stats" | "reading-lists";

export type RefusalCode = "admin_created_without_session" | "admin_required" | "archive_unreadable" | "book_not_found" | "bookmark_not_found" | "candidate_unavailable" | "cannot_delete_self" | "collection_member_not_found" | "collection_name_required" | "collection_name_taken" | "collection_not_found" | "collection_read_only" | "comicinfo_not_mergeable" | "comicinfo_targets_changed" | "comicinfo_unsupported" | "comicinfo_write_failed" | "config_invalid" | "cover_file_missing" | "cover_not_image" | "cover_too_large" | "cover_upload_invalid" | "credential_denied" | "credential_invalid" | "csrf_invalid" | "external_path_invalid" | "external_path_missing" | "external_path_required" | "external_path_unreadable" | "external_root_overlap" | "external_root_unresolvable" | "external_series_required" | "external_session_not_found" | "external_session_not_ready" | "external_too_many_series" | "file_missing" | "folder_not_found" | "internal" | "invalid_awaiting" | "invalid_body" | "invalid_book_sort_mode" | "invalid_collection_members" | "invalid_credentials" | "invalid_id" | "invalid_query" | "invalid_rating" | "invalid_reading_list_order" | "invalid_research" | "invalid_search_cursor" | "koreader_account_not_found" | "koreader_progress_not_found" | "koreader_username_required" | "koreader_username_taken" | "last_admin" | "library_busy" | "library_delete_cancelled" | "library_delete_failed" | "library_invalid" | "library_not_found" | "library_preview_cancelled" | "library_unavailable" | "llm_auth_failed" | "llm_model_not_found" | "llm_target_unsupported" | "llm_test_failed" | "llm_unreachable" | "llm_upstream_error" | "login_required" | "manual_order_book_foreign" | "manual_order_books_required" | "manual_order_duplicate_book" | "manual_order_volume_mismatch" | "metadata_operation_denied" | "metadata_operation_invalid" | "metadata_review_batch_too_large" | "metadata_review_not_found" | "metadata_review_not_pending" | "metadata_source_auth_failed" | "metadata_source_failed" | "metadata_source_model_not_found" | "metadata_source_rate_limited" | "metadata_source_unreachable" | "metadata_source_upstream_error" | "no_conclusion" | "no_next_book" | "no_previous_book" | "no_retryable_run" | "not_a_directory" | "not_a_note" | "not_identifiable" | "not_pending" | "note_not_found" | "password_change_required" | "password_changed_without_session" | "password_incorrect" | "password_too_short" | "path_unreadable" | "read_marks_incomplete" | "read_marks_over_limit" | "reading_list_item_not_found" | "reading_list_name_required" | "reading_list_not_found" | "relation_not_found" | "relation_self" | "relation_type_required" | "relocation_anomalies_require_confirmation" | "relocation_check_queued" | "relocation_conflict" | "relocation_not_found" | "relocation_plan_not_ready" | "relocation_protected" | "relocation_required" | "relocation_stale_plan" | "relocation_target_required" | "restoration_check_not_found" | "role_invalid" | "run_not_cancelable" | "run_not_controllable" | "run_not_found" | "run_not_pausable" | "run_not_paused" | "run_not_running" | "series_directory_missing" | "series_directory_open_failed" | "series_metadata_changed" | "series_not_found" | "setup_done" | "smart_filter_invalid" | "smart_filter_name_taken" | "smart_filter_not_found" | "smart_snapshot_empty" | "storage_offline" | "tag_name_required" | "tag_name_taken" | "task_already_running" | "task_not_found" | "task_not_retryable" | "too_many_attempts" | "user_not_found" | "username_required" | "username_taken" | "version_changed" | "version_required";

export interface RefusalDetails {
  admin_created_without_session: SetupCommitted;
  archive_unreadable: StorageFailure;
  config_invalid: ConfigRejection;
  file_missing: StorageFailure;
  library_busy: LibraryDeletion;
  library_delete_cancelled: LibraryDeletion;
  library_delete_failed: LibraryDeletion;
  library_invalid: LibraryIssues;
  library_unavailable: LibraryOccupancy;
  password_changed_without_session: PasswordCommitted;
  path_unreadable: StorageFailure;
  read_marks_incomplete: ReadMarksIncomplete;
  series_metadata_changed: SeriesMetadataConflict;
  storage_offline: StorageFailure;
}

export interface RelationChange {
  id: number;
  source_series_id: number;
  target_series_id: number;
  relation_type: string;
}

export interface RelocationCheckInput {
  source_root: string;
  target_root: string;
}

export interface RelocationConfirmation {
  accept_anomalies: boolean;
}

export interface RelocationDetail {
  ordinal: number;
  kind: RelocationDetailKind;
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

export type RelocationDetailKind = "blocker" | "anomaly" | "mapping" | "policy";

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

export interface RequestDiagnosticEvent {
  time: string;
  method: string;
  path: string;
  route: string;
  status: number;
  bytes: number;
  duration_ms: number;
  remote_ip: string;
  cache_hit: boolean;
  cache_source?: string;
  book_id?: number;
  page_number?: number;
  transform?: string;
  archive_open: boolean;
  manifest_cache_hit: boolean;
  raw_passthrough: boolean;
  processed: boolean;
  storage_profile?: string;
  volume_key?: string;
  io_wait_ms?: number;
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

export interface RestorationRequest {
  plan_id: number;
  confirm_release: boolean;
  accept_loss_risk: boolean;
  scan_mode: string;
  scan_interval: number;
  scan_formats: string;
}

export interface Restrictions {
  user_id: number;
  name: string;
  library_ids: number[];
  capabilities: string[];
}

export interface ReviewInboxCounts {
  metadata: number;
  identification: number;
  koreader_unmatched: number;
  total: number;
}

export interface ReviewInboxSummary {
  counts: ReviewInboxCounts;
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

export type RunStatus = "queued" | "running" | "paused" | "cancelling" | "completed" | "cancelled" | "failed" | "interrupted";

export interface RunsCleared {
  removed: number;
}

export interface RunsPaused {
  paused: number;
}

export interface RunsResumed {
  resumed: number;
}

export interface SaveSmartFilter {
  name: string;
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeLetter: string | null;
  readState: string | null;
  minRating: number | null;
  maxRating: number | null;
  minProgress: number | null;
  maxProgress: number | null;
  addedWithinDays: number | null;
  sortByField: SeriesSortField;
  sortDir: string;
  pageSize: number;
}

export type ScanFailure = "canceled" | "failed";

export type Scope = "system" | "library" | "series";

export interface ScrapeCandidates {
  results: SeriesMetadata[];
  provider: string;
  limit: number;
  offset: number;
  total: number;
  next_offset: number | null;
}

export type ScrapeOutcome = "queued" | "duplicate_ignored" | "no_changes" | "all_locked" | "rejected_before" | "not_found";

export interface ScrapeRequest {
  provider: string;
}

export interface ScrapeResult {
  outcome: ScrapeOutcome;
  review_id: number | null;
  field_count: number;
}

export interface SearchHit {
  id: string;
  score: number;
  fields?: SearchHitFields;
}

export interface SearchHitFields {
  library_id?: number;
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

export interface SelectionResult {
  partial?: number[];
  succeeded: number[];
  failed: number[];
  skipped: number[];
}

export interface SeriesAuthor {
  Name: string;
  Role: string;
}

export interface SeriesBookOrderResetRequest {
  volume?: string;
  mode?: SeriesBookSortMode;
}

export interface SeriesBookOrderState {
  series_id: number;
  book_sort_mode: SeriesBookSortMode;
}

export type SeriesBookSortMode = "auto" | "natural" | "modified_at" | "manual";

export interface SeriesBookSortModeRequest {
  mode: SeriesBookSortMode;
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
  next_unread_book_id: number | null;
  last_read_book_id: number | null;
  last_read_page: number | null;
  last_read_at: string | null;
  total_books: number;
  read_books: number;
  total_pages: number;
  read_pages: number;
}

export interface SeriesCustomFieldView {
  key: string;
  value: string;
}

export interface SeriesCustomFieldsRequest {
  fields: SeriesCustomFieldView[];
}

export interface SeriesDirectory {
  series_id: number;
}

export interface SeriesFailedTaskSummary {
  count: number;
  latest_at: string | null;
}

export interface SeriesFavoriteUpdate {
  selection?: SelectionResult;
  updated: number;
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

export interface SeriesListItem {
  arrival_count?: number;
  arrival_unit?: string;
  personal_favorite?: boolean;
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
  book_sort_mode: SeriesBookSortMode;
  author_names: string[] | null;
  cover_path: string | null;
  read_pages: number;
  last_read_at: string | null;
  last_read_book_id: number | null;
  last_read_page: number | null;
}

export interface SeriesMaintenanceRequest {
  series_ids: number[];
  add_tags: string[];
  remove_tags: string[];
  status: string | null;
  publisher: string | null;
  execute: boolean;
}

export interface SeriesMaintenanceResult {
  targets: MaintenanceTarget[];
  saved: number[];
  failed: number[];
  skipped: number[];
  refresh_failed: number[];
}

export interface SeriesManualBookOrderRequest {
  volume: string;
  book_ids: number[];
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

export interface SeriesMetadataConflict {
  current_version: string;
}

export interface SeriesMetadataSummary {
  pending_review_count: number;
  provenance_count: number;
}

export interface SeriesPage {
  empty_library?: EmptyLibraryState;
  items: SeriesListItem[];
  total: number;
  page: number;
  limit: number;
  next_cursor: string;
  has_more: boolean;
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

export interface SeriesReviewInput {
  rating: number | null;
  review: string;
}

export interface SeriesReviewView {
  exists: boolean;
  rating: number | null;
  review: string;
  updated_at: string | null;
}

export interface SeriesSelectionEdit {
  updated: number;
  committed: boolean;
  committed_series_ids: number[];
  refresh_failed_series_ids: number[];
}

export type SeriesSortField = "name" | "created" | "content" | "lastread" | "updated" | "rating" | "volumes" | "books" | "pages" | "read" | "personal" | "favorite";

export const SeriesSortFieldValues: readonly SeriesSortField[] = ["name", "created", "content", "lastread", "updated", "rating", "volumes", "books", "pages", "read", "personal", "favorite"];

export interface SeriesView {
  personal_favorite?: boolean;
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
  book_sort_mode: SeriesBookSortMode;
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

export interface SetupCommitted {
  account_committed: boolean;
  warnings: string[];
}

export interface SetupRequest {
  username: string;
  password: string;
  display_name: string;
}

export interface SetupSession {
  user: Account;
  csrf_token: string;
  account_committed: boolean;
  warnings: string[];
}

export type SignedOut = Record<string, never>;

export interface SiteRating {
  value: number;
  scale: number;
}

export interface SmartCollectionSeriesResponse {
  items: SeriesListItem[];
  total: number;
  limit: number;
  offset: number;
  filter: SmartFilter;
  kind: CollectionViewKind;
  view_id: string;
  view_name: string;
}

export interface SmartCollectionSnapshot {
  id: number;
  name: string;
  series_count: number;
  total: number;
  truncated: boolean;
}

export interface SmartCollectionSnapshotPreview {
  filter_id: number;
  name: string;
  description: string;
  items: SeriesListItem[];
  total: number;
  preview_limit: number;
  snapshot_limit: number;
  snapshot_count: number;
  truncated: boolean;
  name_conflict: boolean;
  filter: SmartFilter;
}

export interface SmartCollectionSnapshotRequest {
  name: string;
  description: string;
  limit: number;
}

export interface SmartFilter {
  id: number;
  library_id: number;
  name: string;
  activeTag: string | null;
  activeAuthor: string | null;
  activeStatus: string | null;
  activeLetter: string | null;
  readState: string | null;
  minRating: number | null;
  maxRating: number | null;
  minProgress: number | null;
  maxProgress: number | null;
  addedWithinDays: number | null;
  sortByField: SeriesSortField;
  sortDir: string;
  pageSize: number;
  createdAt: string;
  updatedAt: string;
}

export interface SmartFilterRef {
  id: number;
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

export interface SourceIntervals {
  bangumi: number;
  anilist: number;
  mangadex: number;
  myanimelist: number;
  comicvine: number;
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

export type SyncStatus = "updated" | "skipped_stale" | "skipped_unchanged" | "not_found" | "invalid";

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

export interface SystemConfigResponse {
  config: Config;
  validation: ValidationResult;
  capabilities: SystemCapabilitiesResponse;
  field_effects: FieldEffect[];
  publication: Publication;
}

export interface SystemConfigSaved {
  message: string;
  config: Config;
  validation: ValidationResult;
  publication: Publication;
}

export interface SystemPerformanceResponse {
  sample_count: number;
  started_at?: string;
  ended_at?: string;
  slow_threshold_ms: number;
  total_requests: number;
  error_requests: number;
  slow_requests: number;
  total_bytes: number;
  cache_hits: number;
  page_image_requests: number;
  page_image_cache_hits: number;
  page_image_archive_opens: number;
  page_image_manifest_hits: number;
  page_image_raw_passthroughs: number;
  page_image_processed: number;
  page_image_io_wait_ms: number;
  average_ms: number;
  p95_ms: number;
  max_ms: number;
  routes: SystemRoutePerformance[];
  transforms: SystemTransformPerformance[];
  recent_slow: RequestDiagnosticEvent[];
  recent_errors: RequestDiagnosticEvent[];
  protocol_counts: SystemProtocolCounts;
}

export interface SystemProtocolCounts {
  api: number;
  opds: number;
  mihon: number;
  koreader: number;
  other: number;
}

export interface SystemRoutePerformance {
  route: string;
  path: string;
  count: number;
  errors: number;
  slow: number;
  average_ms: number;
  p95_ms: number;
  max_ms: number;
  last_seen: string;
  last_status: number;
  last_path: string;
}

export interface SystemTransformPerformance {
  transform: string;
  count: number;
  cache_hits: number;
  average_ms: number;
  p95_ms: number;
  max_ms: number;
}

export interface TagMerge {
  source_id: number;
  target_id: number;
}

export interface TagMergeRequest {
  target_id: number;
}

export interface TagPolicy {
  min_votes: number;
  blocklist: string[];
  max_per_series: number;
}

export interface TagRef {
  id: number;
}

export interface TagRenameRequest {
  name: string;
}

export interface TagUsageView {
  id: number;
  name: string;
  series_count: number;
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

export interface ToggleKOReaderAccountRequest {
  enabled: boolean;
}

export interface UndoInput {
  request_key: string;
  operation_id: string;
}

export interface UpdateKOReaderSettingsRequest {
  enabled: boolean;
  base_path: string;
  allow_registration: boolean;
  match_mode: string;
  path_ignore_extension: boolean;
}

export interface UpdateProgressRequest {
  page: number;
  updated_at?: string;
  fact_id?: string;
}

export interface UpdateRelationRequest {
  relation_type: string;
}

export interface UpdateSeriesRequest {
  title: string;
  summary: string;
  publisher: string;
  status: string;
  rating: number;
  language: string;
  locked_fields: string;
  tags?: string[];
  authors?: Author[];
  links?: Link[];
  expected_version: string | null;
}

export interface UpsertReadingBookmarkRequest {
  page: number;
  note: string;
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

