/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { messages } from '../../i18n/locales/en-US';
import { ExternalLibraryDrawer } from './ExternalLibraryDrawer';
import type { ExternalSession } from './types';

afterEach(cleanup);

function failedSession(failure: ExternalSession['failure']): ExternalSession {
  return {
    session_id: 's1', library_id: 1, external_path: '/mnt/device', ignore_extension: false, status: 'failed', failure,
    scanned_files: 1, matched_books: 0, unmatched_files: 0, total_books: 2, created_at: '', updated_at: '',
  };
}

function renderDrawer(session: ExternalSession) {
  const noop = vi.fn();
  render(<LocaleProvider initialLocale="en-US" initialMessages={messages} fallbackMessages={messages}>
    <ExternalLibraryDrawer
      open onClose={noop} externalPath="/mnt/device" externalIgnoreExtension={false} externalSession={session}
      startingExternalScan={false} externalBrowsing={false} externalBrowseCurrent="" externalBrowseParent=""
      externalBrowseDirs={[]} externalBrowseDrives={[]} recentExternalPaths={[]} externalVisibilitySummary={{ complete: 0, partial: 0, missing: 0 }}
      onChangePath={noop} onToggleIgnoreExtension={noop} onOpenBrowse={noop} onCloseBrowse={noop} onChooseCurrentBrowse={noop}
      onNavigateBrowse={noop} onStartScan={noop} onClearSession={noop}
    />
  </LocaleProvider>);
}

it('says in the interface language why a scan failed', () => {
  renderDrawer(failedSession('canceled'));
  expect(screen.getByText('The scan was stopped before it finished. Scan again to continue.')).toBeTruthy();

  cleanup();
  renderDrawer(failedSession('failed'));
  expect(screen.getByText('The scan could not finish. The server log has the cause.')).toBeTruthy();
});
