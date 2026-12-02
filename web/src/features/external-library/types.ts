import type { SeriesListItem } from '../../api/generated';

export interface TransferSummary { total: number; matched: number; missing: number; }
/** SeriesTransferFacts 是书架上一个系列里传输要用到的：它的 id 与书数。 */
export type SeriesTransferFacts = Pick<SeriesListItem, 'id' | 'book_count'>;
