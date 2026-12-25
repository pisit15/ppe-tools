// E-Learning (/learn) — row types of the lrn_* tables and the payloads the API returns.

export type LearnAudience = 'account' | 'employee' | 'external';
export type CourseStatus = 'draft' | 'published' | 'archived';
export type LessonType = 'video' | 'reading' | 'file' | 'quiz';
export type VideoProvider = 'youtube' | 'storage';
export type QuestionType = 'single' | 'multi';
export type RevealMode = 'none' | 'wrong' | 'full';
export type EnrollmentStatus = 'in_progress' | 'passed' | 'failed';
export type IdentityMethod = 'account' | 'emp_pin' | 'self_declared';
export type LearnerKind = 'account' | 'employee' | 'external';
export type LearnAccountTable = 'admin_accounts' | 'company_users' | 'tools_users';

export type CourseRow = {
  id: string;
  /** Owner company; 'all' = central course made by a Tools admin. */
  company_id: string;
  title: string;
  description: string;
  cover_path: string | null;
  status: CourseStatus;
  version: number;
  audience: LearnAudience[];
  pass_percent: number;
  max_attempts: number | null;
  draw_count: number | null;
  shuffle_options: boolean;
  reveal: RevealMode;
  valid_months: number | null;
  sequential: boolean;
  master_course_id: string | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
};

export type LessonRow = {
  id: string;
  course_id: string;
  position: number;
  type: LessonType;
  title: string;
  required: boolean;
  video_provider: VideoProvider | null;
  video_ref: string | null;
  duration_sec: number | null;
  body: string;
  file_path: string | null;
  file_name: string;
  min_seconds: number;
  created_at: string;
  updated_at: string;
};

