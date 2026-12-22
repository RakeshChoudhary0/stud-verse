import type { RefObject, KeyboardEvent } from "react";
import { motion } from "motion/react";
import {
  Keyboard,
  Maximize2,
  Minimize2,
  PanelRightOpen,
  Search,
} from "lucide-react";
import type { ExamRightPanelTab } from "./exam/ExamRightPanel";
import type { TopSection } from "../lib/appPrefs";

interface AppHeaderProps {
  activeSection: TopSection;
  switchSection: (section: TopSection) => void;
  learningTabRef: RefObject<HTMLButtonElement | null>;
  examTabRef: RefObject<HTMLButtonElement | null>;
  handleSectionKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  focusMode: boolean;
  setFocusMode: (updater: (prev: boolean) => boolean) => void;
  setShortcutsHelpOpen: (open: boolean) => void;
  showExamRightPanel: boolean;
  examRightTab: ExamRightPanelTab;
  setExamRightDrawerOpen: (open: boolean) => void;
}

export function AppHeader({
  activeSection,
  switchSection,
  learningTabRef,
  examTabRef,
  handleSectionKeyDown,
  setCommandPaletteOpen,
  focusMode,
  setFocusMode,
  setShortcutsHelpOpen,
  showExamRightPanel,
  examRightTab,
  setExamRightDrawerOpen,
}: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-[#87CEFA]/25 text-[#0F172A]">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M3 17.5C6.5 17.5 8 6.5 12 6.5C15.5 6.5 17.5 15 21 11.5"
                  stroke="#00BFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path
                  d="M3 20.5H21"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeOpacity="0.35"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="hidden truncate font-display text-[15px] font-bold tracking-[-0.02em] text-[#0F172A] sm:inline">
              Studyverse
            </span>
          </div>

          {/* Centered spring-animated segmented switch */}
          <div
            role="tablist"
            aria-label="App sections"
            onKeyDown={handleSectionKeyDown}
            className="relative grid w-[224px] shrink-0 grid-cols-2 items-center rounded-full border border-[#E2E8F0] bg-[#F7FAFC] p-1"
          >
            <button
              ref={learningTabRef}
              type="button"
              role="tab"
              id="section-tab-learning"
              aria-selected={activeSection === "learning"}
              aria-controls="section-panel-learning"
              tabIndex={activeSection === "learning" ? 0 : -1}
              onClick={() => switchSection("learning")}
              className={`relative z-10 rounded-full py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                activeSection === "learning"
                  ? "text-[#0F172A]"
                  : "text-slate-600 hover:text-[#0F172A]"
              }`}
            >
              {activeSection === "learning" ? (
                <motion.span
                  layoutId="top-section-pill"
                  transition={{ type: "spring", stiffness: 440, damping: 34 }}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-[#00BFFF] elev-hairline"
                />
              ) : null}
              Learning
            </button>
            <button
              ref={examTabRef}
              type="button"
              role="tab"
              id="section-tab-exam"
              aria-selected={activeSection === "exam"}
              aria-controls="section-panel-exam"
              tabIndex={activeSection === "exam" ? 0 : -1}
              onClick={() => switchSection("exam")}
              className={`relative z-10 rounded-full py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                activeSection === "exam"
                  ? "text-[#0F172A]"
                  : "text-slate-600 hover:text-[#0F172A]"
              }`}
            >
              {activeSection === "exam" ? (
                <motion.span
                  layoutId="top-section-pill"
                  transition={{ type: "spring", stiffness: 440, damping: 34 }}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-[#00BFFF] elev-hairline"
                />
              ) : null}
              Exam
            </button>
          </div>

          {/* Right header slot: command palette, focus mode, shortcuts help, and Exam drawer */}
          <div className="flex min-w-[32px] items-center justify-end gap-1.5 sm:min-w-[140px]">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Command palette (Cmd/Ctrl+K)"
              aria-label="Open command palette"
              className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-[#F7FAFC] px-2.5 text-[12px] font-medium text-slate-600 hover:border-[#87CEFA] hover:bg-white hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="font-mono text-[12px] text-slate-500">⌘K</span>
            </button>
            <button
              type="button"
              onClick={() => setFocusMode((prev) => !prev)}
              title={focusMode ? "Exit focus mode (F)" : "Focus mode (F)"}
              aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
              aria-pressed={focusMode}
              className={`hidden md:inline-flex h-8 w-8 items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
                focusMode
                  ? "border-[#00BFFF] bg-[#00BFFF] text-[#0F172A]"
                  : "border-[#E2E8F0] bg-[#F7FAFC] text-slate-600 hover:border-[#87CEFA] hover:bg-white hover:text-[#0F172A]"
              }`}
            >
              {focusMode ? (
                <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setShortcutsHelpOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Show keyboard shortcuts"
              className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#E2E8F0] bg-[#F7FAFC] text-slate-600 hover:border-[#87CEFA] hover:bg-white hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              <Keyboard className="h-4 w-4" strokeWidth={1.75} />
            </button>
            {activeSection === "exam" && showExamRightPanel ? (
              <button
                type="button"
                onClick={() => setExamRightDrawerOpen(true)}
                className="min-[1100px]:hidden inline-flex items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#0F172A] hover:border-[#87CEFA] hover:bg-[#87CEFA]/15 transition-colors cursor-pointer"
              >
                <PanelRightOpen
                  className="h-4 w-4 text-[#0F172A]"
                  strokeWidth={1.75}
                />
                <span className="hidden sm:inline">
                  {examRightTab === "tutor" ? "Line Tutor" : "Readiness"}
                </span>
              </button>
            ) : null}
          </div>
        </header>
  );
}
