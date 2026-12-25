'use client';

import { useEffect, useRef, useState } from 'react';
import type { DocView } from '@/lib/ohse/model';
import { fileKind } from './tables';
import css from '../ohse.module.css';

/** Address that goes straight to the file; it checks the login each time, so it never goes stale. */
export const fileHref = (company: string, d: DocView, download = false) => `/api/ohse/files/open?company=${company}&id=${d.id}${download ? '&download=1' : ''}`;
export const opensInBrowser = (d: DocView) => ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(d.ext);

const PHONE_PREVIEW_BYTES = 12 * 1024 * 1024;

/** First page drawn on the page itself, for browsers that cannot show a PDF inside another page (phones, Android tablets). */
function FirstPage({ src }: { src: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [pages, setPages] = useState(0);
  useEffect(() => {
    let live = true, stop: (() => void) | null = null;
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        if (!live) return;
        const task = pdfjs.getDocument({ url: src, disableAutoFetch: true });
        stop = () => { void task.destroy(); };
        const doc = await task.promise, page = await doc.getPage(1);
        if (!live || !box.current) return;
        const width = box.current.clientWidth, ratio = Math.min(window.devicePixelRatio || 1, 2.5), base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: (width / base.width) * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width; canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
        if (!live || !box.current) return;
        box.current.replaceChildren(canvas);
        setPages(doc.numPages); setState('ready');
      } catch { if (live) setState('failed'); }
    })();
    return () => { live = false; stop?.(); };
  }, [src]);
  return (
    <>
      {state !== 'ready' && <div className={css.fileCard}><span className={css.fileKind}>PDF</span><span className={css.mute}>{state === 'loading' ? 'กำลังโหลด…' : 'แสดงตัวอย่างไม่ได้ กดเปิดเต็มจอ'}</span></div>}
      <div ref={box} />
      {pages > 1 && <p className={css.mute} style={{ margin: '8px 0 0', textAlign: 'center', fontSize: 13 }}>หน้า 1 จาก {pages} กดเปิดเต็มจอเพื่ออ่านทั้งหมด</p>}
    </>
  );
}

export function Preview({ doc, company, phone }: { doc: DocView; company: string; phone: boolean }) {
  const src = fileHref(company, doc), name = doc.row.file_name || doc.row.title;
  const card = (note: string) => <div className={css.fileCard}><span className={css.fileKind}>{doc.hasFile ? fileKind(doc) : doc.row.link_url ? 'ลิงก์' : 'ยังไม่มีไฟล์'}</span><span>{name}</span><span className={css.mute} style={{ fontSize: 13 }}>{note}</span></div>;
  if (!doc.hasFile) return card(doc.row.link_url ? doc.row.link_url : doc.row.file_name ? 'ไฟล์นี้ย้ายมาจากระบบเดิมไม่ได้ ต้องแนบใหม่' : 'กด แนบไฟล์ เพื่อเพิ่มไฟล์');
  if (doc.ext === 'pdf') {
    if (!phone && navigator.pdfViewerEnabled !== false) return <iframe key={doc.id} src={`${src}#toolbar=0&navpanes=0&view=FitH`} title={`ไฟล์ ${name}`} />;
    return Number(doc.row.file_size) > PHONE_PREVIEW_BYTES ? card('ไฟล์ใหญ่ กดเปิดเต็มจอเพื่ออ่าน') : <FirstPage key={doc.id} src={src} />;
  }
  // eslint-disable-next-line @next/next/no-img-element -- a private file behind a login, not an asset Next can resize
  if (opensInBrowser(doc)) return <img key={doc.id} src={src} alt={name} />;
  return card(`ไฟล์ ${fileKind(doc)} ต้องดาวน์โหลดไปเปิด`);
}
