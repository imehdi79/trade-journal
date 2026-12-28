import { USDT } from '../../core/usdt';

const plain = new Intl.NumberFormat('fa-IR');
const cents = new Intl.NumberFormat('fa-IR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const upTo2 = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });

export const n = (value: number): string => plain.format(value);
export const tether = (value: number): string => upTo2.format(value / USDT);
export const lots = (value: number): string => cents.format(value / 100);
export const money = (value: number): string => cents.format(Math.abs(value) / 100);
export const digits = (text: string): string =>
  text.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);

const zero = 0;

/** A signed amount reads left to right, also inside a Persian sentence */
export function Money({ value, sign = true }: { value: number; sign?: boolean }) {
  const mark = value < zero ? '−' : sign && value > zero ? '+' : '';
  return (
    <bdi dir="ltr" className={value < zero ? 'loss' : value > zero ? 'gain' : ''}>
      {mark}
      {money(value)}
    </bdi>
  );
}
