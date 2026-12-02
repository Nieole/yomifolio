// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { fetchStub, jsonResponse, type FetchStub } from '../../test/fetchStub';
import { refusal } from '../../test/libraryFixtures';
import { FranchiseGraphPage } from '.';

// t 必须引用稳定：页面把它放进取数回调的依赖里。
vi.mock('../../i18n/LocaleProvider', () => {
  const t = (key: string) => key;
  return { useI18n: () => ({ t }) };
});

let stub: FetchStub;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  stub = fetchStub();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderGraph(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/series/:id/franchise-graph" element={<FranchiseGraphPage />} />
          <Route path="/libraries/:libId/franchise-graph" element={<FranchiseGraphPage />} />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );
}

it('says why a series graph could not load, in the words the server gave', async () => {
  stub.on('GET', '/api/series/7/franchise', jsonResponse(refusal('series_not_found', '系列不存在。'), { status: 404 }));

  const { container } = renderGraph('/series/7/franchise-graph');

  expect(await screen.findByText('系列不存在。')).toBeTruthy();
  expect(container.querySelector('.react-flow')).toBeNull();
});

it('falls back to its own words when the server gives none', async () => {
  stub.on('GET', '/api/libraries/3/franchise', jsonResponse(refusal('internal'), { status: 500 }));

  renderGraph('/libraries/3/franchise-graph');

  expect(await screen.findByText('franchise.graph.loadFailed')).toBeTruthy();
});
