'use client';

import type { ReactNode } from 'react';
import { VIZ } from './ui';

/**
 * Reading content is plain text with a few marks, turned into elements here (nothing is injected as HTML):
 *   # หัวข้อ   ## หัวข้อย่อย   - รายการ   1. ลำดับ   **ตัวหนา**   [ข้อความ](https://…)   ![คำอธิบาย](img:<path>)
 */
function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last = 0; let index = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] != null) out.push(<strong key={`${keyBase}-${index}`}>{match[1]}</strong>);
    else out.push(<a key={`${keyBase}-${index}`} href={match[3]} target="_blank" rel="noreferrer" className="underline" style={{ color: VIZ.primary }}>{match[2]}</a>);
    last = match.index + match[0].length; index++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function RichText({ body, images }: { body: string; images: Record<string, string> }) {
  const blocks: ReactNode[] = [];
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;
    if (!line.trim()) { i++; continue; }
    const image = line.trim().match(/^!\[([^\]\n]*)\]\(img:([A-Za-z0-9/_.-]{1,300})\)$/);
    if (image) {
      const url = images[image[2]];
      blocks.push(url
        // eslint-disable-next-line @next/next/no-img-element
        ? <figure key={key} className="my-4"><img src={url} alt={image[1]} className="max-w-full rounded-lg border border-gray-200" />{image[1] && <figcaption className="mt-1 text-xs text-gray-500">{image[1]}</figcaption>}</figure>
        : <p key={key} className="my-3 text-sm text-gray-400">[รูป: {image[1] || 'ไม่มีคำอธิบาย'}]</p>);
      i++; continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const size = heading[1].length === 1 ? 'text-xl mt-6' : heading[1].length === 2 ? 'text-lg mt-5' : 'text-base mt-4';
      blocks.push(<p key={key} role="heading" aria-level={heading[1].length + 1} className={`${size} mb-2 font-semibold`} style={{ color: VIZ.text }}>{inline(heading[2], key)}</p>);
      i++; continue;
    }
    const bullet = /^\s*[-*]\s+/; const numbered = /^\s*\d{1,2}[.)]\s+/;
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line); const mark = ordered ? numbered : bullet;
      const items: ReactNode[] = [];
      while (i < lines.length && mark.test(lines[i])) { items.push(<li key={`i${i}`}>{inline(lines[i].replace(mark, ''), `i${i}`)}</li>); i++; }
      blocks.push(ordered ? <ol key={key} className="my-3 ml-6 list-decimal space-y-1">{items}</ol> : <ul key={key} className="my-3 ml-6 list-disc space-y-1">{items}</ul>);
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3})\s+/.test(lines[i]) && !bullet.test(lines[i]) && !numbered.test(lines[i]) && !/^!\[[^\]\n]*\]\(img:/.test(lines[i].trim())) { paragraph.push(lines[i]); i++; }
    blocks.push(<p key={key} className="my-3 leading-7 whitespace-pre-line">{inline(paragraph.join('\n'), key)}</p>);
  }
  return <div className="text-[15px]" style={{ color: VIZ.text }}>{blocks}</div>;
}
