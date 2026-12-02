'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import type { NotifySettings } from '@/lib/first-aid/notify';
import { FA_GREEN, VIZ, btnPrimary, btnSecondary, errMsg, manage, thaiDateTime } from './fa';

/**
 * Settings: a LINE message to chosen people each time medicine is taken. People are EA SHE Tools accounts linked to the
 * LINE OA; someone who only added the OA as a friend is not listed, because the OA cannot tell who they are.
 */
export function NotifyCard({ company, onDone }: { company: string; onDone: (type: 'success' | 'error', msg: string) => void }) {
  const [data, setData] = useState<NotifySettings | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [testFor, setTestFor] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await manage<NotifySettings>(company, { action: 'notify-load' });
      setData(r); setEnabled(r.enabled); setPeople(r.people); setLoadErr('');
    } catch (e) { setLoadErr(errMsg(e)); }
  }, [company]);
  useEffect(() => { void load(); }, [load]);

  if (loadErr) return <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 text-sm" style={{ color: VIZ.accent }}>โหลดการตั้งค่าแจ้งเตือนไม่สำเร็จ: {loadErr}</section>;
  if (!data) return null;
  const dirty = enabled !== data.enabled || people.slice().sort().join() !== data.people.slice().sort().join();
  const chosen = data.candidates.filter(c => people.includes(c.key));
  const testTarget = testFor && people.includes(testFor) ? testFor : chosen[0]?.key || '';

  async function save() {
    setBusy('save');
    try { await manage(company, { action: 'notify-save', enabled, people }); await load(); onDone('success', enabled ? `เปิดแจ้งเตือนแล้ว · ส่งถึง ${people.length} คน` : 'ปิดแจ้งเตือนแล้ว'); }
    catch (e) { onDone('error', errMsg(e)); } finally { setBusy(''); }
  }
  async function test() {
    if (!testTarget) return;
    setBusy('test');
    try {
      const r = await manage<{ ok: boolean; error: string }>(company, { action: 'notify-test', person: testTarget });
      onDone(r.ok ? 'success' : 'error', r.ok ? 'ส่งข้อความทดสอบแล้ว · ดูใน LINE' : `ส่งไม่สำเร็จ: ${r.error}`);
      await load();
    } catch (e) { onDone('error', errMsg(e)); } finally { setBusy(''); }
  }
  const toggle = (key: string) => setPeople(p => (p.includes(key) ? p.filter(k => k !== key) : [...p, key]));

  return (
    <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 space-y-3" aria-label="แจ้งเตือนการเบิกยาทาง LINE">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="flex items-center gap-2 font-semibold text-gray-900"><BellRing size={18} aria-hidden="true" />แจ้งเตือนการเบิกยาทาง LINE</h2>
          <p className="mt-0.5 text-sm text-gray-600">ทุกครั้งที่มีการเบิกยา (เจ้าหน้าที่จ่าย หรือหยิบเองผ่าน QR) บอท EA SHE CENTER ส่งข้อความหาคนที่เลือก: ยาที่เบิก ผู้เบิก และยาคงเหลือของจุดนั้น</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-900"><input type="checkbox" className="h-5 w-5" checked={enabled} onChange={e => setEnabled(e.target.checked)} />เปิดแจ้งเตือน</label>
      </div>

      <div>
        <div className="text-sm font-medium text-gray-900">ผู้รับ ({people.length})</div>
        {data.candidates.length === 0
          ? <p className="mt-1 text-sm text-gray-600">ยังไม่มีใครในบริษัทนี้ผูกบัญชีกับ LINE</p>
          : <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">{data.candidates.map(c => (
            <li key={c.key}><label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm" style={{ borderColor: people.includes(c.key) ? FA_GREEN : '#E5E7EB' }}>
              <input type="checkbox" className="h-4 w-4" checked={people.includes(c.key)} onChange={() => toggle(c.key)} />
              <span className="min-w-0 flex-1"><span className="block text-gray-900">{c.name}</span>{c.admin && <span className="block text-xs text-gray-500">ผู้ดูแลระบบกลาง</span>}</span>
            </label></li>))}</ul>}
        <p className="mt-1.5 text-xs text-gray-500">รายชื่อนี้คือคนที่ผูกบัญชี EA SHE Tools กับ LINE แล้ว · คนที่แค่ Add Friend จะยังไม่อยู่ในรายชื่อ ให้ส่งข้อความอะไรก็ได้ในแชทกับ EA SHE CENTER แล้วกดลิงก์เชื่อมบัญชีที่บอทส่งกลับมา · LINE นับโควตา 1 ข้อความต่อผู้รับ 1 คน</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary} style={{ background: FA_GREEN }} disabled={!dirty || !!busy || (enabled && people.length === 0)} onClick={() => void save()}>{busy === 'save' ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        {chosen.length > 0 && <>
          {chosen.length > 1 && <select aria-label="ส่งทดสอบถึง" className="min-h-10 rounded-lg border border-gray-300 bg-white px-2 text-sm text-gray-900" value={testTarget} onChange={e => setTestFor(e.target.value)}>{chosen.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}</select>}
          <button type="button" className={btnSecondary} disabled={!!busy} onClick={() => void test()}>{busy === 'test' ? 'กำลังส่ง…' : `ส่งทดสอบ${chosen.length === 1 ? `ถึง ${chosen[0].name}` : ''}`}</button>
        </>}
        {enabled && people.length === 0 && <span className="text-xs" style={{ color: VIZ.accent }}>เลือกผู้รับอย่างน้อย 1 คน</span>}
      </div>

      {data.recent.length > 0 && (
        <div className="border-t border-gray-100 pt-2">
          <div className="text-xs font-medium text-gray-700">ส่งล่าสุด</div>
          <ul className="mt-1 space-y-0.5 text-xs text-gray-600">{data.recent.map((r, i) => <li key={i}>{thaiDateTime(r.at)} · {r.kind === 'test' ? 'ทดสอบ' : 'เบิกยา'} · {r.target} · <span style={{ color: r.ok ? VIZ.positive : VIZ.accent }}>{r.ok ? 'ส่งแล้ว' : `ไม่สำเร็จ ${r.error}`}</span></li>)}</ul>
        </div>)}
    </section>
  );
}
