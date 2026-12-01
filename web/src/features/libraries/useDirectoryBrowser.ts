import { useState } from 'react';
import { localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
import { useLatestRequest } from '../../hooks/useLatestRequest';
import type { BrowseDirEntry, BrowseDrive } from './types';

interface BrowseResponse {
  dirs?: BrowseDirEntry[];
  current: string;
  parent: string;
  drives?: BrowseDrive[];
}

/**
 * listDirectory 列出服务端设备上 path 下的子目录，资料库与外部库的目录选择器共用。
 * 不给 path 时不带这个参数，由服务端从默认位置列起；空串照常写成 `path=`。
 * 经取数原语调用时传入它给的 signal，否则按 REQUEST_TIMEOUT_MS 超时。
 */
export async function listDirectory(path?: string, signal: AbortSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS)): Promise<BrowseResponse> {
  const res = await fetch(`/api/browse-dirs${query({ path })}`, {
    headers: localeHeaders(),
    signal,
  });
  await throwIfNotOk(res);
  return (await res.json()) as BrowseResponse;
}

export function useDirectoryBrowser() {
  const [browsing, setBrowsing] = useState(false);
  const [browseDirs, setBrowseDirs] = useState<BrowseDirEntry[]>([]);
  const [browseCurrent, setBrowseCurrent] = useState('');
  const [browseParent, setBrowseParent] = useState('');
  const [browseDrives, setBrowseDrives] = useState<BrowseDrive[]>([]);

  const applyBrowseResponse = (data: BrowseResponse) => {
    setBrowseDirs(data.dirs || []);
    setBrowseCurrent(data.current);
    setBrowseParent(data.parent);
    setBrowseDrives(data.drives || []);
  };

  // 连点几层目录时只认最后一次；列不出来就停在原处。
  const listing = useLatestRequest();
  const browse = (path?: string) => {
    void listing.run((signal) => listDirectory(path, signal), {
      onSuccess: applyBrowseResponse,
      onError: (err) => console.error('Failed to browse directory', err),
    });
  };

  const openDirectoryBrowser = () => {
    setBrowsing(true);
    browse();
  };

  const navigateDirectoryBrowser = (path: string) => browse(path);

  return {
    browsing,
    setBrowsing,
    browseDirs,
    browseCurrent,
    browseParent,
    browseDrives,
    openDirectoryBrowser,
    navigateDirectoryBrowser,
  };
}
