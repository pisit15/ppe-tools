const fs = require("node:fs"),
  path = require("node:path"),
  Module = require("node:module"),
  ts = require("typescript");
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:4321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "local-test-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "local-test-service-secret";
process.env.TOOLS_SESSION_SECRET = "local-test-session-secret";
const cache = new Map();
function load(file) {
  const filename = path.join(__dirname, "..", file);
  if (cache.has(filename)) return cache.get(filename).exports;
  const m = new Module(filename, module);
  m.paths = Module._nodeModulePaths(path.dirname(filename));
  cache.set(filename, m);
  const native = m.require.bind(m);
  m.require = (p) =>
    p.startsWith("@/")
      ? load("src/" + p.slice(2) + ".ts")
      : p.startsWith(".") &&
          fs.existsSync(path.resolve(path.dirname(filename), p) + ".ts")
        ? load(
            path.relative(
              path.join(__dirname, ".."),
              path.resolve(path.dirname(filename), p) + ".ts",
            ),
          )
        : native(p);
  m._compile(
    ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    filename,
  );
  return m.exports;
}
async function setup(db) {
  // Same id types as production: integers for company_users/admin_accounts, uuid for tools_users.
  await db.exec(`
    alter table company_users drop column id; alter table company_users add column id serial primary key;
    alter table admin_accounts drop column id; alter table admin_accounts add column id serial primary key;
    alter table tools_users add column display_name text;
  `);
  await db.exec(
    "create table ppe_products(id uuid primary key default gen_random_uuid(),company_id text,name text);insert into ppe_products(company_id,name) values ('amt','Test PPE');",
  );
  await db.exec(
    fs.readFileSync(
      path.join(
        __dirname,
        "../supabase/migrations/20261015063802_work_permit.sql",
      ),
      "utf8",
    ),
  );
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261015090322_permit_requester_types.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261102063005_permit_amt_v2.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261225120000_permit_board.sql'), 'utf8'));
  // Only the visitor columns the permit module reads. Dates are text here because the emulator returns raw rows.
  await db.exec(`
    create table visitor_company_options(company_id text primary key, areas text[] not null default '{}');
    create table visitor_requests(id uuid primary key default gen_random_uuid(), company_id text, status text, purpose text, visitor_company text, arrival_date text, time_from time, time_to time, work_areas text[], work_area_detail text default '', informer_phone text default '');
    create table visitor_persons(id uuid primary key default gen_random_uuid(), request_id uuid references visitor_requests(id), seq int, name text, detail text default '');
    insert into visitor_company_options values ('amt', array['FB01 ชั้น 1','FB01 ชั้น 2','อาคาร UT','อาคาร Warehouse ใหม่','ESS','อื่น ๆ']);
  `);
  const bcrypt = require("bcryptjs");
  const hash = await bcrypt.hash("local-test-only", 4);
  for (const [username, id] of [
    ["permit-owner", 101],
    ["permit-safety", 102],
  ])
    await db.query(
      "insert into company_users(id,username,password,company_id,company_name) values ($1,$2,$3,$4,$5)",
      [id, username, hash, "amt", "AMT"],
    );
  await db.query(
    "insert into wp_members(company_id,actor_key,display_name,role) values ('amt','company_users:101','เจ้าของพื้นที่ทดสอบ','area_owner'),('amt','company_users:102','จป. ทดสอบ','safety')",
  );
}
module.exports = { load, setup };
