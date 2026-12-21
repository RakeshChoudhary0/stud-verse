import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  History,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  Quote,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AnswerGradeResult,
  ExamAnswerConfidence,
  LanguageCode,
  PracticeAttemptRecord,
} from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { api } from '../lib/api';
import { createClientId } from '../lib/storage';
import {
  MAX_PRACTICE_IMAGES,
  resizePracticeImage,
  type ResizedPracticeImage,
} from '../lib/imageResize';
import {
  formatCountdown,
  formatMarksValue,
  formatScoreTrail,
  getRecommendedSeconds,
  loadPracticeAttempts,
  savePracticeAttempt,
  updatePracticeAttemptStatus,
} from '../lib/practiceStore';

export interface WritePracticeTarget {
  questionKey: string;
  questionId: string;
  question: string;
  marks: number;
  unitOrTopic: string;
  notes: string;
  modelAnswerText?: string;
  currentConfidence?: ExamAnswerConfidence;
}

interface WriteItYourselfModalProps {
  t: TranslationDict;
  target: WritePracticeTarget;
  explanationLanguage: LanguageCode;
  onApplyStatus: (questionId: string, status: ExamAnswerConfidence) => void;
  onAttemptSaved?: (questionKey: string, attempts: PracticeAttemptRecord[]) => void;
  onClose: () => void;
}

