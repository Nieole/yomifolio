/**
 * LayoutOutlet 在测试里替 Layout 给子路由 outlet context：被测页面挂在它下面，读到的资料库列表与
 * Layout 交给子路由的同一形状。要放在路由器（MemoryRouter）里面。
 */
import { useLatestRequest } from '../hooks/useLatestRequest';
import type { PropsWithChildren } from 'react';
import { Outlet, Route, Routes } from 'react-router-dom';

import type { LibraryView } from '../api/generated';
import type { LayoutOutletContext } from '../components/layout/types';

const NO_LIBRARIES: LibraryView[] = [];

export function LayoutOutlet({ libraries = NO_LIBRARIES, children }: PropsWithChildren<{ libraries?: LibraryView[] }>) {
  const context: LayoutOutletContext = { libraries, libraryPanel: { pending: false, failed: false, retry: () => {}, request: useLatestRequest() } };
  return (
    <Routes>
      <Route element={<Outlet context={context} />}>
        <Route path="*" element={children} />
      </Route>
    </Routes>
  );
}
