import type {
  AppSettings,
  LanguageCode,
  QuizAttempt,
  SavedConcept,
  StudySession,
  ThemeMode,
  UploadedDocumentMeta,
} from '../types/study';

const KEYS = {
  anonId: 'studyverse_anonymous_session_id',
  settings: 'studyverse_settings',
  theme: 'studyverse_theme',
  sessions: 'studyverse_sessions',
  concepts: 'studyverse_saved_concepts',
  quizAttempts: 'studyverse_quiz_attempts',
  documents: 'studyverse_documents',
  selectionCounts: 'studyverse_sentence_selections',
  activeSessionId: 'studyverse_active_session_id',
};

function generateAnonId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sv_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `sv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
}

export function getOrCreateAnonymousSessionId(): string {
  try {
    const existing = localStorage.getItem(KEYS.anonId);
    if (existing && existing.length >= 8) return existing;
    const created = generateAnonId();
    localStorage.setItem(KEYS.anonId, created);
    return created;
  } catch {
    return generateAnonId();
  }
}

export function loadSettings(): AppSettings {
  const systemDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const defaults: AppSettings = {
    theme: systemDark ? 'dark' : 'light',
    uiLanguage: 'en',
    explanationLanguage: 'en',
  };
  try {
    const raw = localStorage.getItem(KEYS.settings);
    const savedTheme = localStorage.getItem(KEYS.theme) as ThemeMode | null;
    if (!raw) {
      return savedTheme === 'dark' || savedTheme === 'light'
        ? { ...defaults, theme: savedTheme }
        : defaults;
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const validLang = (l: unknown): l is LanguageCode => l === 'en' || l === 'hi' || l === 'mr';
    return {
      theme: parsed.theme === 'dark' || parsed.theme === 'light' ? parsed.theme : defaults.theme,
      uiLanguage: validLang(parsed.uiLanguage) ? parsed.uiLanguage : 'en',
      explanationLanguage: validLang(parsed.explanationLanguage) ? parsed.explanationLanguage : 'en',
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings) {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
    localStorage.setItem(KEYS.theme, settings.theme);
  } catch {
    // ignore storage quota errors
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export const localStore = {
  getSessions: () => readJson<StudySession[]>(KEYS.sessions, []),
  saveSessions: (items: StudySession[]) => writeJson(KEYS.sessions, items),

  getConcepts: () => readJson<SavedConcept[]>(KEYS.concepts, []),
  saveConcepts: (items: SavedConcept[]) => writeJson(KEYS.concepts, items),

  getQuizAttempts: () => readJson<QuizAttempt[]>(KEYS.quizAttempts, []),
  saveQuizAttempts: (items: QuizAttempt[]) => writeJson(KEYS.quizAttempts, items),

  getDocuments: () => readJson<UploadedDocumentMeta[]>(KEYS.documents, []),
  saveDocuments: (items: UploadedDocumentMeta[]) => writeJson(KEYS.documents, items),

  getSelectionCounts: () => readJson<Record<string, number>>(KEYS.selectionCounts, {}),
  saveSelectionCounts: (counts: Record<string, number>) => writeJson(KEYS.selectionCounts, counts),

  getActiveSessionId: () => {
    try {
      return localStorage.getItem(KEYS.activeSessionId);
    } catch {
      return null;
    }
  },
  setActiveSessionId: (id: string | null) => {
    try {
      if (id) localStorage.setItem(KEYS.activeSessionId, id);
      else localStorage.removeItem(KEYS.activeSessionId);
    } catch {
      // ignore
    }
  },

  resetLearningData: () => {
    try {
      localStorage.removeItem(KEYS.sessions);
      localStorage.removeItem(KEYS.concepts);
      localStorage.removeItem(KEYS.quizAttempts);
      localStorage.removeItem(KEYS.documents);
      localStorage.removeItem(KEYS.selectionCounts);
      localStorage.removeItem(KEYS.activeSessionId);
    } catch {
      // ignore
    }
  },
};

export function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
