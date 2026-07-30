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

### Export format

Dedicated export/import commands are planned. For now, use standard SQLite tooling for exports and backups.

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
