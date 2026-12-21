import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, FileText, Search, Target, X } from 'lucide-react';
import type { SessionSummary } from '../../types/workspace';
import type { ExamSprintPlanRecord } from '../../types/study';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  sessions: SessionSummary[];
  plans: ExamSprintPlanRecord[];
  onSwitchSection: (section: 'learning' | 'exam') => void;
  onSelectSession: (id: string) => void;
  onSelectPlan: (plan: ExamSprintPlanRecord) => void;
  onToggleFocus: () => void;
  onOpenShortcuts: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  sub: string;
  group: 'Sections' | 'Sessions' | 'Exam Plans';
  icon: 'learning' | 'exam' | 'session' | 'plan';
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  sessions,
  plans,
  onSwitchSection,
  onSelectSession,
  onSelectPlan,
  onToggleFocus,
  onOpenShortcuts,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [
      {
        id: 'go-learning',
        label: 'Go to Learning section',
        sub: 'Study sessions and numbered document',
        group: 'Sections',
        icon: 'learning',
        onSelect: () => {
          onSwitchSection('learning');
          onClose();
        },
      },
      {
        id: 'go-exam',
        label: 'Go to Exam section',
        sub: 'Exam Sprint, Quick Answers, and composer',
        group: 'Sections',
        icon: 'exam',
        onSelect: () => {
          onSwitchSection('exam');
          onClose();
        },
      },
      {
        id: 'toggle-focus',
        label: 'Toggle Focus mode (F)',
        sub: 'Hide or show side panels',
        group: 'Sections',
        icon: 'learning',
        onSelect: () => {
          onToggleFocus();
          onClose();
        },
      },
      {
        id: 'show-shortcuts',
        label: 'Show keyboard shortcuts (?)',
        sub: 'View all quick keys',
        group: 'Sections',
        icon: 'exam',
        onSelect: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      ...sessions.map((s) => ({
        id: `sess-${s.id}`,
        label: s.title,
        sub: `${s.track} · Learning session`,
        group: 'Sessions' as const,
        icon: 'session' as const,
        onSelect: () => {
          onSelectSession(s.id);
          onClose();
        },
      })),
      ...plans.map((p) => ({
        id: `plan-${p.id}`,
        label: p.subjectName.trim() || 'Untitled Exam',
        sub: `Exam plan${p.examDate ? ` · ${p.examDate}` : ''}`,
        group: 'Exam Plans' as const,
        icon: 'plan' as const,
        onSelect: () => {
          onSelectPlan(p);
          onClose();
        },
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [query, sessions, plans, onSwitchSection, onSelectSession, onSelectPlan, onToggleFocus, onOpenShortcuts, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="cmd-palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/25 pt-[12vh] px-4 glass-soft"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <motion.div
            key="cmd-palette-dialog"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white elev-lifted"
          >
            <div className="flex items-center gap-2.5 border-b border-[#E2E8F0] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jump to a session, exam plan, or action..."
                className="flex-1 bg-transparent text-[13px] text-[#0F172A] placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                className="rounded-[10px] p-1 text-slate-400 hover:bg-[#F7FAFC] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="max-h-[52vh] overflow-y-auto p-2">
              {items.length === 0 ? (
                <p className="px-3 py-8 text-center text-[13px] text-slate-500">
                  No matching sessions, plans, or actions.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {items.map((item, idx) => {
                    const isSelected = idx === activeIndex;
                    const Icon =
                      item.icon === 'exam' || item.icon === 'plan'
                        ? Target
                        : item.icon === 'learning'
                        ? BookOpen
                        : FileText;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={item.onSelect}
                          className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left transition-colors ${
                            isSelected ? 'bg-[#87CEFA]/25 text-[#0F172A]' : 'text-slate-700 hover:bg-[#F7FAFC]'
                          }`}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-white text-slate-600">
                            <Icon className="h-4 w-4" strokeWidth={1.75} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-[#0F172A]">
                              {item.label}
                            </span>
                            <span className="block truncate text-[12px] text-slate-500">
                              {item.sub}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[12px] text-slate-400">
                            {item.group}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F7FAFC] px-4 py-2 text-[12px] text-slate-500">
              <span>↑↓ navigate · Enter open · Esc close</span>
              <span className="font-mono">⌘K</span>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