export type QuestionRow = {
  id: string;
  course_id: string;
  position: number;
  type: QuestionType;
  prompt: string;
  image_path: string | null;
  explanation: string;
  points: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type OptionRow = { id: string; question_id: string; position: number; label: string; is_correct: boolean };
export type QuestionWithOptions = QuestionRow & { options: OptionRow[] };

export type LinkRow = {
  id: string; company_id: string; token: string; label: string; course_id: string | null;
  is_active: boolean; created_by: string; created_at: string; revoked_at: string | null; revoked_by: string | null;
};

export type LearnerRow = {
  id: string;
  company_id: string;
  kind: LearnerKind;
  account_table: LearnAccountTable | null;
  account_id: string | null;
  username: string | null;
  employee_source: 'company_employees' | 'ppe_employees' | null;
  employee_id: string | null;
  emp_code: string | null;
  personnel_id: string | null;
  display_name: string;
  department: string;
  org_name: string;
  phone: string;
  pin_hash: string | null;
  pin_set_at: string | null;
  created_at: string;
  last_seen_at: string;
};

export type EnrollmentRow = {
  id: string;
  learner_id: string;
  course_id: string;
  company_id: string;
  cycle: number;
  course_version: number;
  status: EnrollmentStatus;
  identity_method: IdentityMethod;
  best_percent: number | null;
  extra_attempts: number;
  started_at: string;
  completed_at: string | null;
  expires_at: string | null;
  pass_code: string | null;
};

export type LessonProgressRow = {
  enrollment_id: string;
  lesson_id: string;
  status: 'in_progress' | 'completed';
  max_position_sec: number;
  seconds_spent: number;
  started_at: string;
  completed_at: string | null;
  updated_at: string;
};

/** One graded question as stored in lrn_attempts.detail. */
export type AttemptDetailItem = {
  question_id: string;
  type: QuestionType;
  prompt: string;
  explanation: string;
  points: number;
  earned: number;
  correct: boolean;
  options: { id: string; label: string; is_correct: boolean; selected: boolean }[];
};

export type AttemptRow = {
  id: string;
  enrollment_id: string;
  lesson_id: string | null;
  attempt_no: number;
  question_ids: string[];
  option_order: Record<string, string[]>;
  detail: AttemptDetailItem[] | null;
  score: number | null;
  max_score: number | null;
  percent: number | null;
  passed: boolean | null;
  started_at: string;
  submitted_at: string | null;
};

// ---------- Course maker (manage) payloads ----------

export type ManageCourseListItem = CourseRow & {
  lesson_count: number;
  question_count: number;
  learners: number;
  passed: number;
  can_edit: boolean;
};

export type ManageCourseDetail = {
  course: CourseRow;
  lessons: LessonRow[];
  questions: QuestionWithOptions[];
  /** Signed read URLs for every uploaded object the course refers to (cover, videos, files, pictures). */
  files: Record<string, string>;
  enrollments: number;
  can_edit: boolean;
};

export type CourseInput = {
  title: string;
  description: string;
  audience: LearnAudience[];
  pass_percent: number;
  max_attempts: number | null;
  draw_count: number | null;
  shuffle_options: boolean;
  reveal: RevealMode;
  valid_months: number | null;
  sequential: boolean;
  cover_path: string | null;
};

export type LessonInput = {
  id?: string;
  type: LessonType;
  title: string;
  required: boolean;
  video_provider: VideoProvider | null;
  video_ref: string | null;
  duration_sec: number | null;
  body: string;
  file_path: string | null;
  file_name: string;
  min_seconds: number;
};

export type QuestionInput = {
  id?: string;
  type: QuestionType;
  prompt: string;
  image_path: string | null;
  explanation: string;
  points: number;
  is_active: boolean;
  options: { label: string; is_correct: boolean }[];
};

// ---------- Learner payloads ----------

export type LearnerCourseState = 'new' | 'in_progress' | 'passed' | 'failed' | 'expired';

export type LearnerCourseCard = {
  id: string;
  title: string;
  description: string;
  cover_url: string | null;
  central: boolean;
  lesson_count: number;
  minutes: number;
  has_quiz: boolean;
  state: LearnerCourseState;
  percent_done: number;
  best_percent: number | null;
  completed_at: string | null;
  expires_at: string | null;
  /** false = withdrawn or archived: the result still shows, the course cannot be opened to continue. */
  available: boolean;
};

export type LearnerLessonState = 'locked' | 'open' | 'completed';
export type LearnerLesson = {
  id: string;
  position: number;
  type: LessonType;
  title: string;
  required: boolean;
  duration_sec: number | null;
  min_seconds: number;
  state: LearnerLessonState;
};

export type LearnerEnrollment = {
  id: string;
  status: EnrollmentStatus;
  expired: boolean;
  course_version: number;
  best_percent: number | null;
  started_at: string;
  completed_at: string | null;
  expires_at: string | null;
  pass_code: string | null;
};

export type LearnerCourseView = {
  course: {
    id: string; title: string; description: string; cover_url: string | null; central: boolean;
    pass_percent: number; max_attempts: number | null; sequential: boolean; valid_months: number | null; minutes: number; available: boolean;
  };
  lessons: LearnerLesson[];
  enrollment: LearnerEnrollment | null;
  learner_name: string;
};

export type QuizQuestionView = {
  id: string;
  type: QuestionType;
  prompt: string;
  image_url: string | null;
  points: number;
  options: { id: string; label: string }[];
};
export type QuizAttemptView = { id: string; attempt_no: number; started_at: string; questions: QuizQuestionView[] };

export type QuizReviewItem = {
  prompt: string;
  correct: boolean;
  /** What the learner chose. */
  selected: string[];
  /** Present only when the course reveals full answers. */
  answers?: string[];
  explanation?: string;
};
export type QuizResultView = {
  attempt_no: number;
  score: number;
  max_score: number;
  percent: number;
  passed: boolean;
  submitted_at: string;
  /** Empty when the course shows the score only. */
  review: QuizReviewItem[];
};

export type QuizState = {
  pass_percent: number;
  question_total: number;
  attempts_used: number;
  /** null = unlimited */
  attempts_allowed: number | null;
  can_start: boolean;
  passed: boolean;
  open_attempt: QuizAttemptView | null;
  last_result: QuizResultView | null;
};

export type LessonContentView = {
  lesson: LearnerLesson & {
    body: string;
    video_provider: VideoProvider | null;
    /** YouTube id, or a signed URL of the uploaded video. */
    video_src: string | null;
    file_url: string | null;
    file_name: string;
    /** Signed URLs of pictures used in the reading body, keyed by object path. */
    images: Record<string, string>;
    max_position_sec: number;
    seconds_spent: number;
    /** Seconds since this lesson was first opened; the minimum reading time counts from then. */
    opened_seconds: number;
  };
  quiz: QuizState | null;
  next_lesson_id: string | null;
  /** The next lesson can be opened now, without finishing this one first. */
  next_lesson_open: boolean;
  prev_lesson_id: string | null;
  course: { id: string; title: string };
  enrollment: LearnerEnrollment;
};

// ---------- Results (course owner / admin) ----------

export type ResultRow = {
  enrollment_id: string;
  course_id: string;
  course_title: string;
  course_central: boolean;
  company_id: string;
  learner_name: string;
  learner_kind: LearnerKind;
  department: string;
  org_name: string;
  identity_method: IdentityMethod;
  status: EnrollmentStatus;
  expired: boolean;
  best_percent: number | null;
  attempts: number;
  lessons_done: number;
  lessons_total: number;
  started_at: string;
  completed_at: string | null;
  expires_at: string | null;
  course_version: number;
};

export type ResultDetail = ResultRow & {
  username: string | null;
  extra_attempts: number;
  attempts_allowed: number | null;
  /** The viewer may give this learner more sittings. */
  can_grant: boolean;
  lessons: { id: string; title: string; type: LessonType; required: boolean; status: 'not_started' | 'in_progress' | 'completed'; seconds_spent: number; completed_at: string | null }[];
  attempt_list: { attempt_no: number; percent: number | null; passed: boolean | null; score: number | null; max_score: number | null; started_at: string; submitted_at: string | null; detail: AttemptDetailItem[] | null }[];
};

export type ResultsPayload = {
  rows: ResultRow[];
  courses: { id: string; title: string; central: boolean }[];
  companies: string[];
  truncated: boolean;
};
