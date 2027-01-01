// Run against TestSearchAcceptanceBrowser with the same environment as search-browser-acceptance.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const ready = process.env.SEARCH_BROWSER_READY;
const fixture = JSON.parse(fs.readFileSync(ready));
const out = process.env.SEARCH_BROWSER_OUTPUT;

async function journey(browser, mobile) {
  const locale = mobile ? 'en-US' : 'zh-CN';
  const context = await browser.newContext({ locale, isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 } });
  await context.addInitScript(value => localStorage.setItem('yomifolio_locale', value), locale);
  const username = mobile ? fixture.reader : fixture.username;
  const login = await context.request.post(fixture.url + '/api/auth/login', { data: { username, password: fixture.password } });
  assert(login.ok());
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const shot = name => page.screenshot({ path: out + '-' + locale + '-' + name + '.png' });
  const button = (zh, en) => page.getByRole('button', { name: mobile ? en : zh, exact: true });
  const click = locator => mobile ? locator.tap() : locator.click();
  const series = page.locator('main a[href^="/series/"]');
  const authors = page.locator('main a[href^="/manga?author="]');
  const more = button('继续加载', 'Load more');
  let fault;
  await page.route('**/api/search?*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (fault === 'first' || (fault && params.has('cursor'))) {
      const invalid = fault === 'invalid';
      fault = null;
      return route.fulfill({ status: invalid ? 400 : 503, json: { code: invalid ? 'invalid_search_cursor' : 'internal' } });
    }
    return route.continue();
  });
  await page.goto(fixture.url);
  await page.locator('main').waitFor();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('Twin');
  await click(button('仅系列', 'Series only'));
  await dialog.getByRole('option').nth(19).waitFor();
  const quickHit = dialog.getByRole('option').nth(14);
  await quickHit.scrollIntoViewIfNeeded();
  const quickY = (await quickHit.boundingBox()).y;
  await shot('quick');
  await click(button('查看完整结果', 'View full results'));
  await series.nth(19).waitFor();
  const shared = page.url();
  assert.equal(new URL(shared).search, '?q=Twin&target=series');
  await page.goBack();
  await dialog.getByRole('option').nth(19).waitFor();
  assert.equal(await dialog.getByRole('textbox').inputValue(), 'Twin');
  assert(Math.abs((await quickHit.boundingBox()).y - quickY) < 2, 'lost quick search scroll');
  await page.goForward();
  await series.nth(19).waitFor();
  fault = 'first';
  await page.reload();
  await page.getByRole('alert').waitFor();
  await shot('first-error');
  await click(button('重试', 'Retry'));
  await series.nth(19).waitFor();
  await shot('first');
  fault = 'outage';
  await click(more);
  await page.getByRole('alert').waitFor();
  assert.equal(await series.count(), 20);
  await button('重试加载', 'Retry loading').scrollIntoViewIfNeeded();
  await shot('retry');
  await click(button('重试加载', 'Retry loading'));
  await series.nth(39).waitFor();
  fault = 'invalid';
  await click(more);
  await page.getByRole('alert').waitFor();
  assert.equal(await series.count(), 40);
  await button('重新搜索', 'Search again').scrollIntoViewIfNeeded();
  await shot('invalid');
  await click(button('重新搜索', 'Search again'));
  await series.nth(19).waitFor();
  await click(more);
  await series.nth(39).waitFor();
  await click(more);
  await series.nth(44).waitFor();
  assert.deepEqual(await series.evaluateAll(nodes => nodes.map(n => n.pathname)), Array.from({length:45}, (_, i) => '/series/' + (101 + i)));
  const hit = series.nth(40);
  await hit.scrollIntoViewIfNeeded();
  const y = (await hit.boundingBox()).y;
  await click(hit);
  await page.waitForURL('**/series/141');
  await page.goBack();
  await page.waitForFunction(top => Math.abs(document.querySelector('main a[href="/series/141"]')?.getBoundingClientRect().y - top) < 2, y);
  console.log(username, locale, '45 ordered distinct results; return y', y, (await hit.boundingBox()).y);
  await shot('restored');
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  const canceled = page.waitForEvent('requestfailed', request => new URL(request.url()).searchParams.get('target') === 'book');
  await page.route('**/api/search?*target=book*', async route => {
    const response = await route.fetch();
    held.resolve();
    await release.promise;
    await route.fulfill({response});
  }, { times: 1 });
  await click(button('单册', 'Book'));
  await held.promise;
  await click(button('作者', 'Authors'));
  await authors.nth(19).waitFor();
  release.resolve();
  await canceled;
  await click(more);
  await authors.nth(39).waitFor();
  await shot('authors');
  await click(authors.nth(29));
  await page.waitForURL('**/manga?author=*');
  assert.equal(new URL(page.url()).searchParams.get('author'), 'Twin, A & 130');
  await page.locator('main a[href="/series/130"]').first().waitFor();
  await page.goBack();
  await authors.nth(39).waitFor();
  await click(button('单册', 'Book'));
  await page.getByText(/未找到|No matching/).waitFor();
  await shot('empty');
  const input = page.locator('main input[type=search]');
  await input.fill('Readable');
  await input.press('Enter');
  await click(page.locator('main a[href="/reader/' + fixture.book + '"]'));
  await page.waitForURL('**/reader/' + fixture.book);
  await page.goBack();
  await page.locator('main a[href="/reader/' + fixture.book + '"]').waitFor();
  assert.equal(await input.inputValue(), 'Readable');
  assert.deepEqual(errors, []);
  console.log('passed cursor, retry, late response, author, empty, book return');
  await context.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.SEARCH_BROWSER_EXE });
  try {
    console.log(await browser.version());
    await journey(browser, false);
    await journey(browser, true);
  } finally {
    await browser.close();
    fs.writeFileSync(ready + '.done', 'done');
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
