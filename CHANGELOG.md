# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[1.0.2]: https://github.com/lammertw/retrace-mcp/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/lammertw/retrace-mcp/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/lammertw/retrace-mcp/releases/tag/v1.0.0
