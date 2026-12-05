// Starting settings for the quiz builder. All are choice questions, which the server can score.
export interface QuizTemplate {
  name: string;
  topic: string;
  minutes: number; // 0 = untimed
  attempts: number; // 0 = unlimited
  options: string[]; // blank entries are filled in by the author
}

const blank = (n: number): string[] => Array.from({ length: n }, () => '');
const t = (name: string, topic: string, minutes: number, attempts: number, options = blank(4)): QuizTemplate =>
  ({ name, topic, minutes, attempts, options });

export const QUIZ_TEMPLATES: QuizTemplate[] = [
  t('Multiple choice', 'Choose one answer', 15, 2),
  t('True or false', 'Decide whether each statement is true', 10, 2, ['True', 'False']),
  t('Yes or no check', 'Quick understanding check', 5, 0, ['Yes', 'No']),
  t('Timed examination', 'One attempt. The timer cannot be paused', 60, 1, blank(5)),
  t('Practice quiz', 'Practise as often as you like', 0, 0),
  t('Revision test', 'Review of recent lessons', 20, 3),
  t('Course-end examination', 'Final assessment', 90, 1, blank(5)),
  t('Mathematics', 'Calculation and reasoning', 30, 2),
  t('English', 'Grammar and comprehension', 25, 2),
  t('Science', 'Concepts and application', 25, 2),
  t('General knowledge', 'Mixed topics', 10, 3),
  t('Vocabulary', 'Choose the correct meaning', 10, 3, blank(3)),
  t('Arabic language', 'اللغة العربية', 20, 2),
  t('Islamic studies', 'Teacher-reviewed content', 20, 2),
  t("Qur'an and Hifz revision", 'Surah and ayah recall. Verify text before publishing', 20, 3),
  t('Tajweed', 'Rules of recitation', 15, 2),
  t('Hadith studies', 'Cite the source for each question', 20, 2),
  t('Fiqh', 'State the school of thought where it matters', 20, 2),
  t('Islamic history and Seerah', 'People, places and events', 20, 2),
  t('Custom assessment', '', 15, 0),
];
