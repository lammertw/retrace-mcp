# retrace-mcp

**Your AI's work log — private, local, zero config.**

Retrace gives your AI coding agent a persistent work log. When your agent calls the `log_entry` tool it records decisions, bugs, people, and references — all stored locally in SQLite. No account, no cloud, no data leaving your machine.

Query your work history months later:
- "What was that caching bug last month?"
- "Who worked on the payment integration?"
- "Give me a standup summary for yesterday"

## Setup

No install needed — just add Retrace to your MCP client config. It downloads automatically on first run.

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

Add to your `.vscode/mcp.json`:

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

That's it. Start a coding session — when your AI agent calls the Retrace tools, your work will be logged automatically.

> **Tip:** The `@latest` tag ensures `npx` always fetches the newest version instead of using a stale cache.

> **Optional:** If you prefer a permanent install, run `npm install -g retrace-mcp`.

## How it works

1. **Add the config** — paste the snippet above, no account needed
2. **Code normally** — your AI agent calls `log_entry` to record meaningful work entries
3. **Query anytime** — ask about past work, get perfect standups, find who knows what

The AI agent calls the logging tool proactively during your session. You never need to open an app or write anything manually.

## Tools

| Tool | Description |
|------|-------------|
| `log_entry` | Log a work memory entry (call this when something meaningful happens) |
| `query_journal` | Search and filter entries by date, project, category, person, component |
| `recall` | Keyword search across all entries |
| `get_summary` | Daily summary for standups |
| `list_projects` | List all logged projects |
| `who_knows_about` | Find people who have logged work on a topic |
| `delete_entry` | Remove an entry by ID |

## Data storage

All data is stored locally in SQLite at:

```
~/.retrace/journal.db
```

To use a custom path:

```bash
retrace-mcp --db-path /path/to/my/journal.db
```

If you are using the no-install `npx` flow, run:

```bash
npx -y retrace-mcp@latest --db-path /path/to/my/journal.db
```

Or set the environment variable:

```bash
RETRACE_DB_PATH=/path/to/my/journal.db
```

### Backup

Simply copy the database file:

```bash
cp ~/.retrace/journal.db ~/.retrace/journal.backup.db
```

## Cloud upgrade

Want multi-device sync, a web dashboard, team memory, and encrypted cloud storage? Connect your MCP client directly to the Retrace cloud endpoint — no local install needed.

Learn more at [retrace-zeta.vercel.app](https://retrace-zeta.vercel.app)

## Requirements

- Node.js 22+

## License

MIT
