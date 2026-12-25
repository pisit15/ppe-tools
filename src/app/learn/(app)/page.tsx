'use client';
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, Clock, GraduationCap, ListChecks } from 'lucide-react';
import { LEARNER_STATE_LABEL } from '@/lib/learn/constants';
import type { LearnerCourseCard, LearnerCourseState } from '@/lib/learn/types';
import { Badge, ErrorNote, Loading, ProgressBar, VIZ, errorText, getJson, thaiDate } from '../_components/ui';

type Payload = { courses: LearnerCourseCard[]; learner_name: string; can_manage: boolean };
const STATE_COLOR: Record<LearnerCourseState, string> = { new: VIZ.neutral, in_progress: VIZ.primary, passed: VIZ.positive, failed: VIZ.accent, expired: VIZ.secondary };
const ORDER: LearnerCourseState[] = ['in_progress', 'expired', 'new', 'failed', 'passed'];
const FILTERS: { key: 'all' | 'todo' | 'passed'; label: string }[] = [{ key: 'all', label: 'ทั้งหมด' }, { key: 'todo', label: 'ยังไม่ผ่าน' }, { key: 'passed', label: 'ผ่านแล้ว' }];

export default function MyCoursesPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo' | 'passed'>('all');

  const load = useCallback(() => {
    getJson<{ data: Payload }>('/api/learn/me/courses').then(r => { setData(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดรายการหลักสูตรไม่สำเร็จ')));
  }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const courses = useMemo(() => {
    const list = (data?.courses || []).filter(course => filter === 'all' || (filter === 'passed' ? course.state === 'passed' : course.state !== 'passed'));
    return [...list].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.title.localeCompare(b.title, 'th'));
  }, [data, filter]);
  const passed = data?.courses.filter(course => course.state === 'passed').length || 0;

  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2"><GraduationCap size={26} style={{ color: VIZ.primary }} />หลักสูตรของฉัน</h1>
          <p className="text-sm text-gray-500">{data.learner_name} · ผ่านแล้ว {passed} จาก {data.courses.length} หลักสูตร</p>
        </div>
        <div className="flex rounded-lg overflow-hidden border border-gray-300" role="group" aria-label="กรองหลักสูตร">
          {FILTERS.map(item => <button key={item.key} type="button" onClick={() => setFilter(item.key)} aria-pressed={filter === item.key} className="px-3 py-2 text-sm" style={filter === item.key ? { background: VIZ.primary, color: '#fff' } : { background: '#fff', color: VIZ.text }}>{item.label}</button>)}
        </div>
      </div>
      {error && <ErrorNote message={error} />}
      {courses.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-10 text-center">
          <BookOpen size={36} className="mx-auto mb-3" style={{ color: VIZ.neutral }} />
          <p className="font-medium">{data.courses.length ? 'ไม่มีหลักสูตรในกลุ่มนี้' : 'ยังไม่มีหลักสูตรที่เปิดให้เรียน'}</p>
          {!data.courses.length && <p className="mt-1 text-sm text-gray-500">{data.can_manage ? <>เริ่มสร้างหลักสูตรแรกได้ที่ <Link href="/learn/manage" className="underline" style={{ color: VIZ.primary }}>จัดการหลักสูตร</Link></> : 'เมื่อมีหลักสูตรใหม่ จะแสดงที่หน้านี้'}</p>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map(course => <CourseCard key={course.id} course={course} />)}
        </div>
      )}
    </div>
  );
}

function CourseCard({ course }: { course: LearnerCourseCard }) {
  const color = STATE_COLOR[course.state];
  const action = !course.available ? 'ดูผลการเรียน' : course.state === 'new' ? 'เริ่มเรียน' : course.state === 'in_progress' ? 'เรียนต่อ' : course.state === 'expired' ? 'เรียนใหม่' : 'เปิดดู';
  return (
    <Link href={`/learn/c/${course.id}`} className="group flex flex-col bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4E79A7]">
      <div className="relative aspect-[16/7] w-full" style={{ background: `linear-gradient(135deg, ${VIZ.primary}, #36597d)` }}>
        {course.cover_url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={course.cover_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
          : <GraduationCap size={44} className="absolute inset-0 m-auto text-white/60" />}
        {course.central && <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-medium" style={{ color: VIZ.primary }}>หลักสูตรกลาง</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-semibold leading-snug break-words">{course.title}</h2>
          <Badge color={color}>{LEARNER_STATE_LABEL[course.state]}</Badge>
        </div>
        {course.description && <p className="text-sm text-gray-600 line-clamp-2">{course.description}</p>}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
          <span className="inline-flex items-center gap-1"><ListChecks size={14} />{course.lesson_count} บท</span>
          {course.minutes > 0 && <span className="inline-flex items-center gap-1"><Clock size={14} />ประมาณ {course.minutes} นาที</span>}
          {course.best_percent != null && <span className="inline-flex items-center gap-1"><Award size={14} />คะแนนสูงสุด {course.best_percent}%</span>}
        </p>
        <div className="mt-auto space-y-2">
          {course.state !== 'new' && <ProgressBar percent={course.percent_done} color={color} />}
          <p className="flex items-center justify-between text-xs text-gray-500">
            <span>
              {course.state === 'passed' && `ผ่านเมื่อ ${thaiDate(course.completed_at)}${course.expires_at ? ` · ใช้ได้ถึง ${thaiDate(course.expires_at)}` : ''}`}
              {course.state === 'expired' && `ผลหมดอายุเมื่อ ${thaiDate(course.expires_at)}`}
              {course.state === 'in_progress' && `เรียนแล้ว ${course.percent_done}%`}
              {course.state === 'failed' && 'ใช้สิทธิ์สอบครบแล้ว'}
              {!course.available && course.state !== 'passed' && ' · หลักสูตรปิดปรับปรุง'}
            </span>
            <span className="font-medium group-hover:underline" style={{ color: VIZ.primary }}>{action} →</span>
          </p>
        </div>
      </div>
    </Link>
  );
}
