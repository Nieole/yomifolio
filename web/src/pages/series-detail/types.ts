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
