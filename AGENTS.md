# AGENTS.md

> **Keep this file current: any agent that changes rules, conventions, structure, commands, or learns vital information about this project must update AGENTS.md in the same change.**

## Project overview

Colloquium Medicum is a web app where medical students train conversations with simulated patients. The backend hosts the HTTP API, the patient runner, evaluation, import pipelines and spaced-repetition scheduling; the frontend is a browser app. See [specification.md](./specification.md); everything in the app is in English.

The text-mode product is complete: seeded and importable cases, session lifecycle with a timer and time-limit auto-end, the patient runner, post-session evaluation, the long-term dashboard, spaced repetition, and the browser flow from briefing to feedback. Real-time voice mode is not implemented; utterance timestamps are relative to the session so voice can be added later.

## Repo layout

```
colloquium-medicum/
  package.json          workspace root scripts (dev, build, typecheck, test, e2e)
  pnpm-workspace.yaml
  tsconfig.base.json    shared strict TS config
  scripts/e2e.mjs       end-to-end check (fresh temp DB, browser or HTTP flow)
  .e2e/                 E2E screenshots and last-failure.log (gitignored)
  packages/
    shared/             Zod schemas and domain types, compiled to dist
      src/record.ts     MedicalRecord and checklist
      src/persona.ts    Persona
      src/import.ts     import request/result/stats DTOs
      src/session.ts    Session, Utterance, SessionView, SSE events
      src/feedback.ts   metrics, markers, fulfillment, Feedback
      src/dashboard.ts  Dashboard aggregates
      src/profile.ts    StudentProfile and scheduler state
      src/index.ts      re-exports everything
      dist/             tsc output (gitignored)
    backend/            Hono API, Drizzle + better-sqlite3
      src/app.ts        mounts routes, exports AppType
      src/index.ts      server entry
      src/db/schema.ts  records, personas, sessions, utterances, feedback, student_profile
      src/db/client.ts  opens DB, honours DATABASE_URL, runs migrations on import
      src/llm/          LlmClient interface, Groq adapter, deterministic mock
      src/decision/     DecisionClient seam, Jev adapter, deterministic mock
      src/import/       importPdf, importRecord, importPersona, pseudonymise, seed
      src/session/      startSession, sendStudentMessage, endSession, reads/views
      src/runner/       patient prompt and token stream
      src/evaluation/   standard checklist and session scoring
      src/scheduler/    profile state, pair selection, spaced repetition
      src/dashboard/    long-term aggregates
      src/routes/       thin Hono sub-apps for import, session, feedback, dashboard
      src/app.test.ts   smoke test
      vitest.config.ts  node env, in-memory DB, LLM_MOCK=1
      drizzle.config.ts
      drizzle/          generated migrations, committed
      fixtures/         sample case PDFs, generator, evaluation calibration scenarios
      scripts/          calibrate.ts, the provider comparison
      seed/             synthetic records and personas
      .env.example      backend env template
    web/                React browser app
      index.html
      vite.config.ts    router plugin, React, Tailwind, /api proxy
      components.json   shadcn/ui config
      src/main.tsx      QueryClient + router
      src/routeTree.gen.ts  generated, committed
      src/routes/       file-based routes
      src/routes/index.tsx                        home and start case
      src/routes/dashboard.tsx                    long-term dashboard
      src/routes/session.$sessionId.index.tsx     briefing and text conversation
      src/routes/session.$sessionId.feedback.tsx  direct feedback page
      src/components/session/     briefing, conversation, timer, end dialog, queries
      src/components/feedback/    direct feedback views (metrics, fulfillment, transcript)
      src/components/dashboard/   radar, trends, weakest metric, session list
      src/components/ui/    shadcn components
      src/lib/api.ts    typed hc client
      src/lib/sse.ts    POST SSE consumer for patient replies
      src/index.css
```

## Stack

- Backend: Hono, Drizzle ORM with better-sqlite3 (SQLite), Zod validation.
- Shared: Zod schemas and inferred types in `@app/shared`.
- Frontend: React, Vite, TanStack Router (file-based), TanStack Query, Tailwind CSS v4, shadcn/ui, Recharts.
- Tests: Vitest (backend smoke test, per-package `test` scripts).
- LLM: Groq through the OpenAI-compatible chat completions API, or the deterministic mock. Typed decision questions go to TypeSafe Jev, or a deterministic decision mock.

## Commands

```sh
pnpm install
pnpm dev              # all packages in parallel
pnpm build
pnpm typecheck
pnpm test             # builds shared, then runs tests in every package
pnpm e2e              # end-to-end check on a fresh temporary database
pnpm --filter @app/backend dev
pnpm --filter @app/backend test
pnpm --filter @app/backend db:generate
pnpm --filter @app/backend db:migrate
pnpm --filter @app/backend run import <file.pdf...>   # `run` avoids pnpm's built-in import command
pnpm --filter @app/backend seed
LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate
pnpm --filter @app/shared build
pnpm --filter @app/web dev
```

