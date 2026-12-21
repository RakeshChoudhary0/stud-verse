import React, { useEffect, useState } from 'react';
import { CheckSquare, ChevronDown, ChevronUp, ListChecks } from 'lucide-react';
import type { QuizDifficulty, QuizRunMode } from '../types/study';

interface ExamTopicQuizPickerProps {
  units: string[];
  disabled?: boolean;
  onStart: (opts: {
    units: string[];
    questionsPerUnit: 5 | 10 | 15;
    difficulty: QuizDifficulty;
    runMode: QuizRunMode;
  }) => void;
}

export const ExamTopicQuizPicker: React.FC<ExamTopicQuizPickerProps> = ({
  units,
  disabled = false,
  onStart,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedUnits, setSelectedUnits] = useState<string[]>(units);
  const [questionsPerUnit, setQuestionsPerUnit] = useState<5 | 10 | 15>(5);
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('mixed');
  const [runMode, setRunMode] = useState<QuizRunMode>('by_topic');

  useEffect(() => {
    setSelectedUnits((prev) => {
      const valid = prev.filter((u) => units.includes(u));
      return valid.length > 0 ? valid : units;
    });
  }, [units]);

  if (units.length === 0) return null;

  const allSelected = selectedUnits.length === units.length;

  const toggleUnit = (unit: string) => {
    setSelectedUnits((prev) =>
      prev.includes(unit) ? prev.filter((item) => item !== unit) : [...prev, unit]
    );
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Topic-wise MCQ Practice
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pick one or more units, questions per unit (5/10/15), difficulty, and quiz order.
            </p>
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
        )}
      </button>

      {open && (
        <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Units ({selectedUnits.length}/{units.length} selected)
            </span>
            <button
              type="button"
              onClick={() => setSelectedUnits(allSelected ? [] : units)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {allSelected ? 'Clear all' : 'Select all'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {units.map((unit) => {
              const checked = selectedUnits.includes(unit);
              return (
                <label
                  key={unit}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-blue-500/70 bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-100'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleUnit(unit)}
                    className="accent-blue-600 cursor-pointer shrink-0"
                  />
                  <span className="truncate font-medium">{unit}</span>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Questions per unit
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([5, 10, 15] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQuestionsPerUnit(n)}
                    className={`py-2 text-xs font-mono font-medium rounded-lg border transition-colors cursor-pointer ${
                      questionsPerUnit === n
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Difficulty
              </span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as QuizDifficulty)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="mixed">Mixed</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Quiz order
              </span>
              <select
                value={runMode}
                onChange={(e) => setRunMode(e.target.value as QuizRunMode)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="by_topic">One topic at a time</option>
                <option value="mixed">All selected topics mixed</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {selectedUnits.length * questionsPerUnit} total MCQs
            </span>
            <button
              type="button"
              disabled={disabled || selectedUnits.length === 0}
              onClick={() =>
                onStart({ units: selectedUnits, questionsPerUnit, difficulty, runMode })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              Generate Topic MCQs
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
