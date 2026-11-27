// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { SeriesHeroBar } from './SeriesHeroBar';

afterEach(cleanup);

it('asks the browser to fetch the large series cover first', () => {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <MemoryRouter>
        <SeriesHeroBar
          series={null}
          tags={[]}
          authors={[]}
          links={[]}
          continueInfo={null}
          continueCta={null}
          bookCount={1}
          volumeCount={1}
          standaloneCount={0}
          coverUrl="/api/thumbnails/series-1.jpg"
          onBack={vi.fn()}
          selectionToggle={{ isSelectionMode: false, toggle: vi.fn() }}
        />
      </MemoryRouter>
    </LocaleProvider>,
  );

  const cover = screen.getByRole('img', { name: zhCN['common.cover'] });
  expect(cover.getAttribute('fetchpriority')).toBe('high');
  // 首屏大图，懒加载会推迟它，与提高优先级相悖。
  expect(cover.getAttribute('loading')).toBeNull();
});