export const WriteItYourselfModal: React.FC<WriteItYourselfModalProps> = ({
  t,
  target,
  explanationLanguage,
  onApplyStatus,
  onAttemptSaved,
  onClose,
}) => {
  const recommendedSeconds = useMemo(
    () => getRecommendedSeconds(target.marks),
    [target.marks]
  );

  // Timer state
  const [secondsLeft, setSecondsLeft] = useState<number>(recommendedSeconds);
  const [timerRunning, setTimerRunning] = useState(false);

  // Input mode & answer state
  const [inputMode, setInputMode] = useState<'typed' | 'photo'>('typed');
  const [typedText, setTypedText] = useState('');

  // Photo upload & handwriting OCR confirmation state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [images, setImages] = useState<ResizedPracticeImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [resizingImages, setResizingImages] = useState(false);

  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState('');
  const [ocrReadyForReview, setOcrReadyForReview] = useState(false);
  const [handwritingConfirmed, setHandwritingConfirmed] = useState(false);

  // Grading state
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState<string | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<PracticeAttemptRecord | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<ExamAnswerConfidence | null>(
    target.currentConfidence ?? null
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedImproved, setCopiedImproved] = useState(false);

  // Attempt history
  const [attempts, setAttempts] = useState<PracticeAttemptRecord[]>(() =>
    loadPracticeAttempts(target.questionKey)
  );
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);

  useEffect(() => {
    setSecondsLeft(recommendedSeconds);
    setTimerRunning(false);
    setAttempts(loadPracticeAttempts(target.questionKey));
  }, [target.questionKey, recommendedSeconds]);

  // Countdown tick
  useEffect(() => {
    if (!timerRunning || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, secondsLeft]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImageError(null);
    setOcrError(null);

    const remaining = MAX_PRACTICE_IMAGES - images.length;
    if (remaining <= 0) {
      setImageError(`You can upload up to ${MAX_PRACTICE_IMAGES} photos.`);
      return;
    }

    const picked = Array.from(fileList).slice(0, remaining);
    if (fileList.length > remaining) {
      setImageError(`Only the first ${remaining} photo${remaining === 1 ? '' : 's'} were added (max ${MAX_PRACTICE_IMAGES}).`);
    }

    setResizingImages(true);
    try {
      const processed: ResizedPracticeImage[] = [];
      for (const file of picked) {
        const resized = await resizePracticeImage(file, createClientId());
        processed.push(resized);
      }
      setImages((prev) => [...prev, ...processed].slice(0, MAX_PRACTICE_IMAGES));
      // Require fresh OCR confirmation when images change
      setOcrReadyForReview(false);
      setHandwritingConfirmed(false);
    } catch (err) {
      setImageError((err as Error).message || 'Could not process the selected photo.');
    } finally {
      setResizingImages(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleRemoveImage = (id: string) => {
    setImages((prev) => prev.filter((img) => img.id !== id));
    setOcrReadyForReview(false);
    setHandwritingConfirmed(false);
    setImageError(null);
  };

  const handleReadHandwriting = async () => {
    if (images.length === 0) {
      setOcrError('Please upload at least one JPG or PNG photo first.');
      return;
    }
    setOcrLoading(true);
    setOcrError(null);
    setGradeError(null);
    try {
      const text = await api.readHandwriting(
        images.map((img) => ({ mimeType: img.mimeType, data: img.base64 })),
        explanationLanguage
      );
      setExtractedText(text);
      setOcrReadyForReview(true);
      setHandwritingConfirmed(false);
    } catch (err) {
      setOcrError(
        (err as Error).message ||
          'We could not read the handwriting right now. Please tap Retry.'
      );
    } finally {
      setOcrLoading(false);
    }
  };

  const handleGrade = async () => {
    const answerText = (inputMode === 'photo' ? extractedText : typedText).trim();
    if (answerText.length < 5) {
      setGradeError('Please write or confirm at least a short answer before grading.');
      return;
    }
    if (inputMode === 'photo' && (!ocrReadyForReview || !handwritingConfirmed)) {
      setGradeError(
        'Please check the extracted handwriting text and confirm it before grading.'
      );
      return;
    }

    setTimerRunning(false);
    setGrading(true);
    setGradeError(null);
    setStatusNotice(null);

    try {
      const grade: AnswerGradeResult = await api.gradeAnswer({
        question: target.question,
        marks: target.marks,
        studentAnswer: answerText,
        modelAnswer: target.modelAnswerText || '',
        notes: target.notes || '',
        language: explanationLanguage,
      });

      const attempt: PracticeAttemptRecord = {
        id: createClientId(),
        questionKey: target.questionKey,
        question: target.question,
        marks: target.marks,
        inputMode,
        studentAnswer: answerText,
        grade,
        appliedStatus: grade.suggestedStatus,
        createdAt: new Date().toISOString(),
      };

      const nextAttempts = savePracticeAttempt(attempt);
      setAttempts(nextAttempts);
      setActiveAttempt(attempt);
      setSelectedStatus(grade.suggestedStatus);
      onAttemptSaved?.(target.questionKey, nextAttempts);

      // Automatically update question status from score (student can change it below)
      onApplyStatus(target.questionId, grade.suggestedStatus);
      setStatusNotice(
        `Status set to ${statusLabel(grade.suggestedStatus)} based on your ${grade.percentage}% score. You can change it anytime.`
      );
    } catch (err) {
      setGradeError(
        (err as Error).message || 'Could not grade your answer right now. Please tap Retry.'
      );
    } finally {
      setGrading(false);
    }
  };

  const handlePickStatus = (status: ExamAnswerConfidence) => {
    setSelectedStatus(status);
    onApplyStatus(target.questionId, status);
    if (activeAttempt) {
      const updated = updatePracticeAttemptStatus(
        target.questionKey,
        activeAttempt.id,
        status
      );
      setAttempts(updated);
      setActiveAttempt({ ...activeAttempt, appliedStatus: status });
      onAttemptSaved?.(target.questionKey, updated);
    }
    setStatusNotice(`Saved as ${statusLabel(status)} — updates Readiness and Replan.`);
  };

  const handleTryAgain = () => {
    setActiveAttempt(null);
    setGradeError(null);
    setStatusNotice(null);
    setSecondsLeft(recommendedSeconds);
    setTimerRunning(false);
  };

  const handleCopyImproved = async () => {
    if (!activeAttempt) return;
    try {
      await navigator.clipboard.writeText(activeAttempt.grade.improvedAnswer);
      setCopiedImproved(true);
      setTimeout(() => setCopiedImproved(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const statusLabel = (s: ExamAnswerConfidence) => {
    if (s === 'know') return t.examSprint.confKnow;
    if (s === 'shaky') return t.examSprint.confShaky;
    return t.examSprint.confDontKnow;
  };

  const statusBtnClass = (s: ExamAnswerConfidence, active: boolean) => {
    if (!active) {
      return 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800';
    }
    if (s === 'know') {
      return 'border-emerald-500/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300';
    }
    if (s === 'shaky') {
      return 'border-amber-500/60 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300';
    }
    return 'border-red-500/60 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300';
  };

  const typedWordCount = useMemo(
    () => typedText.trim().split(/\s+/).filter(Boolean).length,
    [typedText]
  );

  const scoreTrail = useMemo(() => formatScoreTrail(attempts), [attempts]);

  const lowTime = secondsLeft > 0 && secondsLeft <= 60;
  const timesUp = secondsLeft === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Write it yourself practice"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[94vh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Top Header */}
        <header className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 min-w-0">
            <p className="text-xs flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                Write it yourself
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {target.marks} {target.marks === 1 ? 'mark' : 'marks'}
              </span>
              {target.unitOrTopic && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[200px]">{target.unitOrTopic}</span>
                </>
              )}
            </p>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-50 leading-snug">
              {target.question}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Timer Bar (suggested ~1.5 min per mark) */}
          {!activeAttempt && (
            <div
              className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                timesUp
                  ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40'
                  : lowTime
                  ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Clock
                  className={`h-4 w-4 shrink-0 ${
                    timesUp || lowTime
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100">
                  {formatCountdown(secondsLeft)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {timesUp
                    ? 'Time’s up — finish your thought or submit.'
                    : `Suggested: ~${formatMarksValue(target.marks * 1.5)} min (1.5 min/mark)`}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={timesUp}
                  onClick={() => setTimerRunning((r) => !r)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {timerRunning ? 'Pause' : 'Start timer'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(recommendedSeconds);
                  }}
                  aria-label="Reset timer"
                  className="rounded-lg p-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Score Progression Strip (when prior attempts exist) */}
          {scoreTrail && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-3.5 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium">
                <History className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                Previous scores:
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {scoreTrail}
              </span>
            </div>
          )}

          {/* ACTIVE FEEDBACK VIEW */}
          {activeAttempt ? (
            <div className="space-y-5">
              {/* Score Banner */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Estimated Score
                  </p>
                  <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                    {formatMarksValue(activeAttempt.grade.marksAwarded)}
                    <span className="text-lg text-slate-400 dark:text-slate-500">
                      {' '}/ {formatMarksValue(activeAttempt.grade.totalMarks)}
                    </span>
                    <span
                      className={`ml-3 text-sm font-sans font-semibold ${
                        activeAttempt.grade.percentage > 70
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : activeAttempt.grade.percentage >= 40
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {activeAttempt.grade.percentage}%
                    </span>
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeAttempt.grade.reason}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleTryAgain}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Try again
                </button>
              </div>

              {/* Suggested Confidence Status (Accept or Change) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Suggested status:{' '}
                    <strong className="font-semibold text-slate-900 dark:text-slate-100">
                      {statusLabel(activeAttempt.grade.suggestedStatus)}
                    </strong>{' '}
                    <span className="text-slate-400 dark:text-slate-500">
                      ({activeAttempt.grade.percentage > 70 ? '>70%' : activeAttempt.grade.percentage >= 40 ? '40–70%' : '<40%'})
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['know', 'shaky', 'dont_know'] as ExamAnswerConfidence[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handlePickStatus(s)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${statusBtnClass(
                          s,
                          selectedStatus === s
                        )}`}
                      >
                        {statusLabel(s)}
                      </button>
                    ))}
                  </div>
                </div>
                {statusNotice && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{statusNotice}</p>
                )}
              </div>

              {/* Points Covered & Points Missed */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
                  <h3 className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Points you covered ({activeAttempt.grade.coveredPoints.length})
                  </h3>
                  {activeAttempt.grade.coveredPoints.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No key points matched the notes yet. Check the missed points to improve.
                    </p>
                  ) : (
                    <ul className="space-y-2.5 text-xs text-slate-800 dark:text-slate-200">
                      {activeAttempt.grade.coveredPoints.map((item, idx) => (
                        <li key={idx} className="space-y-1">
                          <p className="font-medium leading-relaxed">{item.point}</p>
                          {item.sourceQuote && (
                            <p className="flex items-start gap-1 text-[11px] italic text-slate-500 dark:text-slate-400 pl-2 border-l-2 border-emerald-300/80 dark:border-emerald-800">
                              <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                              <span>“{item.sourceQuote}”</span>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
                  <h3 className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Points you missed ({activeAttempt.grade.missedPoints.length})
                  </h3>
                  {activeAttempt.grade.missedPoints.length === 0 ? (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Great job — you covered all the core points from your notes.
                    </p>
                  ) : (
                    <ul className="space-y-2.5 text-xs text-slate-800 dark:text-slate-200">
                      {activeAttempt.grade.missedPoints.map((item, idx) => (
                        <li key={idx} className="space-y-1">
                          <p className="font-medium leading-relaxed">{item.point}</p>
                          {item.sourceQuote && (
                            <p className="flex items-start gap-1 text-[11px] italic text-slate-500 dark:text-slate-400 pl-2 border-l-2 border-amber-300/80 dark:border-amber-800">
                              <Quote className="h-3 w-3 shrink-0 mt-0.5" />
                              <span>“{item.sourceQuote}”</span>
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Possible Mistakes / Confusion */}
              {activeAttempt.grade.possibleMistakes.length > 0 && (
                <section className="rounded-xl border border-red-200/80 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-red-800 dark:text-red-300 flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    Possible mistakes or confusion
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
                    {activeAttempt.grade.possibleMistakes.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Presentation Tips */}
              {activeAttempt.grade.presentationTips.length > 0 && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Presentation tips for {target.marks} marks
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {activeAttempt.grade.presentationTips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Suggested Improved Version */}
              <section className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/35 dark:bg-blue-950/20 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-blue-800 dark:text-blue-300 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    Suggested improved version of your answer
                  </h3>
                  <button
                    type="button"
                    onClick={handleCopyImproved}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 cursor-pointer"
                  >
                    {copiedImproved ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedImproved ? t.common.copied : t.common.copy}
                  </button>
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                  {activeAttempt.grade.improvedAnswer}
                </p>
              </section>
            </div>
          ) : (
            /* INPUT VIEW: Type OR Upload Handwriting Photos */
            <div className="space-y-4">
              {/* Mode Toggle */}
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setInputMode('typed');
                    setGradeError(null);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    inputMode === 'typed'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Type answer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputMode('photo');
                    setGradeError(null);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    inputMode === 'photo'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Upload handwriting photo
                </button>
              </div>

              {inputMode === 'typed' ? (
                <div className="space-y-2">
                  <textarea
                    rows={8}
                    value={typedText}
                    onChange={(e) => {
                      setTypedText(e.target.value);
                      if (gradeError) setGradeError(null);
                    }}
                    placeholder="Write your answer here from memory..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-3 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {typedWordCount} {typedWordCount === 1 ? 'word' : 'words'}
                    </span>
                    <button
                      type="button"
                      disabled={grading || typedText.trim().length < 5}
                      onClick={handleGrade}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-55 transition-colors cursor-pointer"
                    >
                      {grading && <Loader2 className="h-4 w-4 animate-spin" />}
                      {grading ? 'Grading...' : 'Grade my answer'}
                    </button>
                  </div>
                </div>
              ) : (
                /* Photo Upload + Handwriting Confirmation Flow */
                <div className="space-y-4">
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                        capture="environment"
                        onChange={(e) => handleFilesSelected(e.target.files)}
                        className="hidden"
                      />
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                        multiple
                        onChange={(e) => handleFilesSelected(e.target.files)}
                        className="hidden"
                      />

                      <button
                        type="button"
                        disabled={resizingImages || images.length >= MAX_PRACTICE_IMAGES}
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                      >
                        <Camera className="h-4 w-4" />
                        Take photo
                      </button>

                      <button
                        type="button"
                        disabled={resizingImages || images.length >= MAX_PRACTICE_IMAGES}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        <ImagePlus className="h-4 w-4" />
                        Choose JPG/PNG
                      </button>
                    </div>

                    <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                      Up to {MAX_PRACTICE_IMAGES} photos · max 5 MB each · resized automatically to 1600px
                    </p>

                    {resizingImages && (
                      <p className="flex items-center justify-center gap-2 text-xs text-blue-600 dark:text-blue-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Preparing photo...
                      </p>
                    )}

                    {images.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        {images.map((img, idx) => (
                          <div
                            key={img.id}
                            className="relative rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden"
                          >
                            <img
                              src={img.dataUrl}
                              alt={`Handwritten answer page ${idx + 1}`}
                              className="w-full h-28 object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(img.id)}
                              aria-label={`Remove page ${idx + 1}`}
                              className="absolute top-1.5 right-1.5 rounded-full bg-slate-900/75 text-white p-1 hover:bg-red-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                            <div className="px-2 py-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between">
                              <span>Page {idx + 1}</span>
                              <span>{Math.max(1, Math.round(img.sizeBytes / 1024))} KB</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {imageError && (
                    <p className="flex items-start gap-2 text-xs text-red-600 dark:text-red-400">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{imageError}</span>
                    </p>
                  )}

                  {images.length > 0 && !ocrReadyForReview && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={ocrLoading}
                        onClick={handleReadHandwriting}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                      >
                        {ocrLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                        {ocrLoading ? 'Reading handwriting...' : 'Read handwriting'}
                      </button>
                    </div>
                  )}

                  {ocrError && (
                    <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                      <span className="flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        {ocrError}
                      </span>
                      <button
                        type="button"
                        disabled={ocrLoading}
                        onClick={handleReadHandwriting}
                        className="font-semibold underline cursor-pointer shrink-0"
                      >
                        {t.common.retry}
                      </button>
                    </div>
                  )}

                  {/* MANDATORY Confirmation Step before Grading */}
                  {ocrReadyForReview && (
                    <div className="rounded-xl border border-amber-300/80 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                          Check the text we read from your handwriting and fix any mistakes
                        </p>
                        <button
                          type="button"
                          disabled={ocrLoading}
                          onClick={handleReadHandwriting}
                          className="text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:underline cursor-pointer shrink-0"
                        >
                          Re-read photos
                        </button>
                      </div>

                      <textarea
                        rows={7}
                        value={extractedText}
                        onChange={(e) => {
                          setExtractedText(e.target.value);
                          if (gradeError) setGradeError(null);
                        }}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 resize-y"
                      />

                      <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={handwritingConfirmed}
                          onChange={(e) => setHandwritingConfirmed(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>I have checked the extracted text and it matches my answer.</span>
                      </label>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={
                            grading || !handwritingConfirmed || extractedText.trim().length < 5
                          }
                          onClick={handleGrade}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-55 cursor-pointer"
                        >
                          {grading && <Loader2 className="h-4 w-4 animate-spin" />}
                          {grading ? 'Grading...' : 'Confirm & Grade Answer'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {gradeError && (
                <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                  <span className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    {gradeError}
                  </span>
                  <button
                    type="button"
                    disabled={grading}
                    onClick={handleGrade}
                    className="font-semibold underline cursor-pointer shrink-0"
                  >
                    {t.common.retry}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Attempt History Accordion */}
          {attempts.length > 0 && (
            <section className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" />
                Attempt history ({attempts.length})
              </h3>
              <div className="space-y-2">
                {attempts.map((att, idx) => {
                  const isOpen = expandedAttemptId === att.id;
                  const attemptNum = attempts.length - idx;
                  return (
                    <div
                      key={att.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedAttemptId(isOpen ? null : att.id)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatMarksValue(att.grade.marksAwarded)}/{formatMarksValue(att.grade.totalMarks)}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            Attempt #{attemptNum} · {att.inputMode === 'photo' ? 'Photo' : 'Typed'}
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                            {new Date(att.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/70 dark:border-slate-800 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                          <p className="font-medium">{att.grade.reason}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-pre-wrap line-clamp-4">
                            {att.studentAnswer}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveAttempt(att);
                              setSelectedStatus(att.appliedStatus ?? att.grade.suggestedStatus);
                            }}
                            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            View full feedback
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Disclaimer Footer */}
        <footer className="px-5 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            AI grading is an estimate, not your examiner&apos;s marking.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
};
