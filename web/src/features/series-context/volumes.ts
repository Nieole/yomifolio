import type { BookView, SeriesVolumeSummary } from '../../api/generated';

/** SeriesVolume 是服务端的一卷，带上它按书序排好的书。 */
export interface SeriesVolume extends SeriesVolumeSummary {
  books: BookView[];
}

export interface SeriesVolumes {
  /** 服务端的分卷，按服务端的卷序。 */
  volumes: SeriesVolume[];
  /** 不属于任何一卷的书，按服务端的书序。 */
  standaloneBooks: BookView[];
}

/** seriesVolumes 把服务端每卷的 book_ids 换成书；书序与分卷都照服务端，不在这里重排。 */
export function seriesVolumes(books: BookView[], summaries: SeriesVolumeSummary[]): SeriesVolumes {
  const byId = new Map(books.map((book) => [book.id, book]));
  const filed = new Set<number>();
  const volumes = summaries.map((summary) => {
    const volumeBooks: BookView[] = [];
    for (const id of summary.book_ids) {
      const book = byId.get(id);
      if (!book) continue;
      volumeBooks.push(book);
      filed.add(id);
    }
    return { ...summary, books: volumeBooks };
  });
  return { volumes, standaloneBooks: books.filter((book) => !filed.has(book.id)) };
}

/** volumeOfBook 是含有这本书的那一卷；书不在任何一卷里时为 undefined。 */
export function volumeOfBook(volumes: SeriesVolume[], bookId: number): SeriesVolume | undefined {
  return volumes.find((volume) => volume.book_ids.includes(bookId));
}
