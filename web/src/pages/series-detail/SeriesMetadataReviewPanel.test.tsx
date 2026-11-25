/**
 * @vitest-environment jsdom
 *
 * 已应用字段来源：识别写入的字段标「已识别」，不显示百分比——识别来源不是概率。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: true }) }));

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { SeriesMetadataReviewPanel } from './SeriesMetadataReviewPanel';
import type { MetadataProvenance } from './types';

const row = (over: Partial<MetadataProvenance>): MetadataProvenance => ({
  field_name: 'publisher', label: 'Publisher', value: 'Pub', source: 'bangumi', source_url: '', confidence: 0, identified: false,
  updated_at: '2026-01-01T00:00:00Z', ...over,
});

afterEach(cleanup);

describe('SeriesMetadataReviewPanel 字段来源', () => {
  it('识别写入的来源显示「已识别」而不是百分比', async () => {
    render(
      <LocaleProvider>
        <SeriesMetadataReviewPanel reviews={[]} provenance={[row({ identified: true }), row({ field_name: 'summary', label: 'Summary', source: 'llm', confidence: 0.8 })]}
          busyReviewId={null} onApply={vi.fn()} onReject={vi.fn()} />
      </LocaleProvider>,
    );
    expect(await screen.findByText('已识别')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });
});
