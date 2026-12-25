import { dayISO, runOutWeek, TO_ORDER, type StockItem, type StockPile } from '@/lib/ppe-stock';
import { PILE, pileBorder, press } from './look';
import { dayText, monthText, numberText, unitText, type StockContext } from './text';

/** What the list shows: one pile, a whole half of them, or everything. */
export type Shown = StockPile | 'need' | 'rest' | 'all';
const REST: StockPile[] = ['wait', 'ok', 'no', 'idle', 'never'];
const WEEKS = 13;
/** Everything that can be in the run-out chart: still in stock, still used, and nothing on order. */
const IN_CHART: StockPile[] = ['soon', 'rop', 'ok', 'no'];

/** Long pile names may only break here, not in the middle of a word. */
const BREAKS: Partial<Record<StockPile, [string, string]>> = { soon: ['หมดก่อน', 'ของมา'], never: ['ยังไม่เคย', 'รับเข้า'], wait: ['สั่งแล้ว ', 'รอของ'] };
const PileName = ({ pile }: { pile: StockPile }) => (BREAKS[pile] || [PILE[pile].label]).map(part => <span key={part} className="inline-block whitespace-pre">{part}</span>);

/** One square stands for this many products, so that the tallest pile stays readable. 0 means no squares. */
const squareScale = (largest: number) => [1, 2, 5, 10].find(scale => largest / scale <= 50) || 0;

function Squares({ count, pile, scale }: { count: number; pile: StockPile; scale: number }) {
  if (!scale || !count) return null;
  return (
    <span aria-hidden="true" className="mt-[7px] flex w-[98px] max-w-full flex-wrap gap-0.5">
      {Array.from({ length: Math.ceil(count / scale) }, (_, index) => <i key={index} className="block size-2 rounded-[1.5px]" style={{ background: PILE[pile].color, border: pileBorder(pile) }} />)}
    </span>
  );
}

