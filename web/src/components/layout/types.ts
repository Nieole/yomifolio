import type { Library } from '../../features/libraries/types';

export type { SearchHit } from '../../api/generated';

export type { Library, BrowseDirEntry, BrowseDrive } from '../../features/libraries/types';

/** LayoutOutletContext 是 Layout 交给子路由 outlet 的 context：页面要资料库列表时从这里读，不各自再取。 */
export interface LayoutOutletContext {
  libraries: Library[];
  libraryPanel: {
    pending: boolean;
    failed: boolean;
    retry: () => void;
    request: import('../../hooks/useLatestRequest').LatestRequest;
  };
  actionAnchor?: string;
  showActions?: (target: { library: Library; anchor: HTMLButtonElement }) => void;
  scanLibrary?: (id: number) => Promise<void>;
}
