import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

const sum = (page: import('@playwright/test').Page, name: string) =>
  page.locator('.sums div', { hasText: name }).locator('dd > bdi');

test('the sample always shows the terminal’s total, whatever happens', async ({ page }) => {
  const switches = page.getByRole('switch');
  await expect(switches).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    await switches.nth(i).click();
    const terminal = await sum(page, 'متاتریدر').textContent();
    await expect(sum(page, 'این نمونه')).toHaveText(terminal!);
  }
});

test('a position closed in two steps shows what the simple way loses', async ({ page }) => {
  const partial = page.getByRole('switch', { name: 'یک پوزیشن در دو مرحله بسته شد' });
  await expect(partial).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.sums .off')).toContainText('۲۰٫۹۰ کم');
  await expect(page.locator('td.selected')).toContainText('هیچ');
  await partial.click();
  await expect(page.locator('.sums .off')).toHaveCount(0);
  await expect(sum(page, 'روش ساده')).toHaveText('+۲۷۳٫۲۰');
});

test('a resend adds nothing', async ({ page }) => {
  const before = await sum(page, 'این نمونه').textContent();
  await page.getByRole('switch', { name: 'جواب سرور به اکسپرت نرسید' }).click();
  await expect(page.locator('.answer')).toContainText('۶ تا تکراری');
  await expect(sum(page, 'این نمونه')).toHaveText(before!);
});

test('a late trade moves between days when the day ends elsewhere', async ({ page }) => {
  await page.getByRole('switch', { name: 'معامله‌ای ساعت ۲۳:۴۰ سرور بسته شد' }).click();
  await expect(page.locator('td.selected')).toContainText('۱۸');
  await expect(page.locator('.day')).toContainText('ساعت ۰۱:۱۰ تهران، ۲۳:۴۰ سرور');
  await page.getByRole('radio', { name: 'نیمه‌شب سرور' }).check();
  await expect(page.locator('.day')).toContainText('معامله‌ای بسته نشده');
  await page.getByRole('button', { name: '۱۷ آذر' }).click();
  await expect(page.locator('.day')).toContainText('XAUUSD');
});

test('the trades of a day add up to the number in the calendar', async ({ page }) => {
  await page.getByRole('switch', { name: 'بروکر موقع باز کردن هم کمیسیون می‌گیرد' }).click();
  const cents = (text: string) =>
    Number(
      text
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٫+]/g, '')
        .replace('−', '-'),
    );
  for (const day of await page.locator('td button').all()) {
    await day.click();
    const shown = cents(await day.locator('> bdi').innerText());
    const rows = await page.locator('.day li > bdi:last-child').allInnerTexts();
    expect(rows.map(cents).reduce((a, b) => a + b, 0)).toBe(shown);
  }
});

test('every hash gets its answer', async ({ page }) => {
  const answers: [string, string][] = [
    ['پرداخت درست', 'تأیید شد'],
    ['همان هش، بار دوم', 'رد شد'],
    ['هش پرداخت یک نفر دیگر', '۲۹٫۰۳ تتر مال فاکتور باز دیگری'],
    ['توکنی که فقط اسمش USDT است', 'رد شد'],
    ['کمتر از مبلغ فاکتور', 'برای ادمین ماند'],
    ['تراکنش چند ثانیه پیش', 'منتظر می‌ماند'],
    ['شبکه جواب نمی‌دهد', 'منتظر می‌ماند'],
  ];
  for (const [name, answer] of answers) {
    await page.getByRole('button', { name }).click();
    await expect(page.locator('.verdict')).toContainText(answer);
  }
});

test('nothing sticks out sideways and nothing fails the accessibility check', async ({ page }) => {
  const switches = page.getByRole('switch');
  for (const i of [0, 2, 3]) await switches.nth(i).click();
  await expect(page.getByRole('switch', { checked: true })).toHaveCount(4);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBe(0);
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll('td bdi, td small, .sums dd')]
      .filter(
        (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline',
      )
      .map((el) => el.textContent),
  );
  expect(cut).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
});
