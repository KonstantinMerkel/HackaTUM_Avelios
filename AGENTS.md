# AGENTS.md

> **Keep this file current: any agent that changes rules, conventions, structure, commands, or learns vital information about this project must update AGENTS.md in the same change.**

## Project overview

Web app where medical students train conversations with simulated patients. The backend will host the agent loop and pipelines that import Anamnese data and PDFs; the frontend is a browser app. See [specification.md](./specification.md); everything in the app is in English.

## Repo layout

```
hackatum/
  package.json          workspace root scripts
  pnpm-workspace.yaml
  tsconfig.base.json    shared strict TS config
  packages/
    backend/            Node service (agent loop, imports)
      src/index.ts
    web/                browser app
      index.html
      src/main.ts
```

## Commands

```sh
pnpm install
pnpm dev              # all packages in parallel
pnpm build
pnpm typecheck
pnpm --filter @app/backend dev
```

## Conventions

- pnpm only, never npm or yarn.
- TypeScript strict mode; do not loosen compiler options.
- Frameworks are not chosen yet: do not introduce one without agreement.
- No emojis, no em dashes.
- Dependencies with install scripts must be approved via `allowBuilds` in `pnpm-workspace.yaml` (`pnpm approve-builds`), otherwise `pnpm install` fails.
