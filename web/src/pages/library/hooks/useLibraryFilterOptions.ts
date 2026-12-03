import { useCallback, useEffect, useState } from 'react';
import { localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../../api/http';
import type { AuthorView, TagView } from '../../../api/generated';
import { useLatestRequest } from '../../../hooks/useLatestRequest';

import type { NamedOption } from '../types';

// searchOptions 取标签或作者的候选。
async function searchOptions(kind: 'tags' | 'authors', limit: number, q?: string, signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)): Promise<NamedOption[]> {
  const res = await fetch(`/api/${kind}/search${query({ limit, q })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as TagView[] | AuthorView[];
}

function includeActiveOption(options: NamedOption[], value: string | null) {
  if (!value || options.some((item) => item.name === value)) return options;
  return [{ name: value }, ...options];
}

interface UseLibraryFilterOptionsParams {
  activeTag: string | null;
  activeAuthor: string | null;
}

export function useLibraryFilterOptions({ activeTag, activeAuthor }: UseLibraryFilterOptionsParams) {
  const [allTags, setAllTags] = useState<NamedOption[]>([]);
  const [allAuthors, setAllAuthors] = useState<NamedOption[]>([]);
  const [filterOptionsLoaded, setFilterOptionsLoaded] = useState(false);
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(false);
  // 标签与作者的联想各自只认最新一次：只有 250 毫秒防抖挡不住在途请求，慢网下先发的响应后到，
  // 下拉里列的就是上一次输入的候选。两条链路互不作废。
  const tagRequest = useLatestRequest();
  const authorRequest = useLatestRequest();
  const optionsRequest = useLatestRequest();

  const loadFilterOptions = useCallback(() => {
    if (filterOptionsLoaded || filterOptionsLoading) return;
    setFilterOptionsLoading(true);
    void optionsRequest.run((signal) => Promise.all([
      searchOptions('tags', 30, undefined, signal).catch(() => [] as NamedOption[]),
      searchOptions('authors', 30, undefined, signal).catch(() => [] as NamedOption[]),
    ]), {
      onSuccess: ([tNames, aList]) => {
        const map = new Map<string, NamedOption>();
        aList.forEach((a) => map.set(a.name, a));
        setAllTags(includeActiveOption(tNames, activeTag));
        setAllAuthors(includeActiveOption(Array.from(map.values()), activeAuthor));
        setFilterOptionsLoaded(true);
      },
      onSettled: () => setFilterOptionsLoading(false),
    });
  }, [filterOptionsLoaded, filterOptionsLoading, activeTag, activeAuthor, optionsRequest]);

  useEffect(() => {
     
    if (activeTag || activeAuthor) loadFilterOptions();
  }, [activeTag, activeAuthor, loadFilterOptions]);

  const searchTagOptions = useCallback(
    (input: string) => {
      void tagRequest.run(
        (signal) => searchOptions('tags', input ? 50 : 30, input || undefined, signal),
        {
          onSuccess: (items) => {
            setAllTags(includeActiveOption(items, activeTag));
          },
          onError: (err) => console.error('Failed to search tags', err),
        },
      );
    },
    [activeTag, tagRequest],
  );

  const searchAuthorOptions = useCallback(
    (input: string) => {
      void authorRequest.run(
        (signal) => searchOptions('authors', input ? 50 : 30, input || undefined, signal),
        {
          onSuccess: (items) => {
            setAllAuthors(includeActiveOption(items, activeAuthor));
          },
          onError: (err) => console.error('Failed to search authors', err),
        },
      );
    },
    [activeAuthor, authorRequest],
  );

  return {
    allTags,
    allAuthors,
    filterOptionsLoading,
    loadFilterOptions,
    searchTagOptions,
    searchAuthorOptions,
  };
}
