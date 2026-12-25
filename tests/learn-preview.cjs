// Isolated E-Learning preview: in-memory PostgreSQL, synthetic accounts and courses, loopback services only.
//   node tests/learn-preview.cjs      → http://127.0.0.1:4330/learn
// Accounts (password for all: local-test-only):
//   audit-admin  Tools admin (makes central courses, sees every result)
//   she-amt      personal SHE account of AMT (learner, makes AMT courses)
//   she-aab      personal SHE account of AAB (learner)
//   amt          shared company login (refused by the module)
const { spawn } = require('node:child_process');
const path = require('node:path');
const { startLearnFixture } = require('./learn-fixture.cjs');

const READING = `# ทำไมต้องสอบสวนอุบัติเหตุ

การสอบสวนไม่ได้ทำเพื่อหาคนผิด แต่ทำเพื่อหา **สาเหตุ** ที่ทำให้เหตุการณ์เกิดขึ้นได้ และปิดช่องว่างนั้นก่อนเกิดซ้ำ

## ขั้นตอนหลัก

1. ควบคุมสถานการณ์และรักษาที่เกิดเหตุ
2. เก็บข้อมูล: ภาพถ่าย พยาน เอกสาร
3. เรียงลำดับเหตุการณ์
4. วิเคราะห์สาเหตุ
5. กำหนดมาตรการแก้ไขและติดตามผล

## สิ่งที่ควรจำ

- เริ่มเก็บข้อมูลให้เร็วที่สุด
- ถามว่า "ระบบอนุญาตให้เกิดได้อย่างไร" แทน "ใครทำ"
- มาตรการที่ดีต้องมีผู้รับผิดชอบและกำหนดเสร็จ`;

async function seed(db) {
  const course = (await db.query(`insert into lrn_courses (company_id, title, description, status, version, published_at, created_by, max_attempts, valid_months)
    values ('all', 'การสอบสวนอุบัติเหตุเบื้องต้น', 'สำหรับ จป.วิชาชีพ และเจ้าหน้าที่สิ่งแวดล้อม เรียนแล้วเก็บข้อมูล เรียงลำดับเหตุการณ์ และหาสาเหตุของอุบัติเหตุได้', 'published', 1, now(), 'audit-admin', 3, 24) returning id`)).rows[0].id;
  await db.query(`insert into lrn_lessons (course_id, position, type, title, body, min_seconds) values ($1, 0, 'reading', 'ทำไมต้องสอบสวนอุบัติเหตุ', $2, 5)`, [course, READING]);
  await db.query(`insert into lrn_lessons (course_id, position, type, title, video_provider, video_ref, duration_sec) values ($1, 1, 'video', 'ตัวอย่างการสอบสวน (วิดีโอ)', 'youtube', 'M7lc1UVf-VE', 40)`, [course]);
  await db.query(`insert into lrn_lessons (course_id, position, type, title, body) values ($1, 2, 'quiz', 'แบบทดสอบท้ายหลักสูตร', 'อ่านคำถามให้ครบก่อนตอบ ส่งคำตอบแล้วแก้ไขไม่ได้')`, [course]);
  const questions = [
    ['single', 'จุดประสงค์หลักของการสอบสวนอุบัติเหตุคืออะไร', 'การสอบสวนมุ่งหาสาเหตุเพื่อป้องกันการเกิดซ้ำ', [['หาสาเหตุเพื่อป้องกันการเกิดซ้ำ', true], ['หาผู้กระทำผิดเพื่อลงโทษ', false], ['ทำเอกสารให้ครบตามกฎหมาย', false], ['ลดเบี้ยประกัน', false]]],
    ['multi', 'ข้อใดเป็นข้อมูลที่ควรเก็บจากที่เกิดเหตุ', 'ภาพถ่าย คำให้การ และเอกสารเป็นหลักฐานหลัก', [['ภาพถ่ายที่เกิดเหตุ', true], ['คำให้การของพยาน', true], ['ความเห็นจากสื่อสังคมออนไลน์', false], ['เอกสารที่เกี่ยวข้อง เช่น ใบอนุญาตทำงาน', true]]],
    ['single', 'ควรเริ่มเก็บข้อมูลเมื่อใด', 'หลักฐานเปลี่ยนแปลงได้เร็ว จึงควรเริ่มทันทีที่ควบคุมสถานการณ์ได้', [['เร็วที่สุดหลังควบคุมสถานการณ์ได้', true], ['หลังผู้บาดเจ็บกลับมาทำงาน', false], ['เมื่อผู้บริหารสั่ง', false]]],
    ['single', 'มาตรการแก้ไขที่ดีต้องมีอะไร', '', [['ผู้รับผิดชอบและกำหนดเสร็จ', true], ['งบประมาณสูง', false]]],
  ];
  for (const [index, [type, prompt, explanation, options]] of questions.entries()) {
    const id = (await db.query(`insert into lrn_questions (course_id, position, type, prompt, explanation) values ($1, $2, $3, $4, $5) returning id`, [course, index, type, prompt, explanation])).rows[0].id;
    for (const [position, [label, correct]] of options.entries()) await db.query(`insert into lrn_options (question_id, position, label, is_correct) values ($1, $2, $3, $4)`, [id, position, label, correct]);
  }
  await db.query(`insert into lrn_courses (company_id, title, description, created_by) values ('amt', 'ระเบียบความปลอดภัย AMT (ร่าง)', 'หลักสูตรของบริษัท ยังไม่เผยแพร่', 'she-amt')`);
}

(async () => {
  const fixture = await startLearnFixture(4331);
  await seed(fixture.db);
  console.log('E-Learning isolated test database on 4331');
  const root = path.join(__dirname, '..');
  const child = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', '127.0.0.1', '--port', '4330'], {
    cwd: root,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:4331',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local-test-anon',
      SUPABASE_SERVICE_ROLE_KEY: 'local-test-service-secret',
      TOOLS_SESSION_SECRET: 'local-test-session-secret',
    },
    stdio: 'inherit',
    windowsHide: true,
  });
  const stop = () => { child.kill(); fixture.server.close(); void fixture.db.close(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', () => { fixture.server.close(); void fixture.db.close(); });
})().catch(error => { console.error(error); process.exit(1); });
