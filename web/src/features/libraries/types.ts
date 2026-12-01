export interface Library {
  id: string;
  name: string;
  path: string;
  scan_mode?: string;
  koreader_sync_enabled?: boolean;
  scan_interval?: number;
  scan_formats?: string;
  relocation_protected?: boolean;
}

export type { DirectoryEntry as BrowseDirEntry, DirectoryEntry as BrowseDrive } from '../../api/generated';
