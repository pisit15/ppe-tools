/** The register as an Excel workbook: the rows on screen, in the same order, one column per fact so it can be filtered again. */
import type ExcelJS from 'exceljs';
import type { ChemRegisterRow } from '@/lib/types';
import { ghsName, sdsDateProblem } from './register';
import { STORAGE_CLASS_SHORT } from './storage-classes';
import { publicSdsUrl } from './label';

const SIGNAL = { Danger: 'อันตราย', Warning: 'ระวัง', None: 'ไม่มี' };
type Column = { title: string; width: number; value: (row: ChemRegisterRow) => ExcelJS.CellValue; format?: (value: unknown) => string };
const utc = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
const COLUMNS: Column[] = [
  { title: 'บริษัท', width: 11, value: r => r.company_id.toUpperCase() },
  { title: 'รหัสเอกสาร', width: 20, value: r => r.document_code || '' },
  { title: 'สารเคมี', width: 42, value: r => r.name },
  { title: 'ชื่อทางเคมี', width: 30, value: r => r.chemical_name || '' },
  { title: 'ส่วนประกอบ', width: 48, value: r => r.parts.map(p => [p[0], p[1] && `CAS ${p[1]}`, p[2]].filter(Boolean).join(' ')).join('\n') },
  { title: 'CAS', width: 14, value: r => r.cas_no || '' },
  { title: 'UN', width: 9, value: r => r.un_no || '' },
  { title: 'ผู้ผลิต', width: 34, value: r => r.supplier || '' },
  { title: 'สัญลักษณ์ GHS', width: 26, value: r => r.ghs_pictograms.map(ghsName).join(', ') },
  { title: 'คำสัญญาณ', width: 12, value: r => r.signal_word ? SIGNAL[r.signal_word] : '' },
  { title: 'รหัส H', width: 24, value: r => r.h_codes.join(', ') },
  { title: 'ประเภทจัดเก็บ', width: 13, value: r => r.storage_class || '' },
  { title: 'ชื่อประเภทจัดเก็บ', width: 24, value: r => r.storage_class ? STORAGE_CLASS_SHORT[r.storage_class] : '' },
  { title: 'พื้นที่เก็บ', width: 26, value: r => r.area_name || '' },
  { title: 'จุดเก็บ', width: 18, value: r => r.storage_location || '' },
  { title: 'ปริมาณ', width: 11, value: r => r.quantity, format: v => Number.isInteger(v) ? '#,##0' : '#,##0.######' }, // one format for both would show 200 as "200."
  { title: 'หน่วย', width: 10, value: r => r.unit || '' },
  { title: 'ใช้ทำอะไร / แผนกที่ใช้', width: 24, value: r => r.usage_purpose || '' },
  { title: 'วันที่ SDS (ค.ศ.)', width: 16, value: r => sdsDateProblem(r.sds_revision_date) ? r.sds_revision_date || '' : utc(r.sds_revision_date!), format: () => 'dd/mm/yyyy' },
  { title: 'SDS', width: 14, value: r => r.has_sds ? { text: 'เปิด SDS', hyperlink: publicSdsUrl(r.id) } : 'ไม่มี' },
];

export async function registerWorkbook(rows: ChemRegisterRow[], heading: string) {
  const Excel = (await import('exceljs')).default;
  const book = new Excel.Workbook();
  book.creator = 'EA SHE Tools';
  const sheet = book.addWorksheet('ทะเบียนสารเคมี', { views: [{ state: 'frozen', xSplit: 3, ySplit: 2 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '2:2' } });
  const font = { name: 'Tahoma', size: 10 };
  sheet.getCell(1, 1).value = heading;
  sheet.getCell(1, 1).font = { ...font, size: 13, bold: true, color: { argb: 'FF3C0366' } };
  sheet.getRow(1).height = 24;
  const head = sheet.getRow(2);
  COLUMNS.forEach((column, i) => {
    sheet.getColumn(i + 1).width = column.width;
    const cell = head.getCell(i + 1);
    cell.value = column.title;
    cell.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6E11B0' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  head.height = 26;
  for (const row of rows) {
    const line = sheet.addRow([]);
    COLUMNS.forEach((column, i) => {
      const cell = line.getCell(i + 1);
      cell.value = column.value(row);
      cell.font = column.title === 'SDS' && row.has_sds ? { ...font, underline: true, color: { argb: 'FF6E11B0' } } : font;
      cell.alignment = { vertical: 'top', wrapText: true };
      if (column.format && cell.value !== '' && typeof cell.value !== 'string') cell.numFmt = column.format(cell.value);
    });
  }
  sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: COLUMNS.length } };
  return book;
}

export async function downloadRegister(rows: ChemRegisterRow[], heading: string, filename: string) {
  const buffer = await (await registerWorkbook(rows, heading)).xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `${filename}.xlsx` });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
