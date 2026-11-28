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
      src/case-map.ts   CaseMap (2D case embedding map with focus areas)
      src/patient-set.ts PatientSet, filter, preview and facet DTOs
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
      src/embedding/    record/persona embeddings (transformers.js or hash), sync, 2D projection
      src/scheduler/    profile state, latent pair selection, spaced repetition, case map
      src/dashboard/    long-term aggregates
      src/patient-sets/ named case filters, matching and preview
      src/routes/       thin Hono sub-apps for import, patient sets, session, feedback, dashboard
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
      src/routes/index.tsx                        home, patient set picker and start case
      src/routes/dashboard.tsx                    long-term dashboard
      src/routes/patient-sets.tsx                 build and list patient sets
      src/routes/session.$sessionId.index.tsx     briefing and text conversation
      src/routes/session.$sessionId.feedback.tsx  direct feedback page
      src/components/session/     briefing, conversation, timer, end dialog, queries
      src/components/feedback/    direct feedback views (metrics, fulfillment, transcript)
      src/components/dashboard/   radar, trends, weakest metric, session list, case map
      src/components/patient-sets/ set picker, facet controls, builder with live preview, export/import, queries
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

`pnpm e2e` runs `scripts/e2e.mjs`. It rebuilds shared, picks free ports, starts the API and Vite against a temporary SQLite database with `LLM_MOCK=1`, `DECISION_MOCK=1` and `EMBEDDINGS=hash` (override by exporting `EMBEDDINGS`), verifies seeding (102 records, 30 personas), imports `case-acute-chest-pain.pdf`, then runs three sessions through the UI with `agent-browser`: briefing, eight questions, end with a suspected diagnosis, feedback, dashboard, session list, transcript deep link, and a mobile viewport. It also verifies the timer and its hard-limit countdown, the time-limit auto-end, the all-sessions time-effectiveness radar axis and its aggregate tooltip, that no record/persona pair repeats, and that `SessionView` exposes neither the diagnosis nor the checklist nor the expected duration. It checks that the case map shows every record, marks played sessions and leaks no diagnosis, and that entered next steps are judged (correct and complete) and scored. Every scored session must report `feedback.evaluator === "jev"`. A second short-lived API process, started without `DECISION_MOCK` and against its own temporary database, scores one session through the text LLM mock and must report `feedback.evaluator === "llm"`, so both evaluation paths are exercised. The browser flow also checks, when the evaluator gates a signal, the uncertain transcript marker on the feedback page. Screenshots land in `.e2e/` (gitignored); server logs from the last failure go to `.e2e/last-failure.log`.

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
- `GET /api/patient-sets` (each set with its live `matchCount`)
- `GET /api/patient-sets/facets` (selectable filter values with record counts)
- `GET /api/patient-sets/export` (PatientSetBundle; `?id=` one or more times exports just those sets, no `id` exports all)
- `POST /api/patient-sets/import` (PatientSetBundle; ImportPatientSetsResult)
- `POST /api/patient-sets` (CreatePatientSetRequest)
- `POST /api/patient-sets/preview` (PatientSetFilter; scores a draft filter before it is saved)
- `GET /api/patient-sets/:id` (registered after the literal paths so they are not read as ids)
- `POST /api/sessions` `{ mode?: "text" | "voice", patientSetId?: string }`
- `GET /api/sessions/:id` (SessionView plus utterances)
- `POST /api/sessions/:id/messages` (SSE `token`, `done`, `error` events)
- `POST /api/sessions/:id/end` `{ suspectedDiagnosis?, nextSteps? }`
- `GET /api/sessions/:id/feedback`
- `GET /api/dashboard`
- `GET /api/dashboard/case-map` (CaseMap; syncs embeddings first)

There is no `/api/patients` endpoint; records and personas replace the old patient model.

## Domain conventions

