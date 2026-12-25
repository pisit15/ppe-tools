// Rules of the /ohse page: monitoring rounds, search, file names, what the register rows turn into.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const ts=require('typescript');
const cache=new Map();
function load(name) {
  const file=path.join(__dirname,'../src/lib/ohse',name+'.ts');
  if(cache.has(file))return cache.get(file).exports;
  const mod=new Module(file,module);mod.paths=Module._nodeModulePaths(path.dirname(file));cache.set(file,mod);
  const original=mod.require.bind(mod);mod.require=id=>id.startsWith('./')?load(id.slice(2)):original(id);
  mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
  return mod.exports;
}
const {rounds,frequencyText}=load('monitoring'),{readFileName,readMonthName,guessSection,replaceChoices}=load('file-name'),D=load('dates'),M=load('model'),L=load('listing'),{readQuery,markWords}=load('search');

test('weekly rounds: counted on from the last result, one empty week is let through, longer gaps count',()=>{
  const weekly=(dates,today='2026-12-25',year=2026)=>rounds('weekly',[],dates,year,today);
  const every=(from,n)=>Array.from({length:n},(_,i)=>D.dayText(D.dayNumber(from)+7*i));
  const start=['2025-12-25'],full=[...start,...every('2026-01-08',14)]; // 1 Jan has no result: New Year
  assert.deepEqual(weekly([...start,...every('2026-01-08',34)],'2026-08-28').due,[]);
  const late=weekly([...start,...every('2026-01-08',34)]);
  assert.equal(late.due.length,17);assert.deepEqual([late.due[0],late.due.at(-1)],['2026-09-03','2026-12-24']);assert.deepEqual(late.planned,['2026-12-31']);
  // a result sent in later does not hide the weeks before it
  assert.deepEqual(weekly([...full,'2026-05-07'],'2026-05-08').due,['2026-04-16','2026-04-23','2026-04-30']);
  assert.deepEqual(weekly([...full,'2026-04-23'],'2026-04-24').due,[],'one empty week (Songkran)');
  assert.equal(weekly([],'2026-01-20').due.length,2,'a year without any result starts on 1 January');
  assert.deepEqual(weekly(['2026-12-24'],'2027-01-09',2027).due,['2027-01-07']);
});
test('monthly and chosen months: late once the month is over, a result goes to the nearest planned month',()=>{
  assert.deepEqual(rounds('monthly',[],['2026-01-08','2026-02'],2026,'2026-04-30'),{due:['2026-03'],planned:['2026-04','2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']});
  assert.deepEqual(rounds('months',[2,10],['2026-03-02'],2026,'2026-12-25'),{due:['2026-10'],planned:[]});
  assert.deepEqual(rounds('months',[5],['2025-05-22'],2026,'2026-05-31'),{due:[],planned:['2026-05']});
  assert.deepEqual(rounds(null,[],['2026-01-01'],2026,'2026-12-25'),{due:[],planned:[]});
  assert.equal(frequencyText('months',[10,2]),'ปีละ 2 ครั้ง ก.พ., ต.ค.');assert.equal(frequencyText('months',[5]),'ปีละครั้ง พ.ค.');assert.equal(frequencyText(null,[]),'ยังไม่มีแผนในระบบ');
});
test('dates in Thai',()=>{
  assert.equal(D.thaiDate('2026-08-27'),'27 ส.ค. 2569');assert.equal(D.thaiDate('2026-08',true),'ส.ค. 69');assert.equal(D.thaiDate(''),'');
  assert.equal(D.monthRanges(['2026-09-03','2026-10-01','2026-12-24']),'ก.ย.–ต.ค., ธ.ค. 69');assert.equal(D.spanText(-400),'1 ปี 1 เดือน');assert.equal(D.spanText(59),'59 วัน');
});
test('file names give number, revision and date; nothing is made up',()=>{
  const read=n=>{const {number,revision,date}=readFileName(n);return [number,revision,date];};
  assert.deepEqual(read('260903 Waste Water Analysis Result.pdf'),['','','2026-09-03']);
  assert.deepEqual(read('ALP-HSE-004 Permit to work Rev.C 21 Dec 2026.pdf'),['ALP-HSE-004','C','2026-12-21']);
  assert.deepEqual(read('AHS-005_ใบอนุญาตขอทำงาน (Hot Work Permit)_Rev.D 1.pdf'),['AHS-005','D','']);
  assert.deepEqual(read('ATT-HSE2026N-004 R00 OHSE policy 2026_EN.pdf'),['ATT-HSE2026N-004','R00','']);
  assert.deepEqual(read('Soil analysis 2025_22052025.pdf'),['','','2025-05-22']);assert.deepEqual(read('scan0001.pdf'),['','','']);assert.deepEqual(read('991332 x.pdf'),['','','']);
  assert.equal(readFileName('ALP-HSE-004 Permit to work Rev.C 21 Dec 2026.pdf').title,'Permit to work');
  assert.equal(readMonthName('8. Aug 2026'),'2026-08');assert.equal(readMonthName('Dust 2026'),'');
});
test('section of a new file: same number, then family, then similar names, otherwise no guess',()=>{
  const filed=[['water','','260827 Waste Water Analysis Result.pdf'],['pond','','260305 Retention Pond Analysis Result_Mar 2026.pdf'],['proc','ALP-HSE-004','ALP-HSE-004 Permit to work Rev.B.pdf'],['proc','ALP-HSE-005','ALP-HSE-005 Waste Management Rev.A.pdf'],['other','ALP-HSE-005','ALP-HSE-005 Waste Management Rev.A.pdf']].map(([sectionId,number,fileName])=>({sectionId,number,fileName}));
  assert.equal(guessSection('260903 Waste Water Analysis Result.pdf',filed),'water');assert.equal(guessSection('260402 Retention Pond Analysis Result_Apr 2026.pdf',filed),'pond');
  assert.equal(guessSection('ALP-HSE-005 Waste Management Rev.B.pdf',filed),'proc');assert.equal(guessSection('ALP-HSE-014 New procedure Rev.A.pdf',filed),'proc');
  assert.equal(guessSection('scan0001.pdf',filed),'');
});
test('what a new file replaces',()=>{
  const th={id:'th',number:'ATT-1',fileName:'ATT-HSE2026N-004 R00 ประกาศนโยบาย TH.pdf'},en={id:'en',number:'ATT-1',fileName:'ATT-HSE2026N-004 R00 OHSE policy EN.pdf'},p={id:'p',number:'ALP-HSE-004',fileName:'ALP-HSE-004 Permit to work Rev.B.pdf'};
  assert.deepEqual(replaceChoices('ALP-HSE-004 PTW Rev.C.pdf','documents',[p]),{choices:['p'],best:'p'});
  assert.equal(replaceChoices('ATT-HSE2026N-004 R01 OHSE policy EN.pdf','documents',[{...th,number:'ATT-HSE2026N-004'},{...en,number:'ATT-HSE2026N-004'}]).best,'en');
  assert.equal(replaceChoices('ALP-HSE-004 Permit to work Rev.C.docx','documents',[p]).best,'','another file type is a separate document');
  assert.deepEqual(replaceChoices('260903 Waste Water.pdf','monitoring',[{id:'a',number:'',fileName:'260827 Waste Water.pdf'}]),{choices:[],best:''});
  assert.equal(replaceChoices('260827 Waste Water.pdf','monitoring',[{id:'a',number:'',fileName:'260827 Waste Water.PDF'}]).best,'a');
});

