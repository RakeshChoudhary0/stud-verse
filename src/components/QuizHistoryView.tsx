import React from 'react';
import { History, ArrowRight } from 'lucide-react';
import type { LanguageCode, QuizAttempt } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { formatDateShort } from '../lib/text';

interface QuizHistoryViewProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  attempts: QuizAttempt[];
  onInspectAttempt: (attempt: QuizAttempt) => void;
}

export const QuizHistoryView: React.FC<QuizHistoryViewProps> = ({
  t,
  uiLanguage,
  attempts,
  onInspectAttempt,
}) => {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          {t.history.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          {t.history.subtitle}
        </p>
      </div>

      {attempts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <History className="h-7 w-7 mx-auto text-slate-400" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            {t.history.empty}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t.history.date}</th>
                  <th className="py-3 px-4">{t.history.topic}</th>
                  <th className="py-3 px-4">{t.history.difficulty}</th>
                  <th className="py-3 px-4 text-right">{t.history.questions}</th>
                  <th className="py-3 px-4 text-right">{t.history.score}</th>
                  <th className="py-3 px-4 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {attempts.map((a) => (
                  <tr
                    key={a.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateShort(a.createdAt, uiLanguage)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-xs truncate">
                      {a.topic}
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-600 dark:text-slate-300">
                      {a.difficulty}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {a.totalQuestions}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {a.score}/{a.totalQuestions} ({Math.round(a.percentage)}%)
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectAttempt(a)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {t.history.viewResult}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
