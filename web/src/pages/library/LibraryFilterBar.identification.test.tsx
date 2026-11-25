/**
 * @vitest-environment jsdom
 *
 * 资料库筛选的识别状态条件：与其它条件并列，选中后作为高级筛选的一维提交，并显示为可清除的条件标签；
 * 它是所有者的筛选，普通用户看不到。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ isAdmin: true }));
vi.mock('../../auth/AuthProvider', () => ({ useAuth: () => ({ isAdmin: mocks.isAdmin }) }));

import { LocaleProvider } from '../../i18n/LocaleProvider';
import { LibraryFilterBar } from './LibraryFilterBar';
import { EMPTY_ADVANCED_FILTERS, parseFiltersFromSearch, type AdvancedFilters } from './hooks/libraryFilterParams';

function renderBar(advanced: AdvancedFilters, onAdvancedChange = vi.fn()) {
  render(
    <LocaleProvider>
      <LibraryFilterBar
        allStatuses={['ongoing']}
        allTags={[]}
        allAuthors={[]}
        activeStatus="ongoing"
        activeTag={null}
        activeAuthor={null}
        activeLetter={null}
        advanced={advanced}
        smartFilterChips={[]}
        hasAnyFilter
        onStatusChange={vi.fn()}
        onTagChange={vi.fn()}
        onAuthorChange={vi.fn()}
        onLetterChange={vi.fn()}
        onAdvancedChange={onAdvancedChange}
        onResetFilters={vi.fn()}
      />
    </LocaleProvider>,
  );
  return onAdvancedChange;
}

afterEach(() => {
  cleanup();
  mocks.isAdmin = true;
});

describe('LibraryFilterBar 识别状态', () => {
  it('选中识别状态作为高级筛选提交，与已选的出版状态并存', async () => {
    const onAdvancedChange = renderBar(EMPTY_ADVANCED_FILTERS);
    fireEvent.click(await screen.findByRole('button', { name: '展开筛选' }));
    const group = screen.getByTestId('identification-filter');
    fireEvent.click(Array.from(group.querySelectorAll('button')).find((b) => b.textContent === '待人工')!);
    expect(onAdvancedChange).toHaveBeenCalledWith({ identification: 'needs_human' });
  });

  it('已选的识别状态显示为可清除的条件标签', async () => {
    const onAdvancedChange = renderBar({ ...EMPTY_ADVANCED_FILTERS, identification: 'identified' });
    const chip = await screen.findByText('识别：已识别');
    fireEvent.click(chip.querySelector('button')!);
    expect(onAdvancedChange).toHaveBeenCalledWith({ identification: null });
  });

  it('普通用户看不到识别状态筛选', async () => {
    mocks.isAdmin = false;
    renderBar(EMPTY_ADVANCED_FILTERS);
    fireEvent.click(await screen.findByRole('button', { name: '展开筛选' }));
    expect(screen.queryByTestId('identification-filter')).toBeNull();
  });

  it('URL 的 ident 参数只接受已知的识别状态', () => {
    expect(parseFiltersFromSearch(new URLSearchParams('ident=not_found'))?.advanced.identification).toBe('not_found');
    expect(parseFiltersFromSearch(new URLSearchParams('ident=bogus'))?.advanced.identification).toBeNull();
  });
});
