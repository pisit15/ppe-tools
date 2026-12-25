import { ghsPictogram } from './ghs';
import { LABEL_PPE, ppeFile } from './ppe';
import { labelLayout, labelProblems, type LabelDraft, type LabelOptions } from './label';

const DPI = 300;
const PX_PER_MM = DPI / 25.4;
const PT_TO_MM = 25.4 / 72;
const FONT = 'ChemicalLabelThai';
type TextRun = { text: string; x: number; y: number; pt: number; bold: boolean; color: string };
export interface RenderedLabel { image: string; width: number; height: number; requiredHeight: number; lines: string[]; qr?: { x: number; y: number; size: number; url: string } }

async function labelFont() {
  try {
    const fonts = await Promise.all([document.fonts.load(`400 12px ${FONT}`), document.fonts.load(`700 12px ${FONT}`)]);
    if (fonts.some(f => f.length === 0)) throw new Error('Font unavailable');
  } catch {
    throw new Error('โหลดแบบอักษรไทยไม่สำเร็จ กรุณาลองใหม่');
  }
}

function loadImage(src: string, kind = 'GHS'): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`โหลดสัญลักษณ์ ${kind} ไม่สำเร็จ กรุณาลองใหม่`));
    img.src = src;
  });
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const wordSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
  const graphemeSegmenter = new Intl.Segmenter('th', { granularity: 'grapheme' });
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const { segment } of wordSegmenter.segment(paragraph)) {
      if (ctx.measureText(line + segment).width <= maxWidth) { line += segment; continue; }
      if (line.trim()) lines.push(line.trimEnd());
      line = segment.trimStart();
      if (ctx.measureText(line).width <= maxWidth) continue;
      let part = '';
      for (const { segment: glyph } of graphemeSegmenter.segment(line)) {
        if (part && ctx.measureText(part + glyph).width > maxWidth) { lines.push(part); part = ''; }
        part += glyph;
      }
      line = part;
    }
    if (line.trim()) lines.push(line.trimEnd());
  }
  return lines;
}

