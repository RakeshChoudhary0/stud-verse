import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  Save,
  BookOpen,
  CheckSquare,
  Search,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
} from 'lucide-react';
import type { LanguageCode, PdfStructureNode, StudySession } from '../types/study';
import type { TranslationDict } from '../i18n/translations';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import { extractTextFromDocument } from '../lib/documents';
import { renderPdfPagesAsImages } from '../lib/pdf';
import { api } from '../lib/api';
import { countWords, formatDateShort } from '../lib/text';
import { PdfStructurePanel } from './PdfStructurePanel';

interface StudyWorkspaceProps {
  t: TranslationDict;
  uiLanguage: LanguageCode;
  explanationLanguage: LanguageCode;
  onChangeExplanationLanguage: (lang: LanguageCode) => void;
  draftTitle: string;
  draftContent: string;
  draftFileName?: string;
  draftIsDemo?: boolean;
  pdfStructure: PdfStructureNode[];
  onChangeTitle: (val: string) => void;
  onChangeContent: (val: string) => void;
  onPdfLoaded: (
    text: string,
    fileName: string,
    wordCount: number,
    mimeType: string,
    structure?: PdfStructureNode[]
  ) => void;
  onUpdatePdfStructure: (structure: PdfStructureNode[]) => void;
  onOpenSectionReader: (node: PdfStructureNode) => void;
  onSectionSummary: (node: PdfStructureNode) => void;
  onSectionMcqs: (node: PdfStructureNode) => void;
  onSectionAnswers: (node: PdfStructureNode) => void;
  onWholePdfMcqs: () => void;
  onSaveSession: () => void;
  onClearDraft: () => void;
  onLoadDemo: () => void;
  onGenerateSummary: () => void;
  onGoToQuiz: () => void;
  onOpenReader: () => void;
  sessions: StudySession[];
  activeSessionId: string | null;
  onSelectSession: (session: StudySession) => void;
  onDeleteSession: (id: string) => void;
  autoFocusUpload?: boolean;
}

const MAX_CHARS = 80000;

