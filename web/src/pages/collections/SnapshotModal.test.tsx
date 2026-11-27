// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LocaleProvider, useI18n } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { SnapshotModal } from './SnapshotModal';
import type { SmartCollectionSnapshotPreview } from './types';

afterEach(cleanup);

const PREVIEW: SmartCollectionSnapshotPreview = {
  items: [{ id: 1001, name: '智能系列 1', cover_path: { String: 'series-1001.jpg', Valid: true }, actual_book_count: 1 }],
  total: 1,
  preview_limit: 8,
  snapshot_limit: 1000,
  snapshot_count: 1,
  truncated: false,
  name_conflict: false,
};

function LocalizedModal() {
  const { t } = useI18n();
  return (
    <SnapshotModal
      open
      onClose={vi.fn()}
      onSubmit={vi.fn()}
      name="高分未读"
      onNameChange={vi.fn()}
      desc=""
      onDescChange={vi.fn()}
      preview={PREVIEW}
      previewLoading={false}
      t={t}
    />
  );
}

it('defers sample covers until they scroll near the viewport', () => {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <LocalizedModal />
    </LocaleProvider>,
  );

  const cover = screen.getByRole('img', { name: '智能系列 1' });
  expect(cover.getAttribute('src')).toBe('/api/thumbnails/series-1001.jpg');
  expect(cover.getAttribute('loading')).toBe('lazy');
});
