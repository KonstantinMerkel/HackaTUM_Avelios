# AGENTS.md

> **Keep this file current: any agent that changes rules, conventions, structure, commands, or learns vital information about this project must update AGENTS.md in the same change.**

## Project overview

Colloquium Medicum is a web app where medical students train conversations with simulated patients. The backend hosts the HTTP API, the patient runner, evaluation, import pipelines and spaced-repetition scheduling; the frontend is a browser app. See [specification.md](./specification.md); everything in the app is in English.

The text-mode product is complete: seeded and importable cases, named patient sets, draft-based case selection, session lifecycle with a timer and time-limit auto-end, the patient runner, post-session evaluation with next steps, the long-term dashboard, spaced repetition, and the browser flow from briefing to feedback. Real-time voice mode is implemented on the OpenAI Realtime API (speech-to-speech): text and voice starts, WebRTC calls, whole-call student transcription, merged transcripts and deferred evaluation exist. Only real microphone and WebRTC behaviour is not automated. See "Voice mode"; utterance timestamps are already relative to the session. Students can order investigations from a fixed 30-test catalogue during a session (text `/` commands, voice `T`); each test adds virtual minutes to the session clock, and feedback lists ordered tests with verdicts and missed essential tests. See the investigations rule under "Domain conventions" and the push-to-talk notes under "Voice mode".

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
      src/session.ts    Session (incl. stored mood), Utterance, SessionView, DraftView, SSE events (token, mood, done, error)
      src/feedback.ts   metrics, markers, fulfillment, Feedback
      src/dashboard.ts  Dashboard aggregates
      src/case-map.ts   CaseMap (2D case embedding map with focus areas)
      src/patient-set.ts PatientSet, filter, preview and facet DTOs
      src/organ-system.ts broad organ systems and the curated topic-to-system map
      src/profile.ts    StudentProfile and scheduler state
      src/share.ts      share token response and the SharedSession payload
      src/voice.ts      Transcription and voice audio upload query
      src/investigation.ts  test catalogue, filler results, record/ordered investigation and feedback DTOs
      src/index.ts      re-exports everything
      dist/             tsc output (gitignored)
    backend/            Hono API, Drizzle + better-sqlite3
      src/app.ts        mounts routes, exports AppType
      src/index.ts      server entry
      src/db/schema.ts  records, personas, sessions, session_drafts, session_investigations, utterances, feedback, student_profile
      src/db/client.ts  opens DB, honours DATABASE_URL, runs migrations on import
      src/llm/          LlmClient interface, Groq chat and speech to text, deterministic mock
      src/decision/     DecisionClient seam, Jev adapter, deterministic mock
      src/realtime/     OpenAI Realtime seam (calls, sideband, hangup), deterministic mock
      src/import/       importPdf, importRecord, importPersona, pseudonymise, seed, investigation generation
      src/session/      case drafts, startSession, sendStudentMessage, endSession, reads/views, mood.ts (assessment and trace), simulate.ts (conversation driver), voice call lifecycle
      src/runner/       patient prompt, voice instructions and token stream
      src/evaluation/   standard checklist and session scoring
      src/embedding/    record/persona embeddings (transformers.js or hash), sync, 2D projection
      src/scheduler/    profile state, latent pair selection, spaced repetition, case map
      src/dashboard/    long-term aggregates
      src/patient-sets/ named case filters, matching and preview
      src/routes/       thin Hono sub-apps for import, patient sets, drafts, session, feedback, share, dashboard
      src/app.test.ts   smoke test
      vitest.config.ts  node env, in-memory DB, LLM_MOCK=1
      drizzle.config.ts
      drizzle/          generated migrations, committed
      fixtures/         sample case PDFs, generator, evaluation calibration scenarios, mood-scenarios/ for the conversation driver
      scripts/          calibrate.ts, converse.ts, backfill-investigations.ts (seed investigations), the provider comparison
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
      src/routes/dashboard.tsx                    long-term dashboard: one screen with the case map as centrepiece
      src/routes/patient-sets.tsx                 build and list patient sets
      src/routes/case.$draftId.tsx                draft briefing and text/voice choice
      src/routes/session.$sessionId.index.tsx     text or voice conversation
      src/routes/session.$sessionId.feedback.tsx  direct feedback page (pending state for voice)
      src/routes/shared.$token.tsx                read-only feedback behind a share link
      src/components/session/     draft briefing, conversation, voice screen/hook, timer, end dialog, dev panel, queries
      src/components/session/patient-avatar.tsx  patient figure on the briefing, chat and voice screens; seeded appearance and demeanour, mouth follows the reply stream or the patient audio level, with blink, gaze, breathing and a listening state
      src/components/session/patient-figure.ts   SVG drawing and seeded appearance pick (figure from age and sex, style/hair/eyes/skin from a name-age-sex seed); moods neutral, worried, scared, inPain, relieved and angry
      src/components/session/investigation-overlay.tsx  test catalogue overlay
      src/components/feedback/    direct feedback views: first-screen summary, expandable sections, patient reveal, ordered and missed tests, share button
      src/components/session/student-notes.tsx  private notes pad beside the voice call (localStorage per session)
      src/components/dashboard/   radar, trends, weakest metric, session list, case map
      src/components/expandable-section.tsx  <details>-based expandable section (feedback page)
      src/components/patient-sets/ set picker, facet controls, builder with live preview, export/import, queries
      src/components/ui/    shadcn components
      src/lib/api.ts    typed hc client
      src/lib/sse.ts    POST SSE consumer for patient replies
      src/lib/realtime.ts  WebRTC call, microphone recorder and voice audio upload
      src/index.css
```

## Stack

- Backend: Hono, Drizzle ORM with better-sqlite3 (SQLite), Zod validation.
- Shared: Zod schemas and inferred types in `@app/shared`.
- Frontend: React, Vite, TanStack Router (file-based), TanStack Query, Tailwind CSS v4, shadcn/ui, Recharts.
- Tests: Vitest (backend smoke test, per-package `test` scripts).
- LLM: Groq through the OpenAI-compatible chat completions API, or the deterministic mock. Typed decision questions go to TypeSafe Jev, or a deterministic decision mock.
- Voice: OpenAI Realtime API (`gpt-realtime-2.1`) over WebRTC, or a deterministic realtime mock.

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
pnpm --filter @app/backend converse <scenario.json> [--mode text|voice] [--student-visible] [--json]
pnpm --filter @app/backend backfill:investigations [--force] [--limit N]   # writes seed/records.json; Groq when GROQ_API_KEY is set
pnpm --filter @app/shared build
pnpm --filter @app/web dev
```

Backend env: copy `packages/backend/.env.example` to `packages/backend/.env`. The dev and start scripts load it with `--env-file-if-exists=.env`.

Add shadcn components from `packages/web`:

```sh
pnpm dlx shadcn@latest add <component>
```

## End-to-end check

