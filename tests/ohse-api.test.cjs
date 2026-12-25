// The /api/ohse routes against a local PostgreSQL with the real migrations (see ohse-fixture.cjs): saving, undo, access, plan and skips.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const ts=require('typescript');
const {NextRequest,NextResponse}=require('next/server');
const {createClient}=require('@supabase/supabase-js');
const {startFixture,SERVICE_KEY}=require('./ohse-fixture.cjs');

process.env.TOOLS_SESSION_SECRET='ohse-api-test-secret';
const PORT=4333,ORIGIN='https://tools.eashe.org',root=path.join(__dirname,'..');
const client=createClient(`http://127.0.0.1:${PORT}`,SERVICE_KEY,{auth:{persistSession:false}});
const cache=new Map();
function load(relative) {
  const file=path.join(root,relative);
  if(cache.has(file))return cache.get(file);
  const mod={exports:{}};cache.set(file,mod.exports);
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const local=id=>id==='@/lib/supabase'?{getSupabaseServer:()=>client}:id==='next/server'?{NextRequest,NextResponse}:id.startsWith('@/')?load(`src/${id.slice(2)}.ts`):id.startsWith('./')?load(path.relative(root,path.join(path.dirname(file),id+'.ts'))):require(id);
  new Function('require','module','exports',code)(local,mod,mod.exports);cache.set(file,mod.exports);return mod.exports;
}
const session=load('src/lib/toolsSession.ts'),route=name=>load(`src/app/api/ohse/${name}/route.ts`);
let fx,users,admin;
before(async()=>{
  fx=await startFixture(PORT,{rows:null});
  users=Object.fromEntries((await fx.db.query('select * from company_users')).rows.map(u=>[u.username,u]));admin=(await fx.db.query('select * from admin_accounts')).rows[0];
});
after(async()=>{fx.server.close();await fx.db.close();});
const one=async(sql,params=[])=>(await fx.db.query(sql,params)).rows[0];
const section=async code=>(await one("select id from ohse_sections where company_id='amt' and code=$1",[code])).id;
const plan=async key=>(await one("select * from ohse_monitor_plan where item_key=$1 and plan_year=2026",[key]));

async function call(name,method,{query='',body,user='amt.she',origin=ORIGIN,params}={}) {
  const row=user==='admin'?admin:users[user];
  const headers={origin,host:'tools.eashe.org',...(row?{cookie:`ea_tools_session=${session.issueToolsSession(row,user==='admin'?'admin_accounts':'company_users')}`}:{}),...(body?{'content-type':'application/json'}:{})};
  const res=await route(name)[method](new NextRequest(`${ORIGIN}/api/ohse/${name}${query}`,{method,headers,...(body?{body:JSON.stringify(body)}:{})}),{params:Promise.resolve(params||{})});
  const text=await res.text();let data=null;try{data=JSON.parse(text);}catch{/* html */}
  return {status:res.status,data,text,headers:res.headers};
}
async function uploaded(name='new.pdf') {
  const r=await call('files/sign','POST',{body:{company_id:'amt',file_name:name}});assert.equal(r.status,200);
  await fetch(r.data.data.signedUrl,{method:'PUT',body:'%PDF-1.4 '+name});
  return {file_path:r.data.data.path,file_name:name,file_size:1,mime_type:r.data.data.mime};
}
const batch=(items,o={})=>call('documents/batch','POST',{body:{company_id:'amt',items},...o});
const counts=()=>one("select count(*)::int n,count(*) filter(where status='superseded')::int old from ohse_documents");

