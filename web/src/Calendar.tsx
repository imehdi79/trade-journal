import { type DayRule, monthDays, newYorkClose, toUtc } from '../../core/clock';
import { net } from '../../core/deals';
import type { Outcome } from '../../core/demo';
import { digits, lots, Money, n } from './text';

const weekdays = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const days = monthDays(1405, 9);
const weeks: ({ day: number; column: number } | undefined)[][] = [];
for (const day of days) {
  if (weeks.length === 0 || day.column === 0) weeks.push(Array(7).fill(undefined));
  weeks.at(-1)![day.column] = day;
}
const tehran = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran',
  hour: '2-digit',
  minute: '2-digit',
});

interface Props {
  outcome: Outcome;
  rule: DayRule;
  onRule: (rule: DayRule) => void;
  selected: number;
  onSelect: (day: number) => void;
}

export function Calendar({ outcome, rule, onRule, selected, onSelect }: Props) {
  const chosen = outcome.days.get(selected);
  return (
    <section className="calendar" aria-label="تقویم آذر ۱۴۰۵">
      <header>
        <h2>
          آذر <span>۱۴۰۵</span>
        </h2>
        <fieldset>
          <legend>روز کجا تمام شود؟</legend>
          {(['tehran', 'server'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="rule"
                checked={rule === value}
                onChange={() => onRule(value)}
              />
              <span>{value === 'tehran' ? 'نیمه‌شب تهران' : 'نیمه‌شب سرور'}</span>
            </label>
          ))}
        </fieldset>
      </header>
      <table>
        <thead>
          <tr>
            {weekdays.map((name) => (
              <th key={name} scope="col">
                <abbr title={name}>{name.replace('شنبه', '').replace('‌', '') || 'شنبه'}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((day, column) => {
                const result = day && outcome.days.get(day.day);
                if (!day) return <td key={column} className="empty" />;
                if (!result)
                  return (
                    <td key={column}>
                      <b>{n(day.day)}</b>
                    </td>
                  );
                const wrong = result.simple !== result.journal;
                return (
                  <td
                    key={column}
                    className={`${result.journal > 0 ? 'up' : result.journal < 0 ? 'down' : ''} ${
                      selected === day.day ? 'selected' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(day.day)}
                      aria-pressed={selected === day.day}
                    >
                      <b>
                        {n(day.day)}
                        <span className="spoken"> آذر</span>
                      </b>
                      {result.trades.length > 0 && <Money value={result.journal} />}
                      {wrong && (
                        <small>
                          <i>ساده:</i>{' '}
                          {result.simple === 0 ? 'هیچ' : <Money value={result.simple} />}
                        </small>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="day" aria-live="polite">
        <h3>{n(selected)} آذر</h3>
        {!chosen || chosen.trades.length === 0 ? (
          <p>در این روز معامله‌ای بسته نشده است.</p>
        ) : (
          <ul>
            {chosen.trades.map((deal) => (
              <li key={deal.ticket}>
                <bdi dir="ltr" className="symbol">
                  {deal.symbol}
                </bdi>
                <span>{lots(deal.volume)} لات</span>
                <span>
                  ساعت {tehran.format(toUtc(deal.time, newYorkClose))} تهران
                  <em>، {digits(deal.time.slice(11, 16))} سرور</em>
                </span>
                <Money value={net(deal)} />
              </li>
            ))}
            {chosen.opening !== 0 && (
              <li className="cost">
                <span>کمیسیون ورود</span>
                <Money value={chosen.opening} />
              </li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
