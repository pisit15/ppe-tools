import { balanceHistory, dayNumber, type StockItem } from '@/lib/ppe-stock';
import type { PPETransaction } from '@/lib/types';
import { PILE } from './look';
import { dayText, numberText, unitText, type StockContext } from './text';

const BACK = 90;
const WIDTH = 360;
const BASE = 128;

/** Stock of one product over the last 90 days, and where it is heading at the present rate. */
export default function BalanceChart({ item, movements, context, summary }: { item: StockItem; movements: PPETransaction[]; context: StockContext; summary: string }) {
  const { today, leadDays } = context;
  const from = today - BACK;
  const ahead = Math.max(60, Math.ceil(leadDays) + 10);
  const { opening, days } = balanceHistory(item.stock, movements);
  const points = days.map(day => ({ day: dayNumber(day.date), balance: Math.max(0, day.balance) })).filter(point => point.day <= today);
  const start = points.filter(point => point.day <= from).at(-1)?.balance ?? Math.max(0, opening);
  const recent = points.filter(point => point.day > from);
  const top = Math.max(1, item.stock, start, ...recent.map(point => point.balance));
  const x = (day: number) => Number(((day - from) / (BACK + ahead) * WIDTH).toFixed(1));
  const y = (balance: number) => Number((BASE - balance / top * 98).toFixed(1));

  const line = `M0 ${y(start)}${recent.map(point => `H${x(point.day)}V${y(point.balance)}`).join('')}H${x(today)}`;
  const left = item.days === null ? null : Math.max(0, item.days);
  const until = Math.min(ahead, left ?? 0);
  const arrival = today + leadDays;
  const arrivalLabel = Math.min(WIDTH - 30, Math.max(x(today) + 46, x(arrival)));
  return (
    <svg role="img" aria-label={`ยอดคงเหลือ 90 วันที่ผ่านมา ${summary}`} viewBox={`0 0 ${WIDTH} 156`} className="block h-auto w-full text-[11.5px]">
      {left !== null && left < leadDays && <rect x={x(today + left)} y="24" width={x(arrival) - x(today + left)} height="104" fill="#FBE3E2" />}
      <path d={`M0 ${BASE}H${WIDTH}`} stroke="#C3CAD2" />
      <path d={`${line}V${BASE}H0Z`} fill="#E3EBF3" />
      <path d={line} fill="none" stroke="#4E79A7" strokeWidth="2" strokeLinejoin="round" />
      {left !== null && item.stock > 0 && <path d={`M${x(today)} ${y(item.stock)}L${x(today + until)} ${y(Math.max(0, item.stock - item.row.avg3 / 30 * until))}`} fill="none" stroke={PILE[item.pile].color} strokeWidth="2" strokeDasharray="4 4" />}
      <path d={`M${x(today)} 24V${BASE}`} stroke="#8A93A0" strokeDasharray="2 3" />
      <path d={`M${x(arrival)} 20V${BASE}`} stroke="#1D1D1F" strokeWidth="2" />
      <text x="0" y="146" fill="#5B6470">{dayText(from, today)}</text>
      <text x={x(today)} y="146" textAnchor="middle" fill="#5B6470">วันนี้</text>
      <text x={arrivalLabel} y="146" textAnchor="middle" fill="#1D1D1F">{dayText(arrival, today)}</text>
      <text x={arrivalLabel} y="14" textAnchor="middle" fill="#1D1D1F">ของใหม่มาถึง</text>
      <text x="0" y="14" fill="#5B6470">สูงสุด {numberText(top)} {unitText(item.product.unit)}</text>
    </svg>
  );
}