// ── a small register ──────────────────────────────────────────────────────
const section=(id,code,title,kind,parent_id=null,extra={})=>({id,company_id:'amt',parent_id,code,title,kind,employee_visible:false,link_url:null,description:null,sort_order:Number(code.split('.').pop())||0,created_at:'',updated_at:'',...extra});
const sections=[section('5','5','ผลการตรวจวัด (Monitoring)','documents'),section('511','5.1.1','น้ำเสียและน้ำทิ้ง (Wastewater)','monitoring','5'),section('512','5.1.2','น้ำผิวดิน (Surface water)','monitoring','5'),section('521','5.2.1','แสง (Light)','monitoring','5',{sort_order:9}),
  section('7','7','เอกสาร (Document)','folder',null,{employee_visible:true}),section('72','7.2','ขั้นตอนการปฏิบัติงาน (Procedure)','documents','7'),section('742','7.4.2','การขออนุญาตทำงาน (Permit to work)','documents','7'),
  section('8','8','ใบอนุญาต (License)','licenses'),section('11','11','SDS','documents'),section('16','16','ตรวจถังดับเพลิง','link',null,{link_url:'https://tools.eashe.org/inspect'})];
let n=0;
const row=(section_id,file_name,extra={})=>({id:'d'+(++n),company_id:'amt',section_id,doc_no:null,title:file_name.replace(/\.\w+$/,''),revision:null,doc_date:null,signed_by:null,agency:null,expires_on:null,result:null,note:null,file_path:'amt/x.pdf',file_name,file_size:1000,mime_type:null,link_url:null,status:'current',superseded_by:null,employee_visible:null,source:'manual',source_ref:null,sort_order:n,created_by:null,created_at:'',updated_at:'',...extra});
const plan=(item_key,section_id,title,frequency,months=[],match_words=[],plan_year=2026)=>({id:'p-'+item_key+plan_year,company_id:'amt',plan_year,section_id,item_key,title,frequency,months,match_words,source_document_id:null,note:null,sort_order:10,created_by:null,created_at:'',updated_at:''});
const documents=[
  ...Array.from({length:35},(_,i)=>D.dayText(D.dayNumber('2026-01-01')+7*i)).map(d=>row('511',`${d.slice(2).replace(/-/g,'')} Waste Water Analysis Result.pdf`,{doc_date:d,result:'pass'})), // every Thursday to 27 Aug
  row('512','Surface Water 180523.pdf',{doc_date:'2018-05-23',result:'not_pass',note:'Date: 18/05/2023 · Year: 2023',source:'superhuman',source_ref:'sh|1'}),
  row('512','260305 Retention Pond Mar 2026.pdf',{doc_date:'2026-03-05',result:'pass'}),
  row('72','ALP-HSE-003 Emegency Plan Rev.D.pdf',{doc_no:'ALP-HSE-003',title:'Emegency Plan'}),
  row('72','ALP-HSE-004 Permit to work Rev.B 26 Jul 2024.pdf',{doc_no:'ALP-HSE-004',title:'ALP-HSE-004 Permit to work Rev.B 26 Jul 2024',revision:'B',doc_date:'2024-07-26'}),
  row('742','AHS-005_Hot Work.pdf',{doc_no:'AHS-005',title:'ใบอนุญาตขอทํางานที่ก่อให้เกิดความร้อนหรือประกายไฟ (Hot Work Permit)'}),
  row('8','a.pdf',{title:'ใบอนุญาต ก',expires_on:'2026-12-20'}),row('8','b.pdf',{title:'ใบอนุญาต ข',expires_on:'2027-03-25'}),row('8','c.pdf',{title:'ใบอนุญาต ค',expires_on:'2027-03-26'}),row('8','d.pdf',{title:'รง.4',note:'ไม่มีวันหมดอายุ'}),row('8','e.pdf',{title:'ใบอนุญาต จ'}),
  row('72','old import.pdf',{file_path:null,file_size:null,source:'superhuman',source_ref:'7.2|obj|1'}),
  row('72','ALP-HSE-004 Permit to work Rev.A.pdf',{doc_no:'ALP-HSE-004',status:'superseded'}),
];
const plans=[plan('wastewater','511','น้ำเสียและน้ำทิ้ง','weekly'),plan('surface-water','512','น้ำผิวดิน','months',[2,10]),plan('retention-pond','512','Retention pond','monthly',[],['retention'])];
const ws=(o={})=>({company_id:'amt',sections,documents,plan:plans,skips:[],has_access_code:false,sds_count:163,...o});
const model=(o,today='2026-12-25')=>M.buildModel(ws(o),today);
const find=(m,q)=>M.searchDocs(m,q).docs.map(d=>d.number||d.row.file_name);