test('the new tables are closed to the public keys and hold the signed 2026 plan',async()=>{
  for(const role of ['anon','authenticated'])for(const table of ['ohse_monitor_plan','ohse_monitor_skips']){
    await fx.db.exec(`set role ${role}`);await assert.rejects(fx.db.query(`select * from ${table}`),/permission denied/);await fx.db.exec('reset role');
  }
  const rls=(await fx.db.query("select relrowsecurity r from pg_class where relname in ('ohse_monitor_plan','ohse_monitor_skips')")).rows;assert.deepEqual(rls,[{r:true},{r:true}]);
  assert.equal((await one('select count(*)::int n from ohse_monitor_plan')).n,10);assert.ok((await plan('wastewater')).source_document_id);
  for(const [sql,why] of [["update ohse_monitor_plan set months='{2}' where item_key='wastewater'",/check/],["update ohse_monitor_plan set months='{13}' where item_key='soil'",/check/],["update ohse_monitor_plan set frequency='daily' where item_key='soil'",/check/],["insert into ohse_monitor_skips(company_id,plan_id,period,reason) select 'amt',id,'2026-13','other' from ohse_monitor_plan limit 1",/check/]])await assert.rejects(fx.db.query(sql),why);
});
test('workspace: one answer, leftovers left out, other companies refused',async()=>{
  const r=await call('workspace','GET',{query:'?company=amt'}),w=r.data.data;
  assert.equal(r.status,200);assert.equal(w.documents.length,14);assert.ok(w.documents.every(d=>d.file_path));assert.equal(w.plan.length,10);assert.equal(w.sds_count,2);assert.equal(w.has_access_code,false);
  for(const [user,status] of [['aab.she',403],['amt.ppe',403],[null,401]])assert.equal((await call('workspace','GET',{query:'?company=amt',user})).status,status,String(user));
  assert.deepEqual((await call('workspace','GET',{user:'aab.she'})).data.data.sections,[]);assert.equal((await call('workspace','GET',{user:'admin'})).data.data.sections.length>40,true);
});
test('workspace reads past 1,000 rows',async()=>{
  const id=await section('9.4');
  await fx.db.query("insert into ohse_documents(company_id,section_id,title,file_path,file_size,source_ref,sort_order) select 'amt',$1,'bulk '||g,'amt/b.pdf',1,'bulk'||g,500 from generate_series(1,1100) g",[id]);
  const w=(await call('workspace','GET',{query:'?company=amt'})).data.data;assert.equal(w.documents.length,1114);assert.equal(new Set(w.documents.map(d=>d.id)).size,1114);
  await fx.db.query("delete from ohse_documents where title like 'bulk %'");
});
test('several files at once: saved together, the replaced version is kept, undo puts everything back',async()=>{
  const before=await counts(),old=await one("select * from ohse_documents where doc_no='ALP-HSE-004' and file_path is not null"),water=await section('5.1.1');
  const items=[{section_id:water,title:'260903 Waste Water Analysis Result',doc_date:'2026-09-03',result:'pass',...await uploaded('260903.pdf')},{section_id:old.section_id,doc_no:'ALP-HSE-004',title:'Permit to work',revision:'C',replaces_id:old.id,...await uploaded('c.pdf')}];
  const r=await batch(items);assert.equal(r.status,201);assert.equal(r.data.data.length,2);
  const saved=r.data.data.find(d=>d.revision==='C');assert.equal(saved.created_by,'สมใจ SHE');assert.equal(saved.source,'manual');assert.ok(saved.file_size>1,'size comes from storage, not from the browser');
  const kept=await one('select status,superseded_by from ohse_documents where id=$1',[old.id]);assert.deepEqual(kept,{status:'superseded',superseded_by:saved.id});assert.deepEqual(await counts(),{n:before.n+2,old:before.old+1});
  const ids=r.data.data.map(d=>d.id);
  assert.equal((await call('documents/undo','POST',{body:{company_id:'amt',ids},user:'amt.other'})).status,409,'only the person who added them');
  assert.equal((await call('documents/undo','POST',{body:{company_id:'amt',ids:[old.id]}})).status,409,'never an older row');
  assert.equal((await call('documents/undo','POST',{body:{company_id:'amt',ids}})).status,200);
  assert.deepEqual(await counts(),before);assert.deepEqual(await one('select status,superseded_by from ohse_documents where id=$1',[old.id]),{status:'current',superseded_by:null});assert.equal(fx.files.size,0,'the files are gone too');
});
test('a batch with one bad row saves nothing',async()=>{
  const before=await counts(),ok={section_id:await section('5.1.1'),title:'x',result:'pass',...await uploaded('x.pdf')},old=(await one("select id from ohse_documents where doc_no='ALP-HSE-003'")).id;
  const bad=[[{...ok,section_id:await section('7')},400],[{...ok,file_path:'amt/2026/missing.pdf'},400],[{...ok,file_path:'aab/2026/x.pdf'},400],[{...ok,title:' '},400],[{...ok,section_id:'nope'},400],[{...ok,result:'maybe'},400],[{...ok,replaces_id:'00000000-0000-4000-8000-000000000000'},409]];
  for(const [row,status] of bad)assert.equal((await batch([ok,row])).status,status,JSON.stringify(row).slice(0,80));
  assert.equal((await batch([{...ok,replaces_id:old},{...ok,replaces_id:old}])).status,400,'two files for the same document');
  assert.equal((await batch([])).status,400);assert.equal((await batch([ok],{user:'aab.she'})).status,403);assert.equal((await batch([ok],{origin:'https://evil.example'})).status,403);
  assert.deepEqual(await counts(),before);
});
test('deleting the newest version brings the one before back; deleting one in between keeps the chain',async()=>{
  const first=await one("select id,section_id from ohse_documents where doc_no='ALP-HSE-003'"),make=async(replaces_id,revision)=>(await batch([{section_id:first.section_id,title:'Emergency plan',revision,replaces_id,...await uploaded(revision+'.pdf')}])).data.data[0].id;
  const e=await make(first.id,'E'),f=await make(e,'F'),state=async id=>one('select status,superseded_by from ohse_documents where id=$1',[id]),drop=id=>call('documents/[id]','DELETE',{query:'?company=amt',params:{id}});
  assert.equal((await drop(e)).status,200);assert.deepEqual(await state(first.id),{status:'superseded',superseded_by:f});
  assert.equal((await drop(f)).status,200);assert.deepEqual(await state(first.id),{status:'current',superseded_by:null});
});
test('rounds not measured: recorded once per month, reason needed, taken back',async()=>{
  const p=await plan('stack'),post=(o,u)=>call('monitor/skips','POST',{body:{company_id:'amt',plan_id:p.id,period:'2026-02',reason:'no_production',...o},...u}),n=async()=>(await one('select count(*)::int n from ohse_monitor_skips')).n;
  assert.equal((await post({})).status,201);assert.equal((await post({reason:'other',note:'เครื่องเสีย'})).status,201);assert.equal(await n(),1);
  assert.deepEqual(await one('select reason,note,created_by from ohse_monitor_skips'),{reason:'other',note:'เครื่องเสีย',created_by:'สมใจ SHE'});
  for(const o of [{reason:'other'},{reason:'x'},{period:'2026-2'},{period:'2025-02'}])assert.equal((await post(o)).status,400,JSON.stringify(o));
  assert.equal((await post({plan_id:'00000000-0000-4000-8000-000000000000'})).status,404);assert.equal((await post({},{user:'aab.she'})).status,403);
  assert.equal((await post({company_id:'aab'},{user:'aab.she'})).status,404,'a plan of another company is not found');
  assert.equal((await call('monitor/skips','DELETE',{query:`?company=amt&plan_id=${p.id}&period=2026-02`})).status,200);assert.equal(await n(),0);
});
test('plan of a year: changed in place, copied to a new year with its words, items can leave it',async()=>{
  const rows=(await fx.db.query('select * from ohse_monitor_plan order by sort_order')).rows,items=rows.map(({item_key,section_id,title,frequency,months})=>({item_key,section_id,title,frequency,months}));
  const put=(year,list,o={})=>call('monitor/plan','PUT',{body:{company_id:'amt',year,items:list},...o}),words=async y=>(await one("select match_words,source_document_id,months from ohse_monitor_plan where item_key='retention-pond' and plan_year=$1",[y]));
  assert.equal((await put(2027,[...items,{item_key:'5.2.1',section_id:await section('5.2.1'),title:'แสง',frequency:'months',months:[6]}])).status,200);
  assert.equal((await one('select count(*)::int n from ohse_monitor_plan where plan_year=2027')).n,11);assert.deepEqual(await words(2027),{match_words:['retention'],source_document_id:null,months:[]});
  const before=await plan('soil');assert.equal((await put(2026,items.map(i=>i.item_key==='soil'?{...i,months:[6]}:i.item_key==='noise'?{...i,frequency:null,months:[]}:i))).status,200);
  const soil=await plan('soil');assert.deepEqual([soil.id,soil.months,soil.source_document_id],[before.id,[6],before.source_document_id]);assert.equal(await plan('noise'),undefined);
  for(const bad of [[{...items[0],frequency:'months',months:[]}],[{...items[0],frequency:'daily'}],[{...items[0],section_id:await section('7.2')}],[items[0],items[0]],[]])assert.equal((await put(2026,bad)).status,400);
  assert.equal((await put(1999,items)).status,400);assert.equal((await put(2026,items,{user:'aab.she'})).status,403);
});
test('order of categories: only brothers, only the own company',async()=>{
  const ids=(await fx.db.query("select id from ohse_sections where code in ('7.1','7.2','7.3') order by sort_order")).rows.map(r=>r.id).reverse();
  const patch=(list,o={})=>call('sections/order','PATCH',{body:{company_id:'amt',ids:list},...o});
  assert.equal((await patch(ids)).status,200);assert.deepEqual((await fx.db.query("select code from ohse_sections where code in ('7.1','7.2','7.3') order by sort_order")).rows.map(r=>r.code),['7.3','7.2','7.1']);
  assert.equal((await patch([ids[0],await section('8.1')])).status,409);assert.equal((await patch(ids,{user:'aab.she'})).status,403);
});
test('opening a file: straight to a short-lived address, its own name when downloaded, a readable page when it cannot',async()=>{
  const d=await one("select id,file_name from ohse_documents where doc_no='AHS-005'"),open=(q,o)=>call('files/open','GET',{query:q,...o});
  const r=await open(`?company=amt&id=${d.id}`);assert.equal(r.status,302);assert.match(r.headers.get('location'),/\/storage\/v1\/object\/sign\/ohse-docs\/amt\//);assert.doesNotMatch(r.headers.get('location'),/download/);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.equal(new URL((await open(`?company=amt&id=${d.id}&download=1`)).headers.get('location')).searchParams.get('download'),d.file_name);
  const left=await one("select id from ohse_documents where file_path is null"),none=await open(`?company=amt&id=${left.id}`);assert.equal(none.status,404);assert.match(none.text,/ยังไม่มีไฟล์/);
  assert.equal((await open(`?company=amt&id=${d.id}`,{user:'aab.she'})).status,403);assert.equal((await open(`?company=aab&id=${d.id}`,{user:'aab.she'})).status,404);assert.equal((await open('?company=amt&id=1')).status,400);assert.equal((await open(`?company=amt&id=${d.id}`,{user:null})).status,401);
});
test('category pictures: staff of AMT only, never kept by the browser',async()=>{
  const r=await call('covers','GET');assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/webp');assert.match(r.headers.get('cache-control'),/no-store/);
  assert.equal((await call('covers','GET',{user:'aab.she'})).status,403);assert.equal((await call('covers','GET',{user:null})).status,401);
});
