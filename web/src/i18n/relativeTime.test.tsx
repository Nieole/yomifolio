/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { LocaleProvider, useI18n } from './LocaleProvider';
import type { AppLocale } from './core';
import { messages as enUSMessages } from './locales/en-US';
import { messages as zhCNMessages } from './locales/zh-CN';

const NOW = new Date('2026-11-27T12:00:00Z').getTime();
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type RelativeInput = string | number | Date | null | undefined;

function Probe({ value }: { value: RelativeInput }) {
  const { formatRelativeTime } = useI18n();
  return <span data-testid="relative">{formatRelativeTime(value)}</span>;
}

function renderRelative(locale: AppLocale, value: RelativeInput) {
  const catalog = locale === 'en-US' ? enUSMessages : zhCNMessages;
  const view = render(
    <LocaleProvider initialLocale={locale} initialMessages={catalog} fallbackMessages={zhCNMessages}>
      <Probe value={value} />
    </LocaleProvider>,
  );
  const text = view.getByTestId('relative').textContent;
  view.unmount();
  return text;
}

/** 距现在 `offsetMs` 之前（负数即之后）的时刻，按后端那样写成 ISO 串。 */
function ago(offsetMs: number) {
  return new Date(NOW - offsetMs).toISOString();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('formatRelativeTime', () => {
  it('中文按当前语言自然显示过去的时间', () => {
    expect(renderRelative('zh-CN', ago(2 * HOUR))).toBe('2小时前');
  });

  it('45 秒以内显示「现在」，服务器时钟快几秒也一样', () => {
    expect(renderRelative('zh-CN', ago(0))).toBe('现在');
    expect(renderRelative('zh-CN', ago(44 * SECOND))).toBe('现在');
    expect(renderRelative('zh-CN', ago(-5 * SECOND))).toBe('现在');
    expect(renderRelative('zh-CN', ago(-44 * SECOND))).toBe('现在');
  });

  it('45 秒到 45 分钟按分钟、四舍五入', () => {
    expect(renderRelative('zh-CN', ago(45 * SECOND))).toBe('1分钟前');
    expect(renderRelative('zh-CN', ago(44 * MINUTE))).toBe('44分钟前');
    expect(renderRelative('zh-CN', ago(44 * MINUTE + 59 * SECOND))).toBe('45分钟前');
    expect(renderRelative('zh-CN', ago(45 * MINUTE))).toBe('1小时前');
  });

  it('45 分钟到 22 小时按小时', () => {
    expect(renderRelative('zh-CN', ago(21 * HOUR))).toBe('21小时前');
    expect(renderRelative('zh-CN', ago(21 * HOUR + 59 * MINUTE))).toBe('22小时前');
    expect(renderRelative('zh-CN', ago(22 * HOUR))).toBe('昨天');
  });

  it('22 小时到 26 天按天', () => {
    expect(renderRelative('zh-CN', ago(2 * DAY))).toBe('前天');
    expect(renderRelative('zh-CN', ago(25 * DAY))).toBe('25天前');
    expect(renderRelative('zh-CN', ago(25 * DAY + 23 * HOUR))).toBe('26天前');
    expect(renderRelative('zh-CN', ago(26 * DAY))).toBe('上个月');
  });

  it('26 天到 11 个月按月，每月按 30.44 天折算', () => {
    // 45 天 = 1.478 个月；若按 30 天折算就是 1.5，会进位成 2。
    expect(renderRelative('zh-CN', ago(45 * DAY))).toBe('上个月');
    expect(renderRelative('zh-CN', ago(46 * DAY))).toBe('2个月前');
    // 11 个月 = 334.84 天。
    expect(renderRelative('zh-CN', ago(334 * DAY))).toBe('11个月前');
    expect(renderRelative('zh-CN', ago(335 * DAY))).toBe('去年');
  });

  it('其余按年，每年按 365.25 天折算', () => {
    // 1.5 年 = 547.875 天；若按 365 天折算，547 天 17 小时已过 1.5 年，会进位成 2。
    expect(renderRelative('zh-CN', ago(547 * DAY + 17 * HOUR))).toBe('去年');
    expect(renderRelative('zh-CN', ago(548 * DAY))).toBe('2年前');
    expect(renderRelative('zh-CN', ago(10 * 365 * DAY))).toBe('10年前');
  });

  it('未来时间如实显示，单位与取整和过去对称', () => {
    expect(renderRelative('zh-CN', ago(-3 * MINUTE))).toBe('3分钟后');
    expect(renderRelative('zh-CN', ago(-45 * SECOND))).toBe('1分钟后');
    expect(renderRelative('zh-CN', ago(-22 * HOUR))).toBe('明天');
    // 正好 1.5 分钟：过去和未来都进位到 2。
    expect(renderRelative('zh-CN', ago(90 * SECOND))).toBe('2分钟前');
    expect(renderRelative('zh-CN', ago(-90 * SECOND))).toBe('2分钟后');
  });

  it('英文按同一套阈值自然显示', () => {
    expect(renderRelative('en-US', ago(10 * SECOND))).toBe('now');
    expect(renderRelative('en-US', ago(-5 * SECOND))).toBe('now');
    expect(renderRelative('en-US', ago(2 * HOUR))).toBe('2 hours ago');
    expect(renderRelative('en-US', ago(22 * HOUR))).toBe('yesterday');
    expect(renderRelative('en-US', ago(26 * DAY))).toBe('last month');
    expect(renderRelative('en-US', ago(-3 * MINUTE))).toBe('in 3 minutes');
    expect(renderRelative('en-US', ago(3 * 365 * DAY))).toBe('3 years ago');
  });

  it('Date 与毫秒时间戳和 ISO 串一样处理', () => {
    expect(renderRelative('zh-CN', new Date(NOW - 2 * HOUR))).toBe('2小时前');
    expect(renderRelative('en-US', NOW - 2 * HOUR)).toBe('2 hours ago');
  });

  it('空值显示「无」', () => {
    for (const value of [null, undefined, '']) {
      expect(renderRelative('zh-CN', value)).toBe(zhCNMessages['common.none']);
      expect(renderRelative('en-US', value)).toBe(enUSMessages['common.none']);
    }
  });

  it('无法解析的值原样显示', () => {
    expect(renderRelative('zh-CN', 'not-a-date')).toBe('not-a-date');
    expect(renderRelative('en-US', 'not-a-date')).toBe('not-a-date');
  });
});
