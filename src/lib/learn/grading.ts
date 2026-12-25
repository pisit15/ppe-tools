// Pure rules of the course: which lessons are open, how a quiz is drawn and graded, when a course is passed.
// No database and no Node-only imports, so the same code is unit-tested and reused by every route.
import { LEARN_LIMITS } from './constants';
import type { AttemptDetailItem, LearnerLessonState, QuestionWithOptions, QuizReviewItem, RevealMode } from './types';

export type Rng = () => number;

export function shuffled<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** A question can be asked only when it can be answered: two options or more, and a correct one. */
export function isUsableQuestion(question: QuestionWithOptions): boolean {
  const correct = question.options.filter(option => option.is_correct).length;
  if (!question.is_active || question.options.length < 2) return false;
  return question.type === 'single' ? correct === 1 : correct >= 1;
}

/** The questions of one sitting: a random subset when the course draws fewer than it has, always in the author's order. */
export function pickQuestions(questions: QuestionWithOptions[], drawCount: number | null, rng: Rng = Math.random): QuestionWithOptions[] {
  const usable = questions.filter(isUsableQuestion).sort((a, b) => a.position - b.position);
  if (drawCount == null || drawCount >= usable.length) return usable;
  const chosen = new Set(shuffled(usable, rng).slice(0, drawCount).map(question => question.id));
  return usable.filter(question => chosen.has(question.id));
}

export function optionOrder(question: QuestionWithOptions, shuffle: boolean, rng: Rng = Math.random): string[] {
  const ordered = [...question.options].sort((a, b) => a.position - b.position).map(option => option.id);
  return shuffle ? shuffled(ordered, rng) : ordered;
}

/** Whole percent, rounded down, so the number shown never reads as a pass when it is not one. */
export const percentOf = (score: number, maxScore: number) => (maxScore > 0 ? Math.floor((score * 100) / maxScore) : 0);
export const isPass = (score: number, maxScore: number, passPercent: number) => maxScore > 0 && score * 100 >= passPercent * maxScore;

/**
 * Grades one sitting. A question earns its points only when the chosen options are exactly the correct ones;
 * ids that are not options of the question are ignored, and an unanswered question earns nothing.
 */
export function gradeAttempt(
  questions: QuestionWithOptions[],
  order: Record<string, string[]>,
  answers: Record<string, string[]>,
): { detail: AttemptDetailItem[]; score: number; max_score: number; percent: number } {
  const detail = questions.map(question => {
    const byId = new Map(question.options.map(option => [option.id, option]));
    const sequence = (order[question.id] || []).filter(id => byId.has(id));
    for (const option of question.options) if (!sequence.includes(option.id)) sequence.push(option.id);
    const picked = new Set((answers[question.id] || []).filter(id => byId.has(id)));
    const chosen = question.type === 'single' && picked.size > 1 ? new Set<string>() : picked;
    const correctIds = question.options.filter(option => option.is_correct).map(option => option.id);
    const correct = chosen.size === correctIds.length && correctIds.every(id => chosen.has(id));
    return {
      question_id: question.id, type: question.type, prompt: question.prompt, explanation: question.explanation,
      points: question.points, earned: correct ? question.points : 0, correct,
      options: sequence.map(id => { const option = byId.get(id)!; return { id, label: option.label, is_correct: option.is_correct, selected: chosen.has(id) }; }),
    };
  });
  const score = detail.reduce((total, item) => total + item.earned, 0);
  const max_score = detail.reduce((total, item) => total + item.points, 0);
  return { detail, score, max_score, percent: percentOf(score, max_score) };
}

/** What the learner may see after a sitting, by the course's reveal setting. */
export function reviewFor(detail: AttemptDetailItem[] | null, reveal: RevealMode): QuizReviewItem[] {
  if (!detail || reveal === 'none') return [];
  return detail.map(item => {
    const base: QuizReviewItem = { prompt: item.prompt, correct: item.correct, selected: item.options.filter(option => option.selected).map(option => option.label) };
    if (reveal !== 'full') return base;
    return { ...base, answers: item.options.filter(option => option.is_correct).map(option => option.label), explanation: item.explanation };
  });
}

/** null = unlimited. Extra sittings granted by the course owner are added to the course's limit. */
export const attemptsAllowed = (maxAttempts: number | null, extra: number) => (maxAttempts == null ? null : maxAttempts + Math.max(0, extra));

type LessonKey = { id: string; position: number; required: boolean };

/** In a sequential course a lesson opens once every required lesson before it is done. */
export function lessonStates(lessons: LessonKey[], completed: ReadonlySet<string>, sequential: boolean): Map<string, LearnerLessonState> {
  const states = new Map<string, LearnerLessonState>();
  let blocked = false;
  for (const lesson of [...lessons].sort((a, b) => a.position - b.position)) {
    if (completed.has(lesson.id)) states.set(lesson.id, 'completed');
    else {
      states.set(lesson.id, sequential && blocked ? 'locked' : 'open');
      if (lesson.required) blocked = true;
    }
  }
  return states;
}

/** A course is passed when every required lesson is done (the quiz is done only by a passing sitting). */
export function courseComplete(lessons: LessonKey[], completed: ReadonlySet<string>): boolean {
  if (!lessons.length) return false;
  const required = lessons.filter(lesson => lesson.required);
  return (required.length ? required : lessons).every(lesson => completed.has(lesson.id));
}

export function percentDone(lessons: LessonKey[], completed: ReadonlySet<string>): number {
  const counted = lessons.filter(lesson => lesson.required);
  const list = counted.length ? counted : lessons;
  return list.length ? Math.round((list.filter(lesson => completed.has(lesson.id)).length * 100) / list.length) : 0;
}

export const videoDone = (maxPositionSec: number, durationSec: number) => durationSec > 0 && maxPositionSec >= Math.floor(durationSec * LEARN_LIMITS.videoPassRatio);

/**
 * The furthest video position the server accepts from a heartbeat. The reported position cannot move ahead
 * faster than the clock since the last accepted heartbeat (double speed plus a small allowance), so calling
 * the API with a large number does not finish a video.
 */
export function acceptedPosition(previousMax: number, reported: number, elapsedSec: number, durationSec: number | null): number {
  if (!Number.isFinite(reported) || reported <= previousMax) return previousMax;
  const ceiling = previousMax + Math.max(0, elapsedSec) * 2 + 15;
  const accepted = Math.floor(Math.min(reported, ceiling));
  return durationSec ? Math.min(accepted, durationSec) : accepted;
}

/** 2026-12-11 + 12 months → 2027-12-11 (clamped to the last day of a shorter month). */
export function addMonths(iso: string, months: number): string {
  const date = new Date(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString();
}

export const isExpired = (expiresAt: string | null, now: number = Date.now()) => !!expiresAt && new Date(expiresAt).getTime() <= now;