Backend env: copy `packages/backend/.env.example` to `packages/backend/.env`. The dev and start scripts load it with `--env-file-if-exists=.env`.

Add shadcn components from `packages/web`:

```sh
pnpm dlx shadcn@latest add <component>
```

## End-to-end check

`pnpm e2e` runs `scripts/e2e.mjs`. It rebuilds shared, picks free ports, starts the API and Vite against a temporary SQLite database with `LLM_MOCK=1` and `DECISION_MOCK=1`, verifies seeding (30 records, 15 personas), imports `case-acute-chest-pain.pdf`, then runs three sessions through the UI with `agent-browser`: briefing, eight questions, end with a suspected diagnosis, feedback, dashboard, session list, transcript deep link, and a mobile viewport. It also verifies the timer and its hard-limit countdown, the time-limit auto-end, the all-sessions time-effectiveness radar axis and its aggregate tooltip, that no record/persona pair repeats, and that `SessionView` exposes neither the diagnosis nor the checklist nor the expected duration. Every scored session must report `feedback.evaluator === "jev"`. A second short-lived API process, started without `DECISION_MOCK` and against its own temporary database, scores one session through the text LLM mock and must report `feedback.evaluator === "llm"`, so both evaluation paths are exercised. The browser flow also checks the Jev evaluator note and, when the evaluator gates a signal, the uncertain transcript marker on the feedback page. Screenshots land in `.e2e/` (gitignored); server logs from the last failure go to `.e2e/last-failure.log`.

The script uses the HTTP flow when agent-browser cannot launch a browser, and says why. Switches: `E2E_MODE=api` (force HTTP), `E2E_KEEP=1` (keep the temporary database and logs), `E2E_HEADFUL=1` (show the browser). On machines where Chromium is missing shared libraries, point `LD_LIBRARY_PATH`/`FONTCONFIG_FILE` at a user-space library prefix or use `E2E_MODE=api`; do not install system packages as part of the test. The Vite proxy target is `VITE_API_PROXY_TARGET` (default `http://localhost:3000`), which is how the E2E app reaches its random backend port.

## Evaluation calibration

`LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate` scores every scenario in `packages/backend/fixtures/evaluation-scenarios.json` through the decision path and the text LLM path against a temporary SQLite database. It prints all metric scores per scenario and provider plus the number of uncertain transcript markers. The fixture holds a structured control conversation and adversarial shortcuts (rude, nonsense, single message, no emotion, low confidence), so the table shows whether a provider change distorts strong or weak sessions. The script needs a decider (`DECISION_MOCK=1` or `TYPESAFE_API_KEY`); it uses the deterministic mocks unless `TYPESAFE_API_KEY` or `GROQ_API_KEY` is set, in which case it calls the real provider. Do not run it with live keys casually.

## API

All routes are mounted in `packages/backend/src/app.ts` and typed through `AppType`. Call them through `packages/web/src/lib/api.ts` (hc), except the token stream which uses `packages/web/src/lib/sse.ts`.

- `GET /api/health`
- `POST /api/import/pdf` (multipart `file`)
- `POST /api/import/records`
- `POST /api/import/personas`
- `GET /api/import/stats`
- `POST /api/sessions` `{ mode?: "text" | "voice" }`
- `GET /api/sessions/:id` (SessionView plus utterances)
- `POST /api/sessions/:id/messages` (SSE `token`, `done`, `error` events)
- `POST /api/sessions/:id/end` `{ suspectedDiagnosis? }`
- `GET /api/sessions/:id/feedback`
- `GET /api/dashboard`

There is no `/api/patients` endpoint; records and personas replace the old patient model.

## Domain conventions

