import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  FileText,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { AnswerStyle, LanguageCode } from '../../types/study';
import type {
  AttachedNotesSource,
  ExamChatMode,
  ExamChatResolvedMode,
  ExamMarksChoice,
} from '../../lib/examChatStore';
import { extractTextFromDocument } from '../../lib/documents';
import { resizePracticeImage } from '../../lib/imageResize';
import { api } from '../../lib/api';

const MARKS_OPTIONS: ExamMarksChoice[] = ['auto', 2, 5, 10];
const MAX_NOTES_CHARS = 80000;

interface ExamChatComposerProps {
  mode: ExamChatMode;
  onModeChange: (mode: ExamChatMode) => void;
  lastDetectedMode: {
    mode: ExamChatResolvedMode;
    reason: string;
    prompt: string;
  } | null;
  onSwitchLastDetected: (nextMode: ExamChatResolvedMode) => void;
  marks: ExamMarksChoice;
  onMarksChange: (marks: ExamMarksChoice) => void;
  draft: string;
  onDraftChange: (val: string) => void;
  style: AnswerStyle;
  onStyleChange: (style: AnswerStyle) => void;
  explanationLanguage: LanguageCode;
  activeNotes: AttachedNotesSource | null;
  hasCustomAttachment: boolean;
  onAttachNotes: (source: AttachedNotesSource) => void;
  onClearCustomAttachment: () => void;
  suggestedPrompts: string[];
  suggestionsLoading: boolean;
  sending: boolean;
  sendError: string | null;
  onRetrySend: () => void;
  onDismissError: () => void;
  onSend: () => void;
}

