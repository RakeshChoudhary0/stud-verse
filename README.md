# Studyverse

> Don't just read it. Understand it. Master it.

Studyverse is an AI-powered, multilingual study workspace built around a three-pane flow:

1. **Left pane** — switch sessions, switch Learning Path / Exam Path, and re-run onboarding.
2. **Center pane** — a shared curriculum roadmap (weeks → days → clickable nodes), click-to-teach node lessons, and continuation chat scoped to `(session, roadmap, active node)`.
3. **Right pane** — a contextual doubt solver that answers about a pinned paragraph, quote, diagram, or node anchor in `explain`, `mcq`, `interview`, or `competitive` mode.

Learning Path and Exam Path use the **same roadmap node IDs**. Exam Path adds exam weightings, question patterns, timed drills, and weak-concept sprints.

## Tech Stack
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Recharts, Vite 8
- **PDF/DOCX extraction**: `pdfjs-dist`, `mammoth`, `jszip` (client-side)
- **Backend**: Express + TypeScript (`server.ts`)
- **AI**: server-side LLM router (Groq, Gemini, NVIDIA, Grok via env keys; local fallback when no key works)
- **Persistence**: local `data/*.json` file store by default; optional Supabase PostgreSQL (`supabase/schema.sql`) with automatic local fallback

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and fill in the values you need:
```bash
GEMINI_API_KEY="your-gemini-api-key"

# Optional — Supabase cloud persistence
SUPABASE_URL="https://your-project.supabase.co"
SUPABASE_ANON_KEY="your-anon-or-publishable-key"
SUPABASE_SERVICE_ROLE_KEY="your-service-role-key"

# Server runtime
PORT=3000
HOST=127.0.0.1
```
`GEMINI_API_KEY` and Supabase privileged keys stay on the server. `APP_URL` is not used by the code.

### 3. Optional: Supabase database
1. Create a Supabase project.
2. Run `supabase/schema.sql` in the SQL Editor.
3. Set the Supabase variables in `.env` and restart.
4. Without Supabase, Studyverse stores workspace sessions and exam plans in `data/*.json`.

### 4. Run locally (development, Vite middleware)
```bash
npm run dev
```
The server starts on `http://127.0.0.1:3000` and serves the Vite dev middleware.

### 5. Build and run in production
```bash
npm run build
npm start
```
`npm start` sets `NODE_ENV=production`, serves the built `dist/` bundle, and returns a JSON 404 for unknown `/api/*` routes. It fails with a clear error when `dist/index.html` is missing. Bind to loopback by default; set `HOST=0.0.0.0` only when you intentionally expose the server.

### 6. Checks and tests
```bash
npm run lint      # tsc --noEmit
npm test          # ownership, validation, roadmap transitions, server routes
npm run build     # production client bundle
```

## Security model (no login)
- **There is no login or registration.** Each browser gets an anonymous session ID (`x-anonymous-session-id`) stored in `localStorage`. That ID is the only access control boundary.
- Every record is scoped to `anonymous_session_id` on the server. Client-supplied IDs are checked against the existing row owner before any update or upsert, so a caller cannot overwrite or hijack another session's row.
- `/api/data/*` write routes and `/api/ai/*` routes validate input with Zod. AI, session, and data routes are rate limited per anonymous ID (or IP).
- JSON bodies are limited to 2 MB by default. The handwriting OCR route accepts larger image payloads with an explicit 30 MB limit.
- The LLM router retries HTTP 429 responses with exponential backoff and jitter.
- **Do not expose this server to the public internet without adding real authentication and a shared rate limiter** (for example at a reverse proxy).

## Data storage notes
- Workspace sessions keep old document versions and node lesson history; new lessons are appended, never overwritten.
- New learning-flow fields (`roadmap`, `nodeLessons`, `chatMessages`, `doubtThreads`, `examSprint`) are stored in the server file store and the browser cache. The existing Supabase workspace columns are unchanged.
- `data/workspace-sessions.json` and `data/exam-plans.json` are gitignored and rewritten per write.

## AI notes
- All AI output is validated with Zod before use. Roadmaps are strictly validated as `weeks[] → days[] → nodes[]` with stable node IDs.
- If no LLM key works, roadmap, lesson, doubt, and exam-sprint endpoints fall back to deterministic local content.

## Grounded multi-part lessons
Node lessons come in 3 parts (core concepts, failure and debugging, hands-on lab). Before Part 1, the server retrieves live sources (Wikipedia + DuckDuckGo, no key needed) and checks every URL is clean https. Lesson text cites sources with `[S#]`; unknown citations and unverified links are removed. Each part records `lessonProgress` per roadmap node, and "Lets move Forward.." or the Continue button opens the next part with the same sources. Set `GROUNDING_DISABLED=1` to turn retrieval off for offline tests.
- AI-generated content may contain errors. Verify with your notes.

## Demo-safe sample mode
Open **Exam → Load sample exam** to load a cached Cybersecurity Fundamentals demo (notes, syllabus, question bank, past papers, ranked questions, a model answer, readiness statuses, and a study plan). This works even when the Gemini API is unavailable.