/** Height in mm that this text needs at the chosen width, worked out by the same layout that draws the label. */
export const measureChemicalLabel = async (draft: LabelDraft, options: LabelOptions) => (await layOutLabel(draft, options, true)).requiredHeight;
/** Canvas uses the browser's Thai shaping at 300 DPI. Preview and PDF share the exact same image. */
export const renderChemicalLabel = (draft: LabelDraft, options: LabelOptions) => layOutLabel(draft, options, false);
async function layOutLabel(draft: LabelDraft, options: LabelOptions, measureOnly: boolean): Promise<RenderedLabel> {
  labelLayout(options);
  const pictures = draft.pictograms.map(code => {
    const p = ghsPictogram(code);
    if (!p) throw new Error(`ไม่พบสัญลักษณ์ ${code}`);
    return p;
  });
  const equipment = (draft.ppe || []).map(code => {
    const p = LABEL_PPE.find(item => item.code === code);
    if (!p) throw new Error(`ไม่พบรูป PPE ${code}`);
    return p;
  });
  const [images, ppeImages] = await Promise.all([
    Promise.all(measureOnly ? [] : pictures.map(p => loadImage(p.file))),
    Promise.all(measureOnly ? [] : equipment.map(p => loadImage(ppeFile(p.code), 'PPE'))), labelFont(),
  ]);
  const qrCode = options.includeQr && draft.sdsUrl ? (await import('qrcode')).create(draft.sdsUrl, { errorCorrectionLevel: 'M' }) : null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('เบราว์เซอร์ไม่รองรับการสร้างฉลาก');
  const compact = options.content === 'compact';
  const inset = compact ? 3 : 4;
  const usable = options.width - inset * 2;
  const qrSize = options.qrSize ?? 16;
  if (![16, 20, 24].includes(qrSize)) throw new Error('เลือกขนาด QR Code 16, 20 หรือ 24 มม.');
  const qr = qrCode ? { x: options.width - inset - qrSize, y: inset, size: qrSize, url: draft.sdsUrl } : undefined;
  const sideQr = !!qr && usable >= qrSize + 24;
  const headerWidth = usable - (sideQr ? qrSize + 4 : 0);
  const runs: TextRun[] = [];
  let y = inset;
  function text(value: string, pt = options.fontSize, bold = false, color = '#111827', width = usable) {
    if (!value.trim()) return;
    ctx!.font = `${bold ? 700 : 400} ${pt * PT_TO_MM}px ${FONT}`;
    const lineHeight = pt * PT_TO_MM * (compact ? 1.36 : 1.48);
    for (const line of wrapText(ctx!, value, width)) {
      // Baseline leaves room for Thai ascenders and stacked tone marks.
      runs.push({ text: line, x: inset, y: y + pt * PT_TO_MM * 1.1, pt, bold, color });
      y += lineHeight;
    }
  }
  function qrCaption() {
    if (!qr) return;
    ctx!.font = `700 ${7 * PT_TO_MM}px ${FONT}`;
    const caption = 'SDS ฉบับเต็ม';
    runs.push({ text: caption, x: qr.x + (qr.size - ctx!.measureText(caption).width) / 2, y: qr.y + qr.size + 2.5, pt: 7, bold: true, color: '#111827' });
  }
  if (draft.demo) { text('ข้อมูลสาธิต', 8, true, '#92400e', headerWidth); y += 1; }
  text(draft.name, compact ? 11 : 14, true, '#111827', headerWidth);
  text(draft.identity, options.fontSize, false, '#111827', headerWidth);
  if (draft.contents) text(`ปริมาณ: ${draft.contents}`, options.fontSize, false, '#111827', headerWidth);
  y += compact ? 1 : 2;
  const pictureY = y;
  const pictureSize = 16;
  const pictureGap = 2;
  const pictureColumns = Math.max(1, Math.floor((headerWidth + pictureGap) / (pictureSize + pictureGap)));
  if (pictures.length) y += Math.ceil(pictures.length / pictureColumns) * (pictureSize + pictureGap);
  if (draft.signal === 'Danger') text('อันตราย / DANGER', compact ? 10 : 13, true, '#b91c1c', headerWidth);
  if (draft.signal === 'Warning') text('ระวัง / WARNING', compact ? 10 : 13, true, '#92400e', headerWidth);
  if (!draft.signal) text('ยังไม่ระบุคำสัญญาณ', 10, true, '#92400e', headerWidth);
  if (qr && sideQr) {
    qrCaption();
    y = Math.max(y, qr.y + qr.size + 4.5);
  }
  y += 1;
  if (draft.hazards) { if (!compact) text('ข้อความแสดงความเป็นอันตราย', options.fontSize, true); text(draft.hazards); y += 1.5; }
  if (!compact && draft.precautions) { text('ข้อควรระวัง', options.fontSize, true); text(draft.precautions); y += 1.5; }
  const ppeSize = 10;
  const ppeGap = 2;
  const showPpeCaptions = options.showPpeCaptions ?? true;
  const ppeCell = showPpeCaptions ? 20 : ppeSize;
  const ppeColumns = Math.max(1, Math.floor((usable + ppeGap) / (ppeCell + ppeGap)));
  const ppePositions: { x: number; y: number }[] = [];
  if (equipment.length) { text('PPE', 8, true, '#1762ad'); y += 1; }
  // Captions are real layout rows: reserve their height before placing the next content.
  for (let start = 0; start < equipment.length; start += ppeColumns) {
    let captionHeight = 0;
    equipment.slice(start, start + ppeColumns).forEach((p, column) => {
      const x = inset + column * (ppeCell + ppeGap);
      ppePositions.push({ x: x + (ppeCell - ppeSize) / 2, y });
      ctx.font = `400 ${7 * PT_TO_MM}px ${FONT}`;
      const captions = showPpeCaptions ? p.caption.flatMap(line => wrapText(ctx, line, ppeCell)) : [];
      captions.forEach((line, row) => runs.push({ text: line, x: x + (ppeCell - ctx.measureText(line).width) / 2,
        y: y + ppeSize + 1 + 7 * PT_TO_MM * 1.1 + row * 3.6, pt: 7, bold: false, color: '#111827' }));
      captionHeight = Math.max(captionHeight, captions.length * 3.6);
    });
    y += ppeSize + (showPpeCaptions ? 1 + captionHeight : 0) + ppeGap;
  }
  if (!compact && draft.supplier) text(`ผู้จำหน่าย: ${draft.supplier}`);
  if (draft.emergency) text(`ฉุกเฉิน: ${draft.emergency}`, options.fontSize, true);
  if (!compact && draft.extra) text(draft.extra);
  if (qr && !sideQr) {
    qr.y = y + 1;
    qrCaption();
    y = qr.y + qr.size + 4.5;
  }
  const requiredHeight = Math.ceil(y + inset);
  if (measureOnly) return { image: '', width: options.width, height: requiredHeight, requiredHeight, lines: [] };
  const height = Math.max(requiredHeight, options.height);
  // Do not allocate an unbounded bitmap for a pasted SDS. No text is silently omitted.
  if (height > 1000) throw new Error('ข้อความยาวเกินพื้นที่ฉลาก โปรดใช้ข้อความสำหรับฉลากจาก SDS');
  canvas.width = Math.ceil(options.width * PX_PER_MM);
  canvas.height = Math.ceil(height * PX_PER_MM);
  ctx.scale(PX_PER_MM, PX_PER_MM);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, options.width, height);
  ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = 0.15;
  ctx.strokeRect(0.2, 0.2, options.width - 0.4, height - 0.4);
  for (const run of runs) {
    ctx.font = `${run.bold ? 700 : 400} ${run.pt * PT_TO_MM}px ${FONT}`;
    ctx.fillStyle = run.color;
    ctx.fillText(run.text, run.x, run.y);
  }
  images.forEach((img, index) => {
    ctx.drawImage(img, inset + (index % pictureColumns) * (pictureSize + pictureGap), pictureY + Math.floor(index / pictureColumns) * (pictureSize + pictureGap), pictureSize, pictureSize);
  });
  ppeImages.forEach((img, index) => {
    ctx.drawImage(img, ppePositions[index].x, ppePositions[index].y, ppeSize, ppeSize);
  });
  if (qrCode && qr) {
    // Integer device pixels, four-module quiet zone; no interpolation of the QR modules.
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    const count = qrCode.modules.size;
    const modulePixels = Math.floor(qr.size * PX_PER_MM / (count + 8));
    const offset = (qr.size * PX_PER_MM - modulePixels * (count + 8)) / 2;
    const left = Math.round(qr.x * PX_PER_MM + offset) + 4 * modulePixels;
    const top = Math.round(qr.y * PX_PER_MM + offset) + 4 * modulePixels;
    ctx.fillStyle = '#000000';
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) {
      if (qrCode.modules.get(row, col)) ctx.fillRect(left + col * modulePixels, top + row * modulePixels, modulePixels, modulePixels);
    }
    ctx.restore();
  }
  return { image: canvas.toDataURL('image/png'), width: options.width, height, requiredHeight,
    lines: [...runs.map(r => r.text), ...(equipment.length ? [`รูป PPE: ${equipment.map(p => p.name).join(' · ')}`] : [])], qr };
}

