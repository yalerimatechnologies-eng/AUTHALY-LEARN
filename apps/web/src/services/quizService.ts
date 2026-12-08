import { noticeDialog } from './dialog';
import { loadConfig, saveConfig } from './configStore';
import { recordAuditEvent } from './auditService';

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  correctIndex: number;
}

export interface LearningQuiz {
  id: string;
  title: string;
  topic: string;
  timeLimitMinutes: number;
  isPublished: boolean;
  createdAt: string;
  questions: QuizQuestion[];
  maxAttempts?: number;
  opensAt?: string;
  closesAt?: string;
  audience?: string[]; // student user ids; empty means every student
}

const STORAGE_KEY = 'authaly.quizzes.live.v2';
const CONFIG_KEY = 'live_learning_quizzes_v2';

function readLocalQuizzes(): LearningQuiz[] {
  try {
    localStorage.removeItem('authaly.quizzes.vault');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LearningQuiz[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalQuizzes(quizzes: LearningQuiz[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(quizzes));
  } catch {
    // Ignore storage errors
  }
}

async function syncQuizzes(quizzes: LearningQuiz[]): Promise<void> {
  writeLocalQuizzes(quizzes);
  if (!(await saveConfig(CONFIG_KEY, quizzes))) {
    void noticeDialog({ title: 'Saved on this device only', message: 'Quizzes were saved on this device only. Learners cannot see the change. Check your connection and sign in again.', tone: 'warning' });
  }
}

export async function fetchQuizzes(): Promise<LearningQuiz[]> {
  const remote = await loadConfig<LearningQuiz[]>(CONFIG_KEY);
  if (Array.isArray(remote)) {
    writeLocalQuizzes(remote);
    return remote;
  }
  return readLocalQuizzes();
}

export async function createQuiz(input: {
  title: string;
  topic: string;
  timeLimitMinutes: number;
  questions: QuizQuestion[];
  maxAttempts?: number;
  opensAt?: string;
  closesAt?: string;
  isPublished?: boolean;
  audience?: string[];
}): Promise<LearningQuiz[]> {
  const current = await fetchQuizzes();
  const next: LearningQuiz = {
    id: `quiz-${Date.now()}`,
    title: input.title.trim(),
    topic: input.topic.trim(),
    timeLimitMinutes: input.timeLimitMinutes,
    isPublished: input.isPublished ?? true,
    maxAttempts: input.maxAttempts,
    opensAt: input.opensAt,
    closesAt: input.closesAt,
    audience: input.audience ?? [],
    createdAt: new Date().toISOString(),
    questions: input.questions,
  };
  const updated = [next, ...current];
  await syncQuizzes(updated);
  await recordAuditEvent('assessment', `Created quiz: ${next.title}`, `Topic: ${next.topic}`);
  return updated;
}

export async function toggleQuizPublished(quizId: string): Promise<LearningQuiz[]> {
  const current = await fetchQuizzes();
  const updated = current.map((q) => (q.id === quizId ? { ...q, isPublished: !q.isPublished } : q));
  await syncQuizzes(updated);
  return updated;
}

export async function deleteQuiz(quizId: string): Promise<LearningQuiz[]> {
  const current = await fetchQuizzes();
  const updated = current.filter((q) => q.id !== quizId);
  await syncQuizzes(updated);
  return updated;
}

// Backward-compatible aliases for existing imports
export type Quiz = LearningQuiz;
export const fetchPublishedQuizzes = fetchQuizzes;
