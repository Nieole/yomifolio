import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { ImageFilter, ScaleMode } from './types';
import { getFilterStyle, getScaleClasses } from './helpers';
import { pageIndexToNumber } from './readerPageNavigation';

type Translate = (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string;

interface WebtoonReaderProps {
  t: Translate;
  pageCount: number;
  currentPageIndex: number;
  // 页图取回前，条漫直接让浏览器按 pageImageUrl 懒加载；取回后换成 pageImage。
  pageImage: (index: number) => string | undefined;
  pageImageUrl: (index: number) => string;
  imageFilter: ImageFilter;
  scaleMode: ScaleMode;
  doublePage: boolean;
  nextBookId: number | null;
  nextBookLabel?: string | null;
  onVisiblePageChange: (pageIndex: number) => void;
  onRenderRangeChange: (startIndex: number, endIndex: number) => void;
  onRenderedImageCountChange: (count: number) => void;
  onOpenNextBook: (bookId: number) => void;
  onCenterTap?: () => void;
}

export interface WebtoonReaderHandle {
  scrollToIndex: (index: number) => void;
}

const TAP_MAX_MOVE = 8;
const TAP_MAX_DURATION = 400;

export const WebtoonReader = forwardRef<WebtoonReaderHandle, WebtoonReaderProps>(function WebtoonReader({
  t,
  pageCount,
  currentPageIndex,
  pageImage,
  pageImageUrl,
  imageFilter,
  scaleMode,
  doublePage,
  nextBookId,
  nextBookLabel,
  onVisiblePageChange,
  onRenderRangeChange,
  onRenderedImageCountChange,
  onOpenNextBook,
  onCenterTap,
}, ref) {
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const tapStateRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const itemCount = pageCount + (nextBookId ? 1 : 0);

  useImperativeHandle(ref, () => ({
    scrollToIndex(index: number) {
      virtuosoRef.current?.scrollToIndex({ index: Math.max(0, Math.min(pageCount - 1, index)), align: 'start', behavior: 'auto' });
    },
  }), [pageCount]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!onCenterTap) return;
    tapStateRef.current = { x: event.clientX, y: event.clientY, t: performance.now() };
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!onCenterTap || !tapStateRef.current) return;
    const start = tapStateRef.current;
    tapStateRef.current = null;
    const dx = Math.abs(event.clientX - start.x);
    const dy = Math.abs(event.clientY - start.y);
    if (dx < TAP_MAX_MOVE && dy < TAP_MAX_MOVE && performance.now() - start.t < TAP_MAX_DURATION) {
      const target = event.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select')) return;
      onCenterTap();
    }
  };

  return (
    <div
      className="relative w-full h-full"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <Virtuoso
        ref={virtuosoRef}
        className="h-full w-full bg-komgaDark"
        scrollerRef={(element) => {
          rootRef.current = element as HTMLDivElement | null;
        }}
        totalCount={itemCount}
        initialTopMostItemIndex={Math.max(0, Math.min(currentPageIndex, pageCount - 1))}
        increaseViewportBy={{ top: 900, bottom: 1400 }}
        overscan={6}
        rangeChanged={({ startIndex, endIndex }) => {
          if (startIndex < pageCount) {
            onVisiblePageChange(startIndex);
          }
          onRenderRangeChange(startIndex, Math.min(endIndex, pageCount - 1));
          window.requestAnimationFrame(() => {
            onRenderedImageCountChange(rootRef.current?.querySelectorAll('img[data-page-number]').length ?? 0);
          });
        }}
        atBottomStateChange={(atBottom) => {
          // 滚到底时把当前页定为最后一页——否则 rangeChanged 只报渲染范围的起始索引(受 overscan 影响，
          // 永远到不了末页)，长条漫会永远不算「读完」(last_read_page 达不到 page_count)。
          if (atBottom && pageCount > 0) {
            onVisiblePageChange(pageCount - 1);
          }
        }}
        itemContent={(index) => {
          if (index >= pageCount) {
            if (!nextBookId) return null;
            return (
              <div className="flex justify-center py-10">
                <button
                  onClick={() => onOpenNextBook(nextBookId)}
                  className="rounded-lg bg-komgaPrimary px-8 py-4 text-lg font-bold text-white shadow-2xl transition-all duration-300 hover:bg-komgaPrimaryHover hover:scale-105"
                >
                  {nextBookLabel
                    ? t('reader.nextBookNamed', { name: nextBookLabel })
                    : t('reader.nextBook')}
                </button>
              </div>
            );
          }

          return (
            <div className="flex w-full justify-center">
              <img
                data-page-number={pageIndexToNumber(index)}
                src={pageImage(index) || pageImageUrl(index)}
                loading="lazy"
                decoding="async"
                style={getFilterStyle(imageFilter)}
                className={getScaleClasses(scaleMode, doublePage, 'bg-gray-900 min-h-[50vh] drop-shadow-lg max-w-[100vw]')}
                alt={`Page ${pageIndexToNumber(index)}`}
              />
            </div>
          );
        }}
      />
    </div>
  );
});
