// Null* 契约原语统一收敛到 api/contracts.ts（单一来源），此处再导出以保持既有 import 路径不变。
export type { NullString, NullFloat64 } from '../../api/contracts';
import type { NullString } from '../../api/contracts';

export interface SeriesRelation {
  id: number;
  target_series_id: number;
  target_series_name: string;
  relation_type: string;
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

export interface SeriesRelationCandidate {
  id: number;
  name: string;
  title?: NullString;
  cover_path?: NullString;
}

export interface SearchResult {
  Title: string;
  OriginalTitle: string;
  Summary: string;
  Publisher: string;
  Status?: string;
  CoverURL: string;
  Rating: number;
  Tags: string[];
  SourceID: number;
  SourceURL?: string;
  Provider?: string;
  Confidence?: number;
  ReleaseDate: string;
  VolumeCount: number;
}

export interface MetadataReviewField {
  name: string;
  label: string;
  current: string;
  proposed: string;
  confidence: number;
  locked: boolean;
  source: string;
  source_url: string;
}

export interface MetadataReview {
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
  fields: MetadataReviewField[];
}

export interface MetadataReviewInboxItem extends MetadataReview {
  library_id: number;
  library_name: string;
  series_name: string;
  series_title: string;
  cover_book_id: number;
  field_count: number;
  locked_field_count: number;
}

export interface MetadataReviewInboxResponse {
  items: MetadataReviewInboxItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface MetadataProvenance {
  field_name: string;
  label: string;
  value: string;
  source: string;
  source_url: string;
  confidence: number;
  updated_at: string;
}

export interface MetadataReviewResponse {
  reviews: MetadataReview[];
  provenance: MetadataProvenance[];
}