`pnpm e2e` runs `scripts/e2e.mjs`. It rebuilds shared, picks free ports, starts the API and Vite against a temporary SQLite database with `LLM_MOCK=1`, `DECISION_MOCK=1`, `REALTIME_MOCK=1` and `EMBEDDINGS=hash` (override by exporting `EMBEDDINGS`), verifies seeding (102 records, 30 personas), imports `case-acute-chest-pain.pdf`, then runs three sessions through the UI with `agent-browser`: Start new case opens a draft briefing, Begin conversation creates the session, then eight questions, end with a suspected diagnosis and next steps, feedback, dashboard, session list, transcript deep link, and a mobile viewport. It also verifies the timer and its hard-limit countdown, the time-limit auto-end, the all-sessions time-effectiveness radar axis and its aggregate tooltip, that no record/persona pair repeats, and that `SessionView` and `DraftView` expose neither the diagnosis nor the checklist nor the expected duration. It checks that the case map shows every record, marks played sessions and leaks no diagnosis, and that entered next steps are judged (correct and complete) and scored. In the first browser session, `/test vital` opens the test overlay, vital signs are ordered, the result, the timeline entry and the timer penalty appear without messaging the patient, and the feedback shows a judged test and the missed tests. The HTTP investigation flow orders tests, checks the penalty, the free repeat, the 400 for an unknown test, the 409 for a test that does not fit, that unordered record results do not leak, and the ordered tests, missed tests and penalty in the feedback. Every scored session must report `feedback.evaluator === "jev"`. A second short-lived API process, started without `DECISION_MOCK` and against its own temporary database, scores one session through the text LLM mock and must report `feedback.evaluator === "llm"`, so both evaluation paths are exercised. The browser flow also checks, when the evaluator gates a signal, the uncertain transcript marker on the feedback page. Screenshots land in `.e2e/` (gitignored); server logs from the last failure go to `.e2e/last-failure.log`.

The script uses the HTTP flow when agent-browser cannot launch a browser, and says why. The HTTP flow also covers drafts (create, reload, start from the draft, delete, unknown 404) and voice: it starts a voice session, exchanges a fake SDP offer, checks the 202 pending feedback state, uploads a small dummy webm through the mocked transcriber and verifies the student-only transcript and feedback. Switches: `E2E_MODE=api` (force HTTP), `E2E_KEEP=1` (keep the temporary database and logs), `E2E_HEADFUL=1` (show the browser). On machines where Chromium is missing shared libraries, point `LD_LIBRARY_PATH`/`FONTCONFIG_FILE` at a user-space library prefix or use `E2E_MODE=api`; do not install system packages as part of the test. The Vite proxy target is `VITE_API_PROXY_TARGET` (default `http://localhost:3000`), which is how the E2E app reaches its random backend port.

## Evaluation calibration

`LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate` scores every scenario in `packages/backend/fixtures/evaluation-scenarios.json` through the decision path and the text LLM path against a temporary SQLite database. It prints all metric scores per scenario and provider plus the number of uncertain transcript markers. The fixture holds a structured control conversation and adversarial shortcuts (rude, nonsense, single message, no emotion, low confidence), so the table shows whether a provider change distorts strong or weak sessions. The script needs a decider (`DECISION_MOCK=1` or `TYPESAFE_API_KEY`); it uses the deterministic mocks unless `TYPESAFE_API_KEY` or `GROQ_API_KEY` is set, in which case it calls the real provider. Do not run it with live keys casually.

## Patient behaviour inspection

`pnpm --filter @app/backend converse <scenario.json>` drives a whole conversation in the backend, with no browser, and prints what the mood assessment saw and decided. Scenarios live in `packages/backend/fixtures/mood-scenarios/` (rude student, bad news heart attack, bad news cancer, reassurance, dismissive/rushing, neutral history taking) and are `{ recordId?, personaId?, mode?, turns: string[] }`; without a pair the scheduler draws one from the seeded library. `--mode text|voice` overrides the file, `--student-visible` inserts the student line in voice mode, and `--json` prints the full report (`SimulatedConversation`, including every `MoodAssessment` and its exact state). Each turn shows the student text, the patient reply, the provider, raw choice, confidence, score, outcome and the stored mood.

The script loads `.env`, seeds an empty fresh temporary SQLite database (never `app.db`; `CONVERSE_DATABASE_URL` reuses a file, `CONVERSE_KEEP=1` keeps the temporary one), defaults `EMBEDDINGS=hash`, and always sets `REALTIME_MOCK=1` because patient transcripts cannot be injected into a real call. With `LLM_MOCK=1 DECISION_MOCK=1 REALTIME_MOCK=1` it runs fully offline; because the generic decision mock always answers the first option, the script installs a small keyword mood mock (on stderr) so the scenarios differ. With provider keys in `.env` the real runner, decider and LLM answer the reply and the mood question. The voice path generates the patient reply with the text runner and delivers it through `emitMockPatientTranscript` without storing the student utterance, which is what a live call sees; `--student-visible` adds the student line for comparison.

`simulateConversation` in `src/session/simulate.ts` is the driver behind the script and is reused by Vitest with the decision mock. It returns one row per turn plus the session's mood trace.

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
- `POST /api/drafts` `{ patientSetId? }` (selects a record/persona pair, scoped to the patient set when given, and returns a DraftView)
- `GET /api/drafts/:id` (DraftView for the briefing; 404 when absent)
- `POST /api/sessions` `{ mode?: "text" | "voice", draftId?: string, patientSetId?: string }` (with `draftId` the session starts from that draft; without it a pair is selected directly, scoped by `patientSetId` when given)
- `GET /api/sessions/:id` (SessionView plus utterances)
- `POST /api/sessions/:id/investigations` `{ testId }` (OrderedInvestigation; 201 created, 200 for a repeat, 400 unknown test, 409 ended or not enough time)
- `GET /api/sessions/:id/reveal` (SessionReveal: record without checklist, persona, concerns attachment; 409 while the session is active)
- `POST /api/sessions/:id/messages` (SSE `token`, `mood`, `done`, `error` events; `mood` carries `{ mood }` and may arrive between tokens or after them, always before `done` unless the assessment misses the 2.5 s grace window)
- `POST /api/sessions/:id/end` `{ suspectedDiagnosis?, nextSteps? }`
- `POST /api/sessions/:id/voice/call` (raw `application/sdp` offer; returns `application/sdp`)
- `POST /api/sessions/:id/voice/audio?offsetMs=` (multipart `file`; whole-call student recording)
- `GET /api/sessions/:id/feedback` (202 `{ status: "pending" }` while a voice transcript is being assembled)
- `POST /api/sessions/:id/share` (mints or re-reads the share token of an ended session; `{ token }`)
- `GET /api/shared/:token` (SharedSession: session view, utterances, feedback and the revealed case; 404 for an unknown token, 202 pending like the feedback route)
- `GET /api/dashboard`
- `GET /api/dashboard/case-map` (CaseMap; syncs embeddings first)

There is no `/api/patients` endpoint; records and personas replace the old patient model.

## Domain conventions

