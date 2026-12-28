<div dir="rtl">

# ژورنالی که با متاتریدر بخواند

نمونهٔ دو بخش از یک ژورنال معاملاتی: گرفتن معامله‌ها از متاتریدر ۵، و پرداخت تتر با هش تراکنش.

**نسخهٔ زنده:** [mehdify.com/trade-journal](https://mehdify.com/trade-journal/)

![تقویم آذر با جمع متاتریدر، این نمونه و روش ساده](docs/screen.jpg)

### چهار اتفاق

- **اکسپرت دوباره می‌فرستد.** هر Deal با شمارهٔ خودش یک ردیف است، هر چند بار که برسد.
- **پوزیشن در چند مرحله بسته می‌شود.** مرحله‌ها شمارهٔ پوزیشن یکسان دارند، پس کلید، شمارهٔ Deal است.
- **کمیسیون موقع باز کردن گرفته می‌شود.** اکسپرت باید Deal ورود را هم بفرستد، نه فقط معاملهٔ بسته‌شده.
- **معامله نزدیک نیمه‌شب بسته می‌شود.** ساعت سرور به لحظهٔ واقعی تبدیل می‌شود و کاربر انتخاب می‌کند روز با ساعت تهران تمام شود یا با ساعت سرور.

معامله‌ها و هش‌های صفحه ساختگی‌اند.

</div>

---

# Trade Journal intake (English)

Two parts of a trading journal for MetaTrader 5 users: taking in deals from an Expert Advisor so the journal adds up to the account balance, and accepting USDT by transaction hash. The page switches on four everyday events and shows the terminal's total, this journal's total and what a first version usually shows.

| Folder          | What it holds                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------- |
| `core/`         | The rules: deals, server clock, Jalali days, payment verdicts. Pure functions, no framework.   |
| `api/`          | NestJS on Fastify with PostgreSQL, and a reader for TRC20 transfers.                           |
| `web/`          | The page, in React.                                                                            |
| `test/`, `e2e/` | Rules, API with simultaneous requests, the Tron reader, Playwright flows on desktop and phone. |

## Decisions worth a look

- **The key is the deal ticket, not the position.** [Every deal has its own ticket](https://www.mql5.com/en/docs/constants/tradingconstants/dealproperties), while all partial closes share one position number. One row per position loses money silently.
- **Send opening deals too.** A broker can charge commission on entry, on exit or on both. With closed trades only, the entry side never reaches the journal.
- **Server time becomes a real moment on the way in.** Most forex servers run at New York + 7, so the difference to UTC changes on the American dates, not the European ones (`core/clock.ts`). Which midnight ends a day is the user's choice.
- **A hash is public.** Anyone can copy a stranger's payment from an explorer and claim it first. Every open invoice asks for a slightly different amount, a unique index guards it, and a hash pays once.
- **No answer is not a "no".** When the node is down, the claim waits. It is not refused.
- **The network is asked outside the transaction**, so a slow node never holds a database connection.
- **Plans are checked by the API.** On the free plan the connection answers 402, whatever the page shows.

## Endpoints

| Request                                | For                                                                           |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /accounts`                       | Adds a trading account and returns its token once. Only a hash of it is kept. |
| `POST /accounts/:id/token`             | Renews the token. The old one stops at that moment.                           |
| `POST /deals`                          | Up to 500 deals from the Expert Advisor: stored, corrected or repeated.       |
| `GET /calendar?month=1405-09`          | Net result per Jalali day, `day=tehran` or `day=server`.                      |
| `POST /invoices`, `/invoices/:id/hash` | An invoice with its own amount, and the claim of a payment.                   |
| `GET /admin/payments`, `POST …/accept` | Short and excess payments that a person decides.                              |

## Run it

```bash
npm ci
npm run dev                          # the page
USDT_ADDRESS=T... npm run dev:api    # the API on :3000, with PostgreSQL running inside Node
npm test && npm run build && npm run e2e
```

With Docker: `USDT_ADDRESS=T... docker compose up --build`.

## Not in this sample

Sign-in by SMS, the admin pages, chart images, discount codes, readers for BEP20 and TON (each is one more function of the `Reader` type), a job that looks again at waiting hashes, and the Expert Advisor itself.

Made by Mehdi Rezaei. MIT licence.