- Shared domain types and schemas live in `@app/shared` as Zod schemas; do not duplicate them in packages or define response shapes in routes.
- Absolute session timestamps (`startedAt`, `endedAt`, dashboard `startedAt`) are epoch milliseconds. Utterance `startMs`/`endMs` are milliseconds relative to the session start. Feedback `durationMs`/`tMs` follow the same relative convention.
- Each record has a hidden `expectedDurationMinutes` and a `hardLimitMinutes`, both derived from complexity (expected: low 8, medium 12, high 15; hard: low 12, medium 18, high 23). Only the hard limit is exposed during a session; `SessionView` carries `hardLimitMinutes` and never the expected duration. Time effectiveness is scored from actual duration, the expected duration, the hard limit and the end reason, and is never mixed with checklist coverage.
- A medical record holds all medical facts, the diagnosis and the case checklist. A persona holds only how the patient talks. A session combines one record with one persona; the pair is unique for the single local student.
- A patient set chooses the scope, never the case. The student picks a set and the scheduler still draws inside it, so spaced repetition and weak-area targeting keep working. Filters use only metadata a student may see before a session (topics, complexity, checklist category): there is no diagnosis facet and set previews carry no diagnosis or checklist, because picking cases by diagnosis would remove the diagnostic work the app trains.
- `SessionView` is the only session shape the student may see. It omits diagnosis, checklist and raw record fields; the chief complaint is only revealed through `briefing`. The one exception is dev mode: with `DEV_MODE=1`, `GET /api/sessions/:id` adds `SessionDetail.dev` (persona, voice, concerns attachment, full record), shown by `components/session/dev-panel.tsx` on the briefing and conversation screens. `SessionView` itself never changes, and E2E runs without dev mode.
- Skill scores require positive evidence. Empathy is neutral (50), never 100, when the patient showed no emotion; it drops to 0 without substantive student turns or when the evaluator fails. Rude, dismissive, mocking, off-topic and gibberish turns are penalised in empathy and goal-directedness. Lay comprehensibility is capped for near-empty or very short conversations. Time effectiveness is 100 at or before the expected duration, falls linearly from 50 to 0 between expected and hard limit, and is 0 for a time-limit end; fewer than three substantive student turns cap it at 20. Do not restore a perfect score as a fallback anywhere in evaluation.
- Session score: `computeSessionScore` in `@app/shared` is the only formula. Total = 40% communication (average of scored metrics, including time effectiveness), 30% checklist coverage, 15% diagnosis (correct 100, partial 50, incorrect 0) and 15% next steps. Diagnosis and next steps form one 30-point decision category, shown half and half. Next steps are free text from the end dialog, judged in two separate decider runs (`role: "next-steps"`, aspects `correct` and `complete`); if either answer is below the choice threshold, or there is no decider, the text LLM judges both. Next-steps value = 50 for correct (25 partial) + 50 for complete (25 partial), so a shotgun list gets at most half; empty scores 0. A missing diagnosis (skipped or time limit) is outcome `missing` and scores like incorrect. The outcome colour is `score.decisionLevel` from the decision value (diagnosis and next steps averaged): 80 or more good, 25 or more mixed, below that poor (a correct diagnosis with a shotgun list, 75, stays mixed). Evaluation stores the score as `feedback.score`; stored scores without the decision part are dropped on read and recomputed, so old sessions count next steps as empty. Record topics in the scheduler use only the clinical part (`score.clinical`: coverage, diagnosis, next steps); skills are reviewed separately.
- Expectation: the patient runner and evaluator only use `getLlm()`, never Groq directly. Evaluation prefers `getDecider()` when configured and only writes `Feedback.evaluator` for the provider that actually produced the signals. The web feedback page does not name the evaluator; it marks transcript signals gated by low confidence with an `uncertain` badge in the transcript, the feedback moment cards and the dashboard focus area.

## Module ownership

Each backend module is owned by one feature agent. Keep changes inside your module and expose what routes or other modules need through that module's `index.ts`. Do not edit another module's files; if a contract is missing, add it to `@app/shared` and update this file.