test('register rows: leftovers hidden, names cleaned, date and revision read where the register is empty',()=>{
  const m=model(),by=f=>m.docs.find(d=>d.row.file_name.startsWith(f));
  assert.equal(m.docs.length,45);assert.equal(m.old.length,1);
  assert.deepEqual([by('Surface').date,by('Surface').dateFrom],['2023-05-18','note']);assert.deepEqual(m.years,[2023,2026]);
  assert.deepEqual([by('ALP-HSE-003').revision,by('ALP-HSE-003').revisionFromFile],['D',true]);assert.equal(by('ALP-HSE-004').name,'Permit to work');
  assert.deepEqual([by('AHS-005').name,by('AHS-005').english],['ใบอนุญาตขอทำงานที่ก่อให้เกิดความร้อนหรือประกายไฟ','Hot Work Permit']);
});
test('monitoring lines: words send a result to its item, a section without a plan still has a line',()=>{
  const rows=model().rows,by=k=>rows.find(r=>r.item.key===k);
  assert.deepEqual(rows.map(r=>r.item.key),['wastewater','surface-water','retention-pond','5.2.1']);
  assert.equal(by('retention-pond').docs.length,1);assert.equal(by('surface-water').docs.length,1);assert.equal(by('retention-pond').due.length,10);assert.deepEqual(by('surface-water').due,['2026-02','2026-10']);
  assert.equal(by('surface-water').failed.length,1);assert.deepEqual(by('5.2.1').due,[]);
});
test('a round recorded as not measured no longer counts',()=>{
  const skip={id:'s',company_id:'amt',plan_id:'p-surface-water2026',period:'2026-02',reason:'no_production',note:null,created_by:null,created_at:''};
  const r=model({skips:[skip]}).rows.find(x=>x.item.key==='surface-water');assert.deepEqual(r.due,['2026-10']);assert.equal(r.skips.length,1);
  const w={...skip,plan_id:'p-wastewater2026',period:'2026-09'};assert.equal(model({skips:[w]}).rows[0].due.length,13);
});
test('new year without a plan: last year still counts, the new year has no rounds until its plan is entered',()=>{
  const m=model({},'2027-01-05');assert.equal(m.planYear,2026);assert.deepEqual(m.years,[2023,2026,2027]);
  assert.equal(m.rows[0].due.length,18);assert.ok(m.rows.find(r=>r.item.key==='retention-pond').due.includes('2026-12'));
  const next=M.monitorRows(m,2027);assert.deepEqual(next.map(r=>r.item.key),m.rows.map(r=>r.item.key));assert.ok(next.every(r=>!r.due.length&&!r.planned.length));
  const planned=model({plan:[...plans,plan('wastewater','511','น้ำเสียและน้ำทิ้ง','weekly',[],[],2027)]},'2027-01-20');assert.equal(planned.planYear,2027);assert.equal(planned.rows[0].due.length,2);
  assert.equal(M.monitorRows(planned,2026)[0].due.length,18,'the year before keeps its own missing rounds');
});
test('reminders and category labels',()=>{
  const m=model(),t=Object.fromEntries(M.todos(m).map(x=>[x.id,x.count]));
  assert.deepEqual(t,{licence:2,missing:3,failed:1,expiry:1,code:1});assert.deepEqual([m.licences.expired.length,m.licences.soon.length],[1,1],'90 days is still a warning, 91 is not');
  assert.equal(M.todos(model({has_access_code:true})).some(x=>x.id==='code'),false);
  const top=c=>m.tops.find(s=>s.code===c);
  assert.equal(M.sectionAlert(m,top('8')).text,'หมดอายุ 2 ใบ');assert.equal(M.sectionAlert(m,top('5')).text,'ยังไม่มีผลตามแผน 3');assert.equal(M.sectionAlert(m,top('7')),null);
  assert.deepEqual(M.sectionLink(m,top('11')),{href:'/chemical',system:'ระบบสารเคมี มี SDS 163 รายการ'});assert.equal(M.sectionLink(m,top('16')).system,'ระบบตรวจอุปกรณ์');assert.equal(M.sectionLink(m,top('7')),null);
  assert.equal(M.sectionLink(model({documents:[...documents,row('11','sds.pdf')]}),top('11')),null,'a category with its own files opens itself');
});
test('search: numbers typed any way, Thai and English words, month and result',()=>{
  const m=model();
  for(const q of ['ALP-HSE-004','alp hse 004','alp004','ALP-4'])assert.equal(find(m,q)[0],'ALP-HSE-004',q);
  assert.deepEqual(find(m,'AHS-5'),['AHS-005']);assert.deepEqual(find(m,'งานร้อน'),['AHS-005']);assert.deepEqual(find(m,'แผนฉุกเฉิน'),['ALP-HSE-003']);assert.ok(find(m,'น้ำเสีย')[0].startsWith('260827'),'newest result first');
  assert.equal(find(m,'น้ำเสีย ส.ค. 2569').length,4);assert.deepEqual(find(m,'น้ำเสีย ก.ค. 2568'),[]);assert.deepEqual(find(m,'ไม่ผ่าน'),['Surface Water 180523.pdf']);assert.deepEqual(find(m,'zzz'),[]);
  assert.equal(readQuery('กรกฎาคม 68').month,'2025-07');assert.equal(readQuery('มี.ค.').month,'-03');assert.equal(readQuery('2025-07').month,'2025-07');
  assert.deepEqual(markWords('Permit to work',['work']),[{text:'Permit to ',hit:false},{text:'work',hit:true}]);
});
test('lists: groups, order both ways with empty values last, pages',()=>{
  const m=model(),none={key:'',dir:1};
  assert.deepEqual(L.sectionListing(m,m.docs,'7',false,none,0).groups.map(g=>[g.section.code,g.total]),[['7.2',2],['7.4.2',1]]);
  const expiry=dir=>L.sortDocs(m,m.licences.all,{key:'expires',dir}).map(d=>d.expires);
  assert.deepEqual(expiry(1),['2026-12-20','2027-03-25','2027-03-26','','']);assert.deepEqual(expiry(-1),['2027-03-26','2027-03-25','2026-12-20','','']);
  assert.deepEqual(L.resultDocs(m.rows,{year:2026,item:'',month:3,failedOnly:false,latestFailed:false}).map(d=>d.date),['2026-03-26','2026-03-19','2026-03-12','2026-03-05','2026-03-05']);
  assert.equal(L.resultDocs(m.rows,{year:2026,item:'',month:0,failedOnly:false,latestFailed:true}).length,1);
  const many=model({documents:Array.from({length:65},(_,i)=>row('72',`x${i}.pdf`))}),p=L.sectionListing(many,many.docs,'7',false,none,2);assert.deepEqual([p.pages,p.docs.length,p.groups[0].docs.length,p.groups[0].total],[3,65,5,65]);
});
