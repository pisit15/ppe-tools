"use client";
import { useEffect, useRef, useState } from "react";
import { CODE_LABELS, codeOf, PERMIT_CODES, type PermitCode } from "@/lib/permit/board";
import { riskNames } from "@/lib/permit/form-meta";
import { bkkDay, shortDay } from "@/lib/permit/time";
import type { PermitRow } from "@/lib/permit/types";
import { errorText, permitApi } from "./api";
import { Icon, PATHS, usePermitTools } from "./ui";

type Sort = "no" | "title" | "area" | "kind" | "date" | "status";
const COLUMNS: [Sort, string, string][] = [["no", "เลขที่", "14%"], ["title", "งาน", "28%"], ["area", "พื้นที่", "20%"], ["kind", "ลักษณะงาน", "15%"], ["date", "วันที่", "11%"], ["status", "สถานะ", "12%"]];
type Page = { data: PermitRow[]; total: number; page: number; pageSize: number };

export default function PermitList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { company, now, today } = usePermitTools();
  const [term, setTerm] = useState(""), [query, setQuery] = useState(""), [status, setStatus] = useState<PermitCode | "">(""), [page, setPage] = useState(1);
  const [sort, setSort] = useState<{ by: Sort; desc: boolean }>({ by: "no", desc: true });
  const [result, setResult] = useState<Page | null>(null), [error, setError] = useState(""), run = useRef(0);
  useEffect(() => { const t = setTimeout(() => { setQuery(term.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [term]);
  useEffect(() => {
    const mine = ++run.current;
    permitApi<Page>(`permits?page=${page}&q=${encodeURIComponent(query)}&status=${status || "all"}&sort=${sort.by}&dir=${sort.desc ? "desc" : "asc"}`, company)
      .then(r => {
        if (mine !== run.current) return;
        // Fewer permits than before: go back to the last page there is.
        if (!r.data.length && r.total) { setPage(Math.ceil(r.total / r.pageSize)); return; }
        setResult(r); setError("");
      })
      .catch(e => { if (mine === run.current) setError(errorText(e)); });
  }, [company, page, query, status, sort]);
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  return <>
    <header className="wp-hd"><h1>ทุกใบ</h1>
      <input className="wp-in text-gray-900 placeholder:text-gray-400" type="search" aria-label="ค้นหาใบอนุญาต" placeholder="ค้นเลขที่ งาน พื้นที่ บริษัท หรือผู้ขอ" value={term} onChange={e => setTerm(e.target.value)} style={{ flex: "1 1 260px", width: "auto", maxWidth: 420 }} />
      <select className="wp-in" aria-label="สถานะ" value={status} onChange={e => { setStatus(e.target.value as PermitCode | ""); setPage(1); }} style={{ flex: "0 1 170px", width: "auto" }}><option value="">ทุกสถานะ</option>{PERMIT_CODES.map(c => <option key={c} value={c}>{CODE_LABELS[c]}</option>)}</select>
      <span className="wp-note" role="status">{result ? `${result.total.toLocaleString("th-TH")} ใบ` : ""}</span><span className="wp-grow" /><button type="button" className="wp-btn pri" onClick={onNew}><Icon d={PATHS.plus} />ขอใบอนุญาต</button></header>
    <section className="wp-card">
      {error && <p className="wp-err" role="alert">{error}</p>}
      {result && !result.data.length && <p className="wp-empty">{query || status ? "ไม่พบใบที่ค้นหา" : "ยังไม่มีใบอนุญาต"}</p>}
      {!result && !error && <p className="wp-empty">กำลังโหลด</p>}
      {result && result.data.length > 0 && <table className="wp-t stack"><thead><tr>{COLUMNS.map(([by, label, width]) => {
        const on = sort.by === by;
        return <th scope="col" key={by} style={{ width }} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}><button type="button" className="wp-sh" onClick={() => { setSort({ by, desc: on ? !sort.desc : by === "no" || by === "date" }); setPage(1); }}>{label} <span aria-hidden="true">{on ? (sort.desc ? "↓" : "↑") : ""}</span></button></th>;
      })}</tr></thead><tbody>{result.data.map(p => {
        const c = codeOf(p, now);
        return <tr key={p.id}><td>{p.permit_no || (p.status === "draft" ? "ร่าง" : p.id.slice(0, 8).toUpperCase())}</td>
          <th scope="row" className="full"><button type="button" className="wp-ttl" onClick={() => onOpen(p.id)}>{p.title || "ยังไม่ตั้งชื่องาน"}</button><span className="wp-meta">{[p.contractorName, `ผู้ขอ ${p.requester}`].filter(Boolean).join(" · ")}</span></th>
          <td>{p.location || "–"}</td><td className="h5">{riskNames(p.forms.map(f => f.code), Object.fromEntries(p.forms.map(f => [f.code, f.name]))) || "งานทั่วไป"}</td><td className="h5">{shortDay(bkkDay(p.startsAt), today)}</td>
          <td><span className={`wp-pill wp-k-${c === "cancel" || c === "lapsed" ? "done" : c}`}>{CODE_LABELS[c]}</span></td></tr>;
      })}</tbody></table>}
      {pages > 1 && <nav className="wp-pages" aria-label="หน้า"><button type="button" className="wp-btn sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>ก่อนหน้า</button><span>หน้า {page} จาก {pages}</span><button type="button" className="wp-btn sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>ถัดไป</button></nav>}
    </section>
  </>;
}
