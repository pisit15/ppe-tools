// How the browser tests find their way around the register page.
const { expect } = require('@playwright/test');
/** The table row of a substance. */
const rowOf = (page, name) => page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) });
/** Opens the detail panel of a substance and returns it. The links to the form, label, poster and laws are in there. */
async function openSubstance(page, name) {
  const panel = page.locator('#chemical-detail');
  const button = rowOf(page, name).getByRole('button', { name, exact: true });
  await expect(button).toBeVisible();
  if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
  await expect(panel.getByRole('heading', { name, exact: true })).toBeVisible();
  // The development server can lose a click on a link while it is still compiling the routes the panel asked for.
  await expect(panel.getByText(/^กำลัง(โหลดรายละเอียด|ตรวจบัญชีกฎหมาย)$/)).toHaveCount(0, { timeout: 60000 });
  return panel;
}
/** One of the "ยังขาด" chips, by its label. */
const gapChip = (page, label) => page.getByRole('group', { name: 'ข้อมูลที่ยังขาด' }).getByRole('button', { name: new RegExp(`^${label} \\d+$`) });
/** What GET /api/chemical/substances?view=register answers for a record, for tests that stand in for the API. */
const registerRow = record => ({ document_code: null, chemical_name: null, cas_no: null, un_no: null, supplier: null, usage_purpose: null, physical_state: null, ghs_pictograms: [], signal_word: null, h_codes: [],
  storage_class: null, storage_area_id: null, storage_location: null, quantity: null, unit: null, sds_revision_date: null, is_demo: false, created_at: record.updated_at, ...record,
  area_name: null, has_sds: !!(record.sds_url || record.sds_file_path), parts: (record.components || []).map(c => [c.name, c.cas_no || '', c.concentration_text || '']), suggested_class: null, label_ready: true });
module.exports = { rowOf, openSubstance, gapChip, registerRow };
