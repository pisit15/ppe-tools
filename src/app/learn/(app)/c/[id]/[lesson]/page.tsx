'use client';
export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleCheck, Download, FileText } from 'lucide-react';
import { LEARN_LIMITS, LESSON_TYPE_LABEL } from '@/lib/learn/constants';
import { formatDuration } from '@/lib/learn/media';
import type { LearnerEnrollment, LessonContentView, QuizState } from '@/lib/learn/types';
import QuizPanel, { type Answers } from '../../../../_components/QuizPanel';
import RichText from '../../../../_components/RichText';
import VideoPlayer from '../../../../_components/VideoPlayer';
import { ErrorNote, Loading, ProgressBar, ToastView, VIZ, buttonClass, cardClass, errorText, getJson, ghostButtonClass, postJson, thaiDate, useToast } from '../../../../_components/ui';

type ProgressReply = { max_position_sec: number; seconds_spent: number; completed: boolean; enrollment: LearnerEnrollment };
const HEARTBEAT_MS = 15000;

export default function LessonPage() {
  const { id, lesson: lessonId } = useParams<{ id: string; lesson: string }>();
  const [content, setContent] = useState<LessonContentView | null>(null);
  const [error, setError] = useState('');
  const { toast, setToast } = useToast();

  const load = useCallback(() => {
    getJson<{ data: LessonContentView }>(`/api/learn/me/courses/${id}?lesson=${lessonId}`).then(r => { setContent(r.data); setError(''); })
      .catch((e: unknown) => setError(errorText(e, 'โหลดบทเรียนไม่สำเร็จ')));
  }, [id, lessonId]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  if (error && !content) return <div className="mx-auto max-w-3xl space-y-4"><Link href={`/learn/c/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-500"><ArrowLeft size={14} />กลับหน้าหลักสูตร</Link><ErrorNote message={error} /></div>;
  if (!content || content.lesson.id !== lessonId) return <Loading />;
  return <Lesson key={content.lesson.id} courseId={id} content={content} setContent={setContent} toast={toast} setToast={setToast} />;
}

function Lesson({ courseId, content, setContent, toast, setToast }: {
  courseId: string; content: LessonContentView; setContent: (next: LessonContentView) => void;
  toast: ReturnType<typeof useToast>['toast']; setToast: ReturnType<typeof useToast>['setToast'];
}) {
  const router = useRouter();
  const { lesson } = content;
  const [done, setDone] = useState(lesson.state === 'completed');
  const [enrollment, setEnrollment] = useState(content.enrollment);
  // watched = what the server has accepted (the player's seek limit); shown = where the player is now, for the label.
  const [watched, setWatched] = useState(lesson.max_position_sec);
  const [shown, setShown] = useState(lesson.max_position_sec);
  // Where to resume is decided once: a changing value would rebuild the player in the middle of the video.
  const [startAt] = useState(() => (lesson.state === 'completed' ? 0 : Math.max(0, lesson.max_position_sec - 3)));
  const [realLength, setRealLength] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [opened, setOpened] = useState(lesson.opened_seconds);
  const tracking = enrollment.status === 'in_progress' && lesson.type !== 'quiz';

  // What happened since the last heartbeat. Kept in refs so the 15-second timer always reads the latest values.
  const position = useRef(lesson.max_position_sec);
  const sent = useRef(lesson.max_position_sec);
  const spent = useRef(0);
  const playing = useRef(false);
  const finished = useRef(lesson.state === 'completed');
  const crossed = useRef(false);

  const send = useCallback(async (extra: { complete?: boolean } = {}, keepalive = false): Promise<ProgressReply | null> => {
    const body = { action: 'progress', lessonId: lesson.id, position: Math.floor(position.current), spent: spent.current, ...extra };
    spent.current = 0; sent.current = position.current;
    const res = await fetch(`/api/learn/me/courses/${courseId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive });
    const data = (await res.json().catch(() => null)) as { data?: ProgressReply; error?: string } | null;
    if (!res.ok || !data?.data) throw new Error(data?.error || 'บันทึกความคืบหน้าไม่สำเร็จ');
    const reply = data.data;
    setWatched(reply.max_position_sec); setEnrollment(reply.enrollment);
    if (reply.completed && !finished.current) { finished.current = true; setDone(true); }
    return reply;
  }, [courseId, lesson.id]);

  useEffect(() => {
    if (!tracking) return;
    const second = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (lesson.type !== 'video' || playing.current) spent.current += 1;
      setOpened(value => value + 1);
    }, 1000);
    const beat = setInterval(() => {
      if (finished.current && spent.current < 10) return;
      if (lesson.type === 'video' && position.current <= sent.current && spent.current === 0) return;
      send().catch(() => undefined);   // the next beat carries the same position; nothing is lost
    }, HEARTBEAT_MS);
    const leave = () => { if (spent.current > 0 || position.current > sent.current) send({}, true).catch(() => undefined); };
    window.addEventListener('pagehide', leave);
    return () => { clearInterval(second); clearInterval(beat); window.removeEventListener('pagehide', leave); leave(); };
  }, [tracking, lesson.type, send]);

  const duration = lesson.duration_sec || 0;
  const needed = Math.floor(duration * LEARN_LIMITS.videoPassRatio);
  const remaining = Math.max(0, lesson.min_seconds - opened);

  async function confirmRead() {
    if (busy) return;
    setBusy(true);
    try { await send({ complete: true }); setToast({ type: 'success', msg: 'บันทึกแล้วว่าเรียนบทนี้จบ' }); }
    catch (e) { setToast({ type: 'error', msg: e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ' }); }
    finally { setBusy(false); }
  }
  async function quizAction(body: Record<string, unknown>, failed: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (body.action === 'quiz-start') {
        const reply = await postJson<{ data: QuizState }>(`/api/learn/me/courses/${courseId}`, { ...body, lessonId: lesson.id });
        setContent({ ...content, quiz: reply.data });
      } else {
        const reply = await postJson<{ data: { quiz: QuizState; enrollment: LearnerEnrollment } }>(`/api/learn/me/courses/${courseId}`, { ...body, lessonId: lesson.id });
        try { sessionStorage.removeItem(`learn_answers_${String(body.attemptId)}`); } catch { /* ignore */ }
        setContent({ ...content, quiz: reply.data.quiz, enrollment: reply.data.enrollment });
        setEnrollment(reply.data.enrollment);
        if (reply.data.quiz.passed) setDone(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (e) { setToast({ type: 'error', msg: errorText(e, failed) }); }
    finally { setBusy(false); }
  }

  const passedCourse = enrollment.status === 'passed' && !enrollment.expired;
  const canGoNext = !!content.next_lesson_id && (done || content.next_lesson_open || passedCourse);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={`/learn/c/${courseId}`} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft size={14} />{content.course.title}</Link>
        {done && <span className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: VIZ.positive }}><CircleCheck size={16} />เรียนจบบทนี้แล้ว</span>}
      </div>
      <header>
        <p className="text-xs text-gray-500">{LESSON_TYPE_LABEL[lesson.type]}{lesson.type === 'video' && duration ? ` · ${formatDuration(duration)}` : ''}{lesson.required ? '' : ' · ไม่บังคับ'}</p>
        <h1 className="text-2xl font-semibold leading-snug break-words">{lesson.title}</h1>
      </header>

      {lesson.type === 'video' && (
        <section className="space-y-3">
          {lesson.video_src && lesson.video_provider
            ? <VideoPlayer provider={lesson.video_provider} src={lesson.video_src} startAt={startAt} watchedTo={done || !tracking ? null : watched}
                onTick={(at, isPlaying) => {
                  position.current = Math.max(position.current, at); playing.current = isPlaying;
                  const whole = Math.floor(at);
                  setShown(current => (whole > current ? whole : current));
                  // The moment the required point is reached the server is told, without waiting for the next beat.
                  if (tracking && !finished.current && !crossed.current && needed > 0 && at >= needed) { crossed.current = true; send().catch(() => { crossed.current = false; }); }
                }}
                onDuration={setRealLength}
                onEnded={() => { if (tracking && !finished.current) send().catch(() => undefined); }} onBlocked={() => setBlocked(true)} />
            : <ErrorNote message="ไม่พบวิดีโอของบทนี้ กรุณาแจ้งผู้ดูแลหลักสูตร" />}
          {blocked && <ErrorNote message="เปิดวิดีโอจาก YouTube ไม่ได้ เครือข่ายที่ใช้อยู่อาจปิดกั้น YouTube ลองเปลี่ยนเครือข่าย หรือแจ้งผู้ดูแลหลักสูตร" />}
          {tracking && !done && duration > 0 && (
            <div className={cardClass}>
              <ProgressBar percent={(Math.max(shown, watched) * 100) / Math.max(1, needed)} />
              <p className="mt-2 text-sm text-gray-600">ดูถึง {formatDuration(Math.min(Math.max(shown, watched), duration))} จาก {formatDuration(duration)} · บทนี้จบเมื่อดูถึง {formatDuration(needed)} · กดข้ามไปข้างหน้าเกินจุดที่ดูถึงแล้วไม่ได้</p>
            </div>
          )}
          {tracking && !done && realLength != null && needed > realLength && <ErrorNote message={`วิดีโอนี้ยาว ${formatDuration(realLength)} แต่บทเรียนตั้งให้ดูถึง ${formatDuration(needed)} จึงจบบทไม่ได้ กรุณาแจ้งผู้ดูแลหลักสูตรให้แก้ความยาววิดีโอ`} />}
        </section>
      )}

      {lesson.type === 'reading' && <section className={cardClass}><RichText body={lesson.body} images={lesson.images} /></section>}

      {lesson.type === 'file' && (
        <section className={`${cardClass} space-y-3`}>
          {lesson.body && <p className="whitespace-pre-line text-sm leading-6 text-gray-600">{lesson.body}</p>}
          {lesson.file_url
            ? <a href={lesson.file_url} target="_blank" rel="noreferrer" className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}><FileText size={16} />เปิดไฟล์ {lesson.file_name || 'PDF'}<Download size={14} /></a>
            : <ErrorNote message="ไม่พบไฟล์ของบทนี้ กรุณาแจ้งผู้ดูแลหลักสูตร" />}
        </section>
      )}

      {(lesson.type === 'reading' || lesson.type === 'file') && tracking && !done && (
        <section className={`${cardClass} flex flex-wrap items-center justify-between gap-3`}>
          <p className="text-sm text-gray-600">{remaining > 0 ? `บทนี้กำหนดเวลาอ่านขั้นต่ำ เหลืออีก ${remaining >= 60 ? `${Math.ceil(remaining / 60)} นาที` : `${remaining} วินาที`}` : lesson.type === 'file' ? 'เปิดอ่านไฟล์แล้วกดยืนยัน' : 'อ่านจบแล้วกดยืนยัน เพื่อไปบทถัดไป'}</p>
          <button type="button" onClick={() => void confirmRead()} disabled={busy || remaining > 0} className={`${buttonClass} text-white`} style={{ background: VIZ.positive }}><CircleCheck size={16} />{busy ? 'กำลังบันทึก…' : 'อ่านจบแล้ว'}</button>
        </section>
      )}

      {lesson.type === 'quiz' && content.quiz && (
        <section className={cardClass}>
          <QuizPanel quiz={content.quiz} intro={lesson.body} busy={busy}
            onStart={() => void quizAction({ action: 'quiz-start' }, 'เริ่มทำแบบทดสอบไม่สำเร็จ')}
            onSubmit={(attemptId: string, answers: Answers) => void quizAction({ action: 'quiz-submit', attemptId, answers }, 'ส่งคำตอบไม่สำเร็จ คำตอบยังอยู่ กดส่งอีกครั้งได้')} />
        </section>
      )}

      {passedCourse && (
        <section className={cardClass} style={{ borderLeft: `4px solid ${VIZ.positive}` }}>
          <p className="flex items-center gap-2 font-semibold" style={{ color: VIZ.positive }}><CircleCheck size={20} />ผ่านหลักสูตรแล้ว</p>
          <p className="mt-1 text-sm text-gray-600">ผ่านเมื่อ {thaiDate(enrollment.completed_at)}{enrollment.expires_at ? ` · ใช้ได้ถึง ${thaiDate(enrollment.expires_at)}` : ''}{enrollment.pass_code ? ` · รหัสยืนยัน ${enrollment.pass_code}` : ''}</p>
        </section>
      )}

      <nav className="flex flex-wrap items-center justify-between gap-2">
        {content.prev_lesson_id ? <button type="button" onClick={() => router.push(`/learn/c/${courseId}/${content.prev_lesson_id}`)} className={ghostButtonClass}><ArrowLeft size={16} />บทก่อนหน้า</button> : <span />}
        {content.next_lesson_id
          ? <button type="button" disabled={!canGoNext} onClick={() => router.push(`/learn/c/${courseId}/${content.next_lesson_id}`)} title={canGoNext ? undefined : 'เรียนบทนี้ให้จบก่อน'} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>บทถัดไป<ArrowRight size={16} /></button>
          : <Link href={`/learn/c/${courseId}`} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>กลับหน้าหลักสูตร</Link>}
      </nav>
      <ToastView toast={toast} />
    </div>
  );
}
