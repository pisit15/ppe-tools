import { Download, X } from 'lucide-react';
import { button, press } from '@/components/ppe/stock/look';
import { numberText } from '@/components/ppe/stock/text';
import { usageTotals, type UsageGroup, type UsageView } from '@/lib/ppe-usage';

/** "1,044 คู่", with the borrowed part named, because it is expected back. */
const Amount = ({ issued, borrowed, unit }: { issued: number; borrowed: number; unit: string }) => (
  <span className="whitespace-nowrap text-right">
    <strong className="font-semibold tabular-nums">{numberText(issued + borrowed)}</strong> <span className="text-[12.5px] text-[#5B6470]">{unit}</span>
    {borrowed > 0 && <span className="block text-[12.5px] text-[#5B6470]">{issued > 0 ? `ในนี้ยืม ${numberText(borrowed)}` : 'ยืม'}</span>}
  </span>
);

/** What is behind one number of the report: the products, or for a product the departments that took it. */
export default function UsageDetail({ group, view, title, period, exporting, onExcel, onClose }: {
  group: UsageGroup; view: UsageView; title: string; period: string; exporting: boolean; onExcel: () => void; onClose: () => void;
}) {
  const lines = [...group.rows].sort((a, b) => b.issued + b.borrowed - a.issued - a.borrowed);
  const totals = usageTotals(group.rows);
  return (
    <div className="text-sm">
      <div className="flex items-start gap-2 pb-2">
        <div className="min-w-0 flex-1 pt-1.5"><h2 className="break-words text-[15px] font-bold leading-snug">{title}</h2><p className="text-[13px] text-[#5B6470]">{period}</p></div>
        <button type="button" aria-label="ปิดรายละเอียด" onClick={onClose} className={`-mr-2 flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-[#F1F4F7] md:size-9 ${press}`}><X size={18} aria-hidden="true" /></button>
      </div>
      <ul>
        {lines.map((line, index) => (
          <li key={index} className="flex gap-2.5 border-t border-[#E6E9ED] py-[7px]">
            <span className="min-w-0 flex-1 break-words">{view === 'product' ? line.department : line.product}</span><Amount {...line} />
          </li>
        ))}
      </ul>
      {lines.length > 1 && <p className="flex gap-2.5 border-t border-[#C3CAD2] py-2"><span className="flex-1 font-semibold">รวม</span><span className="text-right">{totals.map(total => <span key={total.unit} className="block"><Amount {...total} /></span>)}</span></p>}
      <button type="button" disabled={exporting} onClick={onExcel} className={`mt-1.5 w-full ${button}`}><Download size={16} aria-hidden="true" />ไฟล์ Excel ของส่วนนี้</button>
    </div>
  );
}