- Shared domain types and schemas live in `@app/shared` as Zod schemas; do not duplicate them in packages or define response shapes in routes.
- Absolute session timestamps (`startedAt`, `endedAt`, dashboard `startedAt`) are epoch milliseconds. Utterance `startMs`/`endMs` are milliseconds relative to the session start. Feedback `durationMs`/`tMs` follow the same relative convention.
- Each record has a hidden `expectedDurationMinutes` and a `hardLimitMinutes`, both derived from complexity (expected: low 8, medium 12, high 15; hard: low 12, medium 18, high 23). Only the hard limit is exposed during a session; `SessionView` carries `hardLimitMinutes` and never the expected duration. Time effectiveness is checklist coverage per normalised time (see below), so it deliberately reuses checklist coverage on top of the separate 30% coverage weight.
- A medical record holds all medical facts, the diagnosis and the case checklist. A persona holds only how the patient talks. A session combines one record with one persona; the pair is unique for the single local student.
- A share link is the credential. There are no accounts, so holding the token is the whole authorisation: it grants read access to exactly one ended session's feedback and nothing else. The payload is self-contained (`SharedSession`) because a viewer has no session id, so the shared page never calls a session route; it carries the revealed case, which is fine because the session is over, but never dev info. Sharing is idempotent and there is no revocation yet. Accepted consequence of the single local profile: somebody opening a link on the same instance sees the diagnosis of a case they may not have played.
- A patient set chooses the scope, never the case. The student picks a set and the scheduler still draws inside it, so spaced repetition and weak-area targeting keep working. Filters use only metadata a student may see before a session (organ systems, topics, complexity, checklist category): there is no diagnosis facet and set previews carry no diagnosis, checklist or detailed topics, because picking cases by diagnosis would remove the diagnostic work the app trains. Broad organ systems (`ORGAN_SYSTEMS` in `@app/shared`) are the default facet. Detailed topics can come close to naming the diagnosis, so the builder offers them only under Advanced options with a spoiler hint. Systems are not stored: `systemsForTopics` derives them from a record's topics through a curated map, a record gets the union of its mapped systems, a topic that already is a system name maps to itself, and `General and multisystem` applies only when nothing specific maps. Fine topics stay in use for the scheduler, embeddings and the case map.
- Choosing a case creates a `session_draft` with the pair and the generated patient details; it does not create a session and does not reserve the pair. `POST /api/drafts` takes an optional `patientSetId` that narrows the scheduler draw, so a set scopes the draft without choosing the case. The backend conversation driver may pass an explicit `pair` to `createDraft` (never exposed over HTTP) to inspect a chosen case. Drafts expire after 24 h (pruned on draft creation) and are deleted when their session starts. The mode is chosen on the draft briefing and passed to `POST /api/sessions`; a draft never changes mode after the fact.
- The session clock starts when the session is created (Begin conversation), not when the case is selected. Text-mode API consumers that call `POST /api/sessions` without a draft also start at creation.
- `SessionView` is the only session shape the student may see. It omits diagnosis, checklist and raw record fields; the chief complaint is only revealed through `briefing`. `DraftView` follows the same rule for a case that has not started. Both may carry `demeanour` (`neutral`, `worried`, `scared`, `inPain`, `relieved`, `angry`; the mood question's internal `hurt` is stored as `angry`, so it never reaches a view). The opening value comes only from the persona's free-text `baselineEmotion` (`demeanour.ts`, precedence pain > angry > worried, otherwise neutral); after each text turn and each voice patient turn a decider updates the stored `sessions.mood` (question, hurt mapping and the 0.5 mood gate are in the session module notes), and views expose the stored mood or fall back to the baseline. The assessment never reads record fields, diagnosis, checklist or hidden facts, so the face leaks nothing about the case. The avatar's appearance seed is `${patientName}|${age}|${sex}`, which is stable from draft to session because the name is copied over, and must never include medical data. The one exception to view hygiene is dev mode: with `DEV_MODE=1`, `GET /api/sessions/:id` and `GET /api/drafts/:id` add `SessionDevInfo` (persona, voice, concerns attachment, full record), shown by `components/session/dev-panel.tsx` on the draft briefing and conversation screens. `SessionView` and `DraftView` themselves never change, and E2E runs without dev mode. After a session ends, the feedback page reveals the whole case on request through `GET /api/sessions/:id/reveal` (`SessionReveal`), including the diagnosis even when none was entered. It is a separate endpoint so `SessionDetail` stays free of the diagnosis; E2E checks the 409 while active and the matching diagnosis afterwards.
- Skill scores require positive evidence. Empathy is not scored (`score: null`, left out of the communication average like conversation balance in text mode) when the patient showed no emotional moment and no turn was flagged as rude, dismissive or unrelated; with such flags but no emotion it starts from a neutral 50 before the penalties. It is 0 when the evaluator fails. The rushing rule for "just tell me" ignores invitations such as "just tell me so I can help". Rude, dismissive, mocking, off-topic and gibberish turns are penalised in empathy and goal-directedness. Lay comprehensibility is capped for near-empty or very short conversations. Time effectiveness is `min(1, coverage / max(1, duration / expected)) * 100` (`timeEffectivenessScore` in `src/evaluation/metrics.ts`): the reference line reaches full coverage at the expected duration, ending early scores the coverage reached, running over (including a time-limit end) divides coverage by the overrun factor; fewer than three substantive student turns cap it at 20. `TimeEffectivenessDetails.coveragePercent` carries the coverage used and is absent in older feedback, whose stored scores are not recomputed. Do not restore a perfect score as a fallback anywhere in evaluation.
- Session score: `computeSessionScore` in `@app/shared` is the only formula. Total = 40% communication (average of scored metrics, including time effectiveness), 30% checklist coverage, 15% diagnosis (correct 100, partial 50, incorrect 0) and 15% next steps. Diagnosis and next steps form one 30-point decision category, shown half and half. Next steps are free text from the end dialog, judged in two separate decider runs (`role: "next-steps"`, aspects `correct` and `complete`); if either answer is below the choice threshold, or there is no decider, the text LLM judges both. Next-steps value = 50 for correct (25 partial) + 50 for complete (25 partial), so a shotgun list gets at most half; empty scores 0. A missing diagnosis (skipped or time limit) is outcome `missing` and scores like incorrect. The outcome colour is `score.decisionLevel` from the decision value (diagnosis and next steps averaged): 80 or more good, 25 or more mixed, below that poor (a correct diagnosis with a shotgun list, 75, stays mixed). Evaluation stores the score as `feedback.score`; stored scores without the decision part are dropped on read and recomputed, so old sessions count next steps as empty. Record topics in the scheduler use only the clinical part (`score.clinical`: coverage, diagnosis, next steps); skills are reviewed separately.
- Investigations: the catalogue (`INVESTIGATIONS` in `@app/shared`, 30 tests in the groups vitals, exam, bedside, lab, imaging) is fixed; ids are stable and referenced by records and stored sessions. `MedicalRecord.investigations` lists only significant or essential tests (`testId`, `result`, `abnormal`, `essential`); every other test returns `fillerResult(test, sessionId)`: labs read "Normal.", "Slightly elevated." or "Slightly low." (deterministic, about 80% normal), other groups their `normalResult`. The result is frozen in `session_investigations` at order time. The session clock is real time plus `penaltyMinutes` (the sum of ordered costs): the hard limit, auto-end, the voice timer and the scored `durationMs` all use it, while utterance and `orderedAtMs` timestamps stay real-time relative. A test is refused unless its cost is strictly less than the remaining time, and the web greys it out on the same rule. The hidden expected duration grows by the cost of the record's essential tests (`essentialCostMinutes`), so ordering what the case needs does not lower time effectiveness; the hard limit does not grow. `SessionView.penaltyMinutes` and `SessionDetail.investigations` (only ordered tests) are student-visible; unordered record results never are. The session score formula is unchanged; investigations act only through time. In feedback an ordered test is `essential` or `abnormal` from the record, otherwise judged `indicated`, `defensible` or `unnecessary` with the transcript up to the order (see `src/evaluation`). `Feedback.investigations` is absent on older feedback.
- Expectation: the patient runner and evaluator only use `getLlm()`, never Groq directly. Voice mode is the one exception: the voice patient runs through `getRealtime()` in `src/realtime`, never by calling OpenAI directly from other modules; the runner prompt (`buildRunnerPrompt`) is reused for its instructions plus voice delivery rules derived from persona `baselineEmotion`, `speechStyle`, `talkativeness`, `personalityTraits`. Evaluation prefers `getDecider()` when configured and only writes `Feedback.evaluator` for the provider that actually produced the signals. The web feedback page does not name the evaluator; it marks transcript signals gated by low confidence with an `uncertain` badge in the transcript, the feedback moment cards and the dashboard focus area.

## Module ownership

Each backend module is owned by one feature agent. Keep changes inside your module and expose what routes or other modules need through that module's `index.ts`. Do not edit another module's files; if a contract is missing, add it to `@app/shared` and update this file.

- `src/import`: PDF and dataset import, pseudonymisation, deduplication by `contentHash`, `getImportStats`. The LLM extractor is asked to include an organ system name in the topics, and `importRecord` logs topics the organ-system map does not know (they still import and stay filterable). A test fails when a seed topic is missing from the map. Case-file format in `src/import/FORMAT.md`, sample PDFs in `fixtures/`, synthetic dataset in `seed/`, adapters and `seedIfEmpty` exported from the module. `importPdf` fills missing investigations with `withInvestigations` (extractor role, prompt marked `INVESTIGATIONS_TASK_MARKER`, keyword-based deterministic mock in `investigations-data.ts`); a generation failure is logged and the record imports without them. `cleanInvestigations` drops unknown ids and duplicates. `recordContentHash` ignores investigations, so `syncSeedInvestigations` (run on server start) copies bundled investigations onto stored seed rows that have none. `scripts/backfill-investigations.ts` writes them into `seed/records.json` in the file's existing layout, paced for Groq's 10 requests per minute with retries on 429.
- `src/session`: case drafts, session lifecycle, transcript persistence, time-limit auto-end, student-visible views, post-session evaluation/scheduler hooks, and the voice call lifecycle (call start, hard-limit timer, hangup on end, deferred post-session pipeline, student audio upload and merge). The opening demeanour is mapped in `demeanour.ts` from the persona's `baselineEmotion` keywords only (pain first, then anger, then worry, otherwise neutral; frightened, terrified, panicky and panicked count as worry but open on `worried`, not `scared`); `mood.ts` re-assesses it with one choice question (neutral, worried, scared, inPain, relieved, angry, plus `hurt`) through `getDecider()`, falling back to `getLlm().json` with role `mood`. The question says the student's words are the strongest evidence of how the patient feels and that the expression follows the last thing that happened, so reassurance after bad news reads as relief. `hurt` (wounded or offended but not openly angry) has no face of its own: it is stored, streamed and shown as `angry`, and the trace keeps `rawChoice: "hurt"`. The state gets the persona baseline/emotion and speech traits, the student-visible briefing and the last six utterances, never the record, and deliberately no `previousMood`: that field acts as a prior the model confirms, so a worried or scared face would never ease. The gate is mood-local (`MOOD_CONFIDENCE_THRESHOLD = 0.5`) and runs on the score, not the raw confidence: `P(angry) + P(hurt)` when the answer is angry or hurt (negative affect splits between the two), otherwise the top probability, falling back to the confidence when the provider gives no probabilities. An answer below that score, a missing decider plus failing LLM, or any provider error keeps the previous mood and is logged; `assessMood` never throws. The LLM fallback prompt must contain the word JSON and name the exact keys `mood` and `confidence` plus every allowed value (Groq rejects the request otherwise, and a 0.6 gate would discard most answers), uses `maxTokens: 400` (reasoning tokens consume a smaller budget) and retries once on a parse or schema failure; its confidence goes through the same 0.5 gate. `CHOICE_CONFIDENCE_THRESHOLD` (0.6) is unchanged and stays evaluation-only. `assessMoodDetailed` returns a `MoodAssessment` (final and previous mood, provider jev/mock/llm/none, raw choice, confidence, score, outcome changed/same/kept_low_confidence/kept_invalid/kept_error, error, latency, context line count and the exact state sent) and `assessMood` is its thin wrapper. The session module keeps the last 50 assessments per session in memory, logs one summary line per assessment (including `score=`) and exposes them through `getMoodTrace(sessionId)`; the trace is not part of `SessionView` and disappears on restart. `simulate.ts` drives text and voice conversations through the normal session functions for tests and the `converse` script. Text turns run it concurrently with the reply after the student utterance is stored, interleave a `mood` event as soon as it resolves, wait at most 2.5 s before `done`, and persist the result even after that wait times out. Voice patient transcripts trigger the same assessment in the background and the result is read by the 2 s live poll. `createDraft` takes an optional `patientSetId`, resolves it through `src/patient-sets` into an allowed record id set and passes that to the scheduler; this is the only module that depends on both. A missing set is a 404, a set that matches nothing is a 409 naming the set. `startSession({ draftId, mode })` builds the session from the draft, deletes it and sets `startedAt` at that moment; a direct start without a draft takes the same optional `patientSetId`. Voice call state is in memory only (`sessionId -> { controller, timer, callStartedMs }`): after a restart there is no active call, and a late audio upload is placed from the session start. Patient transcripts arrive from the realtime sideband and are stored with session-relative milliseconds. The deferred pipeline runs exactly once per session; `submitVoiceAudio` triggers it when the session already ended, otherwise `endSession` does. `orderInvestigation` validates the test, auto-ends an expired session, returns an earlier order of the same test without charging it again, refuses a test that does not fit (`insufficient_time`, 409) and, for voice, re-arms the hard-limit timer and pushes rebuilt instructions through `getRealtime().updateInstructions`. `sessionClockMs` is the single clock helper. `shareSession` mints an unguessable `share_token` for an ended session and is idempotent, so a link already sent keeps working; an unfinished session is a 409 and an unknown one a 404. `getSharedSessionBase` resolves a token to the session view, transcript and revealed case, and returns undefined for an unknown token or a session that is somehow not ended, so the share route 404s instead of throwing. It never includes dev info: a shared link is not a dev surface.

- `src/patient-sets`: named case filters (`patient_sets`). `matchingRecordIds` and `previewPatientSet` filter records in process (`match.ts`): an empty facet matches everything, values inside a facet are alternatives, every non-empty facet must match, and topics and categories compare case-insensitively. `listFacets` reads the topics out of the library and returns every facet value with the number of records carrying it, counting a record once per value; the two fixed enums are listed in full so an unused value shows a zero count instead of disappearing. `systems` matches through `systemsForTopics`; filters saved before it existed parse with `systems: []` and keep matching as before. Nothing here reads diagnosis or checklist contents, and preview samples carry systems instead of topics, so a preview cannot spoil a case. Sets have no owner: there are no accounts, and a set stores a filter rather than a frozen id list, so imported records join the sets they match. `exportPatientSets`/`importPatientSets` move sets between installations as a `PatientSetBundle` of filters (no ids, no timestamps), so an imported set re-matches the local library; `exportPatientSets` takes optional ids so a single set can be shared on its own, and import skips a name already in use rather than overwriting it, which makes re-importing the same bundle a no-op. The web side downloads a one-set bundle under that set's name and a multi-set bundle under a dated name.
- `src/runner`: patient system prompt, voice instructions, structured case-data block, deterministic runner mock and patient token stream. `style.ts` holds the realism layer: few-shot examples (own wording, style only), disclosure rules (answer only what was asked, a disclosure pace from the number of findings and the talkativeness given as a tendency, never list absent symptoms), small unrelated everyday details for talkative or anxious personas only (never contradicting the record), and a per-turn guidance system message placed before the student's message. `buildRunnerPrompt` and `buildVoiceInstructions` take the ordered investigations and add an "Examinations and tests done so far" section: the patient knows they were done and their results, never volunteers or interprets one, and discusses a result only after the student explained it. The guidance decides in code whether a worry may show (about every other turn, deterministic per session; always when the student asks about worries), lists how recent replies began so openings vary, and sets the length by talkativeness. The mock follows the same guidance. `withSentenceSpacing` repairs glued sentences in the stream.
- `src/evaluation`: standard checklist, session scoring, diagnosis comparison, persisted feedback. Provider-neutral `SessionSignals` (`signals.ts`) come from `fromDecider` (typed questions, one request per student turn, per patient turn and one diagnosis request) or `fromLlm`; metrics consume only signals. Signals below the noul (0.7/0.3) or choice (0.6) confidence thresholds are gated to the conservative reading and marked `uncertain` on transcript markers. The NURSE choice is the exception for mixed replies: when no single element reaches 0.6 but all elements other than `none` together do, the reply counts as responding, labelled with its most likely element (`gateNurse` in `signals.ts`). Every new feedback stores `Feedback.trace` (`EvaluationTraceSchema`, built by `traceFromSignals`): the gated per-turn student and patient signals with their confidences, the uncertain signals and, on the decision path, the raw decider answers per question id (`raw`). It reveals nothing the feedback does not already show after the session; older feedback has no trace. A throwing decider falls back to the text LLM. `assessInvestigations` (`investigations.ts`) builds `Feedback.investigations`: essential and stored-abnormal tests are never unnecessary; every other ordered test gets one decider run (`role: "investigation"`, choice `indication`) with the transcript up to `orderedAtMs`, falls back to the text LLM (task `investigation-indication`) below the choice threshold or on error, and is `defensible` with `uncertain: true` when both fail. Missed tests are the record's essential tests that were not ordered. `durationMs` includes the penalty.
- `src/scheduler`: single local `student_profile`, pair selection and pattern-based spaced repetition. Patterns are skills (`skill:<metric>`), checklist categories and record topics, each with strength, ease, interval, due session and review count. Time effectiveness is the `skill:timeEffectiveness` pattern; legacy `timeManagement` state is ignored and pruned by `normaliseState`. `selectPair` never repeats a record/persona pair (case drafts do not reserve pairs), `updateProfileAfterFeedback` is idempotent per session id, and `getSchedulerSummary` exposes a debug view. `selectPair` and `selectNextPair` take an optional `allowedRecordIds`, which narrows the candidate records and the focus model built from them; the caller resolves it, so the scheduler never imports `src/patient-sets`. Scoping only narrows the pool: weighting, clustering and the no-repeat rule are unchanged inside it, and an exhausted scoped pool raises the same `no_pair` error with a message naming the set. `countRemainingPairs` stays global and is not scoped to a set. Latent selection (`latent.ts`): weak topics and categories become points in the centred record embedding space, are clustered with weighted k-medoids (k from 1 to 4 chosen by silhouette, minimum 0.25; singletons use a baseline spread of 0.5), one cluster is drawn by weight and candidates are ranked by MMR (close to the cluster, far from the last five records). 20% of draws explore instead (`SCHEDULER_EXPLORATION_RATE`). Personas are penalised by similarity to the last three. The latent factor multiplies the scalar weight; without stored vectors the draw is the plain scalar draw. `selectNextPair` syncs embeddings first; `getCaseMap` builds the dashboard map and never exposes diagnoses or checklists. The scalar record weight trains goal-directedness through checklist categories and topics, not complexity or time management.
- `src/embedding`: `syncEmbeddings` embeds new or changed records and personas (keyed by model plus text hash), removes orphans and recomputes the UMAP case-map projection when records change or on server start. Falls back to the hash embedder for ten minutes when the model cannot load. `loadVectors` returns centred unit vectors of the dominant model.
- `src/dashboard`: long-term aggregates. The radar's time-effectiveness axis uses the global aggregate over all evaluated sessions while the other axes use the recent window; the aggregate is also exposed as `Dashboard.timeEffectiveness` for the radar tooltip.
- `src/routes`: thin HTTP adapters; validate with shared schemas and call module functions.
- `src/llm`: provider seam, mock registry and speech to text (`transcribe`); owned by the foundation.
- `src/decision`: typed decision-question seam (`getDecider`), TypeSafe Jev adapter and decision mock registry; owned by the foundation.
- `src/realtime`: foundation-owned provider seam for voice calls. `updateInstructions(callId, instructions)` sends `session.update` over the sideband (the mock records it for `getMockInstructionUpdates`). `getRealtime()` returns the OpenAI client when `OPENAI_API_KEY` is set and `REALTIME_MOCK` is not `1`, the mock otherwise. It creates calls via the unified `POST /v1/realtime/calls` multipart flow (backend sends SDP plus session config with the project key, never exposes the key or an ephemeral secret to the browser), reads `call_id` from the `Location` header, opens a sideband WebSocket (`wss://api.openai.com/v1/realtime?call_id=...`) and hangs up with `POST /v1/realtime/calls/{call_id}/hangup`. The mock exposes `emitMockPatientTranscript`, `getMockCalls`, `getMockHangups` and `resetRealtimeMock` for tests.
- `src/db`: schema and client; owned by the foundation. Generate migrations, never hand-edit `drizzle/`.
- `packages/shared`: contracts; owned by the foundation. Add, do not fork, domain shapes. `FeedbackSchema` drops legacy time-management fields so feedback stored before that metric was removed still parses.

## Database

- SQLite through `better-sqlite3`; `DATABASE_URL` selects the file path and `:memory:` is supported for tests.
- `src/db/client.ts` runs Drizzle migrations when imported. `pnpm --filter @app/backend db:migrate` remains available for explicit runs, but it skips the legacy repair below; open an old local database through the app/client once.
- JSON columns use Drizzle text mode `json`; list and object fields are stored as JSON, not as joined tables.
- `embeddings` holds one row per record or persona (`kind`, `entity_id`) with model, text hash, JSON vector and record map coordinates.
- `patient_sets` stores the saved case filters (`filter` is a JSON `PatientSetFilter`), added by migration `0004_sparkling_outlaw_kid` after next steps (`0003_white_vampiro`). It holds no record ids, so set membership is recomputed on every read.
- `session_investigations` stores ordered tests per session (frozen result, cost, `ordered_at_ms`), unique per `(session_id, test_id)`; `records.investigations` is a JSON column defaulting to `[]`. Both were added in `0006_adorable_ironclad`.
- `records.content_hash` and `personas.content_hash` are unique. `sessions` has a unique `(record_id, persona_id)` index.
- `sessions.share_token` is a nullable unique column added by migration `0007_talented_wither`. It is null until the session is shared, so only sessions somebody shared carry one.
- `session_drafts` stores a selected but unstarted case: record/persona, generated patient name, voice, concerns attachment, hard limit and `created_at` (indexed). Migration `0005_session_drafts` adds the table. On startup, `repairDraftBranchMigration` preserves drafts from `0003_abandoned_sasquatch` and applies missing upstream schema changes. Drafts are deleted when their session starts and pruned after 24 h when a new draft is created; they never reserve the pair, so an abandoned draft's pair can be drawn again.
- Schema changes: edit `src/db/schema.ts`, run `pnpm --filter @app/backend db:generate`, commit the generated SQL and meta files. SQLite cannot add a NOT NULL column to a populated table without a default, so migration `0002_supreme_swordsman` adds `hard_limit_minutes` with a temporary default and backfills `ceil(expected_duration_minutes * 1.5)`. The upstream embeddings migration stays `0001_robust_saracen` because teammates may already have applied it. Next steps added nullable `sessions.next_steps` in `0003_white_vampiro`; patient sets were added in `0004_sparkling_outlaw_kid`; the mood migration generated after upstream's `0007_talented_wither` adds the nullable `sessions.mood` (null means the persona baseline still applies).
- Databases that applied the pre-merge `0001_slow_barracuda` hard-limit migration carry its newer timestamp, so Drizzle would skip the embeddings migration and fail on the duplicate column. `repairLegacyHardLimitMigration` in `src/db/client.ts` repairs that shape on startup: it creates the embeddings table when missing, backfills the hard limit and records the pending migrations. Fresh databases are untouched. A database that applied both old migrations still works.

## Voice mode

Backend and browser flow implemented. `pnpm e2e` exercises the voice backend over HTTP with mocks; real microphone and WebRTC behaviour is not automated.

Implemented:

- Flow: Start new case creates a case draft, scoped by the selected patient set when one is chosen, and opens `/case/:draftId`; the briefing chooses text or voice and Begin conversation calls `POST /api/sessions { draftId, mode }`. For voice the browser creates an RTCPeerConnection and posts its SDP offer to `POST /api/sessions/:id/voice/call` (`application/sdp`); the session module calls `getRealtime().createCall(...)` and the route returns the SDP answer as `application/sdp`. Audio then flows browser <-> OpenAI directly.
- Realtime seam: `getRealtime()` returns the OpenAI client when `OPENAI_API_KEY` is set and `REALTIME_MOCK` is not `1`, the mock otherwise. The client creates calls via the unified multipart `POST /v1/realtime/calls` flow (fields `sdp` and `session`, backend uses the project key and never exposes it or an ephemeral secret to the browser), reads `call_id` from the `Location` header, opens a sideband WebSocket (`wss://api.openai.com/v1/realtime?call_id=...`), and hangs up with `POST /v1/realtime/calls/{call_id}/hangup` (404 ignored). The sideband start of a response is taken from `response.created` (epoch ms) and each `response.output_audio_transcript.done` becomes an `onPatientTranscript` event. The mock returns a fake SDP answer and `rtc_mock_<n>` call id and exposes `emitMockPatientTranscript`, `getMockCalls`, `getMockHangups` and `resetRealtimeMock`.
- Hard limit: enforced by the backend, never by the browser. `startVoiceCall` registers an in-memory `sessionId -> { controller, timer, callStartedMs }` entry and arms a timer at `startedAt + hardLimitMinutes`; expiry calls `endSession(id, "time_limit")`. A student end aborts the controller, which hangs up and closes the sideband. Repeated end calls are idempotent. `onClosed` (remote hangup or network loss) clears the call state but does not end the session; only the student or the timer ends it.
- Session configuration: `type: "realtime"`, model, instructions, voice, `audio.input.turn_detection` = `null` (push-to-talk) and `audio.input.noise_reduction` = `near_field`.
- Push-to-talk: the microphone track is disabled except while the student holds `S` or the `voice-talk` button. On press the browser sends `input_audio_buffer.clear` and, if the patient is responding or audible, `response.cancel` and `output_audio_buffer.clear` (barge-in). On release it waits 250 ms for audio in flight, disables the track and sends `input_audio_buffer.commit` plus `response.create`; presses under 300 ms are discarded. `T` opens the test overlay; keys are ignored in input fields and while the overlay or end dialog is open, and window blur releases the talk key. The whole-call recording therefore only contains speech while the key is held. `max_output_tokens` is left at the API default (`inf`); the text runner's `maxTokens: 320` never applies to voice. The browser requests `echoCancellation`, `noiseSuppression` and `autoGainControl` and logs the applied `track.getSettings()`.
- Interruptions: the backend never sends `response.cancel` or `output_audio_buffer.clear`; only the browser does, on a push-to-talk press. Both the sideband and the browser data channel log `input_audio_buffer.speech_started` during a response, `response.done` status and `status_details.reason`, and `output_audio_buffer.cleared`. The sideband also logs every turn, not only barge-ins: `input_audio_buffer.speech_started`, `speech_stopped`, `committed` (with `item_id`), `response.created` (with the gap in ms since speech stopped) and `response.done` with status and `status_details.reason`, plus a warning on barge-in, so a silent patient can be traced to "speech never detected", "turn committed but no response" or "response failed". These logs never send anything to the API. A cancelled response's `response.output_audio_transcript.done` text is persisted as generated, so an interrupted turn can be partial or start mid-sentence; it is not dropped.
- Transcript: student audio is recorded whole in the browser, uploaded once after the call to `POST /api/sessions/:id/voice/audio?offsetMs=` (multipart `file`, 25 MB cap), transcribed through `getLlm().transcribe` (Groq Whisper, segment timestamps) and merged with patient utterances from the sideband `response.output_audio_transcript.done`; there is no live transcript. Student segments get `startMs = callStartedMs + offsetMs + segment.start * 1000`; consecutive segments with no patient turn between them become one student utterance, and audio is not stored. Patient times are the sideband event's epoch milliseconds minus the session start, clamped to zero. A transcription or upload failure returns 502 with the provider message, is logged by the backend, still triggers deferred evaluation, is logged by the web and shown as a non-blocking notice (carried to feedback as `voice-upload-notice`); it is never dropped silently. Speech to text posts multipart to `/audio/transcriptions` with `GROQ_MODEL_TRANSCRIBER` (default `whisper-large-v3-turbo`), `response_format=verbose_json`, segment granularity and `language=en`; MIME parameters such as `;codecs=opus` are stripped before upload. The Groq project must enable the Whisper model in its project limits or every upload fails with 403.
- Mood during a call: only patient transcripts are stored while a call is live, because the student recording is transcribed after it. The mood assessment therefore sees patient lines alone, so a rude or dismissive student cannot move the face during the call; the post-call transcript and evaluation do see those turns. `pnpm --filter @app/backend converse --mode voice` reproduces this shape, and `--student-visible` shows what the assessment would decide with the student lines present.
- Patient transcript timing: `startedAtMs` comes from `response.created` and `endedAtMs` from `response.output_audio_transcript.done`, which is the end of generation, not necessarily the end of playback. `output_audio_buffer.stopped` is a WebRTC client event and is not relied on by the sideband, so a patient utterance can end slightly before its audio does.
- Speaking indicators: driven by `output_audio_buffer.started/stopped/cleared` plus an `AnalyserNode` RMS level on the remote stream (300 ms hangover), so the indicator follows audible playback instead of `response.done`. The same monitor exposes its latest level through `VoiceCall.getPatientLevel` and `useVoiceSession.getPatientLevel`, which `PatientAvatar` samples in a requestAnimationFrame loop for the mouth and a small nod, so audio-rate updates never re-render React. Student speech combines `input_audio_buffer.*` with the microphone level. `response.done` never clears the patient indicator.
- Session clock: `startedAt` is set when `POST /api/sessions` creates the session, which now happens at Begin conversation from a draft, so briefing time does not count toward the hard limit or the scored duration. Direct `POST /api/sessions` without a draft also starts at creation.
- Evaluation: `endSession` marks a voice session ended and defers the post-session pipeline until `submitVoiceAudio` finished, or until a 60 s fallback timeout (`setVoiceEvaluationTimeoutMs` for tests), then scores with whatever utterances exist. The pipeline runs once per session. While it waits, `GET /api/sessions/:id/feedback` answers 202 `{ status: "pending" }`; text-mode feedback is unchanged.
- Restart behaviour: voice call state, call offsets and pending waits are in memory only. After a restart there is no active call and no hard-limit timer; `autoEndExpired` ends overdue voice sessions on read. An ended voice session with no feedback and no in-memory pending wait is evaluated on the next session or feedback read, so a lost upload wait does not leave it unscored; a later upload is then rejected as already evaluated.
- Instructions: `buildVoiceInstructions` reuses the runner context but drops the checklist (the instructions are visible to the browser) and adds spoken delivery rules derived from persona `baselineEmotion`, `speechStyle`, `talkativeness` and `personalityTraits`. No diagnosis or checklist.
- Voice mapping: `openAiVoiceFor` maps `voiceFor` ids to OpenAI voices (female `marin`, male `cedar`, neutral `sage`) and passes OpenAI voice ids through.
- Browser flow: the home page starts a draft; the draft briefing chooses text (default) or voice before `POST /api/sessions`. `packages/web/src/lib/realtime.ts` requests the microphone with echo cancellation and noise suppression, creates the peer connection and `oai-events` data channel, posts the SDP offer, plays the remote stream and records the microphone (opus webm when supported) with the offset between answer and recorder start. `use-voice-session.ts` owns the call, push-to-talk state and test orders, polls the session every 5 s while live (orders refresh only that status query, never the route query), uploads the recording once and opens feedback; `voice-screen.tsx` shows connecting, live, ended and error states, the patient avatar (mouth driven by the remote audio level, centred gaze and a listening state while the student holds the talk key or speaks), the hold-to-talk button, the test overlay, the notes pad, the existing timer and the existing end dialog. The avatar is hidden in the error phase. Speaking indicators use `input_audio_buffer.*` and `output_audio_buffer.*`/`response.*` data-channel events and stay silent when a browser does not send them. A remote close or time limit ends the session if needed, uploads, shows the ended state and opens feedback. Text mode is unchanged.
- Notes pad: `student-notes.tsx` sits beside the call (test ids `student-notes` and `student-notes-input`). Its text is stored only in the browser's localStorage under `student-notes:<sessionId>`, survives reloads and the ended state, and is never sent to the backend, the patient or the evaluation. Ordered test results are pushed into the notes as plain lines (`[mm:ss] Test name: result`), once per order: the ids already written are kept under `student-notes-tests:<sessionId>`, so a reload never duplicates a line and a line the student deleted does not come back. The centre of the voice screen holds the patient avatar, the status and the speaking indicators.
- The student audio upload uses `fetch` rather than the hc client: the route has no query validator and parses multipart manually, so hc cannot express it. It is a documented exception next to the SSE stream and the SDP exchange.
- The feedback page treats 202 `{ status: "pending" }` as a preparing state and polls every 2 s until feedback is ready.
- Emotion is steered only through instructions. The voice is fixed for the call, immutable after the first audio.
- Testing: no real audio and no live OpenAI calls in tests or `pnpm e2e`. Use `REALTIME_MOCK=1` and `LLM_MOCK=1`: the realtime mock covers the hard-limit abort, idempotent end, transcript persistence and evaluation with Vitest and fake timers; `transcribe` returns deterministic segments (registerable `transcriber` handler). The e2e API flow also starts a voice session, exchanges a fake SDP offer, checks the pending feedback state, uploads a dummy webm and verifies the student transcript and feedback.

Still planned:

- Real microphone and WebRTC behaviour in a browser (permission prompts, audio playback, MediaRecorder) is not covered by automated tests.
- Accepted for now: the session instructions contain record facts and are visible to the browser through session events. This is a known exception to the `SessionView` rule. Do not add the diagnosis or checklist to voice instructions anyway.

## LLM and environment

All inference goes through `getLlm()` in `src/llm/index.ts`, which returns the Groq client when `GROQ_API_KEY` is set and `LLM_MOCK` is not `1`, and the deterministic mock otherwise. Tests set `LLM_MOCK=1`.

Mock registrations are per role and live in memory:

```ts
import { registerMockHandler } from "../llm/index.js";

const unregister = registerMockHandler("evaluator", (messages, opts) => {
  return JSON.stringify({ /* schema-shaped output */ });
});
```

Handlers receive the messages and options and may return a string or a JSON-safe value. `json()` parses handler output against the caller's Zod schema. Without a handler, the mock returns role-specific text and synthesises a schema-shaped value for `json()`. The `transcriber` role feeds `transcribe()` instead: its handler receives the audio input as the third argument and returns a `Transcription` object, while a plain string becomes one timed segment. `resetMockHandlers(role?)` clears registrations; `resetLlm()` drops the cached client. The `mood` role is the session module's face assessment; its Groq fallback needs the word JSON and the exact `mood`/`confidence` keys in the prompt (see the session module notes), and without a handler the synthesised value has confidence 0, so the previous mood is kept.

Environment variables (see `packages/backend/.env.example`):

| Variable | Purpose | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `3000` |
| `DATABASE_URL` | SQLite path, or `:memory:` | `packages/backend/data/app.db` |
| `GROQ_API_KEY` | Enables the Groq client | unset (mock) |
| `GROQ_BASE_URL` | OpenAI-compatible base URL | `https://api.groq.com/openai/v1` |
| `GROQ_MODEL_RUNNER` | Model for the patient runner | `openai/gpt-oss-120b` |
| `GROQ_MODEL_EVALUATOR` | Model for evaluation and the mood question | `openai/gpt-oss-120b` |
| `GROQ_MODEL_EXTRACTOR` | Model for PDF/data extraction | `openai/gpt-oss-20b` |
| `GROQ_MODEL_TRANSCRIBER` | Model for speech to text | `whisper-large-v3-turbo` |
| `LLM_MOCK` | Force the deterministic mock with `1` | unset |
| `TYPESAFE_API_KEY` | Enables the TypeSafe Jev decision client | unset (no decider) |
| `TYPESAFE_BASE_URL` | TypeSafe API base URL | `https://api.typesafe.ai` |
| `JEV_MODEL` | Jev model ID or alias | `jev-1.14.0` |
| `DECISION_MOCK` | Force the deterministic decision mock with `1` | unset |
| `OPENAI_API_KEY` | Enables the OpenAI Realtime client for voice mode | unset (mock) |
| `OPENAI_REALTIME_MODEL` | Realtime model | `gpt-realtime-2.1` |
| `REALTIME_MOCK` | Force the deterministic realtime mock with `1` | unset |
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
- Text-mode slash commands are handled in `conversation-screen.tsx`: a lone `/` opens the test overlay, and a sent `/test <q>`, `/exam <q>` or `/<q>` opens it pre-filtered; slash input is never sent to the patient.
- The exceptions are the POST SSE stream, consumed with `streamSessionMessage` in `packages/web/src/lib/sse.ts`, the SDP exchange and data channel in `packages/web/src/lib/realtime.ts`, and the multipart voice audio upload (`uploadVoiceAudio`) because hc cannot express that route's query and file together.
- `@app/shared` is compiled to `dist` with tsc and consumed through its package exports. Build it before typechecking dependents: root `dev`, `typecheck` and `test` scripts handle this, and `pnpm -r build` is topological. Relative imports inside shared use `.js` extensions.
- `src/routeTree.gen.ts` is generated by TanStack Router and committed. Never edit it by hand; regenerate with the Vite plugin or `tsr generate`.
- shadcn/ui components under `src/components/ui/` are generated source. Keep them as-is unless a change is explicitly needed.
- Keep the `data-testid` hooks in the UI stable; `scripts/e2e.mjs` relies on `start-case`, `start-mode-text`, `start-mode-voice`, `briefing`, `begin-conversation`, `chat-input`, `send-message`, `student-message`, `patient-message`, `patient-typing`, `timer`, `end-conversation`, `suspected-diagnosis`, `next-steps`, `submit-end`, `feedback-page`, `feedback-pending`, `metric-score`, `forgotten-items`, `diagnosis-comparison`, `fulfillment-chart`, `transcript`, `next-case`, `dashboard-page`, `radar-chart`, `trend-chart`, `missed-categories`, `weakest-metric`, `session-list`, `session-list-item`, `case-map`, `case-map-focus`, `next-steps-assessment`, `session-score` (score pill and tile; their parts slide in over them via `SlideReveal`), `score-breakdown`, `diagnosis-missing`, `patient-reveal-toggle` and `patient-reveal-diagnosis`. The feedback page keeps its first screen (score tiles, `metric-score` rows, decision panel, `patient-reveal` teaser) above expandable `<details>` sections `feedback-moments`, `feedback-checklist` (holds `forgotten-items` and `fulfillment-chart`) and `feedback-transcript`; collapsed content stays in the DOM, a `?u=` deep link opens the transcript, and the revealed case renders full width as `patient-reveal-details`. The feedback page also has the expandable `feedback-investigations` section between checklist and transcript. The dashboard is one screen: on large screens it is exactly one viewport high (`.dashboard-fit` in `index.css`; only the session list scrolls, inside its panel) and the root layout widens to `max-w-7xl` for `/dashboard` only (`WIDE_PATHS` in `routes/__root.tsx`). The title sits next to the tiles `dashboard-average-score` (recent window, with the change against the window before), `dashboard-session-count` and `dashboard-coverage`. Below, the `dashboard-case-map` panel is the showcase on the left (`case-map` filling the panel via `CaseMapView fill`, its explanation and the page's only `dashboard-next-case` button, which starts a draft like the home page). On the right are the `dashboard-insights` tabs `dashboard-tab-skills` (`radar-chart`), `dashboard-tab-trends` (`trend-chart`) and `dashboard-tab-gaps` (`missed-categories`), whose panels stay mounted and hidden; then the `weakest-metric` focus panel (two moments) and the full `session-list`. Smaller screens stack the same parts and scroll the page. E2E checks that the desktop page does not scroll and clicks the trends tab before checking that its chart paints. `briefing`, `begin-conversation` and `start-mode-*` live on the `/case/$draftId` page; the conversation page starts directly after Begin. The voice screen also exposes `voice-screen`, `voice-status`, `voice-student-speaking`, `voice-patient-speaking`, `voice-talk` (hold-to-talk, replaced the mute toggle), `voice-retry` and `voice-upload-notice` (also used on the feedback page). Investigations use `order-investigation`, `investigation-overlay`, `investigation-search`, `investigation-option` (with `data-investigation` set to the test id and `data-ordered`), `investigation-result`, `investigation-entry` (text timeline; voice mode writes results into `student-notes-input` instead), `timer-penalty`, and on the feedback page `feedback-investigations`, `investigations-ordered`, `investigation-verdict` (`data-verdict`), `missed-investigations` and `missed-investigation`. The dev panel uses `dev-panel`. The patient-set UI adds `patient-set-select`, `manage-patient-sets`, `patient-sets-page`, `patient-set-name`, `facet-systems`, `advanced-facets` (collapsible section holding `facet-topics`), `facet-topics`, `facet-complexity`, `facet-categories`, `patient-set-preview`, `save-patient-set`, `patient-set-list`, `patient-set-list-item`, `topic-search`, `export-patient-sets` (all sets), `export-patient-set` (one row), `import-patient-sets` and `import-result`; sharing adds `share-feedback`, `share-link` (the manual-copy fallback), `shared-feedback-page` and `shared-pending`; `scripts/e2e.mjs` does not cover them yet.
- Run `pnpm e2e` after changes to the session, evaluation, dashboard or web flow. It uses a temporary database and does not touch `packages/backend/data/app.db`. `.e2e/` is gitignored; do not commit screenshots.
- No emojis, no em dashes.
- Dependencies with install scripts must be approved via `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds`), otherwise `pnpm install` fails. `onnxruntime-node` and `protobufjs` are deliberately denied: the CPU binary ships in the package and the scripts are optional.

## Frontend visual theme

- The clinical UI theme lives in `packages/web/src/index.css`: shared CSS variables, Tailwind `@theme inline` aliases, and presentation rules targeting shadcn `data-slot` attributes and semantic view classes. Keep generated UI components unchanged when the central theme can express the styling.
- The light theme uses white panels, navy text, blue actions, fine borders, 6–8px controls and 16–20px panels. Existing content widths and Tailwind breakpoints remain in place; motion respects `prefers-reduced-motion`.
- Inter is self-hosted at `packages/web/public/fonts/InterVariable.woff2`, obtained from the official `rsms/inter` project (`docs/font-files/InterVariable.woff2`); its SIL Open Font License is included as `OFL.txt`. Do not copy Avelios logos, proprietary fonts, screenshots or other brand assets into the product.
- `app-*`, `welcome-card`, `step-card`, `conversation-*`, `transcript-turn`, and `summary-stat` classes are presentation hooks. Preserve all existing props, event handlers, state, API calls and test IDs when adjusting them.
