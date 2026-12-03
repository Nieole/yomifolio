/**
 * @vitest-environment jsdom
 *
 * 守系列页批量选择的规则：全选的范围等于页面此刻渲染的那批书；选中卷等于选中卷里的书且不重复，计数与
 * 「全部选中」都按这批书算；批量操作完退出选择模式、清空选择。卷视图（`?volume=...`）只渲染这一卷，底部选择栏却与整页共用，
 * 全选越出这一卷的话，用户以为只标了这一卷，实际把整个系列都写成已读，页面上还看不出来。
 */

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { bookView, volumeSummary } from '../../../test/fixtures';
import { seriesVolumes } from '../../../features/series-workspace/volumes';
import { useSeriesSelection } from './useSeriesSelection';

// 一个既有卷、又有独立书的系列。
const BOOKS = [
  bookView(101, { volume: '第1卷' }),
  bookView(102, { volume: '第1卷' }),
  bookView(301, { volume: '第3卷' }),
  bookView(302, { volume: '第3卷' }),
  bookView(900),
];
const { volumes: VOLUMES, standaloneBooks: STANDALONE } = seriesVolumes(BOOKS, [
  volumeSummary('第1卷', BOOKS.slice(0, 2)),
  volumeSummary('第3卷', BOOKS.slice(2, 4)),
]);
const VOLUME_3 = VOLUMES[1];

// 卷视图只渲染这一卷的书，不渲染卷；总览渲染全部卷与独立书。
const VOLUME_VIEW = { books: VOLUME_3.books, volumes: [] };
const OVERVIEW = { books: [...VOLUMES.flatMap((v) => v.books), ...STANDALONE], volumes: VOLUMES };

// 批量动作记下它收到的书，供断言本次批量覆盖了哪些书。
function recordingBulk() {
  const calls: number[][] = [];
  return {
    calls,
    action: async (bookIds: number[]) => {
      calls.push(bookIds);
    },
  };
}

afterEach(cleanup);

describe('全选的范围', () => {
  it('在某一卷的视图里全选，批量只覆盖这一卷的书', async () => {
    const { result } = renderHook(() => useSeriesSelection(VOLUME_VIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.selectAllOrNone());
    await act(() => result.current.runBulk(bulk.action));

    expect(bulk.calls).toEqual([[301, 302]]);
  });

  // 可选总数与全选实际选中的那批书必须同源，否则全选后按钮不翻成「取消全选」，用户无从判断选中了什么。
  it('在某一卷的视图里全选后即为全部选中，再点一次取消全选', () => {
    const { result } = renderHook(() => useSeriesSelection(VOLUME_VIEW));

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.selectAllOrNone());
    expect(result.current.allSelected).toBe(true);
    expect(result.current.selectedCount).toBe(2);

    act(() => result.current.selectAllOrNone());
    expect(result.current.allSelected).toBe(false);
    expect(result.current.selectedCount).toBe(0);
  });

  it('系列总览里全选，覆盖整个系列的书并即为全部选中', async () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.selectAllOrNone());
    expect(result.current.allSelected).toBe(true);

    await act(() => result.current.runBulk(bulk.action));
    expect(bulk.calls).toEqual([[101, 102, 301, 302, 900]]);
  });

  it('页面渲染的书换了，全选的范围跟着换', () => {
    const { result, rerender } = renderHook((visible) => useSeriesSelection(visible), { initialProps: OVERVIEW });

    rerender(VOLUME_VIEW);
    act(() => result.current.toggleSelectionMode());
    act(() => result.current.selectAllOrNone());

    expect(result.current.selectedBooks).toEqual([301, 302]);
  });
});