- `src/import`: PDF and dataset import, pseudonymisation, deduplication by `contentHash`, `getImportStats`. Case-file format in `src/import/FORMAT.md`, sample PDFs in `fixtures/`, synthetic dataset in `seed/`, adapters and `seedIfEmpty` exported from the module.
- `src/session`: session lifecycle, transcript persistence, time-limit auto-end, student-visible views, post-session evaluation/scheduler hooks. `startSession` takes an optional `patientSetId`, resolves it through `src/patient-sets` into an allowed record id set and passes that to the scheduler. This is the only module that depends on both; a missing set is a 404, a set that matches nothing is a 409 naming the set.
- `src/patient-sets`: named case filters (`patient_sets`). `matchingRecordIds` and `previewPatientSet` filter records in process (`match.ts`): an empty facet matches everything, values inside a facet are alternatives, every non-empty facet must match, and topics and categories compare case-insensitively. `listFacets` reads the topics out of the library and returns every facet value with the number of records carrying it, counting a record once per value; the two fixed enums are listed in full so an unused value shows a zero count instead of disappearing. Nothing here reads diagnosis or checklist contents, so a preview cannot spoil a case. Sets have no owner: there are no accounts, and a set stores a filter rather than a frozen id list, so imported records join the sets they match. `exportPatientSets`/`importPatientSets` move sets between installations as a `PatientSetBundle` of filters (no ids, no timestamps), so an imported set re-matches the local library; `exportPatientSets` takes optional ids so a single set can be shared on its own, and import skips a name already in use rather than overwriting it, which makes re-importing the same bundle a no-op. The web side downloads a one-set bundle under that set's name and a multi-set bundle under a dated name.
- `src/runner`: patient system prompt, structured case-data block, deterministic runner mock and patient token stream. `style.ts` holds the realism layer: few-shot examples (own wording, style only), disclosure rules (answer only what was asked, a disclosure pace from the number of findings and the talkativeness given as a tendency, never list absent symptoms), small unrelated everyday details for talkative or anxious personas only (never contradicting the record), and a per-turn guidance system message placed before the student's message. The guidance decides in code whether a worry may show (about every other turn, deterministic per session; always when the student asks about worries), lists how recent replies began so openings vary, and sets the length by talkativeness. The mock follows the same guidance. `withSentenceSpacing` repairs glued sentences in the stream.
- `src/evaluation`: standard checklist, session scoring, diagnosis comparison, persisted feedback. Provider-neutral `SessionSignals` (`signals.ts`) come from `fromDecider` (typed questions, one request per student turn, per patient turn and one diagnosis request) or `fromLlm`; metrics consume only signals. Signals below the noul (0.7/0.3) or choice (0.6) confidence thresholds are gated to the conservative reading and marked `uncertain` on transcript markers. A throwing decider falls back to the text LLM.
- `src/scheduler`: single local `student_profile`, pair selection and pattern-based spaced repetition. Patterns are skills (`skill:<metric>`), checklist categories and record topics, each with strength, ease, interval, due session and review count. Time effectiveness is the `skill:timeEffectiveness` pattern; legacy `timeManagement` state is ignored and pruned by `normaliseState`. `selectPair` never repeats a record/persona pair, `updateProfileAfterFeedback` is idempotent per session id, and `getSchedulerSummary` exposes a debug view. `selectPair` and `selectNextPair` take an optional `allowedRecordIds`, which narrows the candidate records and the focus model built from them; the caller resolves it, so the scheduler never imports `src/patient-sets`. Scoping only narrows the pool: weighting, clustering and the no-repeat rule are unchanged inside it, and an exhausted scoped pool raises the same `no_pair` error with a message naming the set. `countRemainingPairs` stays global and is not scoped to a set. Latent selection (`latent.ts`): weak topics and categories become points in the centred record embedding space, are clustered with weighted k-medoids (k from 1 to 4 chosen by silhouette, minimum 0.25; singletons use a baseline spread of 0.5), one cluster is drawn by weight and candidates are ranked by MMR (close to the cluster, far from the last five records). 20% of draws explore instead (`SCHEDULER_EXPLORATION_RATE`). Personas are penalised by similarity to the last three. The latent factor multiplies the scalar weight; without stored vectors the draw is the plain scalar draw. `selectNextPair` syncs embeddings first; `getCaseMap` builds the dashboard map and never exposes diagnoses or checklists. The scalar record weight trains goal-directedness through checklist categories and topics, not complexity or time management.
- `src/embedding`: `syncEmbeddings` embeds new or changed records and personas (keyed by model plus text hash), removes orphans and recomputes the UMAP case-map projection when records change or on server start. Falls back to the hash embedder for ten minutes when the model cannot load. `loadVectors` returns centred unit vectors of the dominant model.
- `src/dashboard`: long-term aggregates. The radar's time-effectiveness axis uses the global aggregate over all evaluated sessions while the other axes use the recent window; the aggregate is also exposed as `Dashboard.timeEffectiveness` for the radar tooltip.
- `src/routes`: thin HTTP adapters; validate with shared schemas and call module functions.
- `src/llm`: provider seam and mock registry; owned by the foundation.
- `src/decision`: typed decision-question seam (`getDecider`), TypeSafe Jev adapter and decision mock registry; owned by the foundation.
- `src/db`: schema and client; owned by the foundation. Generate migrations, never hand-edit `drizzle/`.
- `packages/shared`: contracts; owned by the foundation. Add, do not fork, domain shapes. `FeedbackSchema` drops legacy time-management fields so feedback stored before that metric was removed still parses.

## Database

