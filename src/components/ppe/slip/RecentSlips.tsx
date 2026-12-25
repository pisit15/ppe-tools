import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { button, press } from '@/components/ppe/stock/look';
import { departmentText, numberText, unitText } from '@/components/ppe/stock/text';
import type { Slip } from '@/lib/ppe-slip';
import type { PPETransaction } from '@/lib/types';
import { weekdayText } from './SlipDate';

const KIND = { stock_out: 'เบิก', borrow: 'ยืม', stock_in: 'รับเข้า', return: 'รับคืน' };
const FIRST = 5;

/** The last slips, to check what was saved. Opening one shows its lines; pressing a line corrects or deletes it. */
export default function RecentSlips({ slips, today, nameOf, onEdit }: { slips: Slip[]; today: string; nameOf: (line: PPETransaction) => string; onEdit: (line: PPETransaction) => void }) {
  const [open, setOpen] = useState('');
  const [limit, setLimit] = useState(FIRST);
  if (!slips.length) return null;
  return (
    <section aria-label="บันทึกล่าสุด">
      <h2 className="pb-1.5 text-[15px] font-semibold">บันทึกล่าสุด</h2>
      <ul className="overflow-hidden rounded-[10px] border border-[#DDE1E6]">
        {slips.slice(0, limit).map(slip => {
          const who = [slip.person, departmentText(slip.department).replace(/^ฝ่าย\s+/, '')].filter(Boolean).join(' ') || slip.po || 'ไม่ระบุ';
          return (
            <li key={slip.key} data-testid="recent-slip" className="border-b border-[#E6E9ED] last:border-b-0">
              <button type="button" aria-expanded={open === slip.key} onClick={() => setOpen(open === slip.key ? '' : slip.key)} className={`flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-[#F6F8FA] ${press}`}>
                <span className="w-[72px] shrink-0 text-[#39424E]">{weekdayText(slip.date, today)}</span>
                <span className="w-12 shrink-0 text-[#5B6470]">{KIND[slip.type]}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{who}</span>
                <span className="shrink-0">{slip.lines.length} รายการ</span>
                <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-[#5B6470] ${open === slip.key ? 'rotate-180' : ''}`} />
              </button>
              {open === slip.key && <ul className="bg-[#F6F8FA] px-3 pb-2">
                {slip.lines.map(line => (
                  <li key={line.id} className="flex items-center gap-3 border-t border-[#E6E9ED]">
                    <span className="min-w-0 flex-1 break-words py-1.5">{nameOf(line)}</span>
                    <span className="shrink-0 tabular-nums"><strong className="font-semibold">{numberText(line.quantity)}</strong> {unitText(line.unit)}</span>
                    {line.ppe_request_id ? <span className="w-[74px] text-right text-[12.5px] text-[#5B6470]">จากคำขอ</span> : <button type="button" aria-label={`แก้ไข ${nameOf(line)}`} onClick={() => onEdit(line)} className={`min-h-11 w-[74px] rounded text-right font-medium text-[#2F5B88] underline-offset-[3px] hover:underline md:min-h-9 ${press}`}>แก้ไข</button>}
                  </li>
                ))}
              </ul>}
            </li>
          );
        })}
      </ul>
      {slips.length > limit && <button type="button" onClick={() => setLimit(value => value + 20)} className={`mt-2 ${button}`}>ดูใบก่อนหน้า</button>}
    </section>
  );
}
