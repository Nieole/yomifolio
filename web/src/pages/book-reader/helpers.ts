import type { CSSProperties } from 'react';
import type { ImageFilter, ReadDirection, ScaleMode } from './types';

// pagedSpread 是翻页模式下这一屏要画的页下标，按从左到右的摆放顺序：单页只有当前页；双页带上下一页，
// 从右往左读时两页对调；末页没有搭档时单独一页。
export function pagedSpread(
  pageCount: number,
  currentPageIndex: number,
  doublePage: boolean,
  readDirection: ReadDirection,
): number[] {
  if (pageCount === 0) return [];
  if (!doublePage || currentPageIndex + 1 >= pageCount) return [currentPageIndex];
  const pair = [currentPageIndex, currentPageIndex + 1];
  return readDirection === 'ltr' ? pair : pair.reverse();
}

export function getScaleClasses(
  scaleMode: ScaleMode,
  doublePage: boolean,
  baseClasses: string,
) {
  let classes = `${baseClasses} block m-0 p-0`;
  switch (scaleMode) {
    case 'original':
      classes += ' w-auto h-auto max-w-none max-h-none';
      break;
    case 'fit-width':
      if (doublePage) {
        classes += ' w-[50vw] h-auto object-contain';
      } else {
        classes += ' w-full h-auto object-contain';
      }
      break;
    case 'fit-screen':
      if (doublePage) {
        classes += ' h-full w-auto object-contain max-w-[50vw]';
      } else {
        classes += ' w-full h-full object-contain';
      }
      break;
    case 'fit-height':
    default:
      if (doublePage) {
        classes += ' h-full w-auto object-contain max-w-[50vw]';
      } else {
        classes += ' h-full w-auto object-contain max-w-none';
      }
      break;
  }
  return classes;
}

export function getFilterStyle(imageFilter: ImageFilter): CSSProperties {
  switch (imageFilter) {
    case 'nearest':
      return { imageRendering: 'pixelated' };
    case 'average':
    case 'bilinear':
      return { imageRendering: 'auto' };
    case 'bicubic':
    case 'lanczos3':
    case 'mitchell':
    case 'lanczos2':
    case 'bspline':
    case 'catmullrom':
    case 'waifu2x':
    case 'realcugan':
      return { imageRendering: 'high-quality' as CSSProperties['imageRendering'] };
    default:
      return {};
  }
}
