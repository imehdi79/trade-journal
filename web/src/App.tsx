import { type ReactNode, useMemo, useState } from 'react';
import type { DayRule } from '../../core/clock';
import { type Event, play } from '../../core/demo';
import { Calendar } from './Calendar';
import { Payment } from './Payment';
import { Money, n } from './text';

/** Kept apart from the Persian around it, so numbers next to it stay in reading order */
const Deal = <bdi>Deal</bdi>;

const happenings: { id: Event; title: string; detail: ReactNode; look: number }[] = [
  {
    id: 'resend',
    title: 'جواب سرور به اکسپرت نرسید',
    detail: 'اکسپرت همان معامله‌ها را دوباره می‌فرستد.',
    look: 26,
  },
  {
    id: 'partial',
    title: 'یک پوزیشن در دو مرحله بسته شد',
    detail: <>هر دو مرحله یک شمارهٔ پوزیشن دارند، ولی دو شمارهٔ {Deal}.</>,
    look: 20,
  },
  {
    id: 'commission',
    title: 'بروکر موقع باز کردن هم کمیسیون می‌گیرد',
    detail: <>این نیمه روی {Deal} ورود ثبت می‌شود، نه روی معاملهٔ بسته‌شده.</>,
    look: 16,
  },
  {
    id: 'midnight',
    title: 'معامله‌ای ساعت ۲۳:۴۰ سرور بسته شد',
    detail: 'در تهران ساعت ۱:۱۰ روز بعد است.',
    look: 18,
  },
];

function Answer({ outcome, resent }: { outcome: ReturnType<typeof play>; resent: boolean }) {
  const stored = outcome.answers.reduce((sum, a) => sum + a.stored, 0);
  const repeated = outcome.answers.at(-1)!.repeated;
  return (
    <p className="answer" aria-live="polite">
      <span>جواب سرور به اکسپرت</span>
      {n(stored)} {Deal} تازه ثبت شد.
      {resent && ` بار دوم ${n(repeated)} تا تکراری بود و چیزی اضافه نشد.`}
    </p>
  );
}

export function App() {
  const [on, setOn] = useState<ReadonlySet<Event>>(new Set(['partial']));
  const [rule, setRule] = useState<DayRule>('tehran');
  const [selected, setSelected] = useState(20);
  const outcome = useMemo(() => play(on, rule), [on, rule]);
  const off = outcome.simple - outcome.terminal;

  const toggle = (id: Event, look: number) => {
    if (!on.has(id)) setSelected(id === 'midnight' && rule === 'server' ? 17 : look);
    setOn((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  return (
    <>
      <header className="top">
        <h1>ژورنالی که با متاتریدر بخواند</h1>
        <p>
          چهار اتفاق که جمع یک ژورنال معاملاتی را از بالانس واقعی دور می‌کند. هر کدام را روشن کنید و
          عددها و تقویم را ببینید.
        </p>
      </header>
      <main>
        <div className="journal">
          <section className="side" aria-label="اتفاق‌ها و جمع‌ها">
            <ul className="happenings">
              {happenings.map(({ id, title, detail, look }) => (
                <li key={id}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on.has(id)}
                    onClick={() => toggle(id, look)}
                  >
                    <span className="knob" aria-hidden="true" />
                    <span>
                      <strong>{title}</strong>
                      {detail}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Answer outcome={outcome} resent={on.has('resend')} />
            <dl className="sums" aria-live="polite">
              <div>
                <dt>متاتریدر</dt>
                <dd>
                  <Money value={outcome.terminal} />
                </dd>
              </div>
              <div>
                <dt>این نمونه</dt>
                <dd>
                  <Money value={outcome.journal} />
                </dd>
              </div>
              <div className={off === 0 ? '' : 'off'}>
                <dt>روش ساده</dt>
                <dd>
                  <Money value={outcome.simple} />
                  {off !== 0 && (
                    <small>
                      <Money value={Math.abs(off)} sign={false} /> {off < 0 ? 'کم' : 'زیاد'}
                    </small>
                  )}
                </dd>
              </div>
            </dl>
            <p className="note">
              روش ساده یعنی فقط معاملهٔ بسته‌شده برسد، هر پوزیشن یک ردیف داشته باشد و ساعت سرور بدون
              تبدیل روی تقویم برود.
            </p>
          </section>
          <Calendar
            outcome={outcome}
            rule={rule}
            onRule={setRule}
            selected={selected}
            onSelect={setSelected}
          />
        </div>
        <Payment />
      </main>
      <footer>
        <p>
          معامله‌ها، حساب و هش‌ها ساختگی‌اند. همین قاعده‌ها در <bdi>API</bdi> با <bdi>NestJS</bdi> و{' '}
          <bdi>PostgreSQL</bdi> هم هست و برای رسیدن هم‌زمان چند نسخه آزمون دارد. ورود با پیامک، ظاهر
          پنل ادمین و شبکه‌های <bdi>BEP20</bdi> و <bdi>TON</bdi> در این نمونه نیست.
        </p>
        <a href="https://github.com/imehdi79/trade-journal">کد و آزمون‌ها در گیت‌هاب</a>
      </footer>
    </>
  );
}
