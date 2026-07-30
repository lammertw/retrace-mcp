# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `export` CLI subcommand: writes all entries as JSONL to stdout
  - Flags: `--format jsonl` (default), `--from <date>`, `--to <date>`, `--project <name>`
  - Flag values validated (must not be empty or another flag)
  - Errors with a clear message if run in cloud mode
  - `--help` updated with `Commands` section, all export flags, and usage examples
- `JournalDB.exportAll()`: queries all entries without `MAX_LIMIT` cap, ordered ASC by timestamp
- `LocalBackend.exportAll()`: thin delegation for CLI use

## [1.1.0] - 2026-07-29

### Added
- `get_insights` tool: analyze recurring issues, knowledge silos, and productivity patterns (requires ≥20 entries in window)
- Cloud mode support via `RETRACE_API_URL` + `RETRACE_API_TOKEN` environment variables (`ApiBackend` class)
- `POST /api/entries/insights` endpoint in cloud/web mode
- `InsightsParams`, `InsightsResult`, `RecurringIssue`, `KnowledgeSilo`, `ProductivityResult` types exported from package

## [1.0.3] - 2026-07-24

### Added
- Automated test suite (25 tests): DB operations, FTS search, v1→v2 migration, project resolution, CLI flags
- `CHANGELOG.md` for version history

### Changed
- Minimum Node.js version raised to **22** (required by `better-sqlite3` v13)
- `npx` config examples now use `retrace-mcp@latest` to prevent stale cache
- `recall` tool description corrected: keyword FTS, not semantic/natural-language search
- `who_knows_about` description corrected: ranked by entry count, not recency
- `MAX_LIMIT` exported as single constant from `db.ts`; removed duplicate in `index.ts`

### Fixed
- FTS index rebuild (`rebuildFtsIfNeeded`) is now atomic via `db.transaction()`
- `--db-path` flag now exits with error code 1 if no value is provided
- Query limits clamped to 1–200 at both Zod and DB layers
- N+1 project name lookups eliminated via `LEFT JOIN` on all read queries
- v1→2 schema migration is atomic and creates `idx_entries_component` in both upgrade and fresh-install paths
- FTS error handling narrowed: only expected FTS errors fall back to LIKE queries

### Security
- CI release pipeline split: `npm ci` and `npm run build` run in unprivileged job; privileged `publish` job only downloads pre-built artifact and runs `npm publish --ignore-scripts`
- All GitHub Actions pinned to immutable SHAs
- `npm publish` uses `--provenance` for SLSA attestation and `--ignore-scripts` to prevent lifecycle hooks from deleting the pre-built artifact
- `declarationMap` disabled: no `.d.ts.map` files in published tarball

## [1.0.2] - 2025-06-15

### Fixed
- CI publish workflow now uses Node 24 (required for npm Trusted Publishing via OIDC)

### Changed
- Improved startup stderr message: `Retrace v1.0.2 — logging to ~/.retrace/journal.db`

## [1.0.1] - 2025-06-10

### Added
- `projects` table with `id`, `name`, `description`, `created_at`
- `project_id` foreign key on entries table (replaces raw `project` text column)
- Auto-migration from v1 schema: extracts distinct project names into projects table and links entries via `project_id`
- `_meta` table with `schema_version` for future-proof migrations

## [1.0.0] - 2025-06-01

### Added
- Initial release
- SQLite storage at `~/.retrace/journal.db` with WAL mode
- 7 MCP tools: `log_entry`, `query_journal`, `recall`, `get_summary`, `list_projects`, `who_knows_about`, `delete_entry`
- FTS5 full-text search across content, people, refs, component, tags
- CLI flags: `--db-path`, `--version`, `--help`
- `RETRACE_DB_PATH` environment variable support
- Shebang for direct `npx` execution

[1.0.3]: https://github.com/lammertw/retrace-mcp/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/lammertw/retrace-mcp/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/lammertw/retrace-mcp/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/lammertw/retrace-mcp/releases/tag/v1.0.0
