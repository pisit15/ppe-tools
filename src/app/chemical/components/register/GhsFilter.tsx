'use client';
import { GHS_FILTER, matchesGhs, toggleGhs } from '@/lib/chemical/register';
import type { ChemRegisterRow } from '@/lib/types';
import { GhsIcon } from './parts';

type Props = {
  /** Rows that pass every other filter: the counts answer "how many if I press this one as well?" */
  rows: ChemRegisterRow[] | null;
  value: string;
  onChange: (value: string) => void;
  phone: boolean;
};
const Blank = ({ className }: { className: string }) => <svg aria-hidden="true" viewBox="0 0 34 34" className={`shrink-0 ${className}`}>
  <rect x="7.5" y="7.5" width="19" height="19" transform="rotate(45 17 17)" fill="none" stroke="#99a1af" strokeWidth="1.8" strokeDasharray="4 3" />
</svg>;

/** The nine pictograms as filters with counts. Several pressed together mean "has all of these". */
export function GhsFilter({ rows, value, onChange, phone }: Props) {
  // The explosive pictogram is rare: it takes a place only in a register that has one.
  const keys = [...GHS_FILTER.filter(g => g.key !== '1' || value.includes('1') || rows?.some(r => r.ghs_pictograms.includes('GHS01'))), { key: '0', name: 'ไม่มีสัญลักษณ์' }];
  return <div role="group" aria-label="กรองตามสัญลักษณ์ GHS" className={phone
    ? 'flex gap-2 overflow-x-auto px-4 pb-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
    : 'flex overflow-hidden rounded-xl border border-gray-200 bg-white'}>
    {keys.map(({ key, name }) => {
      const on = value.includes(key);
      const combined = key === '0' ? '0' : on || value === '0' ? (on ? value : key) : value + key;
      const count = !rows ? null : key === '0' && !on && value ? 0 : rows.filter(r => matchesGhs(r, combined)).length;
      const dim = count === 0 && !on;
      // Nothing to show behind it: not pressable, except "no pictogram", which swaps places with the others.
      return <button key={key} type="button" aria-pressed={on} aria-label={`${name}${count === null ? '' : ` ${count} รายการ`}`} title={name} disabled={!rows || (dim && !(key === '0' && value))}
        onClick={() => onChange(toggleGhs(value, key))}
        className={phone
          ? `flex h-[50px] shrink-0 items-center gap-[7px] rounded-[10px] border pl-[7px] pr-[11px] focus-visible:outline-3 focus-visible:-outline-offset-2 focus-visible:outline-purple-700 ${on ? 'border-purple-700 bg-purple-100 text-purple-800' : 'border-gray-200 bg-white text-gray-800'}`
          : `flex min-h-[58px] min-w-0 flex-auto items-center justify-center gap-2 border-l border-gray-100 px-[7px] py-1.5 text-left first:border-l-0 @max-[640px]:gap-1 @max-[640px]:px-1 enabled:hover:bg-purple-50 focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-purple-700 ${on ? 'bg-purple-100 text-purple-800 shadow-[inset_0_-3px_0_#8200db]' : 'text-gray-800'}`}>
        <span className={dim ? 'opacity-35' : undefined}>{key === '0' ? <Blank className={phone ? 'size-8' : 'size-[34px] @max-[640px]:size-6'} /> : <GhsIcon code={`GHS0${key}`} size={38} alt="" className={phone ? 'size-9' : 'size-[38px] @max-[640px]:size-7'} />}</span>
        <span className="flex flex-col leading-tight"><strong className={phone ? 'text-base' : 'text-[17px] @max-[640px]:text-[15px]'}>{count ?? '–'}</strong>
          {!phone && <span className={`hidden whitespace-nowrap text-[12.5px] ${keys.length > 9 ? '@min-[1120px]:inline' : '@min-[1000px]:inline'}`}>{name}</span>}</span>
      </button>;
    })}
  </div>;
}
