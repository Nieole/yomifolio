import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { BookView } from '../../../api/generated';
import type { SeriesVolume } from '../../../features/series-workspace/volumes';
import { useBrowseEntry } from '../../../session/BrowseHistoryProvider';

const size = 50;

export function useSeriesDirectory(volumes: SeriesVolume[], standalone: BookView[]) {
  const entry = useBrowseEntry();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState(entry?.directory ?? { query: '', segment: 0 });
  const pending = useRef<{ id: number; volume: string | null } | null>(null);
  const [notice, setNotice] = useState('');

  function update(query: string, segment = 0) {
    setNotice('');
    const next = { query, segment };
    if (entry) entry.directory = next;
    setState(next);
  }

  const term = state.query.trim().toLocaleLowerCase();
  const activeVolumeName = term ? null : params.get('volume');
  const list = useMemo(() => {
    if (activeVolumeName) return volumes.find(v => v.name === activeVolumeName)?.books ?? [];
    if (!term) return standalone;
    return [...volumes.flatMap(v => v.books), ...standalone].filter(book =>
      [book.title, book.name, book.volume].some(label => label?.toLocaleLowerCase().includes(term)),
    );
  }, [activeVolumeName, term, volumes, standalone]);
  const count = Math.ceil(list.length / size);
  const segment = Math.max(0, Math.min(count - 1, state.segment));
  const books = useMemo(() => list.slice(segment * size, (segment + 1) * size), [list, segment]);

  function openVolume(name: string | null, segment = 0) {
    update('', segment);
    const next = new URLSearchParams(params);
    if (name) next.set('volume', name);
    else next.delete('volume');
    setParams(next, { replace: true });
  }

  function locate(id: number | null | undefined, unavailable: string, missing: string) {
    if (!id) return setNotice(unavailable);
    const volume = volumes.find(v => v.book_ids.includes(id));
    const index = (volume?.books ?? standalone).findIndex(book => book.id === id);
    if (index < 0) return setNotice(missing);
    pending.current = { id, volume: volume?.name ?? null };
    openVolume(volume?.name ?? null, Math.floor(index / size));
  }

  useLayoutEffect(() => {
    if (!pending.current || pending.current.volume !== activeVolumeName) return;
    const card = document.getElementById(`series-book-${pending.current.id}`);
    pending.current = null;
    card?.focus({ preventScroll: true });
    card?.scrollIntoView?.({ block: 'center' });
  }, [state, activeVolumeName]);

  return {
    notice, query: state.query, update, term, activeVolumeName, openVolume, locate, books, segment,
    ranges: Array.from({ length: count }, (_, i) => `${i * size + 1}–${Math.min(list.length, (i + 1) * size)}`),
  };
}
