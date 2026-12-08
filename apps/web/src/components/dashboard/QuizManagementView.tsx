import { noticeDialog } from '../../services/dialog';
import React, { useEffect, useState } from 'react';
import {
  HelpCircle,
  Plus,
  Trash2,
  CheckCircle2,
  ListChecks,
} from 'lucide-react';
import { EmptyState } from './EmptyState';
import {
  createQuiz,
  deleteQuiz,
  toggleQuizPublished,
  type Quiz,
  type QuizQuestion,
} from '../../services/quizService';
import { QUIZ_TEMPLATES } from '../../services/quizTemplates';
import { fetchClientDirectory, type ClientProfile } from '../../services/clientDirectoryService';

interface QuizManagementViewProps {
  quizzes: Quiz[];
  onQuizzesUpdated: (quizzes: Quiz[]) => void;
}

export const QuizManagementView: React.FC<QuizManagementViewProps> = ({
  quizzes,
  onQuizzesUpdated,
}) => {
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [title, setTitle] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [timeLimit, setTimeLimit] = useState<number>(10);

  // Question drafting
  const [qText, setQText] = useState<string>('');
  const [options, setOptions] = useState<string[]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState<number>(0);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<number>(0);
  const [opensAt, setOpensAt] = useState<string>('');
  const [closesAt, setClosesAt] = useState<string>('');
  const [publishNow, setPublishNow] = useState<boolean>(true);
  const [toSelected, setToSelected] = useState<boolean>(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [students, setStudents] = useState<ClientProfile[]>([]);

  useEffect(() => {
    if (isCreating) {
      fetchClientDirectory()
        .then(setStudents)
        .catch(() => setNotice('Could not load the student list.'));
    }
  }, [isCreating]);

  const applyTemplate = (name: string) => {
    const template = QUIZ_TEMPLATES.find((item) => item.name === name);
    if (!template) return;
    setTitle(template.name);
    setDescription(template.topic);
    setTimeLimit(template.minutes);
    setAttempts(template.attempts);
    setOptions([...template.options]);
    setCorrectIndex(0);
  };

  // Copy an existing quiz into the editor as a reusable template.
  const reuseQuiz = (quiz: Quiz) => {
    setTitle(`${quiz.title} (copy)`);
    setDescription(quiz.topic);
    setTimeLimit(quiz.timeLimitMinutes);
    setAttempts(quiz.maxAttempts ?? 0);
    setQuestions(quiz.questions.map((q) => ({ ...q })));
    setIsCreating(true);
  };

  const togglePublished = async (id: string) => {
    onQuizzesUpdated(await toggleQuizPublished(id));
  };

  const handleAddQuestion = () => {
    if (!qText.trim()) return;
    const filledOptions = options.map((opt, i) => opt.trim() || `Option ${i + 1}`);
    const newQ: QuizQuestion = {
      id: `q-${Date.now()}`,
      prompt: qText.trim(),
      options: filledOptions,
      correctIndex: correctIndex,
    };

    setQuestions((prev) => [...prev, newQ]);
    setQText('');
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
  };

  const handleSaveQuiz = async () => {
    if (!title.trim() || questions.length === 0) {
      void noticeDialog({ title: 'The quiz is not ready', message: 'Please enter a quiz title and add at least one question.', tone: 'warning' });
      return;
    }

    if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) {
      void noticeDialog({ title: 'Check the times', message: 'The closing time must be after the opening time.', tone: 'warning' });
      return;
    }

    if (closesAt && new Date(closesAt).getTime() <= Date.now()) {
      void noticeDialog({ title: 'Closing time has passed', message: 'The closing time is already in the past, so students could not take this quiz. Choose a later closing time, or leave it empty.', tone: 'warning' });
      return;
    }

    if (toSelected && chosen.length === 0) {
      void noticeDialog({ title: 'Choose who gets the quiz', message: 'Select at least one student, or choose All students.', tone: 'warning' });
      return;
    }

    const updated = await createQuiz({
      audience: toSelected ? chosen : [],
      maxAttempts: attempts,
      opensAt: opensAt ? new Date(opensAt).toISOString() : undefined,
      closesAt: closesAt ? new Date(closesAt).toISOString() : undefined,
      isPublished: publishNow,
      title,
      topic: description.trim() || title.trim(),
      timeLimitMinutes: timeLimit,
      questions,
    });
    onQuizzesUpdated(updated);
    const created = updated[0];
    setTitle('');
    setDescription('');
    setTimeLimit(10);
    setAttempts(0);
    setOpensAt('');
    setClosesAt('');
    setQuestions([]);
    setToSelected(false);
    setChosen([]);
    setIsCreating(false);
    setNotice(`Quiz "${created.title}" ${created.isPublished ? 'published' : 'saved as draft'}.`);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleDeleteQuiz = async (id: string) => {
    await deleteQuiz(id);
    onQuizzesUpdated(quizzes.filter((q) => q.id !== id));
  };

  return (
    <div className="authaly-quiz-bg space-y-6 rounded-3xl p-3">
      {/* Header bar */}
      <div className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-charcoal-950">
            Assessments & Learning Quizzes
          </h3>
          <p className="text-xs text-charcoal-600 mt-1">
            Author lightweight interactive assessments broadcast to student participants.
          </p>
        </div>
        <button
          onClick={() => setIsCreating(!isCreating)}
          className="inline-flex items-center gap-2 rounded-xl bg-charcoal-950 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-charcoal-900 transition active:scale-[0.98]"
        >
          <Plus className="h-4 w-4 text-electric-cyan" />
          <span>{isCreating ? 'Close Creator' : 'Create New Assessment'}</span>
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 p-3 rounded-2xl border border-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Quiz Creation Form */}
      {isCreating && (
        <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900 pb-2 border-b border-silver-200">
            Assessment Details
          </h4>

          <select aria-label="Template" defaultValue="" onChange={(e) => applyTemplate(e.target.value)} className="w-full rounded-xl bg-silver-50 px-3.5 py-2.5 text-xs border border-silver-300">
            <option value="" disabled>Start from a template…</option>
            {QUIZ_TEMPLATES.map((item) => (
              <option key={item.name} value={item.name}>{item.name}</option>
            ))}
          </select>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label>Attempts allowed (0 = unlimited)
              <input type="number" min="0" max="20" value={attempts} onChange={(e) => setAttempts(Math.max(0, parseInt(e.target.value) || 0))} className="mt-1 w-full rounded-xl bg-silver-50 px-3 py-2 border border-silver-300" />
            </label>
            <label>Opens (optional)
              <input type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} className="mt-1 w-full rounded-xl bg-silver-50 px-3 py-2 border border-silver-300" />
            </label>
            <label>Closes (optional)
              <input type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} className="mt-1 w-full rounded-xl bg-silver-50 px-3 py-2 border border-silver-300" />
            </label>
          </div>
          <p className="text-xs text-charcoal-600">Time limit in minutes is the second box below (0 = untimed).</p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Assessment Title (e.g., Module 1 Review)"
              className="sm:col-span-2 rounded-xl bg-silver-50 px-3.5 py-2.5 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            />
            <input
              type="number"
              min="0"
              max="180"
              aria-label="Time limit in minutes"
              value={timeLimit}
              onChange={(e) => setTimeLimit(Math.max(0, parseInt(e.target.value) || 0))}
              placeholder="Time limit (minutes)"
              className="rounded-xl bg-silver-50 px-3.5 py-2.5 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief description or instructions for learners"
              className="sm:col-span-3 rounded-xl bg-silver-50 px-3.5 py-2.5 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            />
          </div>

          {/* Add Questions Section */}
          <div className="p-4 rounded-2xl bg-silver-50 border border-silver-200 space-y-3">
            <h5 className="text-xs font-bold text-charcoal-900">
              Add Question #{questions.length + 1}
            </h5>
            <input
              type="text"
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              placeholder="Question statement"
              className="w-full rounded-xl bg-white px-3.5 py-2 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correct-option"
                    checked={correctIndex === idx}
                    onChange={() => setCorrectIndex(idx)}
                    className="accent-electric-blue"
                  />
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const next = [...options];
                      next[idx] = e.target.value;
                      setOptions(next);
                    }}
                    placeholder={`Option ${idx + 1}`}
                    className="flex-1 rounded-lg bg-white px-3 py-1.5 text-xs text-charcoal-950 border border-silver-300 focus:outline-none focus:border-electric-blue"
                  />
                </div>
              ))}
            </div>

            <button
              onClick={handleAddQuestion}
              className="inline-flex items-center gap-1.5 rounded-xl bg-silver-200 px-3 py-2 text-xs font-semibold text-charcoal-800 hover:bg-silver-300 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Attach Question to Quiz</span>
            </button>
          </div>

          {/* Staged Questions List */}
          {questions.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-semibold text-charcoal-700">
                Staged Questions ({questions.length})
              </span>
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  className="p-2.5 rounded-xl bg-silver-100 flex items-center justify-between text-xs"
                >
                  <span className="font-medium text-charcoal-900 truncate">
                    {idx + 1}. {q.prompt}
                  </span>
                  <span className="font-mono text-emerald-700 text-[11px] shrink-0">
                    Correct: Option {q.correctIndex + 1}
                  </span>
                </div>
              ))}
            </div>
          )}

          <fieldset className="space-y-2 rounded-2xl border border-silver-300 p-3 text-xs">
            <legend className="px-1 font-bold">Who receives this quiz?</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="audience" checked={!toSelected} onChange={() => setToSelected(false)} />
              All students
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="audience" checked={toSelected} onChange={() => setToSelected(true)} />
              Selected students only ({chosen.length} chosen)
            </label>
            {toSelected && (
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl bg-silver-50 p-2">
                {students.length === 0 && <p>No students found yet.</p>}
                {students.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 py-1">
                    <input
                      type="checkbox"
                      checked={chosen.includes(s.id)}
                      onChange={(e) => setChosen((c) => (e.target.checked ? [...c, s.id] : c.filter((x) => x !== s.id)))}
                    />
                    {s.fullName} ({s.email})
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={publishNow} onChange={(e) => setPublishNow(e.target.checked)} />
            Publish now (untick to save a draft)
          </label>

          <button
            onClick={handleSaveQuiz}
            className="w-full rounded-2xl bg-charcoal-950 py-3 text-xs font-bold text-white shadow-btn-black hover:bg-charcoal-900 transition"
          >
            Save assessment
          </button>
        </section>
      )}

      {/* Published Quizzes List */}
      <section className="rounded-3xl bg-white p-6 border border-silver-200 shadow-sm space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-silver-200">
          <ListChecks className="h-4 w-4 text-electric-blue" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-charcoal-900">
            Active Assessments ({quizzes.length})
          </h4>
        </div>

        {quizzes.length === 0 ? (
          <EmptyState
            icon={HelpCircle}
            title="No assessments published"
            description="Create an assessment above to test participant comprehension with low-bandwidth delivery."
          />
        ) : (
          <div className="space-y-3">
            {quizzes.map((quiz) => (
              <div
                key={quiz.id}
                className="flex items-center justify-between p-4 rounded-2xl bg-silver-50 border border-silver-200"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-charcoal-950 truncate">{quiz.title}</p>
                    <span className="text-[10px] font-mono text-charcoal-500 bg-white px-2 py-0.5 rounded border border-silver-200">
                      {quiz.questions.length} Questions • {quiz.timeLimitMinutes}m
                    </span>
                  </div>
                  <p className="text-[11px] text-charcoal-600 truncate">{quiz.topic}</p>
                  <p className="text-[11px] font-semibold text-electric-blue">
                    {quiz.audience?.length ? `For ${quiz.audience.length} selected student(s)` : 'For all students'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="hidden sm:inline-flex text-[10px] font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {quiz.isPublished ? 'Published' : 'Draft'}
                  </span>
                  <button type="button" onClick={() => void togglePublished(quiz.id)} className="text-[11px] font-bold text-electric-blue">
                    {quiz.isPublished ? 'Unpublish' : 'Publish'}
                  </button>
                  <button type="button" onClick={() => reuseQuiz(quiz)} className="text-[11px] font-bold text-electric-blue">
                    Reuse
                  </button>
                  <button
                    onClick={() => handleDeleteQuiz(quiz.id)}
                    className="p-1.5 text-charcoal-400 hover:text-red-600 transition"
                    title="Delete Quiz"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
