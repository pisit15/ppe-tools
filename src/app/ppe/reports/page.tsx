'use client';

export const dynamic = 'force-dynamic';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import MonthRange, { rangeText, type Range } from '@/components/ppe/report/MonthRange';
import UsageDetail from '@/components/ppe/report/UsageDetail';
import { HEAD, rowName, UsageList, UsageTable, type Picked } from '@/components/ppe/report/UsageTable';
import { button, input, press, useMedia } from '@/components/ppe/stock/look';
import { numberText } from '@/components/ppe/stock/text';
import { useCompanyNames } from '@/components/useCompanyNames';
import { monthKey } from '@/lib/ppe-order';
import { monthsBetween, usageGroups, usageRows, usageTable, usageTotals, type UsageGroup, type UsageMovement, type UsageView } from '@/lib/ppe-usage';
import type { PPEStockSummary } from '@/lib/types';

type Report = { request: string; error: string; transactions: UsageMovement[]; stocks: PPEStockSummary[]; firstDate: string | null };
const VIEWS: { key: UsageView; label: string; tell: string }[] = [
  { key: 'dept', label: 'ตามฝ่าย', tell: 'ตัวเลขคือจำนวนรายการที่เบิก กดช่องเพื่อดูว่าเบิกอะไรไปเท่าไร' },
  { key: 'product', label: 'ตามสินค้า', tell: 'ตัวเลขคือจำนวนที่เบิกตามหน่วยของสินค้า สีเข้มคือเดือนที่เบิกมากของสินค้านั้น กดช่องเพื่อดูว่าฝ่ายไหนเบิก' },
  { key: 'emp', label: 'ตามคนเบิก', tell: 'ตัวเลขคือจำนวนรายการที่เบิก กดช่องเพื่อดูว่าเบิกอะไรไปเท่าไร' },
];
const FIRST_ROWS = 30;
const fileName = (text: string) => text.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 60);

export default function PPEReportPage() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const company = (user?.role === 'admin' ? searchParams.get('company_id') || 'all' : user?.companyId) || '';
  if (!company) return <p role="status" className="py-16 text-center text-sm text-[#5B6470]">กำลังโหลดข้อมูลผู้ใช้งาน…</p>;
  return <UsageReport key={company} company={company === 'admin' ? 'all' : company} ownName={user?.companyId === company ? user.companyName : ''} />;
}

