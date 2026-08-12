#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { LocalBackend } from "./local-backend.js";
import { ApiBackend } from "./api-backend.js";
import { JournalBackend } from "./backend.js";
import { MAX_LIMIT } from "./db.js";

const dbPathFlagIndex = process.argv.indexOf("--db-path");
if (dbPathFlagIndex !== -1) {
  const maybePath = process.argv[dbPathFlagIndex + 1];
  if (!maybePath || maybePath.startsWith("--")) {
    console.error("Error: --db-path requires a value.");
    process.exit(1);
  }
}

const dbPath = process.argv.includes("--db-path")
  ? process.argv[process.argv.indexOf("--db-path") + 1]
  : process.env.RETRACE_DB_PATH;

if (process.argv.includes("--version")) {
  const pkg = require("../package.json");
  console.log(`retrace-mcp v${pkg.version}`);
  process.exit(0);
}

if (process.argv.includes("--help")) {
  console.log(`retrace-mcp — AI work journal (local SQLite)

Usage:
  retrace-mcp [options]
  retrace-mcp export [export-options]

Commands:
  export            Export all entries to JSONL (stdout). Local mode only.

Export options:
  --format jsonl    Output format (only jsonl supported)
  --from <date>     Filter entries from this date (ISO 8601 or YYYY-MM-DD)
  --to <date>       Filter entries up to this date (ISO 8601 or YYYY-MM-DD)
  --project <name>  Filter entries for a specific project

Options:
  --db-path <path>  Path to SQLite database (default: ~/.retrace/journal.db)
  --version         Show version
  --help            Show this help

Environment variables:
  RETRACE_DB_PATH   Alternative to --db-path

Examples:
  npx retrace-mcp@latest export > backup.jsonl
  npx retrace-mcp@latest export --from 2024-01-01 --to 2024-12-31 > 2024.jsonl
  npx retrace-mcp@latest export --project my-project > project.jsonl
`);
  process.exit(0);
}

const backend: JournalBackend =
  process.env.RETRACE_API_URL && process.env.RETRACE_API_TOKEN
    ? new ApiBackend({ apiUrl: process.env.RETRACE_API_URL, token: process.env.RETRACE_API_TOKEN })
    : new LocalBackend(dbPath);

