/**
 * 系列详情页顶部的快捷动作条。除导出 ComicInfo 外每一项后端都要管理员，故只对管理员渲染。
 */

import { Download, Edit, FileDown, FolderHeart, FolderOpen, RefreshCw, Save } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { useI18n } from '../../i18n/LocaleProvider';
import type { ScrapeProvider } from '../../hooks/useScrapeProviders';

interface SeriesQuickActionsProps {
  onEdit: () => void;
  onAddToCollection: () => void;
  onExportComicInfo: () => void;
  onWriteComicInfo: () => void;
  onOpenDirectory: () => void;
  onRescan: () => void;
  onScrape: (provider: string) => void;
  providers: ScrapeProvider[];
  scrapeMenuOpen: boolean;
  onToggleScrapeMenu: () => void;
  onCloseScrapeMenu: () => void;
  isOpeningDirectory: boolean;
  isRescanning: boolean;
  isScraping: boolean;
}

export function SeriesQuickActions({
  onEdit,
  onAddToCollection,
  onExportComicInfo,
  onWriteComicInfo,
  onOpenDirectory,
  onRescan,
  onScrape,
  providers,
  scrapeMenuOpen,
  onToggleScrapeMenu,
  onCloseScrapeMenu,
  isOpeningDirectory,
  isRescanning,
  isScraping,
}: SeriesQuickActionsProps) {
  const { t } = useI18n();
  const { isAdmin } = useAuth();

  const [open, setOpen] = useState(false);
  const btn = 'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-200 hover:bg-white/10 disabled:opacity-50';
  return (
    <>
      <button onClick={onExportComicInfo} className={btn} title={t('series.header.exportComicInfo')}>
        <FileDown className="size-5" />
      </button>
      {isAdmin && (
        <>
          <button onClick={onEdit} className={btn}>
            <Edit className="size-4" />{t('series.header.editMetadata')}
          </button>
          <button aria-expanded={open} className={btn} onClick={() => {
            onCloseScrapeMenu();
            setOpen(!open);
          }}>
            {t('series.header.manage')} <span aria-hidden>{open ? '−' : '+'}</span>
          </button>
          {open && (
            <div className="flex basis-full flex-wrap gap-1 rounded-xl border border-white/10 bg-gray-950/60 p-2">
              <button onClick={onAddToCollection} className={btn}>
                <FolderHeart className="size-4" />{t('series.header.addToCollection')}
              </button>
              <button onClick={onWriteComicInfo} className={btn}>
                <Save className="size-4" />{t('series.header.writeComicInfo')}
              </button>
              <button onClick={onOpenDirectory} disabled={isOpeningDirectory} className={btn}>
                <FolderOpen className="size-4" />{t('series.header.openDirectory')}
              </button>
              <button onClick={onRescan} disabled={isRescanning} className={btn}>
                <RefreshCw className="size-4" />{t('series.header.rescan')}
              </button>
              <button onClick={onToggleScrapeMenu} disabled={isScraping} aria-expanded={scrapeMenuOpen} className={btn}>
                <Download className="size-4" />{t('series.header.scrape')}
              </button>
              {scrapeMenuOpen && !isScraping && (
                <div className="flex basis-full flex-wrap items-center border-t border-white/10 p-2 text-sm text-gray-400">
                  <p className="mb-2 basis-full leading-relaxed">{t('series.searchModal.sourceHint')}</p>
                  {t('series.header.pickSource')}
                  {(providers.length ? providers : [
                    { id: 'bangumi', name: 'Bangumi', description: '' },
                    { id: 'llm', name: t('series.header.ollama'), description: '' },
                  ]).map(p => (
                    <button key={p.id} onClick={() => onScrape(p.id)} title={p.id === 'llm' ? undefined : p.description} className={btn}>
                      {p.id === 'llm' ? t('series.header.ollama') : p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}