export const StudyWorkspace: React.FC<StudyWorkspaceProps> = ({
  t,
  uiLanguage,
  explanationLanguage,
  onChangeExplanationLanguage,
  draftTitle,
  draftContent,
  draftFileName,
  draftIsDemo,
  pdfStructure,
  onChangeTitle,
  onChangeContent,
  onPdfLoaded,
  onUpdatePdfStructure,
  onOpenSectionReader,
  onSectionSummary,
  onSectionMcqs,
  onSectionAnswers,
  onWholePdfMcqs,
  onSaveSession,
  onClearDraft,
  onLoadDemo,
  onGenerateSummary,
  onGoToQuiz,
  onOpenReader,
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfInfo, setPdfInfo] = useState<string | null>(null);
  const [scannedPdfFile, setScannedPdfFile] = useState<{ file: File; pageCount: number } | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionProgress, setVisionProgress] = useState<{ label: string; percent: number } | null>(null);
  const [detectingStructure, setDetectingStructure] = useState(false);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  const words = countWords(draftContent);
  const charCount = draftContent.length;
  const isOverLimit = charCount > MAX_CHARS;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfError(null);
    setPdfInfo(null);
    setScannedPdfFile(null);
    setStructureError(null);
    setValidationError(null);
    setPdfLoading(true);
    try {
      const result = await extractTextFromDocument(file);
      if (result.isScanned && result.kind === 'pdf') {
        setScannedPdfFile({ file, pageCount: result.pageCount || 1 });
        setPdfLoading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      const trimmedText =
        result.text.length > MAX_CHARS ? result.text.slice(0, MAX_CHARS) : result.text;
      onPdfLoaded(
        trimmedText,
        file.name,
        countWords(trimmedText),
        result.mimeType,
        result.structure || []
      );
      const sectionHint =
        result.structure && result.structure.length > 0
          ? ` · ${result.structure.length} sections detected`
          : '';
      setPdfInfo(
        `${t.workspace.pdfSuccess} (${result.unitLabel} · ${countWords(trimmedText)} ${t.common.words}${sectionHint})`
      );
    } catch (err) {
      setPdfError((err as Error).message || 'Could not extract text from this file.');
    } finally {
      setPdfLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReadScannedWithVision = async () => {
    if (!scannedPdfFile) return;
    setPdfError(null);
    setPdfInfo(null);
    setVisionLoading(true);
    setVisionProgress({ label: 'Preparing scanned pages...', percent: 5 });
    try {
      const maxPages = Math.min(10, scannedPdfFile.pageCount || 10);
      const { images, renderedPages, totalPages } = await renderPdfPagesAsImages(
        scannedPdfFile.file,
        maxPages,
        (cur, tot) => {
          setVisionProgress({
            label: `Rendering page ${cur} of ${tot}...`,
            percent: Math.round((cur / tot) * 35),
          });
        }
      );
      if (images.length === 0) {
        throw new Error('Could not render any pages from this PDF.');
      }

      const BATCH_SIZE = 3;
      const chunks: string[] = [];
      for (let i = 0; i < images.length; i += BATCH_SIZE) {
        const batch = images.slice(i, i + BATCH_SIZE);
        const startPage = i + 1;
        const endPage = Math.min(images.length, i + batch.length);
        setVisionProgress({
          label: `Reading pages ${startPage}–${endPage} of ${renderedPages} with AI vision...`,
          percent: 35 + Math.round((i / images.length) * 60),
        });
        const text = await api.readHandwriting(batch, explanationLanguage);
        if (text.trim()) {
          chunks.push(`--- Pages ${startPage}–${endPage} ---\n${text.trim()}`);
        }
      }

      const combined = chunks.join('\n\n').trim().slice(0, MAX_CHARS);
      if (combined.length < 20) {
        throw new Error('AI vision could not find readable text on these scanned pages.');
      }

      setVisionProgress({ label: 'Done!', percent: 100 });
      onPdfLoaded(
        combined,
        scannedPdfFile.file.name,
        countWords(combined),
        'application/pdf',
        []
      );
      const note =
        totalPages > 10 ? ` (first 10 of ${totalPages} pages read)` : ` (${renderedPages} pages read)`;
      setPdfInfo(`Text read with AI vision${note} · ${countWords(combined)} ${t.common.words}`);
      setScannedPdfFile(null);
    } catch (err) {
      setPdfError(
        (err as Error).message || 'AI vision could not read this scanned PDF. Please try again.'
      );
    } finally {
      setVisionLoading(false);
      setVisionProgress(null);
    }
  };

  const handleDetectStructureWithAi = async () => {
    if (draftContent.trim().length < 30) return;
    setDetectingStructure(true);
    setStructureError(null);
    try {
      const topics = await api.extractTopics(draftContent, explanationLanguage);
      const totalLen = draftContent.length;
      const converted: PdfStructureNode[] = topics.map((topic, idx) => {
        const startChar =
          typeof topic.startChar === 'number'
            ? topic.startChar
            : Math.floor((topic.approxPosition / 100) * totalLen);
        const endChar =
          typeof topic.endChar === 'number'
            ? topic.endChar
            : idx < topics.length - 1
            ? Math.floor(((topics[idx + 1].approxPosition ?? 100) / 100) * totalLen)
            : totalLen;
        const slice = draftContent.slice(startChar, Math.max(startChar + 1, endChar)).trim();
        return {
          id: topic.id || `ai-sec-${idx + 1}`,
          title: topic.title,
          level: 2,
          pageNumber: Math.max(1, Math.round((startChar / Math.max(1, totalLen)) * 10)),
          endPage: Math.max(1, Math.round((endChar / Math.max(1, totalLen)) * 10)),
          startChar,
          endChar: Math.max(startChar + 1, endChar),
          text: slice,
          wordCount: countWords(slice),
        };
      });
      onUpdatePdfStructure(converted);
    } catch (err) {
      setStructureError(
        (err as Error).message || 'Could not detect sections right now. Please try again.'
      );
    } finally {
      setDetectingStructure(false);
    }
  };

  const ensureValid = () => {
    if (draftContent.trim().length < 30) {
      setValidationError(t.workspace.emptyInputError);
      return false;
    }
    if (isOverLimit) {
      setValidationError(t.workspace.charLimitWarning);
      return false;
    }
    setValidationError(null);
    return true;
  };

  const handleSave = () => {
    if (!ensureValid()) return;
    onSaveSession();
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-slate-50">
            {t.workspace.title}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {t.workspace.subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onLoadDemo}
          className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          {t.common.loadDemo}
        </button>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Main Input Editor */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="study-session-title"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                {t.workspace.sessionTitleLabel}
              </label>
              <input
                id="study-session-title"
                type="text"
                value={draftTitle}
                onChange={(e) => onChangeTitle(e.target.value)}
                placeholder={t.workspace.sessionTitlePlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
              />
            </div>

            <div>
              <label
                htmlFor="workspace-ai-lang"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                {t.common.explanationLang}
              </label>
              <select
                id="workspace-ai-lang"
                value={explanationLanguage}
                onChange={(e) => onChangeExplanationLanguage(e.target.value as LanguageCode)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 cursor-pointer"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.native} ({opt.label})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* PDF Upload Area */}
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <Upload className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>{t.workspace.pdfHeading}</span>
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.workspace.pdfDesc}
              </p>
            </div>
            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.pptx,.doc,.ppt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                onChange={handleFileChange}
                className="hidden"
                id="pdf-upload-input"
              />
              <button
                type="button"
                disabled={pdfLoading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {pdfLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t.workspace.pdfExtracting}
                  </>
                ) : (
                  <>
                    <FileText className="h-3.5 w-3.5" />
                    {t.workspace.pdfSelectBtn}
                  </>
                )}
              </button>
            </div>
          </div>

          {scannedPdfFile && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                    This PDF looks scanned (no selectable text)
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    {scannedPdfFile.file.name} ({scannedPdfFile.pageCount}{' '}
                    {scannedPdfFile.pageCount === 1 ? 'page' : 'pages'}). You can paste text manually,
                    or optionally use AI vision to read up to the first 10 pages.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={visionLoading}
                  onClick={handleReadScannedWithVision}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  {visionLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  {visionLoading ? 'Reading...' : 'Read with AI vision'}
                </button>
              </div>
              {visionProgress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-amber-900 dark:text-amber-200">
                    <span>{visionProgress.label}</span>
                    <span className="font-mono tabular-nums">{visionProgress.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-amber-200 dark:bg-amber-900 overflow-hidden">
                    <div
                      className="h-full bg-amber-600 dark:bg-amber-400 transition-all duration-300"
                      style={{ width: `${visionProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {pdfError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{pdfError}</span>
            </div>
          )}

          {pdfInfo && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{pdfInfo}</span>
            </div>
          )}

          {(pdfStructure.length > 0 || (draftFileName?.toLowerCase().endsWith('.pdf') && draftContent.trim().length >= 30)) && (
            <PdfStructurePanel
              structure={pdfStructure}
              onOpenSectionReader={onOpenSectionReader}
              onSectionSummary={onSectionSummary}
              onSectionMcqs={onSectionMcqs}
              onSectionAnswers={onSectionAnswers}
              onWholePdfMcqs={onWholePdfMcqs}
              onDetectWithAi={handleDetectStructureWithAi}
              detectingWithAi={detectingStructure}
              detectError={structureError}
            />
          )}

          {/* Academic Text Input */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <label
                htmlFor="study-material-textarea"
                className="text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center gap-2"
              >
                <span>{t.workspace.materialLabel}</span>
                {draftIsDemo && (
                  <span className="text-blue-600 dark:text-blue-400">· {t.common.demoBadge}</span>
                )}
                {draftFileName && (
                  <span className="text-slate-400 truncate max-w-[180px]">· {draftFileName}</span>
                )}
              </label>
              <span
                className={`text-xs tabular-nums font-mono ${
                  isOverLimit
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {words} {t.common.words} · {charCount.toLocaleString()}/{MAX_CHARS.toLocaleString()}
              </span>
            </div>
            <textarea
              id="study-material-textarea"
              value={draftContent}
              onChange={(e) => {
                onChangeContent(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={t.workspace.materialPlaceholder}
              rows={13}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-4 py-3 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 resize-y"
            />
            {validationError && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {validationError}
              </p>
            )}
          </div>

          {/* Workflow Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                {savedToast ? t.common.saved : t.workspace.saveSessionBtn}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPdfError(null);
                  setPdfInfo(null);
                  setValidationError(null);
                  onClearDraft();
                }}
                disabled={!draftContent && !draftTitle}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                {t.workspace.clearBtn}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => ensureValid() && onOpenReader()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Search className="h-4 w-4" />
                {t.workspace.openReaderBtn}
              </button>
              <button
                type="button"
                onClick={() => ensureValid() && onGenerateSummary()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="h-4 w-4" />
                {t.workspace.generateSummaryBtn}
              </button>
              <button
                type="button"
                onClick={() => ensureValid() && onGoToQuiz()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckSquare className="h-4 w-4" />
                {t.workspace.generateQuizBtn}
              </button>
            </div>
          </div>
        </section>

        {/* Saved Sessions Sidebar */}
        <aside className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.workspace.savedSessionsHeading}
          </h2>
          {sessions.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              {t.home.noSessions}
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {sessions.map((s) => {
                const active = s.id === activeSessionId;
                return (
                  <li
                    key={s.id}
                    className={`rounded-lg border p-3.5 transition-colors ${
                      active
                        ? 'border-blue-500/60 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectSession(s)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {s.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span>{formatDateShort(s.updatedAt, uiLanguage)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {countWords(s.originalContent)} {t.common.words}
                          </span>
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(s.id)}
                        aria-label={t.common.delete}
                        className="rounded p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
};
