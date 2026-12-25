'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { WATCH_DAYS } from '@/lib/first-aid/health-watch';
import type { FaEvent } from '@/lib/first-aid/types';
import { addDays, bangkokToday, errMsg, loadHistory, shiftPeriod } from '../../_components/fa';

type Part = { company: string; from: string; first: string | null; events: FaEvent[]; truncated: boolean };

/**
 * The records behind the report, cancelled ones included (they carry `voided`). They come in two parts: the last three
 * months first — enough for this month, the month before and the 90-day health watch — then the rest of the year in the
 * background, for the twelve-month view. Nothing waits for the second part except the pages that need it.
 */
export function useReportHistory(company: string) {
  const today = bangkokToday();
  const recentFrom = `${addDays(today, 1 - WATCH_DAYS).slice(0, 7)}-01`; const oldestFrom = `${shiftPeriod(today.slice(0, 7), -12)}-01`;
  const [recentPart, setRecent] = useState<Part | null>(null); const [olderPart, setOlder] = useState<Part | null>(null);
  const [failed, setFailed] = useState<{ company: string; msg: string } | null>(null); const [turn, setTurn] = useState(0);
  // An answer for the company shown before must never be mixed with the one shown now.
  const recent = recentPart?.company === company ? recentPart : null; const older = olderPart?.company === company ? olderPart : null;
  const needsOlder = !!recent && !older && !!recent.first && recent.first < recentFrom;

  useEffect(() => {
    if (!company) return; let stale = false;
    loadHistory(company, recentFrom, today, { voided: '1' }).then(r => { if (!stale) { setRecent({ company, ...r }); setFailed(null); } }).catch(e => { if (!stale) setFailed({ company, msg: errMsg(e, 'โหลดประวัติไม่สำเร็จ') }); });
    return () => { stale = true; };
  }, [company, recentFrom, today, turn]);
  useEffect(() => {
    if (!needsOlder) return; let stale = false;
    loadHistory(company, oldestFrom, addDays(recentFrom, -1), { voided: '1' }).then(r => { if (!stale) setOlder({ company, ...r }); }).catch(e => { if (!stale) setFailed({ company, msg: errMsg(e, 'โหลดประวัติ 12 เดือนไม่สำเร็จ') }); });
    return () => { stale = true; };
  }, [needsOlder, company, oldestFrom, recentFrom, turn]);

  const events = useMemo(() => [...(recent?.events || []), ...(older?.events || [])], [recent, older]);
  /** Call after something was saved: only the last three months can have changed, and what is shown stays until the answer is in. */
  const reload = useCallback(() => setTurn(n => n + 1), []);
  return {
    events, loaded: !!recent, /** all twelve months are in */ complete: !!recent && !needsOlder, /** `events` holds everything from this day on */ from: recent && !needsOlder ? oldestFrom : recentFrom,
    /** the company's very first record; '' = none yet */ first: recent?.first || '', truncated: !!recent?.truncated || !!older?.truncated, error: failed?.company === company ? failed.msg : '', reload,
  };
}
