import type { ThemeConfig } from '../utils/themeManager';

export type PageId =
  | 'dashboard'
  | 'study-room'
  | 'teacher-chat'
  | 'snap-solve'
  | 'flashcards'
  | 'calculator'
  | 'sources'
  | 'scheduler'
  | 'notes'
  | 'themes'
  | 'export-backup'
  | 'settings';

export interface TeacherChatMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  createdAt: string;
  subjectId?: SubjectId | 'general';
  subjectLabel?: string;
  lessonLabel?: string;
  executedTools?: Array<{
    action:
      | 'navigate'
      | 'open_tool'
      | 'create_task'
      | 'start_pomodoro'
      | 'pause_pomodoro'
      | 'reset_pomodoro'
      | 'switch_pomodoro_mode';
    target: string;
    value?: string;
  }>;
}

export type KnownSubjectId =
  | 'arabic'
  | 'english'
  | 'german'
  | 'math'
  | 'science'
  | 'programming'
  | 'religion'
  | 'philosophy'
  | 'history';

export type SubjectId = KnownSubjectId | (string & {});

export type EnglishTrack = 'O-Level' | 'A-Level';

export type StudyModeId =
  | 'detailed'
  | 'script'
  | 'qa'
  | 'specific'
  | 'quick_review'
  | 'comprehensive_review'
  | 'question_bank'
  | 'exam'
  | 'comprehensive_exam';

export type SourceType =
  | 'ministry_book'
  | 'summary_sheet'
  | 'video_article'
  | 'video_link'
  | 'playlist'
  | 'web_article';

export type SourceLevel = 'O-Level' | 'A-Level';

export type AiProvider = 'openrouter_backend' | 'gemini' | 'openai_compatible' | 'ollama';

export type OpenAiPreset = 'groq' | 'openrouter' | 'mistral' | 'custom';

export interface LessonItem {
  id: string;
  title: string;
  completed: boolean;
}

export interface BranchItem {
  id: string;
  title: string;
  lessons: LessonItem[];
  subBranches?: BranchItem[];
}

export interface SubjectData {
  id: SubjectId;
  nameAr: string;
  nameEn: string;
  description: string;
  branches: BranchItem[];
  isStrictArabic?: boolean;
}

export interface SourceImageAttachment {
  id: string;
  label: string;
  dataUrl: string;
  pageNumber?: number;
}

export interface SourceItem {
  id: string;
  subjectId: SubjectId;
  title: string;
  type: SourceType;
  level?: SourceLevel;
  content: string;
  sourceUrl?: string;
  images?: SourceImageAttachment[];
  charCount: number;
  pageCount?: number;
  hasPdfBlob?: boolean;
  active: boolean;
  createdAt: string;
}

export interface SourceAnalysisReport {
  overview: string;
  coverageAssessment: string;
  keyConcepts: string[];
  studyRecommendations: string[];
  branchesCount: number;
  lessonsCount: number;
  chunksAnalyzed: number;
}

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctIndex: number;
  difficulty: 'easy' | 'medium' | 'hard';
  explanation: string;
}

export interface QuizAttempt {
  id: string;
  subjectId: SubjectId;
  branchTitle: string;
  lessonTitle: string;
  totalQuestions: number;
  correctAnswers: number;
  scorePercent: number;
  createdAt: string;
}

export interface SavedNote {
  id: string;
  subjectId: SubjectId;
  branchTitle: string;
  lessonTitle: string;
  modeId: StudyModeId;
  title: string;
  content: string;
  questions?: QuizQuestion[];
  createdAt: string;
}

export interface StudyTask {
  id: string;
  subjectId: SubjectId;
  branchTitle: string;
  lessonTitle: string;
  modeId: StudyModeId;
  durationMinutes: number;
  completed: boolean;
  notes?: string;
}

export interface ScheduleDay {
  dayIndex: number;
  dateLabel: string;
  focusTheme: string;
  tasks: StudyTask[];
}

export interface StudySchedule {
  id: string;
  examDate: string;
  dailyHours: number;
  selectedSubjects: SubjectId[];
  days: ScheduleDay[];
  createdAt: string;
}

export interface AppSettings {
  provider: AiProvider;
  modelId: string;
  customModelId: string;
  customGeminiApiKey: string;
  customMistralApiKey?: string;
  openAiPreset: OpenAiPreset;
  openAiBaseUrl: string;
  openAiApiKey: string;
  ollamaBaseUrl: string;
  systemInstruction: string;
  pomodoroFocusMinutes: number;
  pomodoroBreakMinutes: number;
  defaultEnglishTrack: EnglishTrack;
  languageSchoolMode: boolean;
  theme: 'dark' | 'light';
  autoSyncSources: boolean;
}

export interface StudyContextPrefill {
  subjectId: SubjectId;
  branchTitle?: string;
  lessonTitle?: string;
  modeId?: StudyModeId;
  autoTrigger?: boolean;
}

export interface AppState {
  version: number;
  subjects: SubjectData[];
  englishTrack: EnglishTrack;
  sources: SourceItem[];
  notes: SavedNote[];
  schedule: StudySchedule | null;
  studyMinutes: number;
  studyDates: string[]; // YYYY-MM-DD dates with completed focus sessions
  quizAttempts: QuizAttempt[];
  settings: AppSettings;
  themeConfig?: ThemeConfig;
}