export function ExamChatComposer({
  mode,
  onModeChange,
  lastDetectedMode,
  onSwitchLastDetected,
  marks,
  onMarksChange,
  draft,
  onDraftChange,
  style,
  onStyleChange,
  explanationLanguage,
  activeNotes,
  hasCustomAttachment,
  onAttachNotes,
  onClearCustomAttachment,
  suggestedPrompts,
  suggestionsLoading,
  sending,
  sendError,
  onRetrySend,
  onDismissError,
  onSend,
}: ExamChatComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [marksMenuOpen, setMarksMenuOpen] = useState(false);

  const hasNotes = Boolean(activeNotes && activeNotes.text.trim().length >= 20);
  const canSend = hasNotes && !sending && !attaching && draft.trim().length >= 2;

  useEffect(() => {
    if (!marksMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMarksMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [marksMenuOpen]);

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttaching(true);
    setAttachError(null);
    try {
      const lowerName = file.name.toLowerCase();
      const mime = (file.type || '').toLowerCase();

      if (mime.startsWith('image/') || /\.(jpe?g|png)$/i.test(lowerName)) {
        const resized = await resizePracticeImage(file, `chat-${Date.now()}`);
        const text = await api.readHandwriting(
          [{ mimeType: resized.mimeType, data: resized.base64 }],
          explanationLanguage
        );
        if (!text || text.trim().length < 20) {
          throw new Error('Could not read enough text from that photo. Try a clearer image.');
        }
        onAttachNotes({
          name: file.name,
          text: text.trim().slice(0, MAX_NOTES_CHARS),
          origin: 'photo',
        });
      } else if (/\.(txt|md)$/i.test(lowerName) || mime === 'text/plain') {
        const text = (await file.text()).trim();
        if (text.length < 20) {
          throw new Error('This text file is too short. Attach notes with at least a few sentences.');
        }
        onAttachNotes({
          name: file.name,
          text: text.slice(0, MAX_NOTES_CHARS),
          origin: 'file',
        });
      } else {
        const extracted = await extractTextFromDocument(file);
        onAttachNotes({
          name: file.name,
          text: extracted.text.slice(0, MAX_NOTES_CHARS),
          origin: 'file',
        });
      }
    } catch (err) {
      setAttachError(
        (err as Error).message || 'Could not attach this file. Try PDF, TXT, DOCX, or a clear photo.'
      );
    } finally {
      setAttaching(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const formatMarksLabel = (m: ExamMarksChoice) => (m === 'auto' ? 'Auto' : `${m}`);

  return (
    <section
      aria-label="Exam question and doubt composer"
      className="sticky bottom-0 z-20 shrink-0 border-t border-[#E2E8F0] bg-white/95 backdrop-blur-sm min-[1100px]:static"
    >
      <div className="mx-auto max-w-5xl px-3 sm:px-6 pt-2.5 pb-2.5 space-y-2">
        {/* Suggested prompt chips (max 4, click to fill textarea) */}
        {hasNotes && (suggestedPrompts.length > 0 || suggestionsLoading) ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <Sparkles className="h-3 w-3 shrink-0 text-[#0369a1]" />
            {suggestionsLoading && suggestedPrompts.length === 0 ? (
              <span className="text-[11px] text-slate-400">
                Suggesting prompts from your notes...
              </span>
            ) : (
              suggestedPrompts.slice(0, 4).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => {
                    onDraftChange(prompt);
                    textareaRef.current?.focus();
                  }}
                  className="shrink-0 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:border-[#87CEFA] hover:bg-[#87CEFA]/20 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))
            )}
          </div>
        ) : null}

        {/* Top control row: mode toggle + notes-in-use chip + style toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Mode toggle: Auto | Answer a question | Ask a doubt */}
            <div
              role="radiogroup"
              aria-label="Composer mode"
              className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'question', label: 'Answer a question' },
                  { id: 'doubt', label: 'Ask a doubt' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === opt.id}
                  onClick={() => onModeChange(opt.id)}
                  className={`rounded-md px-2 sm:px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    mode === opt.id
                      ? 'bg-[#00BFFF] text-[#0F172A]'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Auto classification indicator with switch action */}
            {mode === 'auto' && lastDetectedMode ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#87CEFA] bg-[#87CEFA]/20 px-2 py-0.5 text-[10.5px] font-medium text-[#0369a1]">
                <span>
                  Detected:{' '}
                  <strong>
                    {lastDetectedMode.mode === 'question'
                      ? 'Answer a question'
                      : 'Ask a doubt'}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() =>
                    onSwitchLastDetected(
                      lastDetectedMode.mode === 'question' ? 'doubt' : 'question'
                    )
                  }
                  className="underline font-semibold hover:text-[#0F172A] cursor-pointer disabled:opacity-50"
                >
                  Switch
                </button>
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 min-w-0">
            {/* Compact tone/preference switch */}
            <button
              type="button"
              onClick={() => onStyleChange(style === 'exam' ? 'simple' : 'exam')}
              title="Toggle reply style between Exam format and Simple language"
              className="hidden sm:inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F7FAFC] px-2 py-0.5 text-[10.5px] font-medium text-slate-600 hover:border-[#87CEFA] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
            >
              Tone: <strong className="text-[#0F172A]">{style === 'exam' ? 'Exam' : 'Simple'}</strong>
            </button>

            {/* Always visible Notes in use chip */}
            {hasNotes && activeNotes ? (
              <span className="inline-flex max-w-[230px] items-center gap-1.5 rounded-full border border-[#40E0D0]/70 bg-[#40E0D0]/15 px-2.5 py-0.5 text-[10.5px] font-medium text-[#0f766e]">
                <FileText className="h-3 w-3 shrink-0" />
                <span className="truncate">Notes in use: {activeNotes.name}</span>
                {hasCustomAttachment ? (
                  <button
                    type="button"
                    onClick={onClearCustomAttachment}
                    aria-label="Remove attached file"
                    className="ml-0.5 rounded-full p-0.5 hover:bg-white/70 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                ) : null}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-medium text-amber-800">
                <AlertCircle className="h-3 w-3 shrink-0" />
                <span>Attach notes to get answers from your material</span>
              </span>
            )}
          </div>
        </div>

        {/* Input box */}
        <div className="flex items-end gap-2 rounded-xl border border-[#E2E8F0] bg-[#F7FAFC] p-2 focus-within:border-[#00BFFF] focus-within:ring-2 focus-within:ring-[#00BFFF]/20">
          {/* Paperclip attach button */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt,.md,.docx,.pptx,.jpg,.jpeg,.png,application/pdf,text/plain,image/jpeg,image/png"
            onChange={(e) => void handleAttachFile(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={attaching}
            onClick={() => fileInputRef.current?.click()}
            title="Attach notes (PDF, TXT, DOCX, or photo)"
            aria-label="Attach notes"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-slate-600 hover:border-[#87CEFA] hover:text-[#0F172A] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {attaching ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#0369a1]" />
            ) : (
              <Paperclip className="h-4 w-4" />
            )}
          </button>

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => {
              onDraftChange(e.target.value);
              if (sendError) onDismissError();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (canSend) onSend();
              }
            }}
            placeholder={
              hasNotes
                ? 'Type a question or ask a doubt about your notes...'
                : 'Attach notes first (paperclip or open a plan) to ask...'
            }
            disabled={attaching}
            className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 px-1 text-xs sm:text-[13px] leading-5 text-[#0F172A] placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
          />

          {/* Marks pills (desktop/tablet >= 640px) left of Send */}
          <div
            role="group"
            aria-label="Marks"
            className="hidden sm:inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-white p-0.5"
          >
            {MARKS_OPTIONS.map((m) => (
              <button
                key={String(m)}
                type="button"
                onClick={() => onMarksChange(m)}
                title={m === 'auto' ? 'Auto marks sizing' : `${m} marks answer`}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                  marks === m
                    ? 'bg-[#87CEFA]/35 text-[#0F172A]'
                    : 'text-slate-500 hover:bg-[#F7FAFC] hover:text-[#0F172A]'
                }`}
              >
                {formatMarksLabel(m)}
              </button>
            ))}
          </div>

          {/* Narrow screen marks menu (< 640px) */}
          <div ref={menuRef} className="relative sm:hidden shrink-0">
            <button
              type="button"
              onClick={() => setMarksMenuOpen((v) => !v)}
              aria-expanded={marksMenuOpen}
              aria-label="Select marks"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[11px] font-semibold text-[#0F172A] cursor-pointer"
            >
              <span>{marks === 'auto' ? 'Auto' : `${marks}m`}</span>
              <ChevronDown className="h-3 w-3 text-slate-400" />
            </button>
            {marksMenuOpen ? (
              <div className="absolute bottom-full right-0 mb-1.5 w-28 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xl">
                {MARKS_OPTIONS.map((m) => (
                  <button
                    key={String(m)}
                    type="button"
                    onClick={() => {
                      onMarksChange(m);
                      setMarksMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      marks === m
                        ? 'bg-[#87CEFA]/30 text-[#0F172A] font-semibold'
                        : 'text-slate-700 hover:bg-[#F7FAFC]'
                    }`}
                  >
                    <span>{m === 'auto' ? 'Auto marks' : `${m} marks`}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Send button (#00BFFF with dark text #0F172A) */}
          <button
            type="button"
            disabled={!canSend}
            onClick={onSend}
            aria-label="Send"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#00BFFF] px-3 sm:px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#00a6e0] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {sending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>

        {/* Attachment or send error with Retry */}
        {attachError ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-700">
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{attachError}</span>
            </span>
            <button
              type="button"
              onClick={() => setAttachError(null)}
              className="shrink-0 font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {sendError ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-700">
            <span className="flex items-center gap-1.5 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{sendError}</span>
            </span>
            <button
              type="button"
              onClick={onRetrySend}
              className="shrink-0 rounded-md bg-white border border-red-200 px-2 py-0.5 font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
