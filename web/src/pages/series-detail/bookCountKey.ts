import type { BookView } from '../../api/generated';

// 目录分组不代表出版单位。只认完整编号，混合、冲突或不明确时按文件本数。
function unit(label: string) {
  const stem = label.replace(/\.(cbz|cbr|zip|rar|pdf|epub)$/i, '').trim();
  if (/^(?:第?\s*\d+\s*[话話]|(?:chapter|ch\.?)\s*\d+)$/i.test(stem)) return 'chapters';
  if (/^(?:第?\s*\d+\s*[卷巻]|(?:volume|vol\.?)\s*\d+)$/i.test(stem)) return 'volumes';
}

export function bookCountKey(books: BookView[]) {
  const units = new Set(books.map(book => {
    const title = unit(book.title ?? '');
    const name = unit(book.name);
    return title && name && title !== name ? undefined : title ?? name;
  }));
  const [only] = units;
  return units.size === 1 && only ? `series.stats.${only}` : 'series.stats.books';
}
