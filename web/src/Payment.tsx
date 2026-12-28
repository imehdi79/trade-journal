import { useState } from 'react';
import { type Context, type Invoice, judge, type Look, USDT, type Verdict } from '../../core/usdt';
import { tether } from './text';

const token = 'tether';
const invoice: Invoice = {
  id: 'demo',
  address: 'TJournaLDemoAddressNotRea1xxxxxxxx',
  amount: 29.07 * USDT,
  createdAt: 0,
};
const others = [29.03 * USDT];
const sent = (
  amount: number,
  change: Partial<Extract<Look, { seen: 'transaction' }>> = {},
): Look => ({
  seen: 'transaction',
  ok: true,
  final: true,
  at: 1,
  transfers: [{ token, to: invoice.address, amount }],
  ...change,
});

const cases: { name: string; look: Look; used?: boolean }[] = [
  { name: 'پرداخت درست', look: sent(invoice.amount) },
  { name: 'همان هش، بار دوم', look: sent(invoice.amount), used: true },
  { name: 'هش پرداخت یک نفر دیگر', look: sent(others[0]!) },
  {
    name: 'توکنی که فقط اسمش USDT است',
    look: sent(0, {
      transfers: [{ token: 'someone else', to: invoice.address, amount: invoice.amount }],
    }),
  },
  { name: 'کمتر از مبلغ فاکتور', look: sent(20 * USDT) },
  { name: 'تراکنش چند ثانیه پیش', look: sent(invoice.amount, { final: false }) },
  { name: 'شبکه جواب نمی‌دهد', look: { seen: 'no answer' } },
];

const states: Record<Verdict['state'], string> = {
  paid: 'تأیید شد',
  refused: 'رد شد',
  review: 'برای ادمین ماند',
  waiting: 'منتظر می‌ماند',
};

function why(verdict: Verdict): string {
  const amount = verdict.amount === undefined ? '' : tether(verdict.amount);
  switch (verdict.reason) {
    case 'matched':
      return 'مبلغ تا رقم آخر می‌خواند. اشتراک ۳۰ روز روشن می‌شود.';
    case 'used':
      return 'این هش یک بار حساب شده و دیگر کار نمی‌کند.';
    case 'other invoice':
      return `این ${amount} تتر مال فاکتور باز دیگری است.`;
    case 'other token':
      return 'قرارداد این توکن، قرارداد تتر نیست. اسم توکن را هر کسی می‌تواند انتخاب کند.';
    case 'short':
      return `${amount} تتر رسیده و ${tether(invoice.amount)} لازم بود. ادمین تصمیم می‌گیرد.`;
    case 'not final':
      return 'هنوز در بلوک برگشت‌ناپذیر ننشسته است. تا آن موقع اشتراک روشن نمی‌شود.';
    default:
      return 'جواب ندادن شبکه یعنی نمی‌دانیم، نه اینکه پول نیامده است.';
  }
}

export function Payment() {
  const [chosen, setChosen] = useState(0);
  const { look, used = false } = cases[chosen]!;
  const context: Context = { token, used, others };
  const verdict = judge(invoice, look, context);
  return (
    <section className="payment">
      <div>
        <h2>پرداخت تتر با هش تراکنش</h2>
        <p>
          هش روی بلاک‌چین برای همه پیداست. برای همین مبلغ هر فاکتور باز چند سنت با بقیه فرق دارد، تا
          کسی نتواند پرداخت یک نفر دیگر را به اسم خودش ثبت کند.
        </p>
        <dl>
          <div>
            <dt>اشتراک پرو</dt>
            <dd>۳۰ روز</dd>
          </div>
          <div>
            <dt>مبلغ همین فاکتور</dt>
            <dd>
              <strong>{tether(invoice.amount)}</strong> تتر
            </dd>
          </div>
          <div>
            <dt>شبکه</dt>
            <dd>
              <bdi>TRC20</bdi>
            </dd>
          </div>
        </dl>
      </div>
      <div className="try">
        <h3>کاربر کدام هش را وارد کند؟</h3>
        <div className="hashes">
          {cases.map((item, i) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={chosen === i}
              onClick={() => setChosen(i)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <p className={`verdict ${verdict.state}`} aria-live="polite">
          <strong>{states[verdict.state]}</strong>
          {why(verdict)}
        </p>
      </div>
    </section>
  );
}
