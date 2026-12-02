import type { PageView } from '../../api/generated';

/** Page 是页清单里的一页：它在阅读顺序里的页号。 */
export type Page = PageView;

export type ReadMode = 'webtoon' | 'paged';
export type ReadDirection = 'ltr' | 'rtl';
export type ScaleMode = 'original' | 'fit-height' | 'fit-width' | 'fit-screen';
export type ReaderTheme = 'base' | 'comimi';
export type ReaderImageFormat = 'original' | 'webp' | 'jpeg';
export type ImageFilter =
  | 'none'
  | 'nearest'
  | 'average'
  | 'bilinear'
  | 'bicubic'
  | 'lanczos3'
  | 'waifu2x'
  | 'realcugan'
  | 'mitchell'
  | 'lanczos2'
  | 'bspline'
  | 'catmullrom';

export interface ReadingBookmark {
  id: number;
  book_id: number;
  page: number;
  note: string;
  created_at: string;
  updated_at: string;
}