// ─── Export subcommand ────────────────────────────────────────────────────────
if (process.argv[2] === "export") {
  const args = process.argv.slice(3);
  const formatIdx = args.indexOf("--format");
  const format = formatIdx !== -1 ? args[formatIdx + 1] : "jsonl";

  if (format !== "jsonl") {
    console.error(`Error: unsupported format "${format}". Only "jsonl" is supported.`);
    process.exit(1);
  }

  const fromIdx = args.indexOf("--from");
  const toIdx = args.indexOf("--to");
  const projectIdx = args.indexOf("--project");
  const exportParams: { from?: string; to?: string; project?: string } = {};
  if (fromIdx !== -1) {
    const val = args[fromIdx + 1];
    if (!val || val.startsWith("--")) { console.error("Error: --from requires a value."); process.exit(1); }
    exportParams.from = val;
  }
  if (toIdx !== -1) {
    const val = args[toIdx + 1];
    if (!val || val.startsWith("--")) { console.error("Error: --to requires a value."); process.exit(1); }
    exportParams.to = val;
  }
  if (projectIdx !== -1) {
    const val = args[projectIdx + 1];
    if (!val || val.startsWith("--")) { console.error("Error: --project requires a value."); process.exit(1); }
    exportParams.project = val;
  }

  if (!(backend instanceof LocalBackend)) {
    console.error("Error: export is only supported in local mode. Cloud users can export from the dashboard.");
    process.exit(1);
  }

  (async () => {
    const entries = await backend.exportAll(exportParams);
    for (const entry of entries) {
      process.stdout.write(JSON.stringify(entry) + "\n");
    }
    console.error(`Exported ${entries.length} entries.`);
    process.exit(0);
  })();
} else {

const pkg = require("../package.json");
const server = new McpServer({
  name: "retrace",
  version: pkg.version,
});

// --- Tools ---

server.tool(
  "log_entry",
  `Log a work memory entry. Call this proactively whenever something meaningful happens during the session.

ALWAYS log:
- What was accomplished (the outcome, not just "edited files")
- WHY decisions were made ("chose Redis over Memcached because we need persistence")
- WHO was involved or mentioned (colleagues, reviewers, whoever came up in conversation)
- Root causes of bugs and how they were resolved
- Context switches between tasks
- Ticket/PR/issue references mentioned in conversation

Write entries as if helping your future self recall this 3 months from now. Include technical specifics — service names, error messages, architectural choices. A good entry answers: what happened, why, who was involved, and what system/component was affected.`,
  {
    content: z.string().describe("Rich description of what happened. Include the what, why, and how. Write for future recall — be specific about technical details, decisions, root causes, and outcomes."),
    category: z
      .enum(["coding", "debugging", "reviewing", "deploying", "meeting", "research", "planning", "general"])
      .optional()
      .describe("Category of work"),
    project: z.string().optional().describe("Project name (e.g. 'forbes-mobile', 'payment-service')"),
    tags: z.array(z.string()).optional().describe("Tags for the entry (e.g. ['caching', 'performance', 'redis'])"),
    people: z.array(z.string()).optional().describe("People involved or mentioned — colleagues, reviewers, reporters (e.g. ['Marcus', 'Sarah', 'Alex Chen'])"),
    refs: z.array(z.string()).optional().describe("External references — ticket IDs, PR numbers, doc links (e.g. ['MOB-1634', 'PR #287', 'RFC-12'])"),
    component: z.string().optional().describe("Specific system, service, or component affected (e.g. 'cache-layer', 'auth-service', 'iOS-networking')"),
    source: z.string().optional().describe("Source agent (e.g. 'copilot', 'cursor', 'manual')"),
  },
  { title: "Log Entry", readOnlyHint: false, destructiveHint: false },
  async (params) => {
    const entry = await backend.logEntry(params);
    return {
      content: [
        {
          type: "text" as const,
          text: `Logged entry #${entry.id} at ${entry.timestamp}`,
        },
      ],
    };
  }
);

server.tool(
  "query_journal",
  `Search and filter work memory entries. Use this to recall past work, find decisions, understand what happened on a project, or answer questions like "when did I do X?" or "what was that problem with Y?".

Searches across content, people, references, components, and tags. Combine filters to narrow results.`,
  {
    from: z.string().optional().describe("Start date/time (ISO 8601)"),
    to: z.string().optional().describe("End date/time (ISO 8601)"),
    category: z.string().optional().describe("Filter by category"),
    project: z.string().optional().describe("Filter by project name"),
    search: z.string().optional().describe("Full-text search across all fields (content, people, refs, component, tags)"),
    person: z.string().optional().describe("Filter entries mentioning a specific person"),
    component: z.string().optional().describe("Filter by system/service/component"),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe("Max entries to return (default 50, max 200)"),
  },
  { title: "Query Journal", readOnlyHint: true },
  async (params) => {
    const entries = await backend.query(params);
    return {
      content: [
        {
          type: "text" as const,
          text:
            entries.length === 0
              ? "No entries found."
              : entries
                  .map(
                    (e) =>
                      `[#${e.id}] ${e.timestamp} [${e.category}]${e.project ? ` (${e.project})` : ""}${e.component ? ` [${e.component}]` : ""}: ${e.content}${e.people ? ` | People: ${e.people}` : ""}${e.refs ? ` | Refs: ${e.refs}` : ""}${e.tags ? ` | Tags: ${e.tags}` : ""}`
                  )
                  .join("\n"),
        },
      ],
    };
  }
);

server.tool(
  "get_summary",
  "Get a summary of work done on a specific date. Great for standups and daily recaps.",
  {
    date: z
      .string()
      .describe("Date to summarize (YYYY-MM-DD). Use 'today' or 'yesterday' as shortcuts."),
  },
  { title: "Get Summary", readOnlyHint: true },
  async (params) => {
    let date = params.date;
    const now = new Date();
    if (date === "today") {
      date = now.toISOString().split("T")[0];
    } else if (date === "yesterday") {
      now.setDate(now.getDate() - 1);
      date = now.toISOString().split("T")[0];
    }

    const summary = await backend.getSummary(date);
    if (summary.entries.length === 0) {
      return {
        content: [{ type: "text" as const, text: `No entries found for ${date}.` }],
      };
    }

    const lines = [
      `## Summary for ${date}`,
      `**${summary.entries.length} entries** across ${Object.keys(summary.categories).length} categories`,
      "",
      "### By Category",
      ...Object.entries(summary.categories).map(
        ([cat, count]) => `- ${cat}: ${count}`
      ),
    ];

    if (Object.keys(summary.projects).length > 0) {
      lines.push("", "### By Project");
      lines.push(
        ...Object.entries(summary.projects).map(
          ([proj, count]) => `- ${proj}: ${count}`
        )
      );
    }

    lines.push("", "### Entries");
    lines.push(
      ...summary.entries.map(
        (e) =>
          `- ${e.timestamp.split(" ")[1] || e.timestamp} [${e.category}]${e.project ? ` (${e.project})` : ""}: ${e.content}`
      )
    );

    return {
      content: [{ type: "text" as const, text: lines.join("\n") }],
    };
  }
);

server.tool(
  "list_projects",
  "List all projects that have been logged in the journal. Call this before log_entry to find the right project name, or to check if a project already exists before creating one.",
  {},
  { title: "List Projects", readOnlyHint: true },
  async () => {
    const projects = await backend.listProjects();
    return {
      content: [
        {
          type: "text" as const,
          text:
            projects.length === 0
              ? "No projects logged yet."
              : projects.map(p => `- ${p.name}${p.description ? `: ${p.description}` : ""} (created ${p.created_at})`).join("\n"),
        },
      ],
    };
  }
);

server.tool(
  "create_project",
  `Create a new project. Only call this when:
1. The work is clearly related to a specific project (coding, debugging, deploying, etc.)
2. You've checked list_projects and no matching project exists.
Do NOT create projects for one-off tasks like system maintenance, general learning, etc.`,
  {
    name: z.string().describe("Short project name (e.g. 'retrace-mcp', 'billing-service')"),
    description: z.string().optional().describe("Brief description of what this project is about"),
  },
  { title: "Create Project", readOnlyHint: false, destructiveHint: false },
  async (params) => {
    const project = await backend.createProject(params.name, params.description);
    return {
      content: [
        {
          type: "text" as const,
          text: project
            ? `Created project "${params.name}" (id: ${project.id}). You can now use this name in log_entry.`
            : `Project "${params.name}" already exists. Use it directly in log_entry.`,
        },
      ],
    };
  }
);

server.tool(
  "delete_entry",
  "Delete a journal entry by ID.",
  {
    id: z.number().describe("Entry ID to delete"),
  },
  { title: "Delete Entry", readOnlyHint: false, destructiveHint: true },
  async (params) => {
    const deleted = await backend.deleteEntry(params.id);
    return {
      content: [
        {
          type: "text" as const,
          text: deleted
            ? `Deleted entry #${params.id}.`
            : `Entry #${params.id} not found.`,
        },
      ],
    };
  }
);

server.tool(
  "edit_entry",
  "Edit an existing journal entry by its ID. Only provided fields are updated; omitted fields remain unchanged.",
  {
    id: z.number().describe("Entry ID to edit (the # shown in query results)"),
    content: z.string().optional().describe("Updated content"),
    category: z
      .enum(["coding", "debugging", "reviewing", "deploying", "meeting", "research", "planning", "general"])
      .optional()
      .describe("Updated category"),
    project: z.string().optional().describe("Updated project name"),
    tags: z.array(z.string()).optional().describe("Updated tags (replaces existing)"),
    people: z.array(z.string()).optional().describe("Updated people (replaces existing)"),
    refs: z.array(z.string()).optional().describe("Updated refs (replaces existing)"),
    component: z.string().optional().describe("Updated component"),
  },
  { title: "Edit Entry", readOnlyHint: false, destructiveHint: false },
  async (params) => {
    const { id, ...updates } = params;
    const entry = await backend.editEntry(id, updates);
    return {
      content: [
        {
          type: "text" as const,
          text: entry ? `Updated entry #${id}.` : `Entry #${id} not found.`,
        },
      ],
      ...(entry ? {} : { isError: true }),
    };
  }
);

server.tool(
  "recall",
  `Search work memory by keyword. Unlike query_journal which uses structured filters, this tool searches across all fields using full-text keyword matching — use it with specific words or names like "Redis caching" or "API redesign" or "Marcus payment".

Searches content, people, refs, components, projects, and tags. Best for when you don't remember exact dates, project names, or categories but do remember specific terms.`,
  {
    query: z.string().describe("Keywords to search for (e.g. 'Redis caching mobile app', 'database migration', 'Marcus payment integration')"),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe("Max entries to return (default 20, max 200)"),
  },
  { title: "Recall", readOnlyHint: true },
  async (params) => {
    const entries = await backend.semanticSearch(params.query, params.limit);
    return {
      content: [
        {
          type: "text" as const,
          text:
            entries.length === 0
              ? "No matching entries found."
              : entries
                  .map(
                    (e) =>
                      `[#${e.id}] ${e.timestamp} [${e.category}]${e.project ? ` (${e.project})` : ""}${e.component ? ` [${e.component}]` : ""}: ${e.content}${e.people ? ` | People: ${e.people}` : ""}${e.refs ? ` | Refs: ${e.refs}` : ""}${e.tags ? ` | Tags: ${e.tags}` : ""}`
                  )
                  .join("\n"),
        },
      ],
    };
  }
);

server.tool(
  "who_knows_about",
  `Find team members with experience in a specific topic, technology, or area. Use this to answer questions like "Who should pick up this ticket?", "Who has worked on the caching layer?", or "Who knows about the payment integration?"

Searches logged entries for matches on the topic, then aggregates by person — results are ranked by number of matching entries.`,
  {
    topic: z.string().describe("Topic, technology, component, or area to find expertise for (e.g. 'Redis caching', 'iOS networking', 'payment integration')"),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe("Max people to return (default 10, max 200)"),
  },
  { title: "Who Knows About", readOnlyHint: true },
  async (params) => {
    const results = await backend.whoKnowsAbout(params.topic, params.limit);
    return {
      content: [
        {
          type: "text" as const,
          text:
            results.length === 0
              ? "No people found with experience in this area. (Tip: make sure entries are logged with the 'people' field populated.)"
              : [
                  `## People with experience in "${params.topic}"`,
                  "",
                  ...results.map(
                    (r, i) =>
                      `${i + 1}. **${r.person}** — ${r.entries} related entries, last active ${r.lastActive}\n   Recent: ${r.sample}`
                  ),
                ].join("\n"),
        },
      ],
    };
  }
);

server.tool(
  "get_insights",
  `Analyze accumulated work journal entries to surface patterns and insights. Use this to understand recurring problems, identify knowledge gaps on your team, and understand your productivity habits.

Insight types:
- **recurring-issues** — Find debugging problems that keep coming back (3+ similar entries). Use when you suspect a systemic issue. Requires at least a few weeks of debugging entries.
- **knowledge-silos** — Identify components or projects where only 1–2 people have logged work (bus factor risk). Requires entries with the 'people' field populated.
- **productivity** — Analyze your work patterns: deep work vs. fragmented days, peak productivity hours, category breakdown (coding vs. debugging vs. reviewing), and actionable observations.
- **all** — Run all three analyses in one call.

Requires at least 20 entries in the analysis window. Defaults to the last 30 days. Scope to a specific project with the 'project' parameter.`,
  {
    type: z.enum(["recurring-issues", "knowledge-silos", "productivity", "all"]).describe("Type of analysis to run"),
    project: z.string().optional().describe("Scope analysis to a specific project name"),
    from: z.string().optional().describe("Analysis window start (ISO 8601, default: 30 days ago)"),
    to: z.string().optional().describe("Analysis window end (ISO 8601, default: now)"),
  },
  { title: "Get Insights", readOnlyHint: true },
  async (params) => {
    const result = await backend.getInsights(params);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "get_relevant_context",
  `Surface relevant past work entries based on what you're currently working on. Call this at the start of a task or when you detect a problem that may overlap with past work — e.g. debugging a caching issue, designing an auth flow, or working on a component you've touched before.

Returns up to 10 past entries ranked by combined score: keyword match (3×), recency (2×), same project (2×), same component (1.5×).

Use this proactively — don't wait for the user to ask for history.`,
  {
    description: z.string().describe("What the user is working on or asking about — used to find keyword matches in past entries"),
    project: z.string().optional().describe("Current project name if known — boosts entries from the same project"),
    component: z.string().optional().describe("Current component or service if known — boosts entries from the same component"),
  },
  { title: "Get Relevant Context", readOnlyHint: true },
  async (params) => {
    const entries = await backend.getRelevantContext(params);
    return {
      content: [
        {
          type: "text" as const,
          text:
            entries.length === 0
              ? "No relevant past entries found."
              : entries
                  .map(
                    (e) =>
                      `[#${e.id}] ${e.timestamp} [${e.category}]${e.project ? ` (${e.project})` : ""}${e.component ? ` [${e.component}]` : ""}: ${e.content}${e.people ? ` | People: ${e.people}` : ""}${e.refs ? ` | Refs: ${e.refs}` : ""}${e.tags ? ` | Tags: ${e.tags}` : ""}`
                  )
                  .join("\n"),
        },
      ],
    };
  }
);

// --- Start ---

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  const mode = process.env.RETRACE_API_URL && process.env.RETRACE_API_TOKEN ? "cloud" : "local";
  console.error(`Retrace v${pkg.version} — ${mode} mode — logging to ${mode === "local" ? (dbPath || "~/.retrace/journal.db") : process.env.RETRACE_API_URL}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
}
