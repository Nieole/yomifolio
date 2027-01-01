import { Link, useSearchParams } from 'react-router-dom';
import { useBrowseEntry } from '../session/BrowseHistoryProvider';
import { useMemo, useState } from 'react';
import { Flame, Clock, CalendarRange, BookCheck, Trophy, BarChart3 } from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { useInsightPanel } from './insights/useInsightPanel';
import { InsightNotice } from './insights/InsightNotice';
import { useI18n } from '../i18n/LocaleProvider';
import { STATS_REFRESH } from '../session/refreshScopes';
import type { PeriodStats, ReadingStreak, ReadingTimeStats } from '../api/generated';


const linkClass = 'inline-flex min-h-11 items-center text-sky-300 underline underline-offset-4 hover:text-white wrap-anywhere';
const cardClass = 'bg-komgaSurface border border-gray-800 rounded-2xl p-5';

export default function Stats() {
  const { user } = useAuth();
  return <StatsContent key={user?.id ?? 'anonymous'} />;
}

function StatsContent() {
  const { t, formatNumber } = useI18n();
  const currentYear = new Date().getFullYear();
  const entry = useBrowseEntry();
  const [params] = useSearchParams();
  const [{ year, month }, setPeriod] = useState(() => {
    const year = Number(params.get('year'));
    const month = Number(params.get('month'));
    if (entry?.review) return entry.review;
    return Number.isInteger(year) && year > 0 && year <= 9999 && Number.isInteger(month) && month >= 0 && month <= 12
      ? { year, month } : { year: currentYear, month: 0 };
  });
  function selectPeriod(period: { year: number; month: number }) {
    if (entry) entry.review = period;
    setPeriod(period);
  }
  const streakPanel = useInsightPanel<ReadingStreak>('/api/stats/streak', { refresh: STATS_REFRESH });
  const timePanel = useInsightPanel<ReadingTimeStats>('/api/stats/reading-time?limit=10', { refresh: STATS_REFRESH });
  const q = month > 0 ? `year=${year}&month=${month}` : `year=${year}`;
  const periodName = t('stats.review.year', { year }) + (month ? ' · ' + t('stats.review.month', { month }) : '');
  const periodPanel = useInsightPanel<PeriodStats>(`/api/stats/period?${q}`, { refresh: STATS_REFRESH });
  const streak = streakPanel.data;
  const readingTime = timePanel.data;
  const period = periodPanel.data;

  const formatDuration = (seconds: number): string => {
    // 先算总分钟再拆时/分，避免分钟分量四舍五入到 60（否则会显示 "1h 60m"）。
    const totalMinutes = Math.max(0, Math.round((seconds || 0) / 60));
    if (totalMinutes < 60) return t('stats.duration.minutes', { value: totalMinutes });
    return t('stats.duration.hoursMinutes', { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 });
  };

  const years = useMemo(() => {
    const recent = Array.from({ length: 6 }, (_, i) => currentYear - i);
    return recent.includes(year) ? recent : [...recent, year];
  }, [currentYear, year]);
  const maxTop = Math.max(1, ...(readingTime?.top ?? []).map((book) => book.total_seconds));

  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto space-y-8">
      <div className="flex items-center gap-2">
        <BarChart3 className="h-6 w-6 text-komgaPrimary" />
        <h1 className="text-2xl font-bold text-white">{t('stats.title')}</h1>
      </div>

      <InsightNotice panel={streakPanel} label={t('insights.streak')} />
      <InsightNotice panel={timePanel} label={t('insights.time')} />
      {/* 概览卡：连续天数 + 累计时长 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={cardClass}>
          <div className="flex items-center gap-2 text-orange-400"><Flame className="h-4 w-4" /><span className="text-sm text-gray-400">{t('stats.streak.current')}</span></div>
          <div className="mt-2 text-3xl font-bold text-white">{streak ? t('stats.streak.days', { count: streak.current }) : '—'}</div>
          <div className="mt-1 text-xs text-gray-500">{streak && t('stats.streak.longest', { count: streak.longest })}</div>
        </div>
        <div className={cardClass}>
          <div className="flex items-center gap-2 text-sky-400"><Clock className="h-4 w-4" /><span className="text-sm text-gray-400">{t('stats.readingTime.total')}</span></div>
          <div className="mt-2 text-3xl font-bold text-white">{readingTime ? formatDuration(readingTime.total_seconds) : '—'}</div>
          <div className="mt-1 text-xs text-gray-500">{t('stats.readingTime.hint')}</div>
        </div>
        {period ? (
          <Link to={`/manga?view=books&metric=completed&${q}`} className={cardClass + ' hover:border-sky-400'}>
            <div className="flex items-center gap-2 text-sky-300 underline underline-offset-4"><BookCheck className="h-4 w-4" />{t('stats.period.booksCompleted')}</div>
            <div className="mt-2 text-3xl font-bold text-white">{formatNumber(period.books_completed)}</div>
            <div className="mt-1 text-xs text-gray-400">{periodName} · {t('stats.period.completedHint')}</div>
          </Link>
        ) : <div className={cardClass}>{t('stats.period.booksCompleted')} —</div>}
      </div>

      {/* 年度/月度回顾 */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-5 w-5 text-komgaPrimary" />
            <h2 className="text-lg font-semibold text-white">{t('stats.review.title')}</h2>
          </div>
          <div className="flex items-center gap-2">
            <select value={year} onChange={(e) => selectPeriod({ year: Number(e.target.value), month })} className="rounded-lg border border-gray-800 bg-gray-900 px-3 py-1.5 text-sm text-white">
              {years.map((y) => <option key={y} value={y}>{t('stats.review.year', { year: y })}</option>)}
            </select>
            <select value={month} onChange={(e) => selectPeriod({ year, month: Number(e.target.value) })} className="rounded-lg border border-gray-800 bg-gray-900 px-3 py-1.5 text-sm text-white">
              <option value={0}>{t('stats.review.wholeYear')}</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <option key={m} value={m}>{t('stats.review.month', { month: m })}</option>)}
            </select>
          </div>
        </div>

        <InsightNotice panel={periodPanel} label={t('insights.period')} />
        {period && (
          <>
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <ReviewStat label={t('stats.review.pages')} value={formatNumber(period.pages)} />
              <ReviewStat label={t('stats.review.readingTime')} value={formatDuration(period.read_seconds)} />
              <ReviewStat label={t('stats.review.activeDays')} value={formatNumber(period.active_days)} />
              <Link to={`/manga?view=books&metric=touched&${q}`} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3 hover:border-sky-400">
                <div className="text-xs text-sky-300 underline underline-offset-4">{t('stats.review.booksTouched')}</div>
                <div className="mt-1 text-xl font-semibold text-white">{formatNumber(period.books_touched)}</div>
              </Link>
            </div>
            {period.top_series.length > 0 && (
              <div className="mt-5">
                <div className="text-sm font-medium text-gray-300 mb-2">{t('stats.review.topSeries')}</div>
                <ol className="space-y-1.5">
                  {period.top_series.map((s, i) => (
                    <li key={s.series_id} className="flex items-center gap-2 text-sm">
                      <span className="w-5 shrink-0 text-gray-500">{i + 1}.</span>
                      <Link to={`/series/${s.series_id}`} className={`flex-1 ${linkClass}`}>{s.series_name}</Link>
                      <span className="shrink-0 text-gray-400">{t('stats.review.pagesCount', { count: s.pages })}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {period.books_touched === 0 && period.books_completed === 0 && period.read_seconds === 0 && (
              <div className="mt-4 text-center text-sm text-gray-400">
                <p>{t('stats.review.empty')}</p>
                <Link className={linkClass} to="/libraries">{t('navigation.browse')}</Link>
              </div>
            )}
          </>
        )}
      </div>

      {/* 每本阅读时长排行 */}
      <div className={cardClass}>
        <div className="flex items-center gap-2 mb-3">
          <Trophy className="h-5 w-5 text-amber-400" />
          <h2 className="text-lg font-semibold text-white">{t('stats.readingTime.topTitle')}</h2>
        </div>
        {readingTime && (readingTime.top.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">{t('stats.readingTime.empty')}</p>
        ) : (
          <ul className="space-y-2.5">
            {readingTime.top.map((b) => (
              <li key={b.book_id}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-4">
                    <Link to={`/series/${b.series_id}`} className={linkClass}>{b.series_name}</Link>
                    <Link to={`/reader/${b.book_id}`} className="inline-flex min-h-11 items-center rounded-lg bg-komgaPrimary/15 px-3 font-medium text-komgaPrimary hover:bg-komgaPrimary/25 wrap-anywhere">
                      {t('stats.readingTime.read', { book: b.book_title || b.book_name })}
                    </Link>
                  </div>
                  <span className="shrink-0 text-gray-400">{formatDuration(b.total_seconds)}</span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-gray-800 overflow-hidden">
                  <div className="h-full rounded-full bg-komgaPrimary" style={{ width: `${Math.max(4, (b.total_seconds / maxTop) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </div>
  );
}

function ReviewStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="mt-1 text-xl font-semibold text-white">{value}</div>
    </div>
  );
}
