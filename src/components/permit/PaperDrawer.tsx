"use client";
import { useEffect, useRef, useState } from "react";
import type { PermitData } from "@/lib/permit/types";
import { errorText, permitApi, PermitError } from "./api";
import { Overlay, usePermitTools } from "./ui";

/** The original company form with the answers printed on it: the saved permit, or a preview of what is on the form now. */
export default function PaperDrawer({ permitId, data, onClose }: { permitId?: string; data: PermitData; onClose: () => void }) {
  const { company } = usePermitTools();
  const [pages, setPages] = useState<string[]>([]), [error, setError] = useState(""), [long, setLong] = useState(0), body = useRef<HTMLDivElement>(null);
  // Fixed when the drawer opens; changes made behind it belong to the next opening.
  const [request] = useState(() => JSON.stringify({ requestKey: "drawer", data: { ...data, forms: data.forms.map(f => ({ template: { id: f.template.id }, answers: f.answers })), attachments: [], signatures: [], events: [] } }));
  const pdfUrl = `/api/permit/permits/${permitId}/pdf?company_id=${encodeURIComponent(company)}`;
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    (async () => {
      let bytes: Uint8Array;
      if (permitId) {
        const r = await fetch(pdfUrl, { cache: "no-store" });
        if (!r.ok) throw new PermitError((await r.json().catch(() => ({}))).error || "เปิดแบบฟอร์มไม่สำเร็จ", r.status);
        bytes = new Uint8Array(await r.arrayBuffer());
      } else {
        const r = await permitApi<{ pdf: string; warnings: { reason?: string }[] }>("preview", company, "POST", JSON.parse(request));
        if (live) setLong(r.warnings.filter(w => w.reason === "overflow").length);
        bytes = Uint8Array.from(atob(r.pdf), c => c.charCodeAt(0));
      }
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const file = await pdfjs.getDocument({ data: bytes }).promise;
      for (let n = 1; n <= file.numPages && live; n++) {
        const page = await file.getPage(n), viewport = page.getViewport({ scale: 1240 / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
        const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
        if (!live || !blob) break;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        setPages(p => [...p, url]);
      }
      await file.destroy();
    })().catch(e => { if (live) setError(errorText(e)); });
    return () => { live = false; urls.forEach(u => URL.revokeObjectURL(u)); };
  }, [company, permitId, pdfUrl, request]);

  // Every source form is one page, except AHS-005 which has two. The annex follows.
  let at = 0;
  const marks = data.forms.map(f => { const page = at; at += f.template.source_code === "005" ? 2 : 1; return { label: f.template.code, page }; });
  const jump = (page: number) => body.current?.querySelectorAll("img")[page]?.scrollIntoView({ block: "start" });
  return <Overlay label="แบบฟอร์มจริง" className="wp-dr" onClose={onClose}>
    <div className="wp-dr-h">
      <div className="wp-seg" role="group" aria-label="ไปที่แบบฟอร์ม">{marks.map(m => <button type="button" key={m.label} disabled={pages.length <= m.page} onClick={() => jump(m.page)}>{m.label}</button>)}{pages.length > at && <button type="button" onClick={() => jump(at)}>ภาคผนวก</button>}</div>
      <span className="wp-grow" />
      {permitId && <a className="wp-btn sm pri" href={pdfUrl} target="_blank" rel="noopener noreferrer">พิมพ์ / PDF</a>}
      <button type="button" className="wp-btn sm" onClick={onClose}>ปิด</button>
      {!permitId && <p className="wp-note" style={{ flex: "1 1 100%" }}>ตัวอย่างจากที่กรอกไว้ตอนนี้ ยังไม่ได้ส่งขออนุมัติ{long > 0 && ` ข้อความ ${long} ช่องยาวกว่าที่ว่างในแบบ จะพิมพ์เต็มไว้ในภาคผนวก`}</p>}
    </div>
    <div className="wp-dr-b" ref={body}>
      {error && <p className="wp-err" role="alert">{error}</p>}
      {!pages.length && !error && <p className="wp-empty" role="status">กำลังเตรียมแบบฟอร์ม</p>}
      {/* eslint-disable-next-line @next/next/no-img-element -- pages are drawn in the browser */}
      {pages.map((url, i) => <img key={url} src={url} alt={`แบบฟอร์มหน้า ${i + 1}`} />)}
    </div>
  </Overlay>;
}
