import type { LanguageCode, SessionAnswersData } from "../types/study";
import { latestVersion, type SessionSummary, type WorkspaceSession } from "../types/workspace";

export type TopSection = "learning" | "exam";

export const ONBOARDING_KEY = "studyverse_onboarding_completed_v1";
export const SECTION_KEY = "studyverse_active_section_v1";
export const ANSWERS_DATA_KEY = "studyverse_workspace_answers_v1";
export const EXPLANATION_LANG_KEY = "studyverse_workspace_explanation_lang_v1";

export function loadSavedSection(): TopSection {
  try {
    const raw = localStorage.getItem(SECTION_KEY);
    return raw === "exam" ? "exam" : "learning";
  } catch {
    return "learning";
  }
}

export function loadSavedAnswersData(): SessionAnswersData | null {
  try {
    const raw = localStorage.getItem(ANSWERS_DATA_KEY);
    return raw ? (JSON.parse(raw) as SessionAnswersData) : null;
  } catch {
    return null;
  }
}

export function loadExplanationLanguage(): LanguageCode {
  try {
    const raw = localStorage.getItem(EXPLANATION_LANG_KEY);
    if (raw === "en" || raw === "hi" || raw === "mr") return raw;
  } catch {
    // ignore
  }
  return "en";
}

/**
 * Onboarding is gated only on this explicit flag. A default anonymous session ID
 * or any other localStorage key never skips onboarding.
 */
export function hasCompletedOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === "true";
  } catch {
    return false;
  }
}

export function summaryFromSession(session: WorkspaceSession): SessionSummary {
  const latest = latestVersion(session);
  return {
    id: session.id,
    title: session.title,
    track: session.track,
    sourceType: session.sourceType,
    sourceName: session.sourceName,
    versionCount: session.versions.length,
    paragraphCount: latest
      ? latest.blocks.filter(
          (b) =>
            b.kind === "paragraph" ||
            b.kind === "example" ||
            b.kind === "topic",
        ).length
      : 0,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}
