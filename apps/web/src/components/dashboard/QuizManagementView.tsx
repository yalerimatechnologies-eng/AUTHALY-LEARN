import React, { useState } from 'react';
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
  type Quiz,
  type QuizQuestion,
} from '../../services/quizService';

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
      alert('Please enter a quiz title and add at least one question.');
      return;
    }

    const updated = await createQuiz({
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
    setQuestions([]);
    setIsCreating(false);
    setNotice(`Quiz "${created.title}" published to student mesh.`);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleDeleteQuiz = async (id: string) => {
    await deleteQuiz(id);
    onQuizzesUpdated(quizzes.filter((q) => q.id !== id));
  };

  return (
    <div className="space-y-6">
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
              min="1"
              max="180"
              value={timeLimit}
              onChange={(e) => setTimeLimit(parseInt(e.target.value) || 10)}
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

          <button
            onClick={handleSaveQuiz}
            className="w-full rounded-2xl bg-charcoal-950 py-3 text-xs font-bold text-white shadow-btn-black hover:bg-charcoal-900 transition"
          >
            Publish Assessment to Peer Network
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
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="hidden sm:inline-flex text-[10px] font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {quiz.isPublished ? 'Published' : 'Draft'}
                  </span>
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
