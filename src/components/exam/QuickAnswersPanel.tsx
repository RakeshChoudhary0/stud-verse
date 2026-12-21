import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import type {
  ExamAnswerConfidence,
  ExamAnswerData,
  ExamQuestionCluster,
  ExamSprintPlanRecord,
  ImportantQuestionItem,
  LanguageCode,
  LineLensExplanation,
  PracticeAttemptRecord,
  SavedConcept,
  SessionAnswersData,
} from '../../types/study';
import type { TranslationDict } from '../../i18n/translations';
import { textFingerprint } from '../../lib/text';
import { formatSingleAnswerText } from '../../lib/answerFormat';
import {
  formatScoreTrail,
  loadAllPracticeAttemptsMap,
  makeQuickPracticeKey,
} from '../../lib/practiceStore';
import { AnswersView } from '../AnswersView';
import { ExamAnswerPanel } from '../ExamAnswerPanel';
import {
  WriteItYourselfModal,
  type WritePracticeTarget,
} from '../WriteItYourselfModal';

interface QuickAnswersPanelProps {
  t: TranslationDict;
  defaultTitle: string;
  defaultContent: string;
  explanationLanguage: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  answersData: SessionAnswersData | null;
  onUpdateAnswersData: (next: SessionAnswersData) => void;
  examPlans: ExamSprintPlanRecord[];
  onSaveQuestionToPlan: (
    planId: string | 'new',
    item: ImportantQuestionItem,
    answer: ExamAnswerData,
    confidence?: ExamAnswerConfidence
  ) => string;
  onGoToLearning: () => void;
  onLoadDemo: () => void;
  selectionCounts: Record<string, number>;
  savedConcepts: SavedConcept[];
  onRecordSelection: (sentence: string) => number;
  onSaveConcept: (
    explanation: LineLensExplanation,
    opts: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  onToggleConceptStatus: (
    id: string,
    updates: { isUnderstood?: boolean; isDifficult?: boolean }
  ) => void;
  selectedSentenceExternal: string | null;
  onSelectSentenceExternal: (sentence: string, contextText: string, topic: string) => void;
  onReaderOpenChange?: (isOpen: boolean) => void;
}

const PASTED_NOTES_KEY = 'studyverse_quick_answers_pasted_v1';

function loadPastedNotes(): string {
  try {
    return localStorage.getItem(PASTED_NOTES_KEY) || '';
  } catch {
    return '';
  }
}

export function QuickAnswersPanel({
  t,
  defaultTitle,
  defaultContent,
  explanationLanguage,
  onChangeLanguage,
  answersData,
  onUpdateAnswersData,
  examPlans,
  onSaveQuestionToPlan,
  onGoToLearning,
  onLoadDemo,
  selectionCounts,
  savedConcepts,
  onRecordSelection,
  onSaveConcept,
  onToggleConceptStatus,
  selectedSentenceExternal,
  onSelectSentenceExternal,
  onReaderOpenChange,
}: QuickAnswersPanelProps) {
  const [pastedNotes, setPastedNotes] = useState<string>(() => loadPastedNotes());
  const [showPasteBox, setShowPasteBox] = useState<boolean>(
    () => defaultContent.trim().length === 0
  );
  const [readerQuestionId, setReaderQuestionId] = useState<string | null>(null);
  const [practiceTarget, setPracticeTarget] = useState<WritePracticeTarget | null>(null);
  const [attemptsMap, setAttemptsMap] = useState<Record<string, PracticeAttemptRecord[]>>(() =>
    loadAllPracticeAttemptsMap()
  );

  const effectiveContent = pastedNotes.trim().length > 0 ? pastedNotes : defaultContent;
  const effectiveTitle =
    pastedNotes.trim().length > 0 ? 'Pasted study notes' : defaultTitle;
  const contentHash = useMemo(
    () => textFingerprint(effectiveContent).slice(0, 16) || 'quick',
    [effectiveContent]
  );

  const setReaderOpen = (id: string | null) => {
    setReaderQuestionId(id);
    onReaderOpenChange?.(Boolean(id));
  };

  const handlePastedChange = (val: string) => {
    setPastedNotes(val);
    try {
      localStorage.setItem(PASTED_NOTES_KEY, val);
    } catch {
      // ignore storage errors
    }
  };

  const questions = answersData?.questions ?? [];
  const entries = answersData?.entries ?? {};

  const activeItem = readerQuestionId
    ? questions.find((q) => q.id === readerQuestionId) ?? null
    : null;
  const activeEntry = activeItem ? entries[activeItem.id] : undefined;

  if (activeItem && activeEntry?.answer && answersData) {
    const idx = questions.findIndex((q) => q.id === activeItem.id);
    const prevItem = idx > 0 ? questions[idx - 1] : null;
    const nextItem =
      idx >= 0 && idx < questions.length - 1 ? questions[idx + 1] : null;

    const cluster: ExamQuestionCluster = {
      id: activeItem.id,
      question: activeItem.question,
      unit: activeItem.topic || effectiveTitle,
      marks: activeItem.marks,
      totalMarks: activeItem.marks,
      yearsAppeared: [],
      yearsCount: 0,
      occurrences: 1,
      inSyllabus: true,
      priorityScore:
        activeItem.importance === 'must'
          ? 90
          : activeItem.importance === 'should'
          ? 65
          : 40,
      tag:
        activeItem.importance === 'must'
          ? 'must'
          : activeItem.importance === 'should'
          ? 'should'
          : 'if_time',
      evidenceLine: activeItem.reason || 'Quick Answers',
      members: [],
    };

    const railList = questions.map((q) => ({
      id: q.id,
      question: q.question,
      marks: q.marks,
      unit: q.topic,
      hasAnswer: Boolean(entries[q.id]?.answer),
    }));

    const practiceKey = makeQuickPracticeKey(contentHash, activeItem.id);
    const trail = formatScoreTrail(attemptsMap[practiceKey] ?? []);

    const setConfidence = (status: ExamAnswerConfidence) => {
      onUpdateAnswersData({
        ...answersData,
        entries: {
          ...answersData.entries,
          [activeItem.id]: { ...activeEntry, confidence: status },
        },
        updatedAt: new Date().toISOString(),
      });
    };

    return (
      <>
        <ExamAnswerPanel
          t={t}
          question={cluster}
          notes={effectiveContent}
          answer={activeEntry.answer}
          loading={false}
          error={null}
          confidence={activeEntry.confidence}
          explanationLanguage={explanationLanguage}
          onChangeLanguage={onChangeLanguage}
          onRegenerate={() => setReaderOpen(null)}
          onSetConfidence={setConfidence}
          onBack={() => setReaderOpen(null)}
          onOpenPractice={() =>
            setPracticeTarget({
              questionKey: practiceKey,
              questionId: activeItem.id,
              question: activeItem.question,
              marks: activeItem.marks,
              unitOrTopic: activeItem.topic || effectiveTitle,
              notes: effectiveContent,
              modelAnswerText:
                activeEntry.answer && activeEntry.answer.coverage !== 'not_in_notes'
                  ? formatSingleAnswerText(
                      activeItem.question,
                      activeItem.marks,
                      activeEntry.answer
                    )
                  : '',
              currentConfidence: activeEntry.confidence,
            })
          }
          scoreTrail={trail}
          selectionCounts={selectionCounts}
          savedConcepts={savedConcepts}
          onRecordSelection={onRecordSelection}
          onSaveConcept={onSaveConcept}
          onToggleConceptStatus={onToggleConceptStatus}
          externalLineLens
          selectedSentenceExternal={selectedSentenceExternal}
          onSelectSentenceExternal={onSelectSentenceExternal}
          questionList={railList}
          onSelectQuestionById={(id) => {
            if (entries[id]?.answer) {
              setReaderOpen(id);
            }
          }}
          hasPrevQuestion={Boolean(prevItem && entries[prevItem.id]?.answer)}
          hasNextQuestion={Boolean(nextItem && entries[nextItem.id]?.answer)}
          onPrevQuestion={
            prevItem && entries[prevItem.id]?.answer
              ? () => setReaderOpen(prevItem.id)
              : undefined
          }
          onNextQuestion={
            nextItem && entries[nextItem.id]?.answer
              ? () => setReaderOpen(nextItem.id)
              : undefined
          }
        />

        {practiceTarget ? (
          <WriteItYourselfModal
            t={t}
            target={practiceTarget}
            explanationLanguage={explanationLanguage}
            onApplyStatus={(_qId, status) => setConfidence(status)}
            onAttemptSaved={(key, list) =>
              setAttemptsMap((prev) => ({ ...prev, [key]: list }))
            }
            onClose={() => setPracticeTarget(null)}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact paste-text panel so students can always paste study notes directly in Quick Answers */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowPasteBox((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F7FAFC] transition-colors cursor-pointer"
        >
          <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold text-[#0F172A]">
            <FileText className="h-3.5 w-3.5 shrink-0 text-[#0369a1]" />
            <span className="truncate">
              Source text:{' '}
              <span className="font-normal text-slate-500">
                {pastedNotes.trim().length > 0
                  ? `${pastedNotes.trim().length.toLocaleString()} pasted characters`
                  : defaultContent.trim().length > 0
                  ? `Using "${defaultTitle}" (${defaultContent.length.toLocaleString()} chars)`
                  : 'Paste notes here to pick important questions'}
              </span>
            </span>
          </span>
          {showPasteBox ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>
        {showPasteBox ? (
          <div className="border-t border-[#E2E8F0] px-4 py-3 space-y-2">
            <textarea
              rows={5}
              value={pastedNotes}
              onChange={(e) => handlePastedChange(e.target.value)}
              placeholder="Paste your chapter notes or lecture text here (leave empty to use the active Learning session or Exam plan notes)..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] px-3 py-2 text-xs leading-relaxed text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEFA]/60 resize-y"
            />
            {pastedNotes.trim().length > 0 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handlePastedChange('')}
                  className="text-[11px] font-medium text-[#0369a1] hover:underline cursor-pointer"
                >
                  Clear pasted text and use active notes
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <AnswersView
        t={t}
        hasMaterial={effectiveContent.trim().length > 0}
        title={effectiveTitle}
        content={effectiveContent}
        explanationLanguage={explanationLanguage}
        onChangeLanguage={onChangeLanguage}
        answersData={answersData}
        onUpdateAnswersData={onUpdateAnswersData}
        examPlans={examPlans}
        onSaveQuestionToPlan={onSaveQuestionToPlan}
        onOpenInReader={(questionId) => {
          if (entries[questionId]?.answer) {
            setReaderOpen(questionId);
          }
        }}
        onGoToStudySpace={onGoToLearning}
        onLoadDemo={onLoadDemo}
      />
    </div>
  );
}