/** Lays labels out in reading order, `options.copies` of each, on one PDF. The artwork is stored once per label. */
async function labelSheets(labels: RenderedLabel[], options: LabelOptions, title: string) {
  const layout = labelLayout(options);
  const { jsPDF } = await import('jspdf');
  const single = options.layout === 'single';
  const pdf = new jsPDF({ unit: 'mm', format: single ? [options.width, options.height] : 'a4', orientation: single ? options.width > options.height ? 'landscape' : 'portrait' : options.pageOrientation, compress: true });
  pdf.setProperties({ title, subject: 'Print at actual size (100%). Label artwork rendered at 300 DPI.', creator: 'EA SHE Tools' });
  labels.flatMap((label, n) => Array.from({ length: options.copies }, () => ({ label, alias: `chemical-label-${n}` }))).forEach(({ label, alias }, index) => {
    if (index && index % layout.perPage === 0) pdf.addPage();
    const slot = index % layout.perPage;
    const x = layout.margin + (slot % layout.columns) * (options.width + layout.gap);
    const y = layout.margin + Math.floor(slot / layout.columns) * (options.height + layout.gap);
    pdf.addImage(label.image, 'PNG', x, y, options.width, options.height, alias, 'FAST');
    if (label.qr) pdf.link(x + label.qr.x, y + label.qr.y, label.qr.size, label.qr.size, { url: label.qr.url });
  });
  return pdf;
}

export async function downloadChemicalLabel(draft: LabelDraft, options: LabelOptions) {
  labelLayout(options);
  const problems = labelProblems(draft, options);
  if (problems.length) throw new Error(problems.join(' · '));
  const rendered = await renderChemicalLabel(draft, options);
  if (rendered.requiredHeight > options.height) throw new Error(`ข้อความเกินฉลาก ต้องใช้ความสูงอย่างน้อย ${rendered.requiredHeight} มม.`);
  const pdf = await labelSheets([rendered], options, `${draft.name} - Chemical labels`);
  const filename = draft.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 90).trim() || 'chemical';
  pdf.save(`ฉลาก-${filename}-${options.width}x${options.height}mm.pdf`);
}

/**
 * Labels of several substances in one PDF. A label whose text does not fit the chosen size is never cut: it is left out
 * and named in `overflow`, so the person can print it in a larger size. Nothing is downloaded when none of them fits.
 */
export async function downloadLabelBatch(drafts: LabelDraft[], options: LabelOptions, filename: string, onProgress?: (done: number) => void) {
  const fits: RenderedLabel[] = [];
  const overflow: { name: string; requiredHeight: number }[] = [];
  for (const [index, draft] of drafts.entries()) {
    const problems = labelProblems(draft, options);
    if (problems.length) throw new Error(`${draft.name}: ${problems.join(' · ')}`);
    const rendered = await renderChemicalLabel(draft, options);
    if (rendered.requiredHeight > options.height) overflow.push({ name: draft.name, requiredHeight: rendered.requiredHeight });
    else fits.push(rendered);
    onProgress?.(index + 1);
  }
  if (fits.length) (await labelSheets(fits, options, `${filename} - Chemical labels`)).save(`${filename}.pdf`);
  return { printed: fits.length, overflow };
}
