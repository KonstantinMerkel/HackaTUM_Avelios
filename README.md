# Colloquium Medicum

Train medical history taking with simulated patients. Every case pairs one
medical record with one persona, so conversations do not repeat. The app
schedules the next case from your weak skills, checklist categories and case
topics, then scores the conversation and tracks trends over time.

Text mode is implemented. Real-time voice mode is described in
[specification.md](./specification.md) but is out of scope for now. See
[AGENTS.md](./AGENTS.md) for architecture, module ownership and conventions.

## Requirements

- Node.js 26 or newer (`.nvmrc` pins the major version)
- pnpm 12 (`corepack enable` is enough)

## Setup

```sh
pnpm install
cp packages/backend/.env.example packages/backend/.env
```

The app runs without an API key. With no `GROQ_API_KEY` (or `LLM_MOCK=1`) it
uses a deterministic mock for the patient, evaluator and importer, which is what
the tests and `pnpm e2e` use.

To use Groq, set `GROQ_API_KEY` in `packages/backend/.env` and leave
`LLM_MOCK` unset. The model names and base URL are configurable there.

## Run

```sh
pnpm dev
```

- Web app: http://localhost:5173
- API: http://localhost:3000

Case selection uses local sentence embeddings (transformers.js). On first start
the backend downloads the model (about 35 MB) into `packages/backend/data/models`;
set `EMBEDDINGS=hash` to stay fully offline. The dashboard shows the resulting
case map. After pulling new seed cases into an existing database, run
`pnpm --filter @app/backend seed`.

On a fresh database the backend seeds 102 medical records and 30 personas
automatically. The SQLite file defaults to `packages/backend/data/app.db`;
`DATABASE_URL` overrides it, and `:memory:` is supported for tests.

Import a case PDF (fixtures are in `packages/backend/fixtures/`):

```sh
pnpm --filter @app/backend run import packages/backend/fixtures/case-acute-chest-pain.pdf
```

The same is available over HTTP as `POST /api/import/pdf` with a multipart
`file` field. Imported PDFs are pseudonymised and deduplicated by content hash.

## Checks

```sh
pnpm typecheck   # shared build, then strict tsc in every package
pnpm test        # shared build, then Vitest
pnpm build       # shared, backend and web production build
pnpm e2e         # end-to-end flow against a fresh temporary database
LLM_MOCK=1 DECISION_MOCK=1 pnpm --filter @app/backend calibrate
```

The calibration command scores `packages/backend/fixtures/evaluation-scenarios.json`
through the decision model and the text LLM path on a temporary database. It
prints every metric score per scenario and provider, plus the number of
uncertain transcript markers, which is useful when comparing evaluation
changes. Mocks are used unless `TYPESAFE_API_KEY` or `GROQ_API_KEY` is set; with
live keys the command calls the real provider.

`pnpm e2e` builds shared, starts the API and web app with a temporary SQLite
database in mock mode, imports a fixture PDF, and drives three training
sessions through the real UI with `agent-browser`. It then checks feedback, the
dashboard, the transcript deep link, pair uniqueness, the timer, the time-limit
auto-end, and that `SessionView` never leaks the diagnosis or checklist. It
takes screenshots into `.e2e/` (gitignored) and exits non-zero on failure.

If `agent-browser` cannot launch a browser, the script falls back to the same
flow over HTTP and says why. Useful switches:

```sh
E2E_MODE=api pnpm e2e     # force the HTTP flow
E2E_KEEP=1 pnpm e2e       # keep the temporary database and server logs
E2E_HEADFUL=1 pnpm e2e    # show the browser window
```

To import more cases or reset your data, remove
`packages/backend/data/app.db` and start the backend again.

## Layout

```
packages/shared    Zod schemas and domain types
packages/backend   Hono API, SQLite/Drizzle, import, runner, evaluation, scheduler
packages/web       React, Vite, TanStack Router/Query, Tailwind, Recharts
scripts/e2e.mjs    repeatable end-to-end check
```
