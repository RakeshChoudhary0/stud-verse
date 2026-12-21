import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsHelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: '⌘K / Ctrl+K', label: 'Open command palette' },
  { keys: 'F', label: 'Toggle focus mode (hide side panels)' },
  { keys: 'J / K', label: 'Next / previous answer' },
  { keys: '← / →', label: 'Switch Learning / Exam (when tab focused)' },
  { keys: '?', label: 'Show this shortcuts guide' },
  { keys: 'Esc', label: 'Close open dialog or palette' },
];

export function ShortcutsHelpModal({ open, onClose }: ShortcutsHelpModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="shortcuts-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 glass-soft"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
        >
          <motion.div
            key="shortcuts-card"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-[16px] border border-[#E2E8F0] bg-white elev-lifted overflow-hidden"
          >
            <div className="flex h-13 items-center justify-between border-b border-[#E2E8F0] px-5">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-[#0F172A]" strokeWidth={1.75} />
                <h2 className="font-display text-[15px] font-bold text-[#0F172A]">
                  Keyboard shortcuts
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shortcuts guide"
                className="rounded-[10px] p-1.5 text-slate-400 hover:bg-[#F7FAFC] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <ul className="divide-y divide-[#E2E8F0] px-5 py-2">
              {SHORTCUTS.map((s) => (
                <li key={s.keys} className="flex items-center justify-between gap-4 py-2.5">
                  <span className="text-[13px] text-slate-700">{s.label}</span>
                  <kbd className="shrink-0 rounded-[10px] border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 py-1 font-mono text-[12px] text-[#0F172A]">
                    {s.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