- Shared domain types and schemas live in `@app/shared` as Zod schemas; do not duplicate them in packages or define response shapes in routes.
- Absolute session timestamps (`startedAt`, `endedAt`, dashboard `startedAt`) are epoch milliseconds. Utterance `startMs`/`endMs` are milliseconds relative to the session start. Feedback `durationMs`/`tMs` follow the same relative convention.
- Each record has a hidden `expectedDurationMinutes` and a `hardLimitMinutes`, both derived from complexity (expected: low 8, medium 12, high 15; hard: low 12, medium 18, high 23). Only the hard limit is exposed during a session; `SessionView` carries `hardLimitMinutes` and never the expected duration. Time effectiveness is scored from actual duration, the expected duration, the hard limit and the end reason, and is never mixed with checklist coverage.
- A medical record holds all medical facts, the diagnosis and the case checklist. A persona holds only how the patient talks. A session combines one record with one persona; the pair is unique for the single local student.
- `SessionView` is the only session shape the student may see. It omits diagnosis, checklist and raw record fields; the chief complaint is only revealed through `briefing`.
- Skill scores require positive evidence. Empathy is neutral (50), never 100, when the patient showed no emotion; it drops to 0 without substantive student turns or when the evaluator fails. Rude, dismissive, mocking, off-topic and gibberish turns are penalised in empathy and goal-directedness. Lay comprehensibility is capped for near-empty or very short conversations. Time effectiveness is 100 at or before the expected duration, falls linearly from 50 to 0 between expected and hard limit, and is 0 for a time-limit end; fewer than three substantive student turns cap it at 20. Do not restore a perfect score as a fallback anywhere in evaluation.
- Expectation: the patient runner and evaluator only use `getLlm()`, never Groq directly. Evaluation prefers `getDecider()` when configured and only writes `Feedback.evaluator` for the provider that actually produced the signals. The web feedback page shows an evaluator note when that field is set, and marks transcript signals gated by low confidence with an `uncertain` badge in the transcript, the feedback moment cards and the dashboard focus area.

## Module ownership

Each backend module is owned by one feature agent. Keep changes inside your module and expose what routes or other modules need through that module's `index.ts`. Do not edit another module's files; if a contract is missing, add it to `@app/shared` and update this file.

- `src/import`: PDF and dataset import, pseudonymisation, deduplication by `contentHash`, `getImportStats`. Case-file format in `src/import/FORMAT.md`, sample PDFs in `fixtures/`, synthetic dataset in `seed/`, adapters and `seedIfEmpty` exported from the module.
- `src/session`: session lifecycle, transcript persistence, time-limit auto-end, student-visible views, post-session evaluation/scheduler hooks.
- `src/runner`: patient system prompt, structured case-data block, deterministic runner mock and patient token stream.
- `src/evaluation`: standard checklist, session scoring, diagnosis comparison, persisted feedback. Provider-neutral `SessionSignals` (`signals.ts`) come from `fromDecider` (typed questions, one request per student turn, per patient turn and one diagnosis request) or `fromLlm`; metrics consume only signals. Signals below the noul (0.7/0.3) or choice (0.6) confidence thresholds are gated to the conservative reading and marked `uncertain` on transcript markers. A throwing decider falls back to the text LLM.
- `src/scheduler`: single local `student_profile`, pair selection and pattern-based spaced repetition. Patterns are skills (`skill:<metric>`), checklist categories and record topics, each with strength, ease, interval, due session and review count. `selectPair` never repeats a record/persona pair, `updateProfileAfterFeedback` is idempotent per session id, and `getSchedulerSummary` exposes a debug view.
- `src/dashboard`: long-term aggregates. The radar's time-effectiveness axis uses the global aggregate over all evaluated sessions while the other axes use the recent window; the aggregate is also exposed as `Dashboard.timeEffectiveness` for the radar tooltip.
- `src/routes`: thin HTTP adapters; validate with shared schemas and call module functions.
- `src/llm`: provider seam and mock registry; owned by the foundation.
- `src/decision`: typed decision-question seam (`getDecider`), TypeSafe Jev adapter and decision mock registry; owned by the foundation.
- `src/db`: schema and client; owned by the foundation. Generate migrations, never hand-edit `drizzle/`.
- `packages/shared`: contracts; owned by the foundation. Add, do not fork, domain shapes. `FeedbackSchema` drops legacy time-management fields so feedback stored before that metric was removed still parses.

## Database

- SQLite through `better-sqlite3`; `DATABASE_URL` selects the file path and `:memory:` is supported for tests.
- `src/db/client.ts` runs Drizzle migrations when imported. `pnpm --filter @app/backend db:migrate` remains available for explicit runs.
- JSON columns use Drizzle text mode `json`; list and object fields are stored as JSON, not as joined tables.
- `records.content_hash` and `personas.content_hash` are unique. `sessions` has a unique `(record_id, persona_id)` index.
- Schema changes: edit `src/db/schema.ts`, run `pnpm --filter @app/backend db:generate`, commit the generated SQL and meta files. SQLite cannot add a NOT NULL column to a populated table without a default, so the `hard_limit_minutes` migration adds it with a temporary default and backfills `ceil(expected_duration_minutes * 1.5)`.

## LLM and environment

All inference goes through `getLlm()` in `src/llm/index.ts`, which returns the Groq client when `GROQ_API_KEY` is set and `LLM_MOCK` is not `1`, and the deterministic mock otherwise. Tests set `LLM_MOCK=1`.

Mock registrations are per role and live in memory:

