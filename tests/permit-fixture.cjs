// Local PostgREST emulator options shared by the API tests and the preview server.
// Work Permit database functions are called by name with the arguments the app sends.
const { setup } = require('./permit-helpers.cjs');
async function readJson(req) { let raw = ''; for await (const chunk of req) raw += chunk; return JSON.parse(raw || '{}'); }
async function handle({ req, url, db, json }) {
  const fn = url.pathname.match(/^\/rest\/v1\/rpc\/(wp_[a-z_]+)$/)?.[1];
  if (!fn || req.method !== 'POST') return false;
  if (req.headers.authorization !== 'Bearer local-test-service-secret') { json(403, { message: 'Test fixture requires server key' }); return true; }
  const args = Object.entries(await readJson(req));
  const sql = `select public.${fn}(${args.map(([name], i) => `${name.replace(/[^a-z_]/g, '')} => $${i + 1}`).join(',')}) as result`;
  json(200, (await db.query(sql, args.map(([, value]) => value))).rows[0].result);
  return true;
}
module.exports = { setup, handle };
