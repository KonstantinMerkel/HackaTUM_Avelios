# Colloquium Medicum

Train medical history taking with simulated patients.
Each case pairs one medical record with one persona, so conversations do not repeat.
The app selects the next case from the student's weak skills, checklist categories and case topics, scores the session,
and tracks trends over time.

Text and voice modes are implemented.
Voice mode uses the OpenAI Realtime API for speech-to-speech and Groq Whisper for the post-call student transcript.
See [specification.md](./specification.md) for behaviour and [AGENTS.md](./AGENTS.md) for architecture, module ownership
and conventions.

## Features

- Text conversations with patient replies streamed over server-sent events.
- Push-to-talk voice conversations with a simulated patient, barge-in, avatars and mood.
- A case draft with a briefing and a text/voice choice before the session starts.
- Patient sets that scope case selection by organ system, topic, complexity or checklist category.
- A 30-test investigation catalogue with virtual time costs and judged results.
- Feedback with a session score, five skill metrics, diagnosis comparison, next steps, checklist coverage, test verdicts
  and a transcript.
- Case reveal and read-only share links after a session.
- A dashboard with a case map, skill radar, trends, checklist gaps and session history.
- Spaced repetition over skills, checklist categories and record topics.

## Requirements

- Node.js 26 or newer (`.nvmrc` pins the major version)
- pnpm 12 (`corepack enable` is enough)

## Setup

```sh
pnpm install
cp packages/backend/.env.example packages/backend/.env
```

Text mode runs without API keys.
Without `GROQ_API_KEY` (or with `LLM_MOCK=1`) the LLM roles use deterministic mocks.
Voice mode needs `OPENAI_API_KEY` for real calls; without it, or with `REALTIME_MOCK=1`, the realtime mock is used.
Evaluation uses the deterministic decision mock with `DECISION_MOCK=1`, TypeSafe Jev when `TYPESAFE_API_KEY` is set, and
otherwise falls back to the text LLM.

To use Groq, set `GROQ_API_KEY` in `packages/backend/.env` and leave `LLM_MOCK` unset.
The model names and base URL are configurable there.
Voice uploads need the Whisper model enabled in the Groq project limits; otherwise every upload fails with 403.

## Run

```sh
pnpm dev
```

- Web app: http://localhost:5173
- API: http://localhost:3000

Case selection uses local sentence embeddings from transformers.js.
On first start the backend downloads the model (about 35 MB) into `packages/backend/data/models`; set `EMBEDDINGS=hash`
to stay fully offline.
The dashboard shows the resulting case map.
After pulling new seed cases into an existing database, run `pnpm --filter @app/backend seed`.

On a fresh database the backend seeds 102 medical records and 30 personas automatically.
The SQLite file defaults to `packages/backend/data/app.db`; `DATABASE_URL` overrides it, and `:memory:` is supported for
tests.

## Import

Import a case PDF (fixtures are in `packages/backend/fixtures/`):

```sh
pnpm --filter @app/backend run import packages/backend/fixtures/case-acute-chest-pain.pdf
```

The same is available over HTTP as `POST /api/import/pdf` with a multipart `file` field.
Imported PDFs are pseudonymised and deduplicated by content hash.
The file format is documented in `packages/backend/src/import/FORMAT.md`.

## Checks

```sh
pnpm typecheck   # shared build, then strict tsc in every package
pnpm test        # shared build, then Vitest
pnpm build       # shared, backend and web production build
pnpm e2e         # end-to-end flow against a fresh temporary database
LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate
```

The calibration command scores `packages/backend/fixtures/evaluation-scenarios.json` through the decision path and the
text LLM path on a temporary database.
It prints every metric score per scenario and provider, plus the number of uncertain transcript markers.
The command needs a decider: `DECISION_MOCK=1` or `TYPESAFE_API_KEY`.
It uses mocks unless `TYPESAFE_API_KEY` is set for the decision path, or `GROQ_API_KEY` is set with `LLM_MOCK` unset for
the text path.

`pnpm e2e` builds shared, starts the API and web app with a temporary SQLite database in mock mode, imports a fixture
PDF, and drives three training sessions through the real UI with `agent-browser`.
It checks the draft briefing, text flow, feedback, next steps, investigations, dashboard, case map, transcript deep
link, pair uniqueness, timer and time-limit auto-end, and that `SessionView` and `DraftView` expose neither the
diagnosis nor the checklist nor the expected duration.
The HTTP flow covers drafts, investigations and voice, including the pending feedback state and the student transcript.
Both evaluation paths are exercised, one through the Jev mock and one through the text LLM mock.
It writes screenshots to `.e2e/` (gitignored) and exits non-zero on failure.

If `agent-browser` cannot launch a browser, the script falls back to the same flow over HTTP and says why.
Useful switches:

```sh
E2E_MODE=api pnpm e2e     # force the HTTP flow
E2E_KEEP=1 pnpm e2e       # keep the temporary database and server logs
E2E_HEADFUL=1 pnpm e2e    # show the browser window
```

To reset the default database, remove `packages/backend/data/app.db` and start the backend again.

## Layout

```
packages/shared    Zod schemas and domain types
packages/backend   Hono API, SQLite/Drizzle, import, runner, evaluation, scheduler
packages/web       React, Vite, TanStack Router/Query, Tailwind, Recharts
scripts/e2e.mjs    repeatable end-to-end check
packages/backend/seed  bundled synthetic records and personas
```
