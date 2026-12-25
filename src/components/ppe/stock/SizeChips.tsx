import type { StockItem } from '@/lib/ppe-stock';
import { PILE, press } from './look';
import { numberText, unitText } from './text';

/** The sizes of a model with what is left of each, coloured by pile. Pressing one opens it. */
export default function SizeChips({ items, openId, onOpen }: { items: StockItem[]; openId: string; onOpen: (id: string) => void }) {
  return (
    <div role="group" aria-label="ไซซ์" className="flex flex-wrap gap-[3px]">
      {items.map(item => {
        const left = item.pile === 'never' ? 'ยังไม่เคยรับเข้า' : `เหลือ ${numberText(item.stock)} ${unitText(item.product.unit)} ${PILE[item.pile].label}`;
        return (
          <button key={item.id} type="button" aria-label={`ไซซ์ ${item.size || 'ไม่ระบุ'} ${left}`} aria-pressed={item.id === openId} onClick={() => onOpen(item.id)}
            className={`min-h-11 min-w-10 rounded-[5px] border px-1 py-0.5 text-center leading-tight md:min-h-0 md:min-w-9 ${press}`}
            style={{ background: PILE[item.pile].bg, color: PILE[item.pile].ink, borderColor: item.pile === 'never' || item.pile === 'idle' ? '#DDE1E6' : 'transparent', boxShadow: item.id === openId ? '0 0 0 2px #1F2A37' : undefined }}>
            <span className="block text-xs text-[#39424E]">{item.size || '–'}</span>
            <strong className="block text-[13px] font-semibold tabular-nums">{item.pile === 'never' ? '–' : numberText(item.stock)}</strong>
          </button>
        );
      })}
    </div>
  );
}