describe('选中卷', () => {
  it('批量时选中的卷展开成卷里的书', async () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleBook(900));
    act(() => result.current.toggleVolume('第3卷'));
    await act(() => result.current.runBulk(bulk.action));

    expect(bulk.calls).toEqual([[900, 301, 302]]);
  });

  // 同一本既被卷选中又被单独选中时只写一次，批量标记已读按书计数才对。
  it('卷里的书又被单独选中时只算一次', async () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleBook(102));
    act(() => result.current.toggleVolume('第1卷'));
    await act(() => result.current.runBulk(bulk.action));

    expect(bulk.calls).toEqual([[102, 101]]);
  });
});

// 选择栏的计数是批量实际会处理的本数：卷按卷里的书计，卷与单选重叠的书只算一次。
describe('选择计数', () => {
  it('选中一卷按卷里的书计，再单选卷里的一本计数不变', () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleVolume('第1卷'));
    expect(result.current.selectedCount).toBe(2);

    act(() => result.current.toggleBook(102));
    expect(result.current.selectedCount).toBe(2);
  });

  it('卷与独立书混选，计数是两者的书数之和', () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleVolume('第3卷'));
    act(() => result.current.toggleBook(900));

    expect(result.current.selectedCount).toBe(3);
  });
});

// 全部选中按书判断：范围里每本书都已选中即是，不论它是单选的还是经卷选中的。
describe('全部选中', () => {
  it('经卷与单选凑齐了范围里的每本书，即为全部选中', () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleVolume('第1卷'));
    act(() => result.current.toggleVolume('第3卷'));
    expect(result.current.allSelected).toBe(false);

    act(() => result.current.toggleBook(900));
    expect(result.current.allSelected).toBe(true);
  });

  // 全部选中时按钮是「取消全选」，按下去就得清空，不论这些书是怎么选上的。
  it('经卷选到全部选中后再点全选按钮，清空选择', () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleVolume('第1卷'));
    act(() => result.current.toggleVolume('第3卷'));
    act(() => result.current.toggleBook(900));
    act(() => result.current.selectAllOrNone());

    expect(result.current.selectedCount).toBe(0);
    expect(result.current.allSelected).toBe(false);
  });

  // 在总览选了书再进某一卷，选择随页面保留；选中本数恰好等于这一卷的书数，并不说明这一卷选全了。
  it('范围外还选着书时，范围里漏选一本即不算全部选中', () => {
    const { result, rerender } = renderHook((visible) => useSeriesSelection(visible), { initialProps: OVERVIEW });

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleBook(900));
    rerender(VOLUME_VIEW);
    act(() => result.current.toggleBook(301));

    expect(result.current.allSelected).toBe(false);

    act(() => result.current.toggleBook(302));
    expect(result.current.allSelected).toBe(true);
  });
});

it('退出选择模式即清空选择', () => {
  const { result } = renderHook(() => useSeriesSelection(OVERVIEW));

  act(() => result.current.toggleSelectionMode());
  act(() => result.current.toggleBook(900));
  act(() => result.current.toggleVolume('第1卷'));
  act(() => result.current.toggleSelectionMode());
  act(() => result.current.toggleSelectionMode());

  expect(result.current.selectedCount).toBe(0);
});

describe('批量之后', () => {
  it('批量动作完成后退出选择模式，选择清空', async () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    act(() => result.current.toggleBook(900));
    act(() => result.current.toggleVolume('第1卷'));
    await act(() => result.current.runBulk(bulk.action));

    expect(result.current.isSelectionMode).toBe(false);
    expect(result.current.selectedBooks).toEqual([]);
    expect(result.current.selectedVolumes).toEqual([]);
    expect(result.current.selectedCount).toBe(0);
  });

  it('什么都没选时不发起批量，选择模式保持', async () => {
    const { result } = renderHook(() => useSeriesSelection(OVERVIEW));
    const bulk = recordingBulk();

    act(() => result.current.toggleSelectionMode());
    await act(() => result.current.runBulk(bulk.action));

    expect(bulk.calls).toEqual([]);
    expect(result.current.isSelectionMode).toBe(true);
  });
});
