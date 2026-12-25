// Local PostgREST emulator options shared by the API tests and the preview server.
// Work Permit database functions are called by name with the arguments the app sends.
const { setup } = require('./permit-helpers.cjs');
async function readJson(req) { let raw = ''; for await (const chunk of req) raw += chunk; return JSON.parse(raw || '{}'); }
async function handle({ req, url, db, json }) {
  // Saved permits are large enough to arrive in pieces; without this a Thai letter cut in half is stored broken.
  req.setEncoding('utf8');
  // The shared emulator inserts one row per call; areas are added many at a time.
  if (url.pathname === '/rest/v1/wp_locations' && req.method === 'POST') {
    const body = await readJson(req), rows = [];
    try {
      await db.exec('begin');
      for (const row of Array.isArray(body) ? body : [body]) rows.push((await db.query('insert into wp_locations(company_id,name,department,area_owner,safety) values ($1,$2,$3,$4,$5) returning *', [row.company_id, row.name, row.department || '', row.area_owner, row.safety])).rows[0]);
      await db.exec('commit');
    } catch (e) { await db.exec('rollback'); json(e.code === '23505' ? 409 : 400, { message: e.message, code: e.code }); return true; }
    json(201, rows);
    return true;
  }
  const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(wp_[a-z_]+)$/)?.[1];
  if (!fn || req.method !== 'POST') return false;
  if (req.headers.authorization !== 'Bearer local-test-service-secret') { json(403, { message: 'Test fixture requires server key' }); return true; }
  const args = Object.entries(await readJson(req));
  const sql = `select public.${fn}(${args.map(([name], i) => `${name.replace(/[^a-z_]/g, '')} => $${i + 1}`).join(',')}) as result`;
  json(200, (await db.query(sql, args.map(([, value]) => value))).rows[0].result);
  return true;
}
module.exports = { setup, handle };
