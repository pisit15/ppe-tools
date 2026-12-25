// Local PostgreSQL (PGlite) with the real ohse migrations, plus the small part of PostgREST and Storage the /ohse routes use.
// No production data. Set OHSE_ROWS to a JSON file { sections, documents } to try the page with a copy of a register.
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const bcrypt=require('bcryptjs');
const migrations=path.join(__dirname,'../supabase/migrations');
const read=name=>fs.readFileSync(path.join(migrations,name),'utf8');
const ident=x=>{if(!/^[a-z_][a-z0-9_]*$/.test(x))throw new Error('Invalid identifier '+x);return `"${x}"`;};
const PASSWORD='local-test-password',SERVICE_KEY='local-ohse-service';

/** Register rows of the test: enough to have a plan result, a failed result, a procedure, forms, a licence and an import leftover. */
const doc=(section,file_name,extra={})=>({section,title:file_name.replace(/\.[A-Za-z0-9]+$/,''),file_name,file_path:`amt/2026/${file_name.replace(/[^A-Za-z0-9.]/g,'_')}`,file_size:120000,source:'superhuman',source_ref:`sh|${section}|${file_name}`,...extra});
const SAMPLE=[
  doc('5','2026 Amita HSE Master Plan - Environment e-sign AMT_SE-DOC-202603-0002.pdf'),
  ...['2026-08-20','2026-08-27'].map(d=>doc('5.1.1',`${d.slice(2).replace(/-/g,'')} Waste Water Analysis Result.pdf`,{doc_date:d,result:'pass'})),
  doc('5.1.1','260730 Waste Water Analysis Result.pdf',{doc_date:'2026-07-30',result:'not_pass'}),
  doc('5.1.2','260205 Surface Water Analysis Result_1-2026.pdf',{doc_date:'2026-02-05',result:'not_pass',note:'Date: 05/02/2026 · No./Year: 1/2026'}),
  doc('5.1.2','Surface Water 180523.pdf',{doc_date:'2018-05-23',result:'pass',note:'Date: 18/05/2023 · Year: 2023'}),
  doc('5.1.2','260305 Retention Pond Analysis Result_Mar 2026.pdf',{doc_date:'2026-03-05',result:'pass'}),
  doc('5.1.7','8. Aug 2026.xls',{note:'Year: 2026'}),
  doc('7.2','ALP-HSE-003 Emegency Plan Rev.D 3 Oct 2023.pdf',{doc_no:'ALP-HSE-003',title:'Emegency Plan',revision:'D',doc_date:'2023-10-03'}),
  doc('7.2','ALP-HSE-004 Permit to work Rev.B 26 Jul 2024.pdf',{doc_no:'ALP-HSE-004',title:'Permit to work',revision:'B',doc_date:'2024-07-26'}),
  doc('7.4.2','AHS-005_ใบอนุญาตขอทำงานที่ก่อให้เกิดความร้อนหรือประกายไฟ (Hot Work Permit)_Rev.D 1.pdf',{doc_no:'AHS-005',title:'ใบอนุญาตขอทำงานที่ก่อให้เกิดความร้อนหรือประกายไฟ (Hot Work Permit)'}),
  doc('7.5','ASP-HSE-002 Occupational health, Safety and Environment Handbook Rev.A.pdf',{doc_no:'ASP-HSE-002',title:'Occupational health, Safety, and Environmental Handbook',revision:'A'}),
  doc('8.1','260908-AMT-FB01-ใบอนุญาตระบายน้ำทิ้ง.pdf',{title:'ใบอนุญาตให้ระบายน้ำทิ้ง',doc_date:'2026-09-08',agency:'กรมเจ้าท่า'}),
  doc('1','ATT-HSE2026N-004 R00 OHSE policy 2026_EN.pdf',{doc_no:'ATT-HSE2026N-004',title:'Occupational health, Safety, and Environmental policy',revision:'R00',doc_date:'2026-04-01'}),
  {...doc('7.2','ALP-HSE-004 Permit to work Rev.B 26 Jul 2024.pdf',{doc_no:'ALP-HSE-004'}),file_path:null,file_size:null,source_ref:'7.2|obj:old|1.0'},
];

