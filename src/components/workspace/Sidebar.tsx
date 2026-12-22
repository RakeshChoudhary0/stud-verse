import { useRef, useState } from 'react';
import {
  ArrowUp,
  FileText,
  Loader2,
  Paperclip,
  RotateCcw,
  Trash2,
  Waypoints,
  X,
} from 'lucide-react';
import type { SessionSummary, WorkspaceSession } from '../../types/workspace';
import { extractUploadText } from '../../lib/workspaceFile';

interface SidebarProps {
  sessions: SessionSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: (payload: {
    prompt?: string;
    text?: string;
    sourceName?: string;
    sourceType?: WorkspaceSession['sourceType'];
    file?: File | null;
  }) => Promise<void>;
  onReplayIntro: () => void;
  creating: boolean;
  sessionsLoading: boolean;
  mode?: 'learning' | 'exam';
  onSetMode?: (mode: 'learning' | 'exam') => void | Promise<void>;
}

function sourceLabel(s: SessionSummary): string {
  if (s.sourceType === 'prompt') return 'roadmap';
  return s.sourceName || s.sourceType.toUpperCase();
}

export function Sidebar({
  sessions,
  activeId,
  onSelect,
  onDelete,
  onCreate,
  onReplayIntro,
  creating,
  sessionsLoading,
  mode = 'learning',
  onSetMode,
}: SidebarProps) {
  const [promptText, setPromptText] = useState('');
  const [file, setFile] = useState<{
    name: string;
    text: string;
    sourceType: WorkspaceSession['sourceType'];
    raw: File;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilePick = async (picked: File | undefined) => {
    if (!picked) return;
    setLocalError(null);
    setFileError(null);
    setExtracting(true);
    try {
      const res = await extractUploadText(picked);
      setFile({ name: res.sourceName, text: res.text, sourceType: res.sourceType, raw: picked });
    } catch (err) {
      setFile(null);
      setFileError((err as Error).message || 'Could not read this file.');
    } finally {
      setExtracting(false);
    }
  };

  const handleSubmit = async () => {
    if (creating || extracting) return;
    const prompt = promptText.trim();
    if (!prompt && !file) {
      setLocalError('Type a study prompt or attach a file to start.');
      return;
    }
    if (prompt && prompt.length < 3) {
      setLocalError('Write a slightly longer prompt.');
      return;
    }
    setLocalError(null);
    try {
      await onCreate({
        prompt: prompt || undefined,
        text: file?.text,
        sourceName: file?.name,
        sourceType: file ? file.sourceType : 'prompt',
        file: file?.raw ?? null,
      });
      setPromptText('');
      setFile(null);
      setFileError(null);
    } catch (err) {
      setLocalError((err as Error).message || 'Could not start this session.');
    }
  };

  return (
    <aside className="flex h-[62vh] min-h-0 shrink-0 flex-col border-b border-[#E2E8F0] bg-white/80 backdrop-blur-xl lg:h-full lg:border-b-0 lg:border-r">
      {/* Brand */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#00BFFF]/12 text-[#0284c7] ring-1 ring-[#87CEFA]/60">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M3 17.5C6.5 17.5 8 6.5 12 6.5C15.5 6.5 17.5 15 21 11.5"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path d="M3 20.5H21" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.4" strokeLinecap="round" />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-[15px] font-bold leading-tight tracking-tight text-[#0F172A]">
              Studyverse
            </p>
            <p className="truncate text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400">
              Study workspace
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReplayIntro}
          title="Replay the intro screen"
          aria-label="Replay the intro screen"
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-[#87CEFA]/15 hover:text-[#0369a1]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {onSetMode ? (
        <div className="border-b border-[#E2E8F0] px-3.5 py-2.5">
          <div
            role="tablist"
            aria-label="Study mode"
            className="grid grid-cols-2 gap-1 rounded-full border border-[#E2E8F0] bg-[#F7FAFC] p-0.5"
          >
            {(['learning', 'exam'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => void onSetMode(m)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  mode === m
                    ? 'bg-[#00BFFF] text-[#0F172A]'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {m === 'learning' ? 'Learning' : 'Exam'}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Saved sessions */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-4 pb-1.5 pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Sessions
          </p>
          {sessions.length > 0 ? (
            <span className="tabular-nums text-[10px] font-medium text-slate-400">{sessions.length}</span>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
          {sessionsLoading ? (
            <div className="flex items-center gap-2 px-2 py-3 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading sessions...
            </div>
          ) : sessions.length === 0 ? (
            <p className="px-2 py-3 text-xs leading-5 text-slate-400">No sessions yet.</p>
          ) : (
            <ul className="space-y-1">
              {sessions.map((s) => {
                const active = activeId === s.id;
                const Icon = s.sourceType === 'prompt' ? Waypoints : FileText;
                return (
                  <li key={s.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onSelect(s.id)}
                      className={`flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 pr-8 text-left transition-colors ${
                        active
                          ? 'border-[#87CEFA] bg-[#87CEFA]/20'
                          : 'border-transparent hover:border-[#E2E8F0] hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                          active ? 'bg-white text-[#0284c7]' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold text-[#0F172A]">
                          {s.title}
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] text-slate-400">
                          {s.track} · {sourceLabel(s)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(s.id);
                      }}
                      title="Delete session"
                      aria-label={`Delete session ${s.title}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-300 opacity-0 transition-all hover:bg-white hover:text-rose-500 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* New Goal composer */}
      <div className="border-t border-[#E2E8F0] bg-white/90 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            New Goal
          </p>
          <button
            type="button"
            onClick={onReplayIntro}
            className="text-[10.5px] font-semibold text-[#0369a1] hover:text-[#00BFFF]"
          >
            Re-run onboarding
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.pptx,.txt,.md,.docx"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            void handleFilePick(picked);
          }}
        />

        {file ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-[#87CEFA]/70 bg-[#87CEFA]/15 px-2.5 py-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0 text-[#0369a1]" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold text-[#0F172A]">{file.name}</p>
              <p className="text-[10px] text-slate-500">{file.text.length.toLocaleString()} characters ready</p>
            </div>
            <button
              type="button"
              onClick={() => setFile(null)}
              aria-label="Remove attached file"
              className="rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : null}

        <div className="rounded-2xl border border-[#E2E8F0] bg-[#F7FAFC] p-2 focus-within:border-[#00BFFF] focus-within:ring-2 focus-within:ring-[#00BFFF]/15">
          <textarea
            value={promptText}
            onChange={(e) => {
              setPromptText(e.target.value);
              if (localError) setLocalError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            rows={3}
            placeholder='Type any topic or request, e.g. "I want to learn System Design"'
            className="w-full resize-none bg-transparent px-1.5 pt-1 text-[12.5px] leading-5 text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
            disabled={creating}
          />
          <div className="mt-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={extracting || creating}
                title="Attach PDF, PPTX, DOCX or TXT"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-[#87CEFA] hover:bg-[#87CEFA]/10 hover:text-[#0F172A] disabled:opacity-50"
              >
                {extracting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Paperclip className="h-3.5 w-3.5" />
                )}
                {extracting ? 'Reading' : 'Attach'}
              </button>
              <span className="hidden text-[10px] text-slate-400 sm:inline">PDF · PPTX · TXT</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={creating || extracting}
              aria-label="Start study session"
              title="Start study session"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#00BFFF] text-[#0F172A] elev-soft transition-colors hover:bg-[#00aee8] disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} /> : <ArrowUp className="h-4 w-4" strokeWidth={1.75} />}
            </button>
          </div>
        </div>

        {fileError ? <p className="mt-1.5 text-[11px] leading-4 text-amber-700">{fileError}</p> : null}
        {localError ? <p className="mt-1.5 text-[11px] leading-4 text-rose-600">{localError}</p> : null}
        {creating ? (
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" />
            Building your roadmap and study document...
          </p>
        ) : null}
      </div>
    </aside>
  );
}