```ts
import { registerMockHandler } from "../llm/index.js";

const unregister = registerMockHandler("evaluator", (messages, opts) => {
  return JSON.stringify({ /* schema-shaped output */ });
});
```

Handlers receive the messages and options and may return a string or a JSON-safe value. `json()` parses handler output against the caller's Zod schema. Without a handler, the mock returns role-specific text and synthesises a schema-shaped value for `json()`. `resetMockHandlers(role?)` clears registrations; `resetLlm()` drops the cached client.

Environment variables (see `packages/backend/.env.example`):

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `3000` |
| `DATABASE_URL` | SQLite path, or `:memory:` | `packages/backend/data/app.db` |
| `GROQ_API_KEY` | Enables the Groq client | unset (mock) |
| `GROQ_BASE_URL` | OpenAI-compatible base URL | `https://api.groq.com/openai/v1` |
| `GROQ_MODEL_RUNNER` | Model for the patient runner | `openai/gpt-oss-120b` |
| `GROQ_MODEL_EVALUATOR` | Model for evaluation | `openai/gpt-oss-120b` |
| `GROQ_MODEL_EXTRACTOR` | Model for PDF/data extraction | `openai/gpt-oss-20b` |
| `LLM_MOCK` | Force the deterministic mock with `1` | unset |
| `TYPESAFE_API_KEY` | Enables the TypeSafe Jev decision client | unset (no decider) |
| `TYPESAFE_BASE_URL` | TypeSafe API base URL | `https://api.typesafe.ai` |
| `JEV_MODEL` | Jev model ID or alias | `jev-1.14.0` |
| `DECISION_MOCK` | Force the deterministic decision mock with `1` | unset |

Evaluator requests to gpt-oss models are sent with `reasoning_effort: "low"` and `include_reasoning: false`, so a long reasoning pass does not consume the JSON answer. The evaluator prompt carries a rubric and must cite transcript utterance ids; invalid output fails conservatively in the evaluation module.

### Decision models

Typed decision questions (noul, choice, score) go through `getDecider()` in `src/decision/index.ts`, not through `getLlm()`. It returns the deterministic decision mock when `DECISION_MOCK=1`, the Jev client when `TYPESAFE_API_KEY` is set, and `null` otherwise so callers can fall back to Groq. The Jev adapter posts to `/v1/systemone` with fetch, validates every answer against the requested question, retries once on 429, 529 or 5xx, and throws `DecisionError` on HTTP errors, timeouts and invalid responses. Requests over roughly 24k characters opt into the long-context header.

Decision mock handlers are registered in memory and tried newest first; the first defined answer per question id wins, and unanswered ids get a deterministic fallback:

```ts
import { registerDecisionMockHandler } from "../decision/index.js";

const unregister = registerDecisionMockHandler((state, questions) => ({
  /* answer-shaped values keyed by question id */
}));
```

`resetDecisionMockHandlers()` clears registrations; `resetDecider()` drops the cached client after an environment change.

## Conventions

- pnpm only, never npm or yarn.
- TypeScript strict mode; do not loosen compiler options.
- Call the API through the typed Hono `hc` client in `packages/web/src/lib/api.ts`. Do not hand-write fetch request or response types.
- The only exception is the POST SSE stream, consumed with `streamSessionMessage` in `packages/web/src/lib/sse.ts`.
- `@app/shared` is compiled to `dist` with tsc and consumed through its package exports. Build it before typechecking dependents: root `dev`, `typecheck` and `test` scripts handle this, and `pnpm -r build` is topological. Relative imports inside shared use `.js` extensions.
- `src/routeTree.gen.ts` is generated by TanStack Router and committed. Never edit it by hand; regenerate with the Vite plugin or `tsr generate`.
- shadcn/ui components under `src/components/ui/` are generated source. Keep them as-is unless a change is explicitly needed.
- Keep the `data-testid` hooks in the UI stable; `scripts/e2e.mjs` relies on `start-case`, `briefing`, `begin-conversation`, `chat-input`, `send-message`, `student-message`, `patient-message`, `timer`, `end-conversation`, `suspected-diagnosis`, `submit-end`, `feedback-page`, `metric-score`, `forgotten-items`, `diagnosis-comparison`, `fulfillment-chart`, `transcript`, `next-case`, `dashboard-page`, `radar-chart`, `trend-chart`, `missed-categories`, `weakest-metric`, `session-list`, and `session-list-item`.
- Run `pnpm e2e` after changes to the session, evaluation, dashboard or web flow. It uses a temporary database and does not touch `packages/backend/data/app.db`. `.e2e/` is gitignored; do not commit screenshots.
- No emojis, no em dashes.
- Dependencies with install scripts must be approved via `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds`), otherwise `pnpm install` fails.