function UsageReport({ company, ownName }: { company: string; ownName: string }) {
  const everyCompany = company === 'all';
  const names = useCompanyNames(!ownName);
  const nameOf = (id: string) => names?.(id) || id.toUpperCase();
  const companyName = everyCompany ? 'ทุกบริษัท' : ownName || nameOf(company);
  const wide = useMedia('(min-width: 768px)');
  const beside = useMedia('(min-width: 1280px)');
  const [clock] = useState(() => { const now = new Date(); return { now: monthKey(now.getFullYear(), now.getMonth()), half: monthKey(now.getFullYear(), now.getMonth() - 5) }; });
  const [range, setRange] = useState<Range>({ from: clock.half, to: clock.now });
  const [view, setView] = useState<UsageView>('dept');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [all, setAll] = useState(false);

  const [attempt, setAttempt] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const request = `${range.from}/${range.to}/${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/ppe/reports?${new URLSearchParams({ company_id: company, from: range.from, to: range.to })}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error('Unable to read the report');
        setReport({ request, error: '', transactions: data.transactions, stocks: data.stocks, firstDate: data.firstDate });
      })
      .catch(() => { if (!controller.signal.aborted) setReport({ request, error: 'โหลดรายงานไม่สำเร็จ', transactions: [], stocks: [], firstDate: null }); });
    return () => controller.abort();
  }, [company, range.from, range.to, request]);
  const ready = report?.request === request;
  const { transactions, stocks } = useMemo(() => ready ? report : { transactions: [], stocks: [] }, [ready, report]);

  const months = useMemo(() => monthsBetween(range.from, range.to), [range.from, range.to]);
  const rows = useMemo(() => usageTable(transactions, stocks, range.from, range.to, view, search), [transactions, stocks, range.from, range.to, view, search]);
  const groups = useMemo(() => usageGroups(usageRows(transactions, stocks, range.from, range.to), view, search), [transactions, stocks, range.from, range.to, view, search]);
  const totals = usageTotals(groups.flatMap(group => group.rows));
  const entries = rows.reduce((sum, row) => sum + row.total.count, 0);
  const monthTotals = months.map((_, index) => rows.reduce((sum, row) => sum + row.cells[index].count, 0));
  const shownRows = all ? rows : rows.slice(0, FIRST_ROWS);
  const row = picked && rows.find(item => item.key === picked.key);
  const part: Range = picked && picked.month >= 0 ? { from: months[picked.month], to: months[picked.month] } : range;
  const partGroup = useMemo((): UsageGroup | null => {
    if (!row) return null;
    const group = usageGroups(usageRows(transactions, stocks, part.from, part.to), view, search).find(item => item.key === row.groupKey);
    return group ? { ...group, rows: row.unit ? group.rows.filter(line => line.unit === row.unit) : group.rows } : null;
  }, [row, transactions, stocks, part.from, part.to, view, search]);

  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  async function excel(list: UsageGroup[], period: Range, only = '') {
    setExporting(true);
    setExportFailed(false);
    try {
      const { usageWorkbook } = await import('@/lib/ppe-usage-export');
      const filter = [`บริษัท ${companyName}`, only && `${HEAD[view]}: ${only}`, search.trim() && `ค้นหา: ${search.trim()}`].filter(Boolean).join(' · ');
      const buffer = await usageWorkbook(list, view, period.from, period.to, filter);
      const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `PPE_${view}_${company}_${period.from}_${period.to}${only ? `_${fileName(only)}` : ''}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setExportFailed(true); } finally { setExporting(false); }
  }

  const detail = row && partGroup && (
    <UsageDetail group={partGroup} view={view} title={`${everyCompany ? `${nameOf(row.company)} ` : ''}${rowName(row, view)}`} period={rangeText(part)}
      exporting={exporting} onExcel={() => excel([partGroup], part, row.name)} onClose={() => setPicked(null)} />
  );
  // A long period does not fit: start at the latest months, the names stay in place.
  const frame = useRef<HTMLElement>(null);
  useEffect(() => { if (ready && frame.current) frame.current.scrollLeft = frame.current.scrollWidth; }, [ready, range.from, range.to, wide]);
  const table = {
    rows: shownRows, months, view, current: clock.now, picked, totals: monthTotals, companyName: everyCompany ? nameOf : undefined, detail: beside ? null : detail,
    onPick: (next: Picked) => setPicked(now => now?.key === next.key && now.month === next.month ? null : next),
  };

  return (
    <div className="mx-auto max-w-[1600px] space-y-3 text-sm text-[#1D1D1F]">
      <header className="flex flex-wrap items-center gap-2.5">
        <h1 className="mr-1.5 text-[22px] font-bold leading-10 max-md:w-full">รายงานการเบิก PPE {companyName}</h1>
        <div role="group" aria-label="แยกตาม" className="flex gap-[3px] rounded-[9px] bg-[#EEF1F4] p-[3px] max-md:w-full">
          {VIEWS.map(item => <button key={item.key} type="button" aria-pressed={view === item.key} onClick={() => { setView(item.key); setPicked(null); setAll(false); }} className={`min-h-11 rounded-[7px] px-4 font-semibold max-md:flex-1 max-md:px-1 md:min-h-[34px] ${press} ${view === item.key ? 'bg-white shadow-sm' : 'hover:bg-[#E3E7EC]'}`}>{item.label}</button>)}
        </div>
        <div className="flex flex-wrap gap-2 max-md:w-full md:ml-auto">
          <input type="search" aria-label="ค้นหาในรายงาน" placeholder={view === 'product' ? 'ค้นหาสินค้าหรือฝ่าย' : view === 'emp' ? 'ค้นหาคนหรือสินค้า' : 'ค้นหาฝ่ายหรือสินค้า'} value={search} onChange={event => { setSearch(event.target.value); setPicked(null); }} className={`${input} w-full md:w-[180px]`} />
          <MonthRange range={range} first={(ready && report.firstDate?.slice(0, 7)) || range.from} current={clock.now} onChange={next => { setRange(next); setPicked(null); }} />
          <button type="button" disabled={!ready || exporting || !rows.length} onClick={() => excel(groups, range)} className={button}><Download size={16} aria-hidden="true" />{exporting ? 'กำลังทำไฟล์…' : 'ไฟล์ Excel'}</button>
        </div>
      </header>
      {exportFailed && <p role="alert" className="rounded-lg bg-[#FBE3E2] px-4 py-2.5 text-[#B3282D]">ทำไฟล์ Excel ไม่สำเร็จ กรุณาลองอีกครั้ง</p>}

      {!ready ? <p role="status" className="py-16 text-center text-[#5B6470]">กำลังโหลดรายงาน…</p>
        : report.error ? <div role="alert" className="rounded-[10px] bg-[#FBE3E2] px-5 py-8 text-center"><p className="font-semibold text-[#B3282D]">{report.error}</p><button type="button" onClick={() => setAttempt(value => value + 1)} className={`mt-4 ${button}`}>ลองอีกครั้ง</button></div>
        : !rows.length ? <p className="rounded-[10px] border border-[#DDE1E6] px-4 py-12 text-center text-[#5B6470]">{search.trim() ? 'ไม่พบสิ่งที่ค้นหาในช่วงนี้' : `ไม่มีการเบิกในช่วง ${rangeText(range)}`}</p> : <>
          <p data-testid="usage-summary"><strong className="font-semibold">เบิก {numberText(entries)} รายการ</strong> รวม {totals.map(total => `${numberText(total.issued + total.borrowed)} ${total.unit}${total.borrowed ? ` (ยืม ${numberText(total.borrowed)})` : ''}`).join(', ')}</p>
          <p className="!mt-0.5 text-[#5B6470]">{VIEWS.find(item => item.key === view)?.tell}{!wide && months.includes(clock.now) ? ' (* ยังไม่จบเดือน)' : ''}</p>
          <div className="flex items-start gap-3.5">
            <section ref={frame} aria-label="ตารางการเบิก" className={`min-w-0 flex-1 ${wide ? 'overflow-x-auto rounded-[10px] border border-[#DDE1E6]' : ''}`}>
              {wide ? <UsageTable {...table} /> : <UsageList {...table} />}
              {rows.length > shownRows.length && <div className="p-2.5 text-center"><button type="button" onClick={() => setAll(true)} className={button}>ดูทั้งหมด {numberText(rows.length)} {view === 'product' ? 'สินค้า' : view === 'emp' ? 'คน' : 'ฝ่าย'}</button></div>}
            </section>
            {beside && detail && <aside aria-label="รายละเอียดการเบิก" className="sticky top-6 max-h-[calc(100dvh-48px)] w-[340px] shrink-0 overflow-y-auto overscroll-contain rounded-[10px] border border-[#C3CAD2] px-4 pb-4 pt-2 [scrollbar-width:thin]">{detail}</aside>}
          </div>
        </>}
    </div>
  );
}
