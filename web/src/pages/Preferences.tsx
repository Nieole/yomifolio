import { useI18n } from '../i18n/LocaleProvider';
import { useTheme } from '../theme/ThemeProvider';
import { useReaderPreferences } from './book-reader/useReaderPreferences';
import { useLibraryViewMode } from './library/hooks/useLibraryViewMode';

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm text-white">
      {label}
      <select className="min-h-11 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 sm:w-60"
        value={value} onChange={event => onChange(event.target.value as T)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

export default function Preferences() {
  const { t, locales, locale, setLocale } = useI18n();
  const { themeId, availableThemes, setTheme } = useTheme();
  const [view, setView] = useLibraryViewMode();
  const { readMode, setReadMode, readDirection, setReadDirection, eyeProtection, setEyeProtection } = useReaderPreferences();

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:p-8">
      <header>
        <h1 className="text-2xl font-semibold text-white">{t('preferences.title')}</h1>
        <p className="mt-2 text-sm text-gray-400">{t('preferences.scope')}</p>
      </header>
      <div className="divide-y divide-gray-800 rounded-2xl border border-gray-800 bg-komgaSurface px-5">
        <Choice label={t('settings.appearance.languageTitle')} value={locale} onChange={setLocale}
          options={locales.map(id => [id, t(`common.locale.${id}`)] as const)} />
        <Choice label={t('preferences.theme')} value={themeId} onChange={setTheme}
          options={availableThemes.map(theme => [theme.id, t(theme.nameKey)] as const)} />
        <Choice label={t('preferences.view')} value={view} onChange={setView}
          options={[['grid', t('library.view.grid')], ['compact', t('library.view.compact')], ['list', t('library.view.list')]]} />
      </div>
      <div className="divide-y divide-gray-800 rounded-2xl border border-gray-800 bg-komgaSurface px-5">
        <Choice label={t('preferences.mode')} value={readMode} onChange={setReadMode}
          options={[['webtoon', t('reader.modeWebtoon')], ['paged', t('reader.modePaged')]]} />
        {readMode === 'paged' && <Choice label={t('reader.readDirection')} value={readDirection} onChange={setReadDirection}
          options={[['ltr', t('reader.ltr')], ['rtl', t('reader.rtl')]]} />}
        <label className="flex min-h-16 items-center justify-between gap-3 text-sm text-white">
          {t('reader.eyeProtection')}
          <input className="size-5 accent-komgaPrimary" type="checkbox" checked={eyeProtection} onChange={event => setEyeProtection(event.target.checked)} />
        </label>
      </div>
    </div>
  );
}
