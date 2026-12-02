/**
 * @vitest-environment jsdom
 *
 * 守手动搜索弹窗在目录来源下的识别口径：同来源已有识别时说明挑别的条目是撤换，排除候选挑不进去，
 * 预览按识别策略只把空字段与目录名标题标成「将补充」；LLM 来源仍是提案口径。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { SeriesIdentification, SeriesMetadata } from '../../api/generated';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { SeriesSearchModal } from './SeriesSearchModal';
import { seriesMetadata, seriesView } from '../../test/fixtures';
import type { SeriesSearchSubject } from './SeriesSearchModal';

const SERIES = seriesView(5, { name: 'Title 1', title: 'Title 1', summary: 'Owner summary', locked_fields: 'title' });

function result(id: number, title: string): SeriesMetadata {
  return seriesMetadata(title, id, { Summary: `${title} summary`, Publisher: 'Shogakukan', Tags: ['剧情'], SourceURL: `https://bgm.tv/subject/${id}` });
}

const IDENTIFICATION: SeriesIdentification = {
  series_id: 5, library_id: 1, status: 'identified',
  conclusions: [{
    source: 'bangumi', entry_id: '1', entry_url: 'https://bgm.tv/subject/1', title: '错的作品', original_title: '', aliases: [],
    confirmer: { kind: 'agent', user_id: 1, user_name: 'admin', credential_id: 'c', credential_name: 'agent' },
    confirmed_at: '2026-03-01T09:00:00Z', reason: 'titles match', proposal_id: 0,
  }],
  excluded_candidates: [{ source: 'bangumi', entry_id: '9', entry_url: 'https://bgm.tv/subject/9', title: '否决过的作品', user_id: 1, excluded_at: '2026-03-01T09:00:00Z', proposal_id: 0 }],
};

interface Paging { currentOffset: number; searchTotal: number; nextOffset: number | null }

function renderModal(provider: string, selected: SeriesMetadata, onApply = vi.fn(), series: SeriesSearchSubject = SERIES, onReSearch = vi.fn(),
  paging: Paging = { currentOffset: 0, searchTotal: 3, nextOffset: null }) {
  render(
    <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
      <SeriesSearchModal
        open
        provider={provider}
        providerLabel={provider === 'llm' ? 'AI/LLM' : 'Bangumi'}
        identification={IDENTIFICATION}
        modalSearchQuery="Monster"
        isScraping={false}
        searchResults={[result(7, '怪物'), result(1, '错的作品'), result(9, '否决过的作品')]}
        currentOffset={paging.currentOffset}
        searchTotal={paging.searchTotal}
        nextOffset={paging.nextOffset}
        currentSeries={series}
        currentTags={[]}
        lockedFields={new Set(['title'])}
        selectedResult={selected}
        onClose={vi.fn()}
        onSearchQueryChange={vi.fn()}
        onReSearch={onReSearch}
        onSelectMetadata={vi.fn()}
        onApplyMetadata={onApply}
      />
    </LocaleProvider>,
  );
  return onApply;
}

afterEach(() => {
  cleanup();
});

describe('SeriesSearchModal 识别口径', () => {
  it('tells a pick of another entry replaces the identification and previews only the fill', () => {
    const picked = result(7, '怪物');
    const onApply = renderModal('bangumi', picked);

    expect(screen.getByTestId('search-replacing').textContent).toContain('「错的作品」');
    expect(screen.getByText('当前识别')).toBeTruthy();
    // The directory-name title is a placeholder even under its lock; the owner's summary stays.
    expect(screen.getByTestId('preview-title').getAttribute('data-outcome')).toBe('fill');
    expect(screen.getByTestId('preview-summary').getAttribute('data-outcome')).toBe('keep');
    expect(screen.getByTestId('preview-publisher').getAttribute('data-outcome')).toBe('fill');
    expect(screen.getByTestId('preview-tags').getAttribute('data-outcome')).toBe('policy');

    fireEvent.click(screen.getByRole('button', { name: '撤换为此条目' }));
    expect(onApply).toHaveBeenCalledWith(picked);
  });

  it('previews the title the replaced entry brought as replaced too', () => {
    renderModal('bangumi', result(7, '怪物'), vi.fn(), { ...SERIES, title: '错的作品' });

    expect(screen.getByTestId('preview-title').getAttribute('data-outcome')).toBe('fill');
    expect(screen.getByText(/撤换会先撤回原条目带来/)).toBeTruthy();
  });

  it('picks an excluded entry only after confirming the exclusion is lifted', () => {
    const picked = result(9, '否决过的作品');
    const onApply = renderModal('bangumi', picked);

    expect(screen.getAllByText('已排除')).toHaveLength(1);
    expect(screen.getByText('这个条目之前被排除过；挑中它会解除排除，再记为人工确认的识别')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '撤换为此条目' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText(/「否决过的作品」之前被排除过/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '解除排除并记为识别' }));
    expect(onApply).toHaveBeenCalledWith(picked);
  });

  it('keeps the proposal wording for a model answer', () => {
    renderModal('llm', result(7, '怪物'));

    expect(screen.queryByTestId('search-replacing')).toBeNull();
    expect(screen.getByRole('button', { name: '加入审核队列' })).toBeTruthy();
    expect(screen.getByTestId('preview-title').getAttribute('data-outcome')).toBe('locked');
  });
});

describe('SeriesSearchModal 搜索框遇上输入法组字', () => {
  it.each([
    ['isComposing', { isComposing: true }],
    ['keyCode 229', { keyCode: 229 }],
  ])('组字中的回车（%s）交给输入法，不发起搜索', (_label, composing) => {
    const onReSearch = vi.fn();
    renderModal('bangumi', result(7, '怪物'), vi.fn(), SERIES, onReSearch);
    const input = screen.getByDisplayValue('Monster');

    expect(fireEvent.keyDown(input, { key: 'Enter', ...composing })).toBe(true);
    expect(onReSearch).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onReSearch).toHaveBeenCalledWith(0);
  });
});

describe('SeriesSearchModal 翻页', () => {
  it('turns to the page the search says comes next, and offers none past it', () => {
    const onReSearch = vi.fn();
    renderModal('bangumi', result(7, '怪物'), vi.fn(), SERIES, onReSearch, { currentOffset: 980, searchTotal: 5000, nextOffset: 1000 });
    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    expect(onReSearch).toHaveBeenCalledWith(1000);

    cleanup();
    renderModal('bangumi', result(7, '怪物'), vi.fn(), SERIES, onReSearch, { currentOffset: 1000, searchTotal: 5000, nextOffset: null });
    expect((screen.getByRole('button', { name: '下一页' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
