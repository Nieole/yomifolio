import { useState } from 'react';
import { localeHeaders, query, REQUEST_TIMEOUT_MS, throwIfNotOk } from '../../api/http';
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
 */
export async function listDirectory(path?: string): Promise<BrowseResponse> {
  const res = await fetch(`/api/browse-dirs${query({ path })}`, {
    headers: localeHeaders(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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

  const openDirectoryBrowser = () => {
    setBrowsing(true);
    listDirectory()
      .then(applyBrowseResponse)
      .catch(() => { });
  };

  const navigateDirectoryBrowser = (path: string) => {
    listDirectory(path)
      .then(applyBrowseResponse);
  };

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
