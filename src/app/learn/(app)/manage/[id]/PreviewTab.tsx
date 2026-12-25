'use client';

import { useMemo, useState } from 'react';
import { BookOpen, CirclePlay, FileText, ListChecks } from 'lucide-react';
import { LESSON_TYPE_LABEL } from '@/lib/learn/constants';
import { isUsableQuestion } from '@/lib/learn/grading';
import { formatDuration } from '@/lib/learn/media';
import type { LessonType, QuizQuestionView } from '@/lib/learn/types';
import { QuestionCard, type Answers } from '../../../_components/QuizPanel';
import RichText from '../../../_components/RichText';
import VideoPlayer from '../../../_components/VideoPlayer';
import { VIZ, cardClass } from '../../../_components/ui';
import type { EditorProps } from './page';

const TYPE_ICON: Record<LessonType, typeof BookOpen> = { video: CirclePlay, reading: BookOpen, file: FileText, quiz: ListChecks };

/** The lessons as a learner sees them. Nothing here is recorded, and the video can be skipped freely. */
export default function PreviewTab({ detail, files }: EditorProps) {
  const [selected, setSelected] = useState<string | null>(detail.lessons[0]?.id || null);
  const [answers, setAnswers] = useState<Answers>({});
  const lesson = detail.lessons.find(item => item.id === selected) || detail.lessons[0];
  const questions = useMemo<QuizQuestionView[]>(() => detail.questions.filter(isUsableQuestion).map(question => ({
    id: question.id, type: question.type, prompt: question.prompt, points: question.points,
    image_url: question.image_path ? files[question.image_path] || null : null,
    options: question.options.map(option => ({ id: option.id, label: option.label })),
  })), [detail.questions, files]);

  if (!lesson) return <p className={`${cardClass} text-center text-sm text-gray-500`}>ยังไม่มีบทเรียนให้ดูตัวอย่าง</p>;
  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      <nav className={`${cardClass} !p-2 h-fit`} aria-label="บทเรียน">
        {detail.lessons.map((item, index) => {
          const Icon = TYPE_ICON[item.type]; const active = item.id === lesson.id;
          return <button key={item.id} type="button" onClick={() => setSelected(item.id)} aria-current={active ? 'true' : undefined} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm" style={active ? { background: `${VIZ.primary}14`, color: VIZ.primary } : { color: VIZ.text }}><Icon size={15} className="shrink-0" /><span className="min-w-0 break-words">{index + 1}. {item.title}</span></button>;
        })}
      </nav>
      <div className="space-y-4 min-w-0">
        <p className="rounded-lg px-4 py-2 text-sm" style={{ background: `${VIZ.secondary}14`, color: '#9a5a12' }}>ตัวอย่างสำหรับผู้สร้างหลักสูตร ไม่บันทึกความคืบหน้าหรือคะแนน</p>
        <header>
          <p className="text-xs text-gray-500">{LESSON_TYPE_LABEL[lesson.type]}{lesson.type === 'video' && lesson.duration_sec ? ` · ${formatDuration(lesson.duration_sec)}` : ''}{lesson.required ? '' : ' · ไม่บังคับ'}</p>
          <h2 className="text-xl font-semibold break-words">{lesson.title}</h2>
        </header>
        {lesson.type === 'video' && (lesson.video_ref && lesson.video_provider && (lesson.video_provider === 'youtube' || files[lesson.video_ref])
          ? <VideoPlayer key={lesson.id} provider={lesson.video_provider} src={lesson.video_provider === 'youtube' ? lesson.video_ref : files[lesson.video_ref]} watchedTo={null} />
          : <p className={`${cardClass} text-sm text-gray-500`}>บทนี้ยังไม่มีวิดีโอ</p>)}
        {lesson.type === 'reading' && <section className={cardClass}>{lesson.body.trim() ? <RichText body={lesson.body} images={files} /> : <p className="text-sm text-gray-500">บทนี้ยังไม่มีเนื้อหา</p>}</section>}
        {lesson.type === 'file' && (
          <section className={`${cardClass} space-y-3`}>
            {lesson.body && <p className="whitespace-pre-line text-sm leading-6 text-gray-600">{lesson.body}</p>}
            {lesson.file_path && files[lesson.file_path] ? <a href={files[lesson.file_path]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 underline" style={{ color: VIZ.primary }}><FileText size={16} />เปิดไฟล์ {lesson.file_name || 'PDF'}</a> : <p className="text-sm text-gray-500">บทนี้ยังไม่มีไฟล์</p>}
          </section>
        )}
        {lesson.type === 'quiz' && (
          <section className="space-y-4">
            {lesson.body && <p className={`${cardClass} whitespace-pre-line text-sm text-gray-600`}>{lesson.body}</p>}
            <p className="text-sm text-gray-600">เกณฑ์ผ่าน {detail.course.pass_percent}% · {detail.course.draw_count ? `สุ่มครั้งละ ${Math.min(detail.course.draw_count, questions.length)} จาก ${questions.length} ข้อ` : `${questions.length} ข้อ`} · ผู้เรียนเห็นทีละข้อ</p>
            {questions.length === 0 && <p className={`${cardClass} text-sm text-gray-500`}>คลังข้อสอบยังไม่มีข้อที่ใช้ได้</p>}
            {questions.map((question, index) => (
              <div key={question.id} className={cardClass}>
                <QuestionCard question={question} index={index} total={questions.length} chosen={answers[question.id] || []} onChange={ids => setAnswers(current => ({ ...current, [question.id]: ids }))} />
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
