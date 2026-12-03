/**
 * @vitest-environment jsdom
 *
 * 守合集页「编辑智能书架」的往返：读入书架的条件、在表单里改、提交出去的请求体，与资料库保存同样条件的视图时
 * 发出的请求体逐列一致。空值与数字只在表单边缘转换：清空的输入发成 null，键入的数字发成数字，0 不丢。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import type { SmartFilter } from '../../api/generated';
import { AuthProvider } from '../../auth/AuthProvider';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { ToastProvider } from '../../components/ToastProvider';
import { messages as zhCN } from '../../i18n/locales/zh-CN';
import { fetchStub, type FetchStub } from '../../test/fetchStub';
import { franchiseState, smartCollectionPage, smartCollectionView, smartFilter } from '../../test/fixtures';
import { DEFAULT_VIEW, EMPTY_ADVANCED_FILTERS } from '../library/hooks/libraryQuery';
import { useSmartFilters } from '../library/hooks/useSmartFilters';
import Collections from './index';

const ADMIN_STATUS = {
  setup_required: false,
  authenticated: true,
  csrf_token: 'csrf',
  user: { id: 1, username: 'admin', role: 'admin', display_name: 'admin', must_change_password: false },
};

// 一个十三列条件都设了的书架：最低进度 0 是合法下界，往返里不能变成「不筛选」。
const FULL_SHELF = smartFilter(7, {
  name: '高分未读',
  activeTag: 'SF',
  activeAuthor: '伊藤',
  activeStatus: 'ongoing',
  activeLetter: 'B',
  readState: 'unread',
  minRating: 7.5,
  maxRating: 10,
  minProgress: 0,
  maxProgress: 80,
  addedWithinDays: 90,
  sortByField: 'updated',
  sortDir: 'desc',
  pageSize: 50,
});

// 服务端照请求体改写书架再回显，与 updateSmartFilter 一致。
function stubPage(shelf: SmartFilter): FetchStub {
  return fetchStub()
    .on('GET', '/api/auth/status', ADMIN_STATUS)
    .on('GET', '/api/collection-views', [smartCollectionView(shelf)])
    .on('GET', '/api/franchise-state', franchiseState())
    .on('GET', `/api/collection-views/smart/${shelf.id}/series`, smartCollectionPage(shelf, []))
    .on('PUT', `/api/smart-filters/${shelf.id}`, (req) => ({ ...shelf, ...(req.body as Partial<SmartFilter>) }));
}

async function openSmartEdit(shelf: SmartFilter) {
  render(
    <BrowserRouter>
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhCN} fallbackMessages={zhCN}>
        <ToastProvider>
          <AuthProvider>
            <Collections />
          </AuthProvider>
        </ToastProvider>
      </LocaleProvider>
    </BrowserRouter>,
  );
  const row = (await screen.findByText(shelf.name)).closest('div.group');
  if (!(row instanceof HTMLElement)) throw new Error(`左栏找不到 ${shelf.name}`);
  fireEvent.click(within(row).getByText(shelf.name));
  fireEvent.click(await screen.findByTitle(zhCN['common.edit']));
  await screen.findByText(zhCN['collections.editSmartTitle']);
}

function field(placeholderKey: string): HTMLInputElement {
  return screen.getByPlaceholderText(zhCN[placeholderKey]) as HTMLInputElement;
}

function edit(placeholderKey: string, value: string) {
  fireEvent.change(field(placeholderKey), { target: { value } });
}

// 下拉没有占位文字，按它当前选中项的文字找。
function choose(shownText: string, value: string) {
  fireEvent.change(screen.getByDisplayValue(shownText), { target: { value } });
}

async function submit(stub: FetchStub, shelfID: number) {
  fireEvent.click(screen.getByText(zhCN['collections.editSubmit']));
  await act(async () => {
    await Promise.all(stub.requests('PUT', `/api/smart-filters/${shelfID}`).map((req) => req.responseRead));
  });
  return stub.requests('PUT', `/api/smart-filters/${shelfID}`).map((req) => req.body);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('编辑智能书架的往返', () => {
  it('读入后不改就提交，请求体逐列就是读入的条件，0 不丢', async () => {
    const stub = stubPage(FULL_SHELF);
    await openSmartEdit(FULL_SHELF);

    expect(field('collections.minProgressPlaceholder').value).toBe('0');
    expect(field('collections.minRatingPlaceholder').value).toBe('7.5');

    expect(await submit(stub, 7)).toEqual([
      {
        name: '高分未读',
        activeTag: 'SF',
        activeAuthor: '伊藤',
        activeStatus: 'ongoing',
        activeLetter: 'B',
        readState: 'unread',
        minRating: 7.5,
        maxRating: 10,
        minProgress: 0,
        maxProgress: 80,
        addedWithinDays: 90,
        sortByField: 'updated',
        sortDir: 'desc',
        pageSize: 50,
      },
    ]);
  });

  it('清空的文本与数字发成 null，键入的数字发成数字，首字母转成大写', async () => {
    const stub = stubPage(FULL_SHELF);
    await openSmartEdit(FULL_SHELF);

    edit('collections.namePlaceholder', '近期高分');
    edit('collections.smartTagPlaceholder', '');
    edit('collections.smartLetterPlaceholder', 'k');
    choose(zhCN['collections.readState.unread'], '');
    edit('collections.minRatingPlaceholder', '8.5');
    edit('collections.maxProgressPlaceholder', '');
    edit('collections.addedWithinDaysPlaceholder', '30');
    choose(zhCN['home.toolbar.sort.updated'], 'rating');
    choose(zhCN['home.smartFilters.dir.desc'], 'asc');
    choose('50', '100');

    expect(await submit(stub, 7)).toEqual([
      {
        name: '近期高分',
        activeTag: null,
        activeAuthor: '伊藤',
        activeStatus: 'ongoing',
        activeLetter: 'K',
        readState: null,
        minRating: 8.5,
        maxRating: 10,
        minProgress: 0,
        maxProgress: null,
        addedWithinDays: 30,
        sortByField: 'rating',
        sortDir: 'asc',
        pageSize: 100,
      },
    ]);
  });

  it('在表单里填出的条件，与资料库把同样条件存成视图时发出的请求体一致', async () => {
    const stub = stubPage(smartFilter(7, { name: '高分未读' })).on('POST', '/api/libraries/1/smart-filters/', (req) => ({
      ...smartFilter(8),
      ...(req.body as Partial<SmartFilter>),
    }));
    const library = renderHook(() => useSmartFilters({ libId: '1', onError: () => {}, onSaved: () => {}, onApplied: () => {} }));
    await act(async () => {
      await library.result.current.saveSmartFilter('高分未读', {
        ...DEFAULT_VIEW,
        activeTag: 'SF',
        activeLetter: 'K',
        sortDir: 'desc',
        advanced: { ...EMPTY_ADVANCED_FILTERS, readState: 'unread', minRating: 8, minProgress: 0, addedWithinDays: 30 },
      });
    });
    library.unmount();

    await openSmartEdit(smartFilter(7, { name: '高分未读' }));
    edit('collections.smartTagPlaceholder', 'SF');
    edit('collections.smartLetterPlaceholder', 'k');
    choose(zhCN['collections.readState.any'], 'unread');
    edit('collections.minRatingPlaceholder', '8');
    edit('collections.minProgressPlaceholder', '0');
    edit('collections.addedWithinDaysPlaceholder', '30');
    choose(zhCN['home.smartFilters.dir.asc'], 'desc');

    const librarySaved = stub.requests('POST', '/api/libraries/1/smart-filters/').map((req) => req.body);
    expect(librarySaved).toHaveLength(1);
    expect(await submit(stub, 7)).toEqual(librarySaved);
  });
});
