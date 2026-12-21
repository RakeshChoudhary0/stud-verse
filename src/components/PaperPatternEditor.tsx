import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  AlertCircle,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  LanguageCode,
  PaperPatternPreset,
  PaperPatternSection,
  PastPaperInput,
} from '../types/study';
import { api } from '../lib/api';
import { extractTextFromDocument } from '../lib/documents';
import { createClientId } from '../lib/storage';
import {
  PAPER_MARKS_OPTIONS,
  computePatternTotalMarks,
  computePrepareTarget,
  getPresetSections,
} from '../lib/paperPattern';

interface PaperPatternEditorProps {
  mode: 'auto' | 'manual';
  preset: PaperPatternPreset;
  sections: PaperPatternSection[];
  totalPaperMarks: number;
  pastPapers: PastPaperInput[];
  language: LanguageCode;
  onChangeMode: (mode: 'auto' | 'manual') => void;
  onChangePreset: (preset: PaperPatternPreset) => void;
  onChangeSections: (sections: PaperPatternSection[]) => void;
}

const STANDARD_MARKS = new Set<number>(PAPER_MARKS_OPTIONS);

export const PaperPatternEditor: React.FC<PaperPatternEditorProps> = ({
  mode,
  preset,
  sections,
  totalPaperMarks,
  pastPapers,
  language,
  onChangeMode,
  onChangePreset,
  onChangeSections,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [paperText, setPaperText] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [detectLoading, setDetectLoading] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectSuccess, setDetectSuccess] = useState<string | null>(null);
  const [customMarksIds, setCustomMarksIds] = useState<Set<string>>(() => new Set());

  const patternTotal = computePatternTotalMarks(sections);
  const mismatch = sections.length > 0 && patternTotal !== totalPaperMarks;

  const applyPreset = (nextPreset: PaperPatternPreset) => {
    onChangePreset(nextPreset);
    onChangeSections(getPresetSections(nextPreset));
    setCustomMarksIds(new Set());
    setDetectSuccess(null);
    setDetectError(null);
  };

  const updateRow = (id: string, patch: Partial<PaperPatternSection>) => {
    onChangePreset('custom');
    onChangeSections(
      sections.map((s) => {
        if (s.id !== id) return s;
        const next = { ...s, ...patch };
        if (next.totalGiven < 1) next.totalGiven = 1;
        if (next.toAttempt < 1) next.toAttempt = 1;
        if (next.toAttempt > next.totalGiven) next.toAttempt = next.totalGiven;
        return next;
      })
    );
  };

  const removeRow = (id: string) => {
    onChangePreset('custom');
    onChangeSections(sections.filter((s) => s.id !== id));
  };

  const addRow = () => {
    onChangePreset('custom');
    const nextLabel = `Section ${String.fromCharCode(65 + sections.length)}`;
    onChangeSections([
      ...sections,
      {
        id: createClientId(),
        name: nextLabel,
        marksPerQuestion: 10,
        totalGiven: 6,
        toAttempt: 4,
      },
    ]);
  };

  const handleUploadPaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileLoading(true);
    setDetectError(null);
    try {
      const res = await extractTextFromDocument(file);
      setPaperText(res.text.slice(0, 40000));
    } catch (err) {
      setDetectError((err as Error).message || 'Could not extract text from this file.');
    } finally {
      setFileLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDetect = async (sourceOverride?: string) => {
    const text = (sourceOverride ?? paperText).trim();
    if (text.length < 30) {
      setDetectError('Paste or upload at least 30 characters of a past paper first.');
      return;
    }
    setDetectLoading(true);
    setDetectError(null);
    setDetectSuccess(null);
    try {
      const detected = await api.detectPaperPattern(text, language);
      const rows: PaperPatternSection[] = detected.sections.map((s) => ({
        id: createClientId(),
        ...s,
      }));
      onChangePreset('custom');
      onChangeSections(rows);
      setCustomMarksIds(
        new Set(rows.filter((r) => !STANDARD_MARKS.has(r.marksPerQuestion)).map((r) => r.id))
      );
      setDetectSuccess(
        `Detected ${rows.length} section${rows.length === 1 ? '' : 's'} totaling ${detected.detectedTotalMarks} marks. Review or edit below.`
      );
    } catch (err) {
      setDetectError((err as Error).message || 'Could not detect pattern from this paper.');
    } finally {
      setDetectLoading(false);
    }
  };

  const usablePastPapers = pastPapers.filter((p) => p.text.trim().length >= 30);

  return (
    <div className="space-y-4 pt-5 border-t border-slate-100 dark:border-slate-800">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Paper Pattern
            <span className="ml-2 text-xs font-normal text-slate-400 dark:text-slate-500">
              Optional · guides N+2 buffer & proportional time
            </span>
          </h2>
        </div>

        {/* Mode A / Mode B toggle */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onChangeMode('auto')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'auto'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Auto detect
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('manual')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'manual'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Manual
          </button>
        </div>
      </div>

      {/* MODE A: AUTO DETECT */}
      {mode === 'auto' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Upload or paste a past question paper to detect sections, marks, and “attempt any N of M”.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.pptx,.doc,.ppt"
                onChange={handleUploadPaper}
                className="hidden"
              />
              <button
                type="button"
                disabled={fileLoading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {fileLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Upload paper
              </button>
              {usablePastPapers.length > 0 && (
                <button
                  type="button"
                  disabled={detectLoading}
                  onClick={() => handleDetect(usablePastPapers[0].text)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
                >
                  Use {usablePastPapers[0].year || 'added'} paper
                </button>
              )}
            </div>
          </div>

          <textarea
            rows={3}
            value={paperText}
            onChange={(e) => {
              setPaperText(e.target.value);
              if (detectError) setDetectError(null);
            }}
            placeholder="Paste a sample past paper here (including instructions like 'Attempt any 5 out of 8 — 10 marks each')..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            {detectSuccess ? (
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                {detectSuccess}
              </span>
            ) : (
              <span className="text-[11px] text-slate-400 dark:text-slate-500">
                Detected sections appear in the editable form below.
              </span>
            )}
            <button
              type="button"
              disabled={detectLoading}
              onClick={() => handleDetect()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {detectLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Detect Pattern
            </button>
          </div>

          {detectError && (
            <p className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{detectError}</span>
            </p>
          )}
        </div>
      )}

      {/* Presets Row */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
          Presets:
        </span>
        {(
          [
            { id: 'mu_80', label: 'Mumbai University 80 marks' },
            { id: 'internal_40', label: 'Internal 40 marks' },
            { id: 'custom', label: 'Custom' },
          ] as Array<{ id: PaperPatternPreset; label: string }>
        ).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => applyPreset(p.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              preset === p.id && sections.length > 0
                ? 'border-blue-500/50 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Editable Section Rows (shared by Mode A result & Mode B manual) */}
      <div className="space-y-2.5">
        {sections.length > 0 && (
          <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span className="col-span-4">Section</span>
            <span className="col-span-3">Marks / Q</span>
            <span className="col-span-2">Given (M)</span>
            <span className="col-span-2">Attempt (N)</span>
            <span className="col-span-1 text-right">Del</span>
          </div>
        )}

        {sections.map((sec) => {
          const isCustomMarks =
            customMarksIds.has(sec.id) || !STANDARD_MARKS.has(sec.marksPerQuestion);
          const prepareTarget = computePrepareTarget(sec);

          return (
            <div
              key={sec.id}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-3 space-y-2"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <div className="sm:col-span-4">
                  <label className="block sm:hidden text-[11px] text-slate-500 mb-1">
                    Section name
                  </label>
                  <input
                    type="text"
                    value={sec.name}
                    onChange={(e) => updateRow(sec.id, { name: e.target.value })}
                    placeholder="e.g., Section A"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-3 flex items-center gap-1.5">
                  <div className="flex-1 min-w-0">
                    <label className="block sm:hidden text-[11px] text-slate-500 mb-1">
                      Marks / question
                    </label>
                    <select
                      value={isCustomMarks ? 'custom' : String(sec.marksPerQuestion)}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'custom') {
                          setCustomMarksIds((prev) => new Set(prev).add(sec.id));
                        } else {
                          setCustomMarksIds((prev) => {
                            const next = new Set(prev);
                            next.delete(sec.id);
                            return next;
                          });
                          updateRow(sec.id, { marksPerQuestion: Number(val) });
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                    >
                      {PAPER_MARKS_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m} marks
                        </option>
                      ))}
                      <option value="custom">Custom</option>
                    </select>
                  </div>
                  {isCustomMarks && (
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={sec.marksPerQuestion}
                      onChange={(e) =>
                        updateRow(sec.id, {
                          marksPerQuestion: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      aria-label="Custom marks"
                      className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block sm:hidden text-[11px] text-slate-500 mb-1">
                    Total given (M)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={sec.totalGiven}
                    onChange={(e) =>
                      updateRow(sec.id, {
                        totalGiven: Math.max(1, Math.round(Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block sm:hidden text-[11px] text-slate-500 mb-1">
                    To attempt (N)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={sec.totalGiven}
                    value={sec.toAttempt}
                    onChange={(e) =>
                      updateRow(sec.id, {
                        toAttempt: Math.max(
                          1,
                          Math.min(sec.totalGiven, Math.round(Number(e.target.value) || 1))
                        ),
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeRow(sec.id)}
                    aria-label="Remove section"
                    className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 px-0.5 tabular-nums">
                Attempt any {sec.toAttempt} of {sec.totalGiven} ({sec.toAttempt} × {sec.marksPerQuestion} ={' '}
                {sec.toAttempt * sec.marksPerQuestion} marks) · Plan prepares{' '}
                <strong className="font-semibold text-slate-700 dark:text-slate-200">
                  {prepareTarget} of {sec.totalGiven}
                </strong>
              </p>
            </div>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add section
          </button>

          {sections.length > 0 && (
            <div className="text-xs font-mono tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">Pattern total: </span>
              <span
                className={
                  mismatch
                    ? 'font-semibold text-amber-700 dark:text-amber-400'
                    : 'font-semibold text-emerald-700 dark:text-emerald-400'
                }
              >
                {patternTotal} / {totalPaperMarks} marks
              </span>
            </div>
          )}
        </div>

        {mismatch && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-300/80 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <span>
              Pattern total ({patternTotal} marks) doesn’t match Total Paper Marks ({totalPaperMarks} marks).
              Adjust section marks/counts or update Total Paper Marks above.
            </span>
          </p>
        )}
      </div>
    </div>
  );
};