export default function StockStatus({ items, context, shown, week, onShow, onWeek }: {
  items: StockItem[]; context: StockContext; shown: Shown | ''; week: number; onShow: (shown: Shown) => void; onWeek: (week: number) => void;
}) {
  const { today, leadDays, period } = context;
  const count = (pile: StockPile) => items.filter(item => item.pile === pile).length;
  const need = items.filter(item => TO_ORDER.includes(item.pile)).length;
  const halves: { key: 'need' | 'rest'; label: string; total: number; piles: StockPile[] }[] = [
    { key: 'need', label: 'ต้องสั่ง', total: need, piles: [...TO_ORDER] },
    { key: 'rest', label: 'ยังไม่ต้องสั่ง', total: items.length - need, piles: REST.filter(pile => pile === 'ok' || count(pile)) },
  ];
  const scale = squareScale(Math.max(...halves.flatMap(half => half.piles.map(count))));
  const lead = numberText(leadDays);
  const reorder = numberText(2 * leadDays);
  const notes: Partial<Record<StockPile, string>> = {
    out: 'แต่ยังใช้อยู่', soon: `ไม่ถึง ${lead} วัน`, rop: `${lead} ถึง ${reorder} วัน`, wait: 'ใส่ยอดสั่งแล้ว', ok: `เกิน ${reorder} วัน`,
    no: 'ตั้งไว้เอง', idle: period, never: 'มีแต่ชื่อในระบบ',
  };
  const weeks = Array.from({ length: WEEKS }, (_, index) => items.filter(item => runOutWeek(item) === index).sort((a, b) => (a.days || 0) - (b.days || 0)));
  const most = Math.max(...weeks.map(list => list.length));
  const square = most <= 7 ? 13 : most <= 12 ? 9 : 6;
  const arrival = leadDays / (WEEKS * 7) * 100;
  const cell = 'border-l border-t border-[#E6E9ED] -ml-px -mt-px min-w-0';

  return (
    <section aria-label="สถานะสินค้า" className="overflow-hidden rounded-[10px] border border-[#DDE1E6]">
      <div className="flex flex-wrap max-md:hidden">
        {halves.map(half => (
          <div key={half.key} className={`flex flex-col ${cell}`} style={{ flex: `${half.piles.length} 1 ${half.piles.length * 105}px` }}>
            <button type="button" aria-pressed={shown === half.key} onClick={() => onShow(half.key)}
              className={`flex items-baseline gap-2 border-b border-[#E6E9ED] px-3.5 py-[7px] text-left text-sm hover:bg-[#F6F8FA] ${press} ${shown === half.key ? 'bg-[#F1F4F7]' : ''}`}>
              <span className="font-semibold">{half.label}</span>
              <strong className={`text-[17px] font-bold tabular-nums ${half.key === 'need' ? 'text-[#B3282D]' : ''}`}>{numberText(half.total)}</strong>
              <span className="text-[12.5px] text-[#5B6470]">รายการ{half.key === 'rest' && scale > 1 ? ` (1 ช่อง = ${scale} รายการ)` : ''}</span>
            </button>
            <div className="flex flex-1">
              {half.piles.map(pile => (
                <button key={pile} type="button" aria-label={`${PILE[pile].label} ${numberText(count(pile))} รายการ`} aria-pressed={shown === pile} onClick={() => onShow(pile)}
                  className={`flex min-w-0 flex-1 basis-0 flex-col border-r border-[#E6E9ED] px-3 pb-3.5 pt-[9px] text-left last:border-r-0 hover:bg-[#F6F8FA] ${press} ${shown === pile ? 'bg-[#F1F4F7] shadow-[inset_0_-3px_0_#1F2A37]' : ''}`}>
                  <strong className="text-[26px] font-semibold leading-8 tabular-nums">{numberText(count(pile))}</strong>
                  <span className={`text-[13px] leading-[1.35] ${shown === pile ? 'font-semibold' : 'font-medium'}`}><PileName pile={pile} /></span>
                  <span className="text-xs leading-[1.4] text-[#5B6470]">{notes[pile]}</span>
                  <Squares count={count(pile)} pile={pile} scale={scale} />
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className={`flex flex-col px-3.5 pb-2 pt-[9px] ${cell}`} style={{ flex: '4 1 380px' }}>
          <div className="flex flex-wrap justify-between gap-x-3 text-sm"><h2 className="font-semibold">ของจะหมดวันไหน ถ้าไม่สั่งเพิ่ม</h2><span className="text-xs leading-5 text-[#5B6470]">1 ช่อง = 1 รายการ</span></div>
          <div className="relative mt-1 grid min-h-[116px] flex-1" style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}>
            {weeks.map((list, index) => {
              const start = dayISO(today + index * 7);
              const newMonth = index === 0 || dayISO(today + index * 7 - 7).slice(0, 7) !== start.slice(0, 7);
              return (
                <button key={index} type="button" disabled={!list.length} aria-pressed={week === index} aria-label={`สัปดาห์ที่เริ่ม ${dayText(start, today)} หมด ${list.length} รายการ`} onClick={() => onWeek(week === index ? -1 : index)}
                  className={`flex min-w-0 flex-col items-center justify-end rounded-[5px] pt-5 ${press} ${week === index ? 'bg-[#DDE6F0]' : 'enabled:hover:bg-[#F6F8FA]'}`}>
                  <span aria-hidden="true" className="flex flex-col-reverse gap-0.5 pb-1">
                    {list.map(item => <i key={item.id} title={`${item.name}\nเหลือ ${numberText(item.stock)} ${unitText(item.product.unit)} หมดราว ${dayText(today + (item.days || 0), today)}`} className="block rounded-xs" style={{ width: square, height: square, background: PILE[item.pile].color }} />)}
                  </span>
                  <span aria-hidden="true" className="w-full border-t border-[#C3CAD2] pt-[3px] text-center text-xs leading-[15px] text-[#5B6470]">{Number(start.slice(8, 10))}<br /><span className="font-semibold text-[#39424E]">{newMonth ? monthText(start) : '\u00a0'}</span></span>
                </button>
              );
            })}
            {arrival > 0 && arrival < 97 && <>
              <i aria-hidden="true" className="pointer-events-none absolute bottom-[34px] top-0.5 w-0.5 bg-[#1D1D1F]" style={{ left: `${arrival}%` }} />
              <span className={`pointer-events-none absolute top-0 whitespace-nowrap text-xs leading-4 ${arrival > 60 ? '-translate-x-full pr-1.5' : 'pl-[7px]'}`} style={{ left: `${arrival}%` }}>สั่งวันนี้ ของมาถึง {dayText(today + leadDays, today)}</span>
            </>}
          </div>
          <ul aria-label="ความหมายของสีในกราฟ" className="mt-1 flex flex-wrap gap-x-3.5 text-xs leading-5 text-[#39424E]">
            {IN_CHART.map(pile => <li key={pile} className="flex items-center gap-[5px] whitespace-nowrap"><i aria-hidden="true" className="size-[9px] rounded-xs" style={{ background: PILE[pile].color }} />{PILE[pile].label}</li>)}
          </ul>
        </div>
      </div>

      {/* Phones: the same piles as a small grid. */}
      <div className="md:hidden">
        <button type="button" aria-pressed={shown === 'need'} onClick={() => onShow('need')} className={`flex min-h-[46px] w-full items-center gap-2 px-3.5 text-left font-semibold ${press} ${shown === 'need' ? 'bg-[#EEF2F6]' : ''}`}>ต้องสั่ง <span className="text-xl font-bold text-[#B3282D]">{numberText(need)}</span><span className="text-[13px] font-normal text-[#5B6470]">รายการ</span></button>
        <div className="grid grid-cols-3">
          {[...TO_ORDER, ...halves[1].piles].map((pile, index) => (
            <button key={pile} type="button" aria-label={`${PILE[pile].label} ${numberText(count(pile))} รายการ`} aria-pressed={shown === pile} onClick={() => onShow(pile)}
              className={`border-t border-[#E6E9ED] py-[9px] pl-3.5 pr-1.5 text-left ${index % 3 ? 'border-l' : ''} ${press} ${shown === pile ? 'bg-[#EEF2F6]' : ''}`}>
              <span className="flex items-center gap-1.5"><i aria-hidden="true" className="size-[9px] rounded-xs" style={{ background: PILE[pile].color, border: pileBorder(pile) }} /><strong className="text-xl leading-tight tabular-nums">{numberText(count(pile))}</strong></span>
              <span className={`mt-px block text-[12.5px] leading-[1.3] ${shown === pile ? 'font-semibold' : ''}`}><PileName pile={pile} /></span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
