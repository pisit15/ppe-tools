'use client';
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Award, BookOpen, CircleCheck, CirclePlay, Clock, FileText, ListChecks, Lock, RotateCcw } from 'lucide-react';
import { LESSON_TYPE_LABEL } from '@/lib/learn/constants';
import { formatDuration } from '@/lib/learn/media';
import type { LearnerCourseView, LearnerLesson, LessonType } from '@/lib/learn/types';
import { Badge, ErrorNote, Loading, ToastView, VIZ, buttonClass, cardClass, errorText, getJson, postJson, thaiDate, useToast } from '../../../_components/ui';

const TYPE_ICON: Record<LessonType, typeof BookOpen> = { video: CirclePlay, reading: BookOpen, file: FileText, quiz: ListChecks };

export default function CoursePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [view, setView] = useState<LearnerCourseView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast, setToast } = useToast();

  const load = useCallback(() => {
    getJson<{ data: LearnerCourseView }>(`/api/learn/me/courses/${id}`).then(r => { setView(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดหลักสูตรไม่สำเร็จ')));
  }, [id]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  if (error && !view) return <div className="space-y-4"><BackLink /><ErrorNote message={error} /></div>;
  if (!view) return <Loading />;
  const { course, lessons, enrollment } = view;
  const next = lessons.find(lesson => lesson.state === 'open') || lessons[0];
  const done = lessons.filter(lesson => lesson.state === 'completed').length;
  const passed = enrollment?.status === 'passed' && !enrollment.expired;

  async function begin() {
    if (busy) return;
    setBusy(true);
    try {
      const started = await postJson<{ data: LearnerCourseView }>(`/api/learn/me/courses/${id}`, { action: 'start' });
      const first = started.data.lessons.find(lesson => lesson.state === 'open') || started.data.lessons[0];
      if (first) router.push(`/learn/c/${id}/${first.id}`); else setView(started.data);
    } catch (e) { setToast({ type: 'error', msg: errorText(e, 'เริ่มหลักสูตรไม่สำเร็จ') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <BackLink />
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold leading-snug break-words">{course.title}</h1>
          {course.central && <Badge color={VIZ.primary}>หลักสูตรกลาง</Badge>}
        </div>
        {course.description && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-gray-600">{course.description}</p>}
        <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-gray-600">
          <div className="inline-flex items-center gap-1.5"><ListChecks size={16} /><dt className="sr-only">จำนวนบท</dt><dd>{lessons.length} บท</dd></div>
          {course.minutes > 0 && <div className="inline-flex items-center gap-1.5"><Clock size={16} /><dt className="sr-only">เวลาเรียน</dt><dd>ประมาณ {course.minutes} นาที</dd></div>}
          {lessons.some(lesson => lesson.type === 'quiz') && <div className="inline-flex items-center gap-1.5"><Award size={16} /><dt className="sr-only">เกณฑ์ผ่าน</dt><dd>เกณฑ์ผ่าน {course.pass_percent}%{course.max_attempts ? ` · สอบได้ ${course.max_attempts} ครั้ง` : ''}</dd></div>}
          {course.valid_months && <div><dt className="sr-only">อายุผล</dt><dd>ผลใช้ได้ {course.valid_months} เดือน</dd></div>}
        </dl>
      </section>

      {!course.available && <ErrorNote message="หลักสูตรนี้ปิดปรับปรุงอยู่ ผลการเรียนเดิมยังอยู่ครบ เมื่อเปิดอีกครั้งจึงเรียนต่อได้" />}

      {passed && enrollment && (
        <section className={cardClass} style={{ borderLeft: `4px solid ${VIZ.positive}` }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-lg font-semibold" style={{ color: VIZ.positive }}><CircleCheck size={22} />ผ่านหลักสูตรแล้ว</p>
              <p className="mt-1 text-sm text-gray-600">{view.learner_name} · ผ่านเมื่อ {thaiDate(enrollment.completed_at)}{enrollment.expires_at ? ` · ใช้ได้ถึง ${thaiDate(enrollment.expires_at)}` : ''}{enrollment.best_percent != null ? ` · คะแนน ${enrollment.best_percent}%` : ''}</p>
            </div>
            {enrollment.pass_code && <p className="text-right text-xs text-gray-500">รหัสยืนยัน<span className="block font-mono text-lg tracking-widest" style={{ color: VIZ.text }}>{enrollment.pass_code}</span></p>}
          </div>
        </section>
      )}
      {enrollment?.expired && (
        <section className={cardClass} style={{ borderLeft: `4px solid ${VIZ.secondary}` }}>
          <p className="font-semibold" style={{ color: VIZ.secondary }}>ผลการเรียนหมดอายุเมื่อ {thaiDate(enrollment.expires_at)}</p>
          <p className="mt-1 text-sm text-gray-600">เรียนและสอบใหม่เพื่อต่ออายุผล</p>
          {course.available && <button type="button" onClick={() => void begin()} disabled={busy} className={`${buttonClass} mt-3 text-white`} style={{ background: VIZ.primary }}><RotateCcw size={16} />เรียนใหม่</button>}
        </section>
      )}
      {enrollment?.status === 'failed' && (
        <section className={cardClass} style={{ borderLeft: `4px solid ${VIZ.accent}` }}>
          <p className="font-semibold" style={{ color: VIZ.accent }}>ยังไม่ผ่าน และใช้สิทธิ์สอบครบแล้ว</p>
          <p className="mt-1 text-sm text-gray-600">คะแนนสูงสุด {enrollment.best_percent ?? 0}% (เกณฑ์ผ่าน {course.pass_percent}%) กรุณาติดต่อผู้ดูแลหลักสูตรเพื่อขอสิทธิ์สอบเพิ่ม</p>
        </section>
      )}
      {course.available && (!enrollment || enrollment.status === 'in_progress') && next && (
        <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3`} style={{ borderLeft: `4px solid ${VIZ.primary}` }}>
          <div>
            <p className="font-semibold">{enrollment ? `เรียนแล้ว ${done} จาก ${lessons.length} บท` : 'ยังไม่ได้เริ่มหลักสูตรนี้'}</p>
            <p className="text-sm text-gray-600">{enrollment ? `บทถัดไป: ${next.title}` : course.sequential ? 'บทเรียนเปิดตามลำดับ เรียนจบบทหนึ่งแล้วบทถัดไปจึงเปิด' : 'เลือกเรียนบทใดก่อนก็ได้'}</p>
          </div>
          {enrollment
            ? <Link href={`/learn/c/${id}/${next.id}`} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>เรียนต่อ</Link>
            : <button type="button" onClick={() => void begin()} disabled={busy} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังเริ่ม…' : 'เริ่มเรียน'}</button>}
        </section>
      )}

      <section className={cardClass}>
        <h2 className="mb-3 font-semibold">บทเรียน</h2>
        <ol className="divide-y divide-gray-100">
          {lessons.map((lesson, index) => <LessonLine key={lesson.id} courseId={id} lesson={lesson} index={index} canOpen={!!enrollment && (course.available || enrollment.status !== 'in_progress')} />)}
        </ol>
      </section>
      <ToastView toast={toast} />
    </div>
  );
}

function BackLink() {
  return <Link href="/learn" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft size={14} />หลักสูตรของฉัน</Link>;
}

function LessonLine({ courseId, lesson, index, canOpen }: { courseId: string; lesson: LearnerLesson; index: number; canOpen: boolean }) {
  const Icon = TYPE_ICON[lesson.type];
  const meta = [LESSON_TYPE_LABEL[lesson.type], lesson.type === 'video' && lesson.duration_sec ? formatDuration(lesson.duration_sec) : '', lesson.required ? '' : 'ไม่บังคับ'].filter(Boolean).join(' · ');
  const body = (
    <>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold" style={lesson.state === 'completed' ? { background: `${VIZ.positive}1F`, color: VIZ.positive } : { background: VIZ.bg, color: VIZ.lightText }}>
        {lesson.state === 'completed' ? <CircleCheck size={18} /> : index + 1}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium break-words">{lesson.title}</span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500"><Icon size={13} />{meta}</span>
      </span>
      {lesson.state === 'locked' && <Lock size={16} className="shrink-0 text-gray-400" aria-label="ยังไม่เปิด" />}
    </>
  );
  if (lesson.state === 'locked' || !canOpen) return <li className={`flex items-center gap-3 py-3 ${lesson.state === 'locked' ? 'opacity-60' : ''}`}>{body}</li>;
  return <li><Link href={`/learn/c/${courseId}/${lesson.id}`} className="flex items-center gap-3 py-3 hover:bg-gray-50 -mx-2 px-2 rounded-lg">{body}</Link></li>;
}
