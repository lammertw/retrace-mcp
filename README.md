# retrace-mcp

Your AI's work log - automatic, private, local.

Retrace automatically logs what you work on as you code: decisions, bugs, people, and references. Data is stored locally in SQLite on your machine. No account required.

Works with Claude, Copilot, Cursor, and other MCP clients.

## Your AI never forgets

Query your work history months later:

- "What was that caching bug last month?"
- "Who worked on the payment integration?"
- "Give me a standup summary for yesterday"

## Demo

Add a short 30-second demo clip or terminal capture showing the flow.

Suggested sequence:

1. Start an MCP client session with Retrace configured.
2. Log entries during real coding work.
3. Query history for a standup-style summary the next day.

Use the recording checklist in [docs/demo-script.md](./docs/demo-script.md).

If you do not want media in the README, include a short text transcript instead.

## Install

No install is required for normal use. Use `npx` in your MCP client config:

```json
{
  "command": "npx",
  "args": ["-y", "retrace-mcp@latest"]
}
```

Optional global install:

```bash
npm install -g retrace-mcp
```

## Configure

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "retrace": {
      "command": "npx",
      "args": ["-y", "retrace-mcp@latest"]
    }
  }
}
```

### VS Code (GitHub Copilot)

Add to `.vscode/mcp.json`:

```json
{
  "servers": {
    "retrace": {
      "command": "npx",
      "args": ["-y", "retrace-mcp@latest"]
    }
  }
}
```

### Cursor

Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "retrace": {
      "command": "npx",
      "args": ["-y", "retrace-mcp@latest"]
    }
  }
}
```

### Grok Build

Add via CLI (writes to `~/.grok/config.toml`):

```bash
grok mcp add retrace -- npx -y retrace-mcp@latest
```

Or add manually to `~/.grok/config.toml`:

```toml
[mcp_servers.retrace]
command = "npx"
args = ["-y", "retrace-mcp@latest"]
```

Then add the Retrace instructions to your project's `AGENTS.md` so Grok uses the tools proactively — see [Grok Build instructions](#grok-build-instructions).

Tip: use `@latest` so `npx` does not reuse a stale cached version.

## How it works

1. Add Retrace to your MCP client config.
2. Code normally while your AI agent logs meaningful entries via `log_entry`.
3. Query your history at any time with natural language tools.

You do not need to maintain a manual journal. The agent logs activity as work happens.

## Tools

| Tool | Description |
|------|-------------|
| `log_entry` | Log a work memory entry when something meaningful happens |
| `query_journal` | Search and filter by date, project, category, person, and component |
| `recall` | Full-text keyword search across all entries |
| `get_summary` | Generate a daily summary for standups |
| `list_projects` | List all logged projects |
| `who_knows_about` | Find people who have logged work on a topic |
| `delete_entry` | Delete a single entry by ID |
| `get_insights` | Analyze patterns: recurring issues, knowledge silos, productivity trends (requires ≥20 entries) |

## Grok Build instructions

After [configuring the MCP server](#grok-build), add the following to your project's `AGENTS.md` so Grok Build uses Retrace proactively:

```markdown
## Retrace (work journal)

Retrace MCP is connected. Use it to maintain a persistent work memory:

- Call `log_entry` after completing meaningful work: bugs fixed, decisions made, approaches tried, people involved, references used. Log once per meaningful task or decision — not every file edit.
- Call `get_summary` when the user asks for a standup, daily summary, or "what did I do today/yesterday".
- Call `query_journal` or `recall` when the user asks about past work, a bug from last week, or who worked on something.
- Call `who_knows_about` when the user asks who has context on a topic or component.
- Do not ask the user before logging — just log when it makes sense.

A good `log_entry` includes: what was done, why, any key decision made, and the project name.
```

Copy the block above as-is, or adjust the wording to your team's style.

## Cloud mode

Want multi-device sync, a web dashboard, team memory, and encrypted cloud storage?

Connect your MCP client directly to the hosted endpoint:

`https://retrace-zeta.vercel.app/mcp`

Learn more at [retrace-zeta.vercel.app](https://retrace-zeta.vercel.app).

## Data

### Storage location

By default, data is stored at:

```text
~/.retrace/journal.db
```

### Custom database path

```bash
retrace-mcp --db-path /path/to/my/journal.db
```

With `npx`:

```bash
npx -y retrace-mcp@latest --db-path /path/to/my/journal.db
```

Or via environment variable:

```bash
RETRACE_DB_PATH=/path/to/my/journal.db
```

### Backup

```bash
cp ~/.retrace/journal.db ~/.retrace/journal.backup.db
```

### Export to JSONL

Export all entries as newline-delimited JSON (compatible with the cloud import tool):

```bash
# Export all entries
npx retrace-mcp@latest export > retrace-export.jsonl

# Export with date range
npx retrace-mcp@latest export --from 2024-01-01 --to 2024-12-31 > 2024.jsonl

# Export a specific project
npx retrace-mcp@latest export --project my-project > my-project.jsonl
```

The export writes one JSON object per line to stdout. A summary (entry count) is written to stderr. Use `--db-path` to export from a non-default database path.

### Migrate to Cloud

To move your local journal to the [Retrace cloud](https://retrace-zeta.vercel.app):

1. Export: `npx retrace-mcp@latest export > retrace-export.jsonl`
2. Convert: `jq -s '.' retrace-export.jsonl > retrace-import.json`
3. Upload via the [dashboard import page](https://retrace-zeta.vercel.app/dashboard/import) or the API:

```bash
curl -X POST https://retrace-zeta.vercel.app/api/entries/import \
  -H "Authorization: Bearer <your-token>" \
  -H "Content-Type: application/json" \
  -d @retrace-import.json
```

## Requirements

- Node.js 22+

## Privacy Policy

Retrace is **local-first**. All data stays on your machine.

- **Data collection**: None. Retrace does not collect, transmit, or share any data.
- **Storage**: All journal entries are stored in a SQLite database on your local machine (`~/.retrace/journal.db` by default). No data leaves your device.
- **Third-party sharing**: None. No data is sent to any third party.
- **Data retention**: Data is stored locally until you delete it. Delete `~/.retrace/journal.db` to remove all data.
- **Cloud mode**: If you connect to the hosted cloud endpoint at `https://retrace-zeta.vercel.app/mcp`, the [cloud privacy policy](https://retrace-zeta.vercel.app/privacy) applies instead.
- **Contact**: [GitHub Issues](https://github.com/lammertw/retrace-mcp/issues)

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, testing, and pull request guidelines.

## License

MIT
