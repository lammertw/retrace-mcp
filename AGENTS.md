# retrace-mcp — Project Rules

## What this repo is

`retrace-mcp` is a standalone MCP server that gives AI agents a persistent work journal. It stores entries in a local SQLite database (`~/.retrace/journal.db`) and exposes them via the Model Context Protocol.

## Build & test

```bash
npm run build          # compile TypeScript → dist/
npm test               # run Vitest tests
npm run test:coverage  # with coverage
```

Run `npm run build` before committing — the `dist/` directory is what gets published to npm.

## Key files

- `src/index.ts` — MCP server entry point; all tool definitions live here
- `src/db.ts` — SQLite schema, migrations, and query helpers
- `src/backend.ts` — Backend interface (local vs. cloud)
- `src/local-backend.ts` — SQLite backend implementation
- `src/api-backend.ts` — Cloud API backend (HTTP to retrace-zeta.vercel.app)
- `src/exports.ts` — JSONL export command
- `src/__tests__/` — Vitest test suite

## Conventions

- Tool descriptions must clearly state **when** the agent should call the tool (not just what it does). Agents rely on descriptions to decide whether to invoke a tool.
- Zod is used for all input schema validation.
- Keep `src/index.ts` and `src/db.ts` decoupled — database logic goes in `db.ts`, not in tool handlers.
- Tests live in `src/__tests__/` and use Vitest. Each test file mirrors a source file.
- The package is published to npm as `retrace-mcp`. Bump the version in `package.json` and update `CHANGELOG.md` before tagging a release.

## Using Retrace while working in this repo

The retrace MCP tools are available in this session if configured. Use them normally:

- Log significant decisions or bugs you encounter while working on the codebase.
- Use `recall` or `query_journal` if you need to look up prior work on this repo.