async function createDb({rows=process.env.OHSE_ROWS&&JSON.parse(fs.readFileSync(process.env.OHSE_ROWS,'utf8')),plan=true}={}) {
  const db=new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table tools_home_cards(id text primary key constraint tools_home_cards_id_check check(id<>''),name text,description text,is_visible boolean);
    create table company_settings(company_id text primary key,company_name text);
    create table company_users(id serial primary key,username text,password text,company_id text,company_name text,display_name text,allowed_modules text[],is_active boolean default true,created_at timestamptz default now());
    create table tools_users(id uuid primary key default gen_random_uuid(),username text,password text,company_id text,company_name text,display_name text,allowed_modules text[],is_active boolean default true,created_at timestamptz default now());
    create table admin_accounts(id serial primary key,username text,password text,display_name text,is_active boolean default true,created_at timestamptz default now());
    create table ppe_requesters(id uuid primary key default gen_random_uuid(),username text,password text,company_id text,display_name text,is_active boolean default true);
    create table chem_substances(id serial primary key,company_id text,is_active boolean default true,sds_file_path text,sds_url text);
    insert into company_settings values('amt','AMT'),('aab','AAB');
    insert into chem_substances(company_id,sds_file_path,is_active) values('amt','a.pdf',true),('amt','b.pdf',true),('amt',null,true),('amt','c.pdf',false),('aab','d.pdf',true);`);
  await db.exec(read('20261106020000_ohse_data_center.sql'));
  if(rows){
    await db.exec('delete from ohse_sections');
    for(const [table,list] of [['ohse_sections',rows.sections],['ohse_documents',rows.documents]]) {
      const ordered=table==='ohse_sections'?[...list].sort((a,b)=>a.code.split('.').length-b.code.split('.').length):list;
      await db.query(`insert into ${table} select * from json_populate_recordset(null::${table},$1::json)`,[JSON.stringify(ordered)]);
    }
  } else {
    // sub-categories that were added after the first migration
    for(const [parent,code,title,kind,visible,order] of [['7.4','7.4.1','ระบบ ISO14001 & ISO45001 (EMS & OH&S MS)','documents',true,1],['7.4','7.4.2','การขออนุญาตทำงาน (Permit to work)','documents',true,2],['8','8.1','AMT-FB01','licenses',false,1],['8','8.2','AMT-MMC','licenses',false,2]])
      await db.query("insert into ohse_sections(company_id,parent_id,code,title,kind,employee_visible,sort_order) values('amt',(select id from ohse_sections where company_id='amt' and code=$1),$2,$3,$4,$5,$6)",[parent,code,title,kind,visible,order]);
    for(const {section,...d} of SAMPLE) {
      const row={...d,company_id:'amt'},keys=Object.keys(row);
      await db.query(`insert into ohse_documents(section_id,${keys.map(ident).join(',')}) values((select id from ohse_sections where company_id='amt' and code=$1),${keys.map((_,i)=>'$'+(i+2)).join(',')})`,[section,...Object.values(row)]);
    }
  }
  if(plan)await db.exec(read('20261225110000_ohse_monitor_plan.sql'));
  const hash=await bcrypt.hash(PASSWORD,4);
  await db.query(`insert into admin_accounts(username,password,display_name) values('admin-local',$1,'ผู้ดูแลระบบ')`,[hash]);
  await db.query(`insert into company_users(username,password,company_id,company_name,display_name,allowed_modules) values('amt.she',$1,'amt','AMT','สมใจ SHE',null),('amt.other',$1,'amt','AMT','คนละคน',null),('amt.ppe',$1,'amt','AMT','เฉพาะ PPE','{ppe}'),('aab.she',$1,'aab','AAB','ทีม AAB',null)`,[hash]);
  await db.exec('grant usage on schema public to service_role; grant select on company_users,tools_users,admin_accounts,ppe_requesters,company_settings,chem_substances to service_role;');
  return db;
}

/** One PostgREST filter → SQL. Column types decide how the text is read. */
function filter(column,text,params) {
  if(text.startsWith('not.'))return `not (${filter(column,text.slice(4),params)})`;
  const at=text.indexOf('.'),op=text.slice(0,at),value=text.slice(at+1);
  if(op==='is')return `${column} is ${value==='null'?'null':value==='true'?'true':'false'}`;
  if(op==='in'){const list=value.slice(1,-1).split(',').map(x=>x.replace(/^"|"$/g,''));params.push(list);return `${column}::text=any($${params.length}::text[])`;}
  const sql={eq:'=',neq:'<>',gte:'>=',lte:'<=',gt:'>',lt:'<',ilike:'ilike',like:'like'}[op];
  if(!sql)throw new Error('Unsupported filter '+text);
  params.push(value);return `${column}::text ${sql} $${params.length}`;
}
const plain=v=>v instanceof Date?v.toISOString():typeof v==='bigint'?Number(v):v;

async function rest(db,req,url,body) {
  return db.transaction(async tx=>{
    await tx.exec(req.headers.apikey===SERVICE_KEY?'set local role service_role':'set local role anon');
    const table=ident(url.pathname.split('/')[3]),params=[],where=[];
    for(const [key,value] of url.searchParams) {
      if(['select','order','limit','offset','columns','on_conflict'].includes(key))continue;
      if(key==='or'){where.push('('+value.slice(1,-1).split(',').map(part=>{const i=part.indexOf('.');return filter(ident(part.slice(0,i)),part.slice(i+1),params);}).join(' or ')+')');continue;}
      where.push(filter(ident(key),value,params));
    }
    const cond=where.length?' where '+where.join(' and '):'',prefer=String(req.headers.prefer||'');
    const types=Object.fromEntries((await tx.query('select column_name,data_type from information_schema.columns where table_schema=$1 and table_name=$2',['public',url.pathname.split('/')[3]])).rows.map(r=>[r.column_name,r.data_type]));
    const list=url.searchParams.get('select')||'*',columns=list==='*'?'*':list.split(',').map(c=>ident(c.trim())).join(',');
    let rows=[],count=null;
    if(req.method==='GET'||req.method==='HEAD') {
      if(/count=exact/.test(prefer))count=Number((await tx.query(`select count(*) n from ${table}${cond}`,params)).rows[0].n);
      if(req.method==='GET'){
        const order=(url.searchParams.get('order')||'').split(',').filter(Boolean).map(s=>{const [c,...o]=s.split('.');return ident(c)+(o.includes('desc')?' desc':' asc')+(o.includes('nullsfirst')?' nulls first':o.includes('nullslast')?' nulls last':'');}).join(',');
        // like the real service: never more than 1,000 rows in one answer
        const limit=Math.min(1000,Number(url.searchParams.get('limit')||1000)),offset=Number(url.searchParams.get('offset')||0);
        rows=(await tx.query(`select ${columns} from ${table}${cond}${order?' order by '+order:''} limit ${limit} offset ${offset}`,params)).rows;
      }
    } else if(req.method==='POST') {
      const items=Array.isArray(body)?body:[body],keys=[...new Set(items.flatMap(Object.keys))],conflict=url.searchParams.get('on_conflict'),merge=/resolution=merge-duplicates/.test(prefer);
      const target=conflict||(merge?{ohse_company_settings:'company_id'}[url.pathname.split('/')[3]]:null);
      const list=target?target.split(','):[],update=merge&&target?` on conflict(${list.map(ident).join(',')}) do update set ${keys.filter(k=>!list.includes(k)).map(k=>`${ident(k)}=excluded.${ident(k)}`).join(',')}`:'';
      rows=(await tx.query(`insert into ${table}(${keys.map(ident).join(',')}) select ${keys.map(ident).join(',')} from json_populate_recordset(null::${table},$1::json)${update} returning ${columns}`,[JSON.stringify(items)])).rows;
    } else if(req.method==='PATCH') {
      const sets=Object.entries(body).map(([k,v])=>{params.push(v===null?null:typeof v==='object'?JSON.stringify(v):String(v));return `${ident(k)}=$${params.length}::text::${types[k]}`;});
      rows=(await tx.query(`update ${table} set ${sets.join(',')}${cond} returning ${columns}`,params)).rows;
    } else if(req.method==='DELETE') rows=(await tx.query(`delete from ${table}${cond} returning ${columns}`,params)).rows;
    else throw new Error('Unsupported method '+req.method);
    // PostgREST writes DATE as YYYY-MM-DD, PGlite hands out a Date object
    rows=rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,types[k]==='date'&&v instanceof Date?v.toISOString().slice(0,10):plain(v)])));
    if(String(req.headers.accept).includes('vnd.pgrst.object')) return rows.length===1?{status:200,body:rows[0]}:{status:406,body:{code:'PGRST116',message:'Expected one row',details:`The result contains ${rows.length} rows`}};
    return {status:req.method==='POST'?201:200,body:rows,count};
  });
}

const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
async function startFixture(port=4331,options={}) {
  const db=await createDb(options),files=new Map(),state={failTable:null,slow:0,log:[]};
  const pdf=await samplePdf();
  const known=async p=>files.has(p)||!!(await db.query('select 1 from ohse_documents where file_path=$1',[p])).rows.length;
  const server=http.createServer(async(req,res)=>{
    const send=(status,body,headers={})=>{res.writeHead(status,{...cors,'content-type':'application/json',...headers});res.end(Buffer.isBuffer(body)?body:JSON.stringify(body));};
    try {
      if(req.method==='OPTIONS')return send(200,{});
      const url=new URL(req.url,'http://127.0.0.1');
      if(url.pathname==='/health')return send(200,{ok:true});
      if(url.pathname==='/state'){let raw='';for await(const c of req)raw+=c;if(raw)Object.assign(state,JSON.parse(raw));return send(200,{...state,files:[...files.keys()]});}
      if(url.pathname==='/sql'){let raw='';for await(const c of req)raw+=c;return send(200,(await db.query(raw)).rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,plain(v)]))));}
      const chunks=[];for await(const c of req)chunks.push(c);const raw=Buffer.concat(chunks);
      state.log.push(`${req.method} ${url.pathname}`);
      if(url.pathname.startsWith('/storage/v1/object')) {
        const rest=decodeURIComponent(url.pathname.slice('/storage/v1/object'.length)),parts=rest.split('/').filter(Boolean);
        if(req.method==='POST'&&rest.startsWith('/upload/sign/'))return send(200,{url:`/object${url.pathname.slice('/storage/v1/object'.length)}?token=up`});
        if(req.method==='PUT'&&rest.startsWith('/upload/sign/')){files.set(parts.slice(3).join('/'),raw);return send(200,{Key:rest});}
        if(req.method==='POST'&&rest.startsWith('/sign/'))return await known(parts.slice(2).join('/'))?send(200,{signedURL:`/object${url.pathname.slice('/storage/v1/object'.length)}?token=down`}):send(400,{message:'Object not found'});
        if(req.method==='GET'&&rest.startsWith('/sign/')) {
          const name=parts.slice(2).join('/'),ext=name.split('.').pop().toLowerCase(),download=url.searchParams.get('download');
          return send(200,files.get(name)||(ext==='pdf'?pdf:ext==='png'?pixel:Buffer.from('sample')),{'content-type':ext==='pdf'?'application/pdf':/png|jpe?g|webp/.test(ext)?'image/png':'application/octet-stream',...(download!==null?{'content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(download)}`}:{})});
        }
        if(req.method==='POST'&&rest.startsWith('/list/')){const b=JSON.parse(raw.toString());return send(200,[...files].filter(([k])=>k.startsWith(b.prefix+'/')&&k.includes(b.search||'')).map(([k,v])=>({name:k.slice(b.prefix.length+1),metadata:{size:v.length}})));}
        if(req.method==='DELETE'){const b=JSON.parse(raw.toString());for(const p of b.prefixes)files.delete(p);return send(200,[]);}
        throw new Error('Unsupported storage call '+req.method+' '+rest);
      }
      if(state.slow)await new Promise(r=>setTimeout(r,state.slow));
      if(state.failTable&&url.pathname.endsWith('/'+state.failTable)&&req.method!=='GET')return send(500,{message:'forced failure'});
      const r=await rest(db,req,url,raw.length?JSON.parse(raw.toString()):null);
      if(req.method==='HEAD'){res.writeHead(200,{...cors,'content-range':`*/${r.count}`});return res.end();}
      send(r.status,r.body,r.count!=null?{'content-range':`0-${Math.max(0,r.count-1)}/${r.count}`}:{});
    } catch(e){send(400,{code:e.code,message:e.message});}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  return {db,server,files,state};
}
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
async function samplePdf() {
  const {PDFDocument,StandardFonts}=require('pdf-lib');
  const d=await PDFDocument.create(),f=await d.embedFont(StandardFonts.Helvetica);
  for(const n of [1,2,3]){const p=d.addPage([595,842]);p.drawRectangle({x:40,y:742,width:515,height:60,borderWidth:1});p.drawText('Sample document',{x:60,y:765,size:20,font:f});p.drawText(`Page ${n} of 3`,{x:60,y:700,size:12,font:f});}
  return Buffer.from(await d.save());
}
module.exports={createDb,startFixture,PASSWORD,SERVICE_KEY,SAMPLE};
if(require.main===module)startFixture(Number(process.env.PORT)||4331).then(()=>console.log('OHSE fixture ready')).catch(e=>{console.error(e);process.exit(1);});
