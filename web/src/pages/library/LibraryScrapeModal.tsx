import type { ManualSearchDialog } from '../../features/manual-search/useManualSearch';
import type { ScrapeProvider } from '../../hooks/useScrapeProviders';
import { SeriesSearchModal } from '../series-detail/SeriesSearchModal';

import type { useSeriesScraping } from './hooks/useSeriesScraping';

type ScrapingState = ReturnType<typeof useSeriesScraping>;

interface LibraryScrapeModalProps {
  scraping: ScrapingState;
  providers: ScrapeProvider[];
}

export function LibraryScrapeModal({ scraping, providers }: LibraryScrapeModalProps) {
  if (!scraping.scrapingSeries) return null;

  const session: ManualSearchDialog = {
    open: scraping.showScrapeModal,
    source: scraping.scrapeProvider,
    series: scraping.scrapeSubject,
    tags: scraping.scrapeCurrentTags,
    lockedFields: scraping.scrapeLockedFields,
    identification: scraping.scrapeIdentification,
    query: scraping.scrapeModalSearchQuery,
    setQuery: scraping.setScrapeModalSearchQuery,
    results: scraping.scrapeSearchResults,
    selected: scraping.selectedScrapeResult,
    select: scraping.setSelectedScrapeResult,
    offset: scraping.scrapeOffset,
    total: scraping.scrapeTotal,
    nextOffset: scraping.scrapeNextOffset,
    busy: scraping.isScraping,
    search: scraping.reSearch,
    apply: scraping.applyScrape,
    close: scraping.closeScrapeModal,
  };

  return (
    <SeriesSearchModal
      session={session}
      providerLabel={providers.find((p) => p.id === scraping.scrapeProvider)?.name ?? scraping.scrapeProvider}
    />
  );
}
