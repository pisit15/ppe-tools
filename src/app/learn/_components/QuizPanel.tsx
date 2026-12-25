'use client';

import { useEffect, useMemo, useState } from 'react';
import { CircleCheck, RotateCcw, X } from 'lucide-react';
import type { QuizAttemptView, QuizQuestionView, QuizResultView, QuizState } from '@/lib/learn/types';
import { Badge, ProgressBar, VIZ, buttonClass, ghostButtonClass } from './ui';

export type Answers = Record<string, string[]>;

/** One question with its options. Used by the live quiz and by the course maker's preview. */
export function QuestionCard({ question, index, total, chosen, onChange, disabled = false }: {
  question: QuizQuestionView; index: number; total: number; chosen: string[]; onChange: (optionIds: string[]) => void; disabled?: boolean;
}) {
  const multi = question.type === 'multi';
  const toggle = (id: string) => onChange(multi ? (chosen.includes(id) ? chosen.filter(item => item !== id) : [...chosen, id]) : [id]);
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1 text-xs text-gray-500">ข้อ {index + 1} จาก {total} · {multi ? 'เลือกได้หลายคำตอบ' : 'เลือกคำตอบเดียว'}{question.points !== 1 ? ` · ${question.points} คะแนน` : ''}</legend>
      <p className="mb-4 whitespace-pre-line text-lg font-medium leading-7">{question.prompt}</p>
      {question.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={question.image_url} alt="รูปประกอบคำถาม" className="mb-4 max-h-72 rounded-lg border border-gray-200" />
      )}
      <div className="space-y-2">
        {question.options.map(option => {
          const selected = chosen.includes(option.id);
          return (
            <label key={option.id} className="flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 text-[15px]" style={selected ? { borderColor: VIZ.primary, background: `${VIZ.primary}12` } : { borderColor: '#E5E7EB', background: '#fff' }}>
              <input type={multi ? 'checkbox' : 'radio'} name={`q-${question.id}`} checked={selected} onChange={() => toggle(option.id)} className="mt-1 h-4 w-4 shrink-0 accent-[#4E79A7]" />
              <span className="break-words">{option.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const storageKey = (attemptId: string) => `learn_answers_${attemptId}`;
function savedAnswers(attemptId: string): Answers {
  try { const raw = sessionStorage.getItem(storageKey(attemptId)); return raw ? (JSON.parse(raw) as Answers) : {}; } catch { return {}; }
}

/** A sitting in progress: one question a screen, answers kept across a reload, a confirmation before sending. */
function Sitting({ attempt, busy, onSubmit }: { attempt: QuizAttemptView; busy: boolean; onSubmit: (answers: Answers) => void }) {
  const [answers, setAnswers] = useState<Answers>(() => savedAnswers(attempt.id));
  const [at, setAt] = useState(0);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { try { sessionStorage.setItem(storageKey(attempt.id), JSON.stringify(answers)); } catch { /* private mode */ } }, [answers, attempt.id]);
  const total = attempt.questions.length;
  const question = attempt.questions[Math.min(at, total - 1)];
  const unanswered = attempt.questions.filter(item => !(answers[item.id] || []).length).length;
  if (!question) return <p className="text-sm text-gray-500">แบบทดสอบนี้ไม่มีข้อสอบ กรุณาแจ้งผู้ดูแลหลักสูตร</p>;
  return (
    <div className="space-y-5">
      <div>
        <ProgressBar percent={((total - unanswered) * 100) / total} />
        <p className="mt-1 text-xs text-gray-500">ตอบแล้ว {total - unanswered} จาก {total} ข้อ · ครั้งที่ {attempt.attempt_no}</p>
      </div>
      <QuestionCard question={question} index={at} total={total} chosen={answers[question.id] || []} disabled={busy}
        onChange={ids => setAnswers(current => ({ ...current, [question.id]: ids }))} />
      <nav className="flex flex-wrap gap-1.5" aria-label="ไปยังข้อ">
        {attempt.questions.map((item, index) => {
          const answered = (answers[item.id] || []).length > 0;
          return <button key={item.id} type="button" onClick={() => { setAt(index); setConfirming(false); }} aria-current={index === at ? 'true' : undefined} aria-label={`ข้อ ${index + 1}${answered ? ' ตอบแล้ว' : ' ยังไม่ตอบ'}`}
            className="h-8 w-8 rounded-full text-xs font-medium" style={index === at ? { background: VIZ.primary, color: '#fff' } : answered ? { background: `${VIZ.primary}22`, color: VIZ.primary } : { background: VIZ.bg, color: VIZ.lightText }}>{index + 1}</button>;
        })}
      </nav>
      {confirming ? (
        <div className="rounded-lg border px-4 py-3" style={{ borderColor: unanswered ? VIZ.secondary : VIZ.primary, background: unanswered ? `${VIZ.secondary}12` : `${VIZ.primary}0D` }}>
          <p className="text-sm font-medium">{unanswered ? `ยังไม่ได้ตอบ ${unanswered} ข้อ ข้อที่ไม่ตอบจะไม่ได้คะแนน` : 'ตอบครบทุกข้อแล้ว'} — ส่งคำตอบแล้วแก้ไขไม่ได้</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => onSubmit(answers)} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>{busy ? 'กำลังส่ง…' : 'ยืนยันส่งคำตอบ'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={ghostButtonClass}>กลับไปตรวจ</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setAt(index => Math.max(0, index - 1))} disabled={at === 0} className={ghostButtonClass}>ข้อก่อนหน้า</button>
          {at < total - 1
            ? <button type="button" onClick={() => setAt(index => Math.min(total - 1, index + 1))} className={`${buttonClass} text-white`} style={{ background: VIZ.primary }}>ข้อถัดไป</button>
            : <button type="button" onClick={() => setConfirming(true)} className={`${buttonClass} text-white`} style={{ background: VIZ.positive }}>ส่งคำตอบ</button>}
        </div>
      )}
    </div>
  );
}

export function ResultCard({ result, passPercent }: { result: QuizResultView; passPercent: number }) {
  const color = result.passed ? VIZ.positive : VIZ.accent;
  return (
    <div className="space-y-4">
      <div className="rounded-xl px-5 py-4" style={{ background: `${color}12`, borderLeft: `4px solid ${color}` }}>
        <p className="flex items-center gap-2 text-lg font-semibold" style={{ color }}>{result.passed ? <CircleCheck size={22} /> : <X size={22} />}{result.passed ? 'สอบผ่าน' : 'ยังไม่ผ่าน'}</p>
        <p className="mt-1 text-3xl font-semibold" style={{ color: VIZ.text }}>{result.percent}%</p>
        <p className="text-sm text-gray-600">ได้ {result.score} จาก {result.max_score} คะแนน · เกณฑ์ผ่าน {passPercent}% · ครั้งที่ {result.attempt_no}</p>
      </div>
      {result.review.length > 0 && (
        <ol className="space-y-2">
          {result.review.map((item, index) => (
            <li key={index} className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <p className="whitespace-pre-line font-medium">{index + 1}. {item.prompt}</p>
                <Badge color={item.correct ? VIZ.positive : VIZ.accent}>{item.correct ? 'ถูก' : 'ผิด'}</Badge>
              </div>
              <p className="mt-1 text-gray-600">คำตอบของคุณ: {item.selected.length ? item.selected.join(' · ') : 'ไม่ได้ตอบ'}</p>
              {item.answers && <p className="mt-1" style={{ color: VIZ.positive }}>คำตอบที่ถูก: {item.answers.join(' · ')}</p>}
              {item.explanation && <p className="mt-1 text-gray-600">{item.explanation}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

type Props = {
  quiz: QuizState;
  intro: string;
  busy: boolean;
  onStart: () => void;
  onSubmit: (attemptId: string, answers: Answers) => void;
};

export default function QuizPanel({ quiz, intro, busy, onStart, onSubmit }: Props) {
  const left = quiz.attempts_allowed == null ? null : Math.max(0, quiz.attempts_allowed - quiz.attempts_used);
  const facts = useMemo(() => [
    `${quiz.question_total} ข้อ`,
    `เกณฑ์ผ่าน ${quiz.pass_percent}%`,
    quiz.attempts_allowed == null ? 'สอบได้ไม่จำกัดครั้ง' : `สอบได้ ${quiz.attempts_allowed} ครั้ง (เหลือ ${left})`,
  ], [quiz, left]);

  if (quiz.open_attempt) return <Sitting key={quiz.open_attempt.id} attempt={quiz.open_attempt} busy={busy} onSubmit={answers => onSubmit(quiz.open_attempt!.id, answers)} />;
  return (
    <div className="space-y-5">
      {quiz.last_result && <ResultCard result={quiz.last_result} passPercent={quiz.pass_percent} />}
      {!quiz.passed && (
        <div className="rounded-xl border border-gray-200 bg-white px-5 py-4">
          <p className="font-medium">{quiz.last_result ? (left === 0 ? 'สิทธิ์สอบหมดแล้ว' : 'สอบอีกครั้ง') : 'ก่อนเริ่มทำแบบทดสอบ'}</p>
          {intro && !quiz.last_result && <p className="mt-1 whitespace-pre-line text-sm text-gray-600">{intro}</p>}
          <p className="mt-2 text-sm text-gray-600">{facts.join(' · ')}</p>
          {quiz.can_start
            ? <button type="button" onClick={onStart} disabled={busy} className={`${buttonClass} mt-3 text-white`} style={{ background: VIZ.primary }}>{quiz.last_result ? <RotateCcw size={16} /> : null}{busy ? 'กำลังเตรียมข้อสอบ…' : quiz.last_result ? 'สอบใหม่' : 'เริ่มทำแบบทดสอบ'}</button>
            : <p className="mt-3 text-sm font-medium" style={{ color: VIZ.accent }}>{left === 0 ? 'ใช้สิทธิ์สอบครบแล้ว กรุณาติดต่อผู้ดูแลหลักสูตรเพื่อขอสิทธิ์เพิ่ม' : 'ยังเริ่มทำแบบทดสอบไม่ได้ในขณะนี้'}</p>}
        </div>
      )}
    </div>
  );
}