- SQLite through `better-sqlite3`; `DATABASE_URL` selects the file path and `:memory:` is supported for tests.
- `src/db/client.ts` runs Drizzle migrations when imported. `pnpm --filter @app/backend db:migrate` remains available for explicit runs, but it skips the legacy repair below; open an old local database through the app/client once.
- JSON columns use Drizzle text mode `json`; list and object fields are stored as JSON, not as joined tables.
- `embeddings` holds one row per record or persona (`kind`, `entity_id`) with model, text hash, JSON vector and record map coordinates.
- `patient_sets` stores the saved case filters (`filter` is a JSON `PatientSetFilter`), added by migration `0003_breezy_guardian`. It holds no record ids, so set membership is recomputed on every read.
- `records.content_hash` and `personas.content_hash` are unique. `sessions` has a unique `(record_id, persona_id)` index.
- Schema changes: edit `src/db/schema.ts`, run `pnpm --filter @app/backend db:generate`, commit the generated SQL and meta files. SQLite cannot add a NOT NULL column to a populated table without a default, so migration `0002_supreme_swordsman` adds `hard_limit_minutes` with a temporary default and backfills `ceil(expected_duration_minutes * 1.5)`. The upstream embeddings migration stays `0001_robust_saracen` because teammates may already have applied it.
- Databases that applied the pre-merge `0001_slow_barracuda` hard-limit migration carry its newer timestamp, so Drizzle would skip the embeddings migration and fail on the duplicate column. `repairLegacyHardLimitMigration` in `src/db/client.ts` repairs that shape on startup: it creates the embeddings table when missing, backfills the hard limit and records the pending migrations. Fresh databases are untouched. A database that applied both old migrations still works.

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
| `EMBEDDINGS` | `hash` for the offline hash embedder (tests, E2E), otherwise the local model | unset (local model) |
| `EMBEDDING_MODEL` | transformers.js model id | `Xenova/bge-small-en-v1.5` |
| `EMBEDDING_CACHE_DIR` | Model download cache | `packages/backend/data/models` |
| `SCHEDULER_EXPLORATION_RATE` | Share of draws that ignore focus clusters | `0.2` |
| `DEV_MODE` | `1` adds hidden persona and record data (`SessionDetail.dev`) for the web dev panel | unset |

Evaluator and runner requests to gpt-oss models are sent with `reasoning_effort: "low"` and `include_reasoning: false`, so a long reasoning pass does not consume the JSON answer. The evaluator prompt carries a rubric and must cite transcript utterance ids; invalid output fails conservatively in the evaluation module.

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
- Keep the `data-testid` hooks in the UI stable; `scripts/e2e.mjs` relies on `start-case`, `briefing`, `begin-conversation`, `chat-input`, `send-message`, `student-message`, `patient-message`, `timer`, `end-conversation`, `suspected-diagnosis`, `submit-end`, `feedback-page`, `metric-score`, `forgotten-items`, `diagnosis-comparison`, `fulfillment-chart`, `transcript`, `next-case`, `dashboard-page`, `radar-chart`, `trend-chart`, `missed-categories`, `weakest-metric`, `session-list`, `session-list-item`, `case-map`, `case-map-focus`, `next-steps`, `next-steps-assessment`, `session-score` (score pill and tile; their parts slide in over them via `SlideReveal`), `score-breakdown`, and `diagnosis-missing`. The patient-set UI adds `patient-set-select`, `manage-patient-sets`, `patient-sets-page`, `patient-set-name`, `facet-topics`, `facet-complexity`, `facet-categories`, `patient-set-preview`, `save-patient-set`, `patient-set-list`, `patient-set-list-item`, `topic-search`, `export-patient-sets` (all sets), `export-patient-set` (one row), `import-patient-sets` and `import-result`; `scripts/e2e.mjs` does not cover them yet.
- Run `pnpm e2e` after changes to the session, evaluation, dashboard or web flow. It uses a temporary database and does not touch `packages/backend/data/app.db`. `.e2e/` is gitignored; do not commit screenshots.
- No emojis, no em dashes.
- Dependencies with install scripts must be approved via `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds`), otherwise `pnpm install` fails. `onnxruntime-node` and `protobufjs` are deliberately denied: the CPU binary ships in the package and the scripts are optional.

## Frontend visual theme

- The clinical UI theme lives in `packages/web/src/index.css`: shared CSS variables, Tailwind `@theme inline` aliases, and presentation rules targeting shadcn `data-slot` attributes and semantic view classes. Keep generated UI components unchanged when the central theme can express the styling.
- The light theme uses white panels, navy text, blue actions, fine borders, 6–8px controls and 16–20px panels. Existing content widths and Tailwind breakpoints remain in place; motion respects `prefers-reduced-motion`.
- Inter is self-hosted at `packages/web/public/fonts/InterVariable.woff2`, obtained from the official `rsms/inter` project (`docs/font-files/InterVariable.woff2`); its SIL Open Font License is included as `OFL.txt`. Do not copy Avelios logos, proprietary fonts, screenshots or other brand assets into the product.
- `app-*`, `welcome-card`, `step-card`, `conversation-*`, `transcript-turn`, and `summary-stat` classes are presentation hooks. Preserve all existing props, event handlers, state, API calls and test IDs when adjusting them.
