import { useEffect, type ReactNode } from 'react';
import { Outlet, useBlocker, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, FolderOpen, HardDrive, LayoutDashboard, Link2, Palette, Settings as SettingsIcon, Sparkles, TabletSmartphone, Tags, Users, Wrench } from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useI18n } from '../i18n/LocaleProvider';
import { DRAFT_SECTIONS, isDraftSection, SettingsProvider, useSettings, type SettingsSectionKey } from '../features/settings-editor';
import { SettingsPublicationNotice } from './settings/SettingsPublicationNotice';

function SettingsLayoutInner() {
  const { t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, config, validation, hasSectionChanges, hasSectionConflict, discardSection } = useSettings();

  const groups: Array<{ title: string; items: Array<{ key: SettingsSectionKey; label: string; path: string; icon: ReactNode }> }> = [
    { title: t('settings.groups.general'), items: [
      { key: 'overview', label: t('settings.nav.overview'), path: '/settings', icon: <LayoutDashboard className="h-4 w-4" /> },
      { key: 'appearance', label: t('settings.nav.appearance'), path: '/settings/appearance', icon: <Palette className="h-4 w-4" /> },
      { key: 'users', label: t('settings.nav.users'), path: '/settings/users', icon: <Users className="h-4 w-4" /> },
    ] },
    { title: t('settings.groups.reading'), items: [
      { key: 'library', label: t('settings.nav.library'), path: '/settings/library', icon: <FolderOpen className="h-4 w-4" /> },
      { key: 'media', label: t('settings.nav.media'), path: '/settings/media', icon: <HardDrive className="h-4 w-4" /> },
    ] },
    { title: t('settings.groups.metadata'), items: [
      { key: 'ai', label: t('settings.nav.ai'), path: '/settings/ai', icon: <Sparkles className="h-4 w-4" /> },
      { key: 'tags', label: t('settings.nav.tags'), path: '/settings/tags', icon: <Tags className="h-4 w-4" /> },
      { key: 'metadata-operations', label: t('audit.title'), path: '/settings/metadata-operations', icon: <Link2 className="h-4 w-4" /> },
    ] },
    { title: t('settings.groups.integration'), items: [
      { key: 'connections', label: t('settings.nav.connections'), path: '/settings/connections', icon: <Link2 className="h-4 w-4" /> },
      { key: 'koreader', label: 'KOReader', path: '/settings/koreader', icon: <TabletSmartphone className="h-4 w-4" /> },
      { key: 'mcp', label: t('mcp.title'), path: '/settings/mcp', icon: <Link2 className="h-4 w-4" /> },
    ] },
  ];

  const sections = groups.flatMap(group => group.items);
  const sectionAt = (path: string) => sections.find(item => item.path === path.toLowerCase().replace(/\/+$/, ''));
  const currentSection = sectionAt(location.pathname)?.key ?? 'overview';
  const draftSection = isDraftSection(currentSection) ? currentSection : null;
  // 草稿属于整个设置页的编辑会话，切换分区时留着，离开设置页才随会话丢弃：任一分区有草稿，站内导航、
  // 浏览器后退与关闭或刷新标签页都先确认；分区之间切换不拦。
  const hasUnsavedDrafts = DRAFT_SECTIONS.some((section) => hasSectionChanges(section));
  const blocker = useBlocker(({ nextLocation }) => hasUnsavedDrafts && !sectionAt(nextLocation.pathname));

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedDrafts) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedDrafts]);

  const navigateSettingsSection = (path: string) => {
    if (path === location.pathname) return;
    navigate(path);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-komgaPrimary" />
      </div>
    );
  }

  if (!config) {
    return <div className="p-8 text-center text-gray-500">{t('settings.loadFailed')}</div>;
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row p-4 sm:p-8">
      <aside className="shrink-0 lg:w-72">
        <div className="space-y-4">
          <div className="hidden rounded-2xl border border-gray-800 bg-komgaSurface p-5 lg:block">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/3">
                <SettingsIcon className="h-5 w-5 text-komgaPrimary" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-white">{t('settings.title')}</h1>
                <p className="mt-1 text-sm text-gray-400">{t('settings.subtitle')}</p>
              </div>
            </div>
            <div className={`mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${validation.valid ? 'border border-emerald-500/20 bg-emerald-500/10 text-emerald-300' : 'border border-amber-500/20 bg-amber-500/10 text-amber-300'}`}>
              {validation.valid ? t('settings.validationOk') : t('settings.validationIssues', { count: validation.issues.length })}
            </div>
          </div>

          <nav aria-label={t('settings.nav.title')} className="rounded-2xl border border-gray-800 bg-komgaSurface p-3">
            {groups.map(({ title, items }) => (
              <div key={title} className="mb-3">
                <h2 className="mb-1 px-2 text-xs font-semibold text-gray-400">{title}</h2>
                <div className="flex flex-wrap gap-1 lg:flex-col">
                  {items.map(({ key, path, label, icon }) => (
                    <button
                      key={key}
                      type="button"
                      aria-current={key === currentSection ? 'page' : undefined}
                      onClick={() => navigateSettingsSection(path)}
                      className="flex items-center gap-2 rounded-xl px-2 py-2 text-left text-sm text-gray-300 hover:bg-gray-800 aria-[current=page]:bg-komgaPrimary/10 aria-[current=page]:text-komgaPrimary"
                    >
                      {icon}
                      {label}
                      {hasSectionChanges(key) && <span role="img" aria-label={t('settings.nav.unsaved')} className="h-2.5 w-2.5 rounded-full bg-amber-400" />}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <button type="button" onClick={() => navigate('/maintenance')} className="flex w-full items-center gap-2 border-t border-gray-800 px-2 pt-3 text-sm text-komgaPrimary">
              <Wrench className="size-4" />{t('settings.maintenance.title')}
            </button>
          </nav>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <SettingsPublicationNotice />
        {draftSection && hasSectionConflict(draftSection) ? (
          <div role="alert" className="mb-4 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
            <p>{t('settings.editor.conflict')}</p>
            <button type="button" onClick={() => void discardSection(draftSection)} className="rounded-lg border border-amber-400/40 px-3 py-2 hover:bg-amber-500/10">
              {t('settings.editor.reloadSection')}
            </button>
          </div>
        ) : null}
        <Outlet context={{ navigateSettingsSection }} />
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
        title={t('settings.leaveTitle')}
        description={t('settings.leaveDescription')}
        confirmLabel={t('settings.leaveConfirm')}
        tone="warning"
      >
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{t('settings.leaveHint')}</p>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}

export default function Settings() {
  return (
    <SettingsProvider>
      <SettingsLayoutInner />
    </SettingsProvider>
  );
}
