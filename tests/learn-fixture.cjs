// E-Learning test fixture: the shared local PostgREST subset (chemical-db-fixture) plus what /learn needs on top —
// the lrn_* tables from the real migration, a fuller filter set for them, and an in-memory learn-files bucket.
// Local only: in-memory PostgreSQL (PGlite), synthetic accounts, loopback services. No production credentials.
const fs = require('node:fs');
const path = require('node:path');
const { startFixture } = require('./chemical-db-fixture.cjs');
const root = path.join(__dirname, '..');

const ident = name => { if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('Unsupported identifier ' + name); return '"' + name + '"'; };
const MIME = { mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function setupLearn(db) {
  await db.exec(`
    alter table storage.buckets add column if not exists file_size_limit bigint, add column if not exists allowed_mime_types text[];
    create table if not exists training_course_master(id uuid primary key default gen_random_uuid());
    create table if not exists she_personnel(id uuid primary key default gen_random_uuid(), company_id text, full_name text, email text, is_active boolean default true);
    alter table company_users add column if not exists display_name text, add column if not exists allowed_modules text[];
    alter table tools_users add column if not exists display_name text, add column if not exists position text, add column if not exists email text, add column if not exists nickname text;
  `);
  await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/20261211090000_learn_module.sql'), 'utf8'));
  // Same password hash as the shared fixture's accounts (password: local-test-only).
  await db.exec(`
    insert into company_users (username, password, company_id, company_name, display_name, allowed_modules)
      select a.username, s.password, a.company_id, upper(a.company_id), a.display_name, a.modules
      from company_users s cross join (values
        ('amt', 'amt', 'บัญชีกลาง AMT', null::text[]),
        ('somchai', 'amt', 'สมชาย ใจดี', null::text[]),
        ('ppe-only', 'amt', 'ผู้ใช้เฉพาะ PPE', array['ppe'])
      ) a(username, company_id, display_name, modules) where s.username = 'audit-amt';
    insert into tools_users (username, password, company_id, company_name, display_name, position, email)
      select a.username, s.password, a.company_id, upper(a.company_id), a.display_name, a.position, a.email
      from company_users s cross join (values
        ('she-amt', 'amt', 'วิภา ปลอดภัย', 'จป.วิชาชีพ', 'wipa@example.test'),
        ('she-aab', 'aab', 'อนันต์ สิ่งแวดล้อม', 'เจ้าหน้าที่สิ่งแวดล้อม', 'anan@example.test')
      ) a(username, company_id, display_name, position, email) where s.username = 'audit-amt';
    insert into she_personnel (company_id, full_name, email) values ('amt', 'วิภา ปลอดภัย', 'Wipa@example.test');
    update tools_home_cards set is_visible = true where id = 'learn';
  `);
}

function learnHandler() {
  const objects = new Map();   // object path -> { body: Buffer, type }
  let columnTypes = null;      // table -> column -> udt_name
  async function types(db, table) {
    if (!columnTypes) {
      columnTypes = {};
      for (const row of (await db.query("select table_name, column_name, udt_name from information_schema.columns where table_schema = 'public' and table_name like 'lrn\\_%'")).rows)
        (columnTypes[row.table_name] ||= {})[row.column_name] = row.udt_name;
    }
    return columnTypes[table] || {};
  }
  const encode = (udt, value) => {
    if (value == null) return null;
    if (udt === 'jsonb' || udt === 'json') return JSON.stringify(value);
    if (udt && udt.startsWith('_') && Array.isArray(value)) return '{' + value.map(item => '"' + String(item).replace(/(["\\])/g, '\\$1') + '"').join(',') + '}';
    return value;
  };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,PUT,POST,OPTIONS', 'access-control-allow-headers': '*' };
  const readBody = async req => { const chunks = []; for await (const chunk of req) chunks.push(chunk); return Buffer.concat(chunks); };

  return async function handle({ req, res, url, db, json }) {
    const pathname = url.pathname;
    // ---- learn-files bucket ----
    if (pathname.startsWith('/storage/v1/')) {
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
      const uploadSign = '/storage/v1/object/upload/sign/learn-files/';
      const readSign = '/storage/v1/object/sign/learn-files';
      if (pathname.startsWith(uploadSign)) {
        const objectPath = decodeURIComponent(pathname.slice(uploadSign.length));
        if (req.method === 'POST') { json(200, { url: '/object/upload/sign/learn-files/' + objectPath + '?token=local-upload' }); return true; }
        if (req.method === 'PUT') {
          objects.set(objectPath, { body: await readBody(req), type: req.headers['content-type'] || 'application/octet-stream' });
          res.writeHead(200, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify({ Key: 'learn-files/' + objectPath })); return true;
        }
      }
      if (pathname === readSign && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        json(200, (body.paths || []).map(objectPath => objects.has(objectPath)
          ? { path: objectPath, signedURL: '/object/sign/learn-files/' + objectPath + '?token=local-read', error: null }
          : { path: objectPath, signedURL: null, error: 'Object not found' }));
        return true;
      }
      if (pathname.startsWith(readSign + '/') && req.method === 'GET') {
        const objectPath = decodeURIComponent(pathname.slice(readSign.length + 1));
        const object = objects.get(objectPath);
        if (!object) { res.writeHead(404, cors); res.end('Not found'); return true; }
        res.writeHead(200, { ...cors, 'content-type': MIME[objectPath.split('.').pop()] || object.type, 'content-length': object.body.length }); res.end(object.body); return true;
      }
      if (pathname === '/storage/v1/object/list/learn-files' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        json(200, [...objects.keys()].filter(key => key.startsWith(body.prefix + '/')).map(key => ({ name: key.slice(body.prefix.length + 1) }))); return true;
      }
      if (pathname === '/storage/v1/object/learn-files' && req.method === 'DELETE') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        for (const key of body.prefixes || []) objects.delete(key);
        json(200, []); return true;
      }
      return false;
    }
    if (pathname === '/__test/learn-objects') { json(200, [...objects.keys()]); return true; }

    // ---- lrn_* tables: PostgREST with the filters the module uses ----
    const match = pathname.match(/^\/rest\/v1\/(lrn_[a-z_]+)$/);
    if (!match) return false;
    if (req.headers.authorization !== 'Bearer local-test-service-secret') { json(403, { message: 'Test fixture requires server key' }); return true; }
    const table = match[1]; const udt = await types(db, table);
    const params = []; const predicates = [];
    const push = value => { params.push(value); return '$' + params.length; };
    for (const [key, raw] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(key)) continue;
      const dot = raw.indexOf('.'); const op = raw.slice(0, dot); const value = raw.slice(dot + 1);
      const column = ident(key);
      if (op === 'eq') predicates.push(`${column} = ${push(value)}`);
      else if (op === 'neq') predicates.push(`${column} <> ${push(value)}`);
      else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') predicates.push(`${column} ${{ gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} ${push(value)}`);
      else if (op === 'ilike') predicates.push(`${column} ilike ${push(value)}`);
      else if (op === 'is') { if (!['null', 'true', 'false'].includes(value)) throw new Error('Unsupported is.' + value); predicates.push(`${column} is ${value}`); }
      else if (op === 'in') predicates.push(`${column} in (${value.slice(1, -1).split(',').filter(Boolean).map(item => push(item.replace(/^"|"$/g, ''))).join(',') || 'null'})`);
      else throw new Error('Unsupported filter ' + raw);
    }
    const where = predicates.length ? ' where ' + predicates.join(' and ') : '';
    const select = (url.searchParams.get('select') || '*').split(',').map(item => item.trim());
    const columns = select.includes('*') ? '*' : select.map(ident).join(',');
    const prefer = String(req.headers.prefer || '');
    let rows;
    if (req.method === 'GET') {
      const spec = url.searchParams.get('order');
      const order = spec ? ' order by ' + spec.split(',').map(item => { const [name, dir] = item.split('.'); return ident(name) + (dir === 'desc' ? ' desc' : ' asc'); }).join(',') : '';
      const limit = Number(url.searchParams.get('limit') || 1000); const offset = Number(url.searchParams.get('offset') || 0);
      // The real API never returns more than 1,000 rows a call; keep that so paging is exercised.
      rows = (await db.query(`select ${columns} from ${ident(table)}${where}${order} limit ${Math.min(limit, 1000)} offset ${offset}`, params)).rows;
    } else if (req.method === 'DELETE') {
      rows = (await db.query(`delete from ${ident(table)}${where} returning ${columns}`, params)).rows;
    } else {
      const body = JSON.parse((await readBody(req)).toString() || '{}');
      if (req.method === 'POST') {
        const list = Array.isArray(body) ? body : [body];
        if (!list.length) { json(201, []); return true; }
        const keys = Object.keys(list[0]);
        const values = list.map(row => '(' + keys.map(key => push(encode(udt[key], row[key] === undefined ? null : row[key]))).join(',') + ')').join(',');
        const conflict = url.searchParams.get('on_conflict');
        const targets = conflict ? conflict.split(',').map(item => item.trim()) : [];
        const upsert = conflict && prefer.includes('resolution=merge-duplicates')
          ? ` on conflict (${targets.map(ident).join(',')}) do update set ${keys.filter(key => !targets.includes(key)).map(key => `${ident(key)} = excluded.${ident(key)}`).join(',')}` : '';
        rows = (await db.query(`insert into ${ident(table)} (${keys.map(ident).join(',')}) values ${values}${upsert} returning ${columns}`, params)).rows;
      } else if (req.method === 'PATCH') {
        const set = Object.entries(body).map(([key, value]) => `${ident(key)} = ${push(encode(udt[key], value))}`).join(',');
        rows = (await db.query(`update ${ident(table)} set ${set}${where} returning ${columns}`, params)).rows;
      } else { json(405, { message: 'Unsupported method' }); return true; }
    }
    if (String(req.headers.accept || '').includes('application/vnd.pgrst.object+json')) {
      if (rows.length !== 1) { json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows` }); return true; }
      json(req.method === 'POST' ? 201 : 200, rows[0]); return true;
    }
    if (req.method !== 'GET' && !prefer.includes('return=representation')) { res.writeHead(req.method === 'POST' ? 201 : 204); res.end(); return true; }
    json(req.method === 'POST' ? 201 : 200, rows); return true;
  };
}

/** Starts the fixture on a loopback port. Returns { db, server } like startFixture. */
async function startLearnFixture(port = 4331) {
  return startFixture(port, { setup: setupLearn, handle: learnHandler() });
}

module.exports = { startLearnFixture, setupLearn };
