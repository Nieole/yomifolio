import type { BookView } from '../../api/generated';
import { SeriesBookCard } from './SeriesBookCard';

interface SeriesBookGridProps {
  books: BookView[];
  showVolume?: boolean;
  isSelectionMode: boolean;
  selectedBooks: number[];
  onCardClick: (book: BookView) => void;
  onQuickToggleRead: (book: BookView, makeRead: boolean) => void;
  onExportComicInfo: (book: BookView) => void;
  onWriteComicInfo: (book: BookView) => void;
  onCopyPath: (book: BookView) => void;
}

export function SeriesBookGrid({
  books,
  showVolume,
  isSelectionMode,
  selectedBooks,
  onCardClick,
  onQuickToggleRead,
  onExportComicInfo,
  onWriteComicInfo,
  onCopyPath,
}: SeriesBookGridProps) {
  if (books.length === 0) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 sm:gap-6">
      {books.map((book) => (
        <SeriesBookCard
          key={book.id}
          book={book}
          showVolume={showVolume}
          isSelectionMode={isSelectionMode}
          isSelected={selectedBooks.includes(book.id)}
          onCardClick={onCardClick}
          onQuickToggleRead={onQuickToggleRead}
          onExportComicInfo={onExportComicInfo}
          onWriteComicInfo={onWriteComicInfo}
          onCopyPath={onCopyPath}
        />
      ))}
    </div>
  );
}
