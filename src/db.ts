import Database from "better-sqlite3";
import path from "path";
import os from "os";
import fs from "fs";

// ─── Insights types ───────────────────────────────────────────────────────────

export interface InsightsParams {
  type: "recurring-issues" | "knowledge-silos" | "productivity" | "all";
  project?: string;
  from?: string;
  to?: string;
}

export interface RecurringIssue {
  theme: string;
  project: string | null;
  component: string | null;
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  refs: string[];
  suggestion: string;
  entries: JournalEntry[];
}

export interface KnowledgeSilo {
  project: string;
  component: string | null;
  people: string[];
  entryCount: number;
  lastActive: string;
  riskLevel: "high" | "medium";
  suggestion: string;
}

export interface ProductivityResult {
  window: { from: string; to: string; workingDays: number };
  metrics: {
    totalEntries: number;
    avgEntriesPerDay: number;
    avgProjectsPerDay: number;
    deepWorkDays: number;
    deepWorkPercentage: number;
    fragmentedDays: number;
    fragmentedPercentage: number;
  };
  timing: {
    mostProductiveDay: { day: string; avgEntries: number; avgProjects: number } | null;
    leastProductiveDay: { day: string; avgEntries: number; avgProjects: number } | null;
    peakHours: number[];
    focusedHours: number[];
    scatteredHours: number[];
  };
  categoryBreakdown: Record<string, number>;
  observations: string[];
}

export interface InsightsResult {
  type: "recurring-issues" | "knowledge-silos" | "productivity" | "all";
  generatedAt: string;
  window: { from: string; to: string; totalEntries: number };
  metadata: {
    entriesAnalyzed: number;
    minimumEntriesRequired: number;
    insufficientData?: boolean;
    message?: string;
    limitations?: string[];
  };
  recurringIssues?: RecurringIssue[];
  knowledgeSilos?: KnowledgeSilo[];
  productivity?: ProductivityResult;
}

// ─── Entry types ──────────────────────────────────────────────────────────────

export interface JournalEntry {
  id: number;
  timestamp: string;
  category: string;
  project: string | null;
  content: string;
  tags: string | null;
  source: string;
  people: string | null;
  refs: string | null;
  component: string | null;
}

export interface Project {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
}

interface JournalEntryRow {
  id: number;
  timestamp: string;
  category: string;
  project: string | null;
  content: string;
  tags: string | null;
  source: string;
  people: string | null;
  refs: string | null;
  component: string | null;
}

export const MAX_LIMIT = 200;

export class JournalDB {
  private db: Database.Database;
  private static readonly DEFAULT_QUERY_LIMIT = 50;
  private static readonly DEFAULT_SEARCH_LIMIT = 20;
  private static readonly DEFAULT_EXPERT_LIMIT = 10;

  constructor(dbPath?: string) {
    const resolvedPath =
      dbPath || path.join(os.homedir(), ".retrace", "journal.db");
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    this.db = new Database(resolvedPath);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.migrate();
  }

  private getSchemaVersion(): number {
    try {
      const row = this.db.prepare("SELECT value FROM _meta WHERE key = 'schema_version'").get() as { value: string } | undefined;
      return row ? parseInt(row.value, 10) : 0;
    } catch (err) {
      if (err instanceof Error && err.message.toLowerCase().includes("no such table")) {
        return 0;
      }
      throw err;
    }
  }

  private setSchemaVersion(version: number): void {
    this.db.prepare("INSERT OR REPLACE INTO _meta (key, value) VALUES ('schema_version', ?)").run(String(version));
  }

  private isExpectedFtsError(err: unknown): boolean {
    if (!(err instanceof Error)) return false;
    const msg = err.message.toLowerCase();
    return msg.includes("entries_fts") || msg.includes("match") || msg.includes("fts5") || msg.includes("syntax error");
  }

  private normalizeLimit(limit: number | undefined, fallback: number): number {
    if (!Number.isFinite(limit as number)) return fallback;
    const n = Math.floor(limit as number);
    if (n < 1) return 1;
    if (n > MAX_LIMIT) return MAX_LIMIT;
    return n;
  }

  private buildFtsPrefixQuery(input: string): string | null {
    const terms = input
      .replace(/['"]/g, "")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (terms.length === 0) return null;
    return terms.map((w) => `"${w}"*`).join(" OR ");
  }

  private migrate(): void {
    let version = this.getSchemaVersion();

    if (version < 1) {
      // Check if entries table already exists (v1 database without _meta table)
      const tableExists = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='entries'"
      ).get();

      if (tableExists) {
        // Existing v1 database — create _meta and set version to 1 so the v1→v2 migration runs
        this.db.exec(`CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT)`);
        this.setSchemaVersion(1);
        version = 1;
      } else {
        // Fresh install: create latest schema directly
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT);
          CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            description TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
          CREATE TABLE IF NOT EXISTS entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL DEFAULT (datetime('now')),
            category TEXT NOT NULL DEFAULT 'general',
            project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
            content TEXT NOT NULL,
            tags TEXT,
            source TEXT NOT NULL DEFAULT 'manual',
            people TEXT,
            refs TEXT,
            component TEXT
          );
          CREATE INDEX IF NOT EXISTS idx_entries_timestamp ON entries(timestamp);
          CREATE INDEX IF NOT EXISTS idx_entries_category ON entries(category);
          CREATE INDEX IF NOT EXISTS idx_entries_project_id ON entries(project_id);
          CREATE INDEX IF NOT EXISTS idx_entries_component ON entries(component);
        `);

        // Full-text search index
        this.db.exec(`
          CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
            content, project, tags, people, refs, component,
            content_rowid=id
          );
        `);

        this.setSchemaVersion(2);
        version = 2;
      }
    }

    if (version < 2) {
      // v1.0.0 migration: entries had 'project' TEXT column, no projects table.
      // Run this migration atomically to avoid partial schema upgrades.
      this.db.exec("BEGIN");
      try {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            description TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `);

        const columns = this.db.pragma("table_info(entries)") as { name: string }[];
        const hasProject = columns.some((c) => c.name === "project");
        const hasProjectId = columns.some((c) => c.name === "project_id");

        if (hasProject) {
          this.db.exec(`
            INSERT OR IGNORE INTO projects (name)
            SELECT DISTINCT project FROM entries WHERE project IS NOT NULL AND project != '';
          `);
        }

        if (!hasProjectId) {
          this.db.exec(`ALTER TABLE entries ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL`);
          if (hasProject) {
            this.db.exec(`UPDATE entries SET project_id = (SELECT id FROM projects WHERE name = entries.project) WHERE project IS NOT NULL`);
          }
        }

        // Keep upgraded databases consistent with fresh installs.
        this.db.exec(`CREATE INDEX IF NOT EXISTS idx_entries_project_id ON entries(project_id)`);
        this.db.exec(`CREATE INDEX IF NOT EXISTS idx_entries_component ON entries(component)`);

        // Create FTS table if it doesn't exist (v1 databases never had one).
        this.db.exec(`
          CREATE VIRTUAL TABLE IF NOT EXISTS entries_fts USING fts5(
            content, project, tags, people, refs, component,
            content_rowid=id
          );
        `);

        this.setSchemaVersion(2);
        this.db.exec("COMMIT");
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      }
    }

    this.rebuildFtsIfNeeded();
  }

  private rebuildFtsIfNeeded(): void {
    const ftsCount = (this.db.prepare("SELECT COUNT(*) as cnt FROM entries_fts").get() as { cnt: number }).cnt;
    const entryCount = (this.db.prepare("SELECT COUNT(*) as cnt FROM entries").get() as { cnt: number }).cnt;
    if (ftsCount !== entryCount) {
      this.db.transaction(() => {
        this.db.exec("DELETE FROM entries_fts");
        this.db.exec(`
          INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component)
          SELECT e.id, e.content, COALESCE(p.name, ''), COALESCE(e.tags, ''), COALESCE(e.people, ''), COALESCE(e.refs, ''), COALESCE(e.component, '')
          FROM entries e LEFT JOIN projects p ON e.project_id = p.id
        `);
      })();
    }
  }

  private resolveProjectId(projectName?: string): number | null {
    if (!projectName) return null;
    const existing = this.db.prepare("SELECT id FROM projects WHERE name = ?").get(projectName) as { id: number } | undefined;
    if (existing) return existing.id;
    const info = this.db.prepare("INSERT INTO projects (name) VALUES (?)").run(projectName);
    return info.lastInsertRowid as number;
  }

  private toJournalEntry(row: JournalEntryRow): JournalEntry {
    return {
      id: row.id,
      timestamp: row.timestamp,
      category: row.category,
      project: row.project,
      content: row.content,
      tags: row.tags,
      source: row.source,
      people: row.people,
      refs: row.refs,
      component: row.component,
    };
  }

  logEntry(params: {
    content: string;
    category?: string;
    project?: string;
    tags?: string[];
    source?: string;
    timestamp?: string;
    people?: string[];
    refs?: string[];
    component?: string;
  }): JournalEntry {
    const projectId = this.resolveProjectId(params.project);
    const stmt = this.db.prepare(`
      INSERT INTO entries (content, category, project_id, tags, source, timestamp, people, refs, component)
      VALUES (?, ?, ?, ?, ?, COALESCE(?, datetime('now')), ?, ?, ?)
    `);
    const tagsStr = params.tags ? params.tags.join(",") : null;
    const peopleStr = params.people ? params.people.join(",") : null;
    const refsStr = params.refs ? params.refs.join(",") : null;
    const info = stmt.run(
      params.content,
      params.category || "general",
      projectId,
      tagsStr,
      params.source || "agent",
      params.timestamp || null,
      peopleStr,
      refsStr,
      params.component || null
    );

    // Update FTS index
    const id = info.lastInsertRowid;
    this.db.prepare(`
      INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, params.content, params.project || "", tagsStr || "", peopleStr || "", refsStr || "", params.component || "");

    const row = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE e.id = ?
    `).get(id) as JournalEntryRow;
    return this.toJournalEntry(row);
  }

  query(params: {
    from?: string;
    to?: string;
    category?: string;
    project?: string;
    search?: string;
    person?: string;
    component?: string;
    limit?: number;
  }): JournalEntry[] {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.from) {
      conditions.push("timestamp >= ?");
      values.push(params.from);
    }
    if (params.to) {
      conditions.push("timestamp <= ?");
      values.push(params.to);
    }
    if (params.category) {
      conditions.push("category = ?");
      values.push(params.category);
    }
    if (params.project) {
      conditions.push("project_id IN (SELECT id FROM projects WHERE name = ?)");
      values.push(params.project);
    }
    if (params.person) {
      conditions.push("people LIKE ?");
      values.push(`%${params.person}%`);
    }
    if (params.component) {
      conditions.push("component LIKE ?");
      values.push(`%${params.component}%`);
    }
    if (params.search) {
      const ftsQuery = this.buildFtsPrefixQuery(params.search);
      if (ftsQuery) {
        conditions.push("e.id IN (SELECT rowid FROM entries_fts WHERE entries_fts MATCH ?)");
        values.push(ftsQuery);
      }
    }

    const where = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";
    const limit = this.normalizeLimit(params.limit, JournalDB.DEFAULT_QUERY_LIMIT);

    const rows = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      ${where}
      ORDER BY e.timestamp DESC
      LIMIT ?
    `).all(...values, limit) as JournalEntryRow[];
    return rows.map(r => this.toJournalEntry(r));
  }

  semanticSearch(query: string, limit?: number): JournalEntry[] {
    const ftsQuery = this.buildFtsPrefixQuery(query);
    const maxResults = this.normalizeLimit(limit, JournalDB.DEFAULT_SEARCH_LIMIT);
    if (!ftsQuery) return [];
    try {
      const rows = this.db.prepare(`
        SELECT
          e.id,
          e.timestamp,
          e.category,
          p.name AS project,
          e.content,
          e.tags,
          e.source,
          e.people,
          e.refs,
          e.component
        FROM entries e
        LEFT JOIN projects p ON e.project_id = p.id
        JOIN entries_fts fts ON e.id = fts.rowid
        WHERE entries_fts MATCH ?
        ORDER BY fts.rank
        LIMIT ?
      `).all(ftsQuery, maxResults) as JournalEntryRow[];
      return rows.map(r => this.toJournalEntry(r));
    } catch (err) {
      if (!this.isExpectedFtsError(err)) {
        throw err;
      }
      const rows = this.db.prepare(`
        SELECT
          e.id,
          e.timestamp,
          e.category,
          p.name AS project,
          e.content,
          e.tags,
          e.source,
          e.people,
          e.refs,
          e.component
        FROM entries e
        LEFT JOIN projects p ON e.project_id = p.id
        WHERE content LIKE ? OR people LIKE ? OR refs LIKE ? OR component LIKE ? OR project_id IN (SELECT id FROM projects WHERE name LIKE ?)
        ORDER BY e.timestamp DESC LIMIT ?
      `).all(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, maxResults) as JournalEntryRow[];
      return rows.map(r => this.toJournalEntry(r));
    }
  }

  whoKnowsAbout(topic: string, limit?: number): { person: string; entries: number; lastActive: string; sample: string }[] {
    const ftsQuery = this.buildFtsPrefixQuery(topic);
    const maxResults = this.normalizeLimit(limit, JournalDB.DEFAULT_EXPERT_LIMIT);
    if (!ftsQuery) return [];
    try {
      const entries = this.db.prepare(`
        SELECT e.people, e.content, e.timestamp FROM entries e
        JOIN entries_fts fts ON e.id = fts.rowid
        WHERE entries_fts MATCH ? AND e.people IS NOT NULL AND e.people != ''
        ORDER BY e.timestamp DESC
        LIMIT 200
      `).all(ftsQuery) as { people: string; content: string; timestamp: string }[];
      return this.aggregatePeople(entries, maxResults);
    } catch (err) {
      if (!this.isExpectedFtsError(err)) {
        throw err;
      }
      const entries = this.db.prepare(`
        SELECT e.people, e.content, e.timestamp FROM entries e
        LEFT JOIN projects p ON e.project_id = p.id
        WHERE (e.content LIKE ? OR e.component LIKE ? OR p.name LIKE ?) AND e.people IS NOT NULL AND e.people != ''
        ORDER BY e.timestamp DESC LIMIT 200
      `).all(`%${topic}%`, `%${topic}%`, `%${topic}%`) as { people: string; content: string; timestamp: string }[];
      return this.aggregatePeople(entries, maxResults);
    }
  }

  private aggregatePeople(entries: { people: string; content: string; timestamp: string }[], limit: number) {
    const peopleMap = new Map<string, { count: number; lastActive: string; sample: string }>();
    for (const e of entries) {
      const people = e.people.split(",").map(p => p.trim()).filter(Boolean);
      for (const person of people) {
        const existing = peopleMap.get(person);
        if (!existing) {
          peopleMap.set(person, { count: 1, lastActive: e.timestamp, sample: e.content });
        } else {
          existing.count++;
          if (e.timestamp > existing.lastActive) {
            existing.lastActive = e.timestamp;
            existing.sample = e.content;
          }
        }
      }
    }
    return Array.from(peopleMap.entries())
      .map(([person, data]) => ({ person, entries: data.count, lastActive: data.lastActive, sample: data.sample }))
      .sort((a, b) => b.entries - a.entries)
      .slice(0, limit);
  }

  getSummary(date: string): { categories: Record<string, number>; projects: Record<string, number>; entries: JournalEntry[] } {
    const rows = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE date(e.timestamp) = date(?)
      ORDER BY e.timestamp ASC
    `).all(date) as JournalEntryRow[];
    const entries = rows.map(r => this.toJournalEntry(r));

    const categories: Record<string, number> = {};
    const projects: Record<string, number> = {};
    for (const e of entries) {
      categories[e.category] = (categories[e.category] || 0) + 1;
      if (e.project) {
        projects[e.project] = (projects[e.project] || 0) + 1;
      }
    }
    return { categories, projects, entries };
  }

  listProjects(): Project[] {
    return this.db
      .prepare("SELECT * FROM projects ORDER BY name")
      .all() as Project[];
  }

  createProject(name: string, description?: string): Project | null {
    const existing = this.db.prepare("SELECT id FROM projects WHERE name = ?").get(name) as { id: number } | undefined;
    if (existing) return null;
    const info = this.db.prepare("INSERT INTO projects (name, description) VALUES (?, ?)").run(name, description || null);
    return this.db.prepare("SELECT * FROM projects WHERE id = ?").get(info.lastInsertRowid) as Project;
  }

  editEntry(
    id: number,
    params: Partial<{
      content: string;
      category: string;
      project: string;
      tags: string[];
      people: string[];
      refs: string[];
      component: string;
      source: string;
    }>
  ): JournalEntry | null {
    const row = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component,
        e.project_id
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE e.id = ?
    `).get(id) as (JournalEntryRow & { project_id: number | null }) | undefined;
    if (!row) return null;

    const content = params.content ?? row.content;
    const category = params.category ?? row.category;
    const source = params.source ?? row.source;
    const projectName = params.project !== undefined ? (params.project || null) : row.project;
    const tagsStr = params.tags !== undefined ? (params.tags.length ? params.tags.join(",") : null) : row.tags;
    const peopleStr = params.people !== undefined ? (params.people.length ? params.people.join(",") : null) : row.people;
    const refsStr = params.refs !== undefined ? (params.refs.length ? params.refs.join(",") : null) : row.refs;
    const component = params.component !== undefined ? (params.component || null) : row.component;

    let projectId: number | null = row.project_id;
    if (params.project !== undefined) {
      projectId = params.project ? this.resolveProjectId(params.project) : null;
    }

    this.db.prepare(`
      UPDATE entries
      SET content = ?, category = ?, project_id = ?, tags = ?, source = ?, people = ?, refs = ?, component = ?
      WHERE id = ?
    `).run(content, category, projectId, tagsStr, source, peopleStr, refsStr, component, id);

    this.db.prepare("DELETE FROM entries_fts WHERE rowid = ?").run(id);
    this.db.prepare(`
      INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, content, projectName || "", tagsStr || "", peopleStr || "", refsStr || "", component || "");

    const updated = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE e.id = ?
    `).get(id) as JournalEntryRow;
    return this.toJournalEntry(updated);
  }

  getRelevantContext(params: {
    description: string;
    project?: string;
    component?: string;
  }): JournalEntry[] {
    const searchTerms = params.description
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    if (searchTerms.length === 0) return [];

    const ftsQuery = searchTerms.map((w) => `"${w}"*`).join(" OR ");
    let rows: JournalEntryRow[];
    try {
      rows = this.db.prepare(`
        SELECT
          e.id,
          e.timestamp,
          e.category,
          p.name AS project,
          e.content,
          e.tags,
          e.source,
          e.people,
          e.refs,
          e.component
        FROM entries e
        LEFT JOIN projects p ON e.project_id = p.id
        JOIN entries_fts fts ON e.id = fts.rowid
        WHERE entries_fts MATCH ?
        ORDER BY e.timestamp DESC
        LIMIT 100
      `).all(ftsQuery) as JournalEntryRow[];
    } catch (err) {
      if (!this.isExpectedFtsError(err)) throw err;
      const like = `%${params.description}%`;
      rows = this.db.prepare(`
        SELECT
          e.id,
          e.timestamp,
          e.category,
          p.name AS project,
          e.content,
          e.tags,
          e.source,
          e.people,
          e.refs,
          e.component
        FROM entries e
        LEFT JOIN projects p ON e.project_id = p.id
        WHERE e.content LIKE ? OR e.component LIKE ? OR p.name LIKE ?
        ORDER BY e.timestamp DESC
        LIMIT 100
      `).all(like, like, like) as JournalEntryRow[];
    }

    if (rows.length === 0) return [];

    const now = Date.now();
    const targetProject = params.project?.toLowerCase() ?? null;
    const targetComponent = params.component?.toLowerCase() ?? null;

    const scored = rows.map((row) => {
      const entry = this.toJournalEntry(row);
      const contentLower = entry.content.toLowerCase();
      const matchCount = searchTerms.filter((term) => contentLower.includes(term)).length;
      const keywordScore = matchCount * 3;

      const ageDays = (now - new Date(entry.timestamp.replace(" ", "T")).getTime()) / 86400000;
      const recencyScore = Math.max(0, (90 - ageDays) / 90) * 2;

      const projectScore =
        targetProject && entry.project?.toLowerCase() === targetProject ? 2 : 0;
      const componentScore =
        targetComponent && entry.component?.toLowerCase() === targetComponent ? 1.5 : 0;

      return { entry, score: keywordScore + recencyScore + projectScore + componentScore };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10).map((s) => s.entry);
  }

  deleteEntry(id: number): boolean {
    const doDelete = this.db.transaction((entryId: number) => {
      const info = this.db.prepare("DELETE FROM entries WHERE id = ?").run(entryId);
      if (info.changes > 0) {
        this.db.prepare("DELETE FROM entries_fts WHERE rowid = ?").run(entryId);
      }
      return info.changes > 0;
    });
    return doDelete(id);
  }

  exportAll(params?: { from?: string; to?: string; project?: string }): JournalEntry[] {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (params?.from) {
      conditions.push("e.timestamp >= ?");
      values.push(params.from);
    }
    if (params?.to) {
      conditions.push("e.timestamp <= ?");
      values.push(params.to);
    }
    if (params?.project) {
      conditions.push("p.name = ?");
      values.push(params.project);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = this.db.prepare(`
      SELECT
        e.id,
        e.timestamp,
        e.category,
        p.name AS project,
        e.content,
        e.tags,
        e.source,
        e.people,
        e.refs,
        e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      ${where}
      ORDER BY e.timestamp ASC
    `).all(...values) as JournalEntryRow[];
    return rows.map(r => this.toJournalEntry(r));
  }

  // ─── Pattern detection ──────────────────────────────────────────────────────

  private static readonly INSIGHTS_LOCAL_LIMIT = 200;

  private static readonly STOPWORDS = new Set([
    "this","that","with","from","have","been","were","they","will","when",
    "what","then","than","also","into","your","some","more","like","just",
    "there","their","these","would","could","should","which","where","while",
  ]);

  private extractTerms(text: string): Set<string> {
    const terms = new Set<string>();
    for (const word of text.toLowerCase().split(/[\s\W]+/)) {
      if (word.length >= 4 && !JournalDB.STOPWORDS.has(word)) {
        terms.add(word);
      }
    }
    return terms;
  }

  private recurringIssues(from: string, to: string, project?: string): RecurringIssue[] {
    const conditions = [
      "e.category = 'debugging'",
      "e.timestamp >= ?",
      "e.timestamp <= ?",
    ];
    const values: unknown[] = [from, to];
    if (project) {
      conditions.push("p.name = ?");
      values.push(project);
    }
    const rows = this.db.prepare(`
      SELECT e.id, e.timestamp, e.category, p.name AS project, e.content,
             e.tags, e.source, e.people, e.refs, e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE ${conditions.join(" AND ")}
      ORDER BY e.timestamp DESC
      LIMIT ${JournalDB.INSIGHTS_LOCAL_LIMIT}
    `).all(...values) as JournalEntryRow[];
    const entries = rows.map(r => this.toJournalEntry(r));

    // Group by (project, component) key, then cluster by shared terms
    const groups = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      const key = `${e.project ?? ""}///${e.component ?? ""}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    }

    const results: RecurringIssue[] = [];
    for (const [, groupEntries] of groups) {
      const termSets = groupEntries.map(e => this.extractTerms(e.content));
      // Cluster: union-find by ≥3 shared terms
      const clusterOf = groupEntries.map((_, i) => i);
      const find = (i: number): number => clusterOf[i] === i ? i : (clusterOf[i] = find(clusterOf[i]));
      for (let i = 0; i < groupEntries.length; i++) {
        for (let j = i + 1; j < groupEntries.length; j++) {
          let shared = 0;
          for (const t of termSets[i]) {
            if (termSets[j].has(t)) shared++;
            if (shared >= 3) break;
          }
          if (shared >= 3) clusterOf[find(i)] = find(j);
        }
      }
      // Gather clusters
      const clusters = new Map<number, JournalEntry[]>();
      for (let i = 0; i < groupEntries.length; i++) {
        const root = find(i);
        if (!clusters.has(root)) clusters.set(root, []);
        clusters.get(root)!.push(groupEntries[i]);
      }
      for (const cluster of clusters.values()) {
        if (cluster.length < 3) continue;
        cluster.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        const allRefs = cluster.flatMap(e => (e.refs ?? "").split(",").map(r => r.trim()).filter(Boolean));
        const uniqueRefs = [...new Set(allRefs)];
        const first = cluster[cluster.length - 1];
        const last = cluster[0];
        const e0 = cluster[0];
        const theme = e0.component
          ? `${e0.component}${e0.project ? ` (${e0.project})` : ""}`
          : e0.project ?? "general";
        results.push({
          theme,
          project: e0.project ?? null,
          component: e0.component ?? null,
          occurrences: cluster.length,
          firstSeen: first.timestamp,
          lastSeen: last.timestamp,
          refs: uniqueRefs,
          suggestion: `This issue has recurred ${cluster.length} times. Consider a systemic fix.`,
          entries: cluster.slice(0, 5),
        });
      }
    }

    results.sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
    return results;
  }

  private knowledgeSilos(from: string, to: string, project?: string): KnowledgeSilo[] {
    const conditions = [
      "e.people IS NOT NULL",
      "e.people != ''",
      "e.timestamp >= ?",
      "e.timestamp <= ?",
    ];
    const values: unknown[] = [from, to];
    if (project) {
      conditions.push("p.name = ?");
      values.push(project);
    }
    const rows = this.db.prepare(`
      SELECT e.id, e.timestamp, e.category, p.name AS project, e.content,
             e.tags, e.source, e.people, e.refs, e.component
      FROM entries e
      LEFT JOIN projects p ON e.project_id = p.id
      WHERE ${conditions.join(" AND ")}
      ORDER BY e.timestamp DESC
      LIMIT ${JournalDB.INSIGHTS_LOCAL_LIMIT}
    `).all(...values) as JournalEntryRow[];
    const entries = rows.map(r => this.toJournalEntry(r));

    const siloMap = new Map<string, { people: Set<string>; entryCount: number; lastActive: string; projectName: string; componentName: string | null }>();
    for (const e of entries) {
      const key = `${e.project ?? "null"}///${e.component ?? "null"}`;
      if (!siloMap.has(key)) {
        siloMap.set(key, { people: new Set(), entryCount: 0, lastActive: e.timestamp, projectName: e.project ?? "", componentName: e.component ?? null });
      }
      const silo = siloMap.get(key)!;
      silo.entryCount++;
      if (e.timestamp > silo.lastActive) silo.lastActive = e.timestamp;
      for (const p of (e.people ?? "").split(",").map(s => s.trim()).filter(Boolean)) {
        silo.people.add(p);
      }
    }

    const results: KnowledgeSilo[] = [];
    for (const silo of siloMap.values()) {
      if (silo.people.size === 0 || silo.people.size > 2) continue;
      const people = [...silo.people];
      const riskLevel: "high" | "medium" = silo.people.size === 1 ? "high" : "medium";
      const suggestion = riskLevel === "high"
        ? `Only ${people[0]} has context here. Consider pairing or documentation.`
        : `Only ${people[0]} and ${people[1]} know this area. Consider broadening knowledge.`;
      results.push({
        project: silo.projectName,
        component: silo.componentName,
        people,
        entryCount: silo.entryCount,
        lastActive: silo.lastActive,
        riskLevel,
        suggestion,
      });
    }

    results.sort((a, b) => b.entryCount - a.entryCount);
    return results;
  }

  private productivityPatterns(from: string, to: string, project?: string): ProductivityResult {
    const entries = this.query({ from, to, project, limit: JournalDB.INSIGHTS_LOCAL_LIMIT });

    // Group by date
    const byDay = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      const date = e.timestamp.replace(" ", "T").split("T")[0];
      if (!byDay.has(date)) byDay.set(date, []);
      byDay.get(date)!.push(e);
    }

    const workingDays = byDay.size;
    let deepWorkDays = 0;
    let fragmentedDays = 0;
    const byWeekday = new Map<string, { totalEntries: number; totalProjects: number; days: number }>();

    for (const [date, dayEntries] of byDay) {
      const uniqueProjects = new Set(dayEntries.map(e => e.project).filter(Boolean)).size;
      if (uniqueProjects <= 2) deepWorkDays++;
      if (uniqueProjects >= 4) fragmentedDays++;

      const weekday = new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
      if (!byWeekday.has(weekday)) byWeekday.set(weekday, { totalEntries: 0, totalProjects: 0, days: 0 });
      const wd = byWeekday.get(weekday)!;
      wd.totalEntries += dayEntries.length;
      wd.totalProjects += uniqueProjects;
      wd.days++;
    }

    // Most/least productive day
    let mostProductiveDay: { day: string; avgEntries: number; avgProjects: number } | null = null;
    let leastProductiveDay: { day: string; avgEntries: number; avgProjects: number } | null = null;
    for (const [day, stats] of byWeekday) {
      const avgEntries = stats.totalEntries / stats.days;
      const avgProjects = stats.totalProjects / stats.days;
      if (!mostProductiveDay || avgEntries > mostProductiveDay.avgEntries) {
        mostProductiveDay = { day, avgEntries, avgProjects };
      }
      if (!leastProductiveDay || avgEntries < leastProductiveDay.avgEntries) {
        leastProductiveDay = { day, avgEntries, avgProjects };
      }
    }

    // Hour histogram
    const hourCounts = new Array(24).fill(0) as number[];
    for (const e of entries) {
      const hourStr = e.timestamp.replace(" ", "T").split("T")[1]?.split(":")[0] ?? "0";
      const h = parseInt(hourStr, 10);
      if (h >= 0 && h < 24) hourCounts[h]++;
    }

    const peakHours = hourCounts
      .map((count, hour) => ({ hour, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(x => x.hour);

    // 3-hour rolling window for focusedHours
    let bestWindow = 0;
    let focusedStart = 0;
    for (let i = 0; i < 24; i++) {
      const total = hourCounts[i] + hourCounts[(i + 1) % 24] + hourCounts[(i + 2) % 24];
      if (total > bestWindow) { bestWindow = total; focusedStart = i; }
    }
    const focusedHours = [focusedStart, (focusedStart + 1) % 24, (focusedStart + 2) % 24];

    // scatteredHours: bottom 3 non-zero hours
    const scatteredHours = hourCounts
      .map((count, hour) => ({ hour, count }))
      .filter(x => x.count > 0)
      .sort((a, b) => a.count - b.count)
      .slice(0, 3)
      .map(x => x.hour);

    // Category breakdown
    const catCounts: Record<string, number> = {};
    for (const e of entries) {
      catCounts[e.category] = (catCounts[e.category] ?? 0) + 1;
    }
    const total = entries.length;
    const categoryBreakdown: Record<string, number> = {};
    for (const [cat, count] of Object.entries(catCounts)) {
      categoryBreakdown[cat] = count / total;
    }

    // Observations
    const observations: string[] = [];
    const avgEntriesPerDay = workingDays > 0 ? total / workingDays : 0;
    const avgProjectsPerDay = workingDays > 0 ? [...byDay.values()].reduce((sum, d) => sum + new Set(d.map(e => e.project).filter(Boolean)).size, 0) / workingDays : 0;
    const deepWorkPercentage = workingDays > 0 ? Math.round((deepWorkDays / workingDays) * 100) : 0;
    const fragmentedPercentage = workingDays > 0 ? Math.round((fragmentedDays / workingDays) * 100) : 0;

    // Most fragmented weekday
    let mostFragmentedDay = "";
    let maxFragProjects = 0;
    for (const [day, stats] of byWeekday) {
      const avg = stats.totalProjects / stats.days;
      if (avg > maxFragProjects) { maxFragProjects = avg; mostFragmentedDay = day; }
    }

    if (workingDays > 0 && fragmentedDays / workingDays > 0.3) {
      observations.push(`${mostFragmentedDay} tends to be your most fragmented day.`);
    }
    if (peakHours.length > 0 && peakHours[0] >= 6 && peakHours[0] <= 11) {
      observations.push(`Your peak productivity window is ${peakHours[0]}am–${Math.min(peakHours[0] + 2, 11)}am.`);
    } else if (peakHours.length > 0 && peakHours[0] >= 12 && peakHours[0] <= 17) {
      observations.push(`Your peak productivity window is around ${peakHours[0] - 12 === 0 ? 12 : peakHours[0] - 12}pm.`);
    }
    if (workingDays > 0 && deepWorkDays / workingDays > 0.4) {
      observations.push(`You have deep work days ${deepWorkPercentage}% of the time — well above average.`);
    }
    if ((categoryBreakdown["debugging"] ?? 0) > 0.3) {
      observations.push(`Over 30% of your entries are debugging — consider identifying systemic issues with get_insights recurring-issues.`);
    }
    if (observations.length < 3) {
      observations.push(`${total} entries logged across ${workingDays} working days.`);
    }

    return {
      window: { from, to, workingDays },
      metrics: {
        totalEntries: total,
        avgEntriesPerDay: Math.round(avgEntriesPerDay * 10) / 10,
        avgProjectsPerDay: Math.round(avgProjectsPerDay * 10) / 10,
        deepWorkDays,
        deepWorkPercentage,
        fragmentedDays,
        fragmentedPercentage,
      },
      timing: { mostProductiveDay, leastProductiveDay, peakHours, focusedHours, scatteredHours },
      categoryBreakdown,
      observations: observations.slice(0, 3),
    };
  }

  getInsights(params: InsightsParams): InsightsResult {
    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const from = params.from ?? thirtyDaysAgo.toISOString().replace("T", " ").slice(0, 19);
    const to = params.to ?? now.toISOString().replace("T", " ").slice(0, 19);

    // Count total entries in window
    let countQuery = "SELECT COUNT(*) as cnt FROM entries e LEFT JOIN projects p ON e.project_id = p.id WHERE e.timestamp >= ? AND e.timestamp <= ?";
    const countValues: unknown[] = [from, to];
    if (params.project) {
      countQuery += " AND p.name = ?";
      countValues.push(params.project);
    }
    const { cnt } = this.db.prepare(countQuery).get(...countValues) as { cnt: number };

    const base: InsightsResult = {
      type: params.type,
      generatedAt: now.toISOString(),
      window: { from, to, totalEntries: cnt },
      metadata: {
        entriesAnalyzed: cnt,
        minimumEntriesRequired: 20,
      },
    };

    if (cnt < 20) {
      return {
        ...base,
        metadata: {
          ...base.metadata,
          insufficientData: true,
          message: `Insufficient data (${cnt} entries found, need at least 20 for meaningful analysis)`,
        },
      };
    }

    const limitations: string[] = [];

    if (params.type === "recurring-issues" || params.type === "all") {
      base.recurringIssues = this.recurringIssues(from, to, params.project);
    }

    if (params.type === "knowledge-silos" || params.type === "all") {
      const silos = this.knowledgeSilos(from, to, params.project);
      base.knowledgeSilos = silos;
      // Check if any entry has a people field
      const hasPeople = (this.db.prepare(
        "SELECT COUNT(*) as cnt FROM entries e WHERE e.people IS NOT NULL AND e.people != '' AND e.timestamp >= ? AND e.timestamp <= ?"
      ).get(from, to) as { cnt: number }).cnt;
      if (hasPeople === 0) {
        limitations.push("Knowledge silo detection requires entries with the people field populated");
      }
      if (cnt >= JournalDB.INSIGHTS_LOCAL_LIMIT) {
        limitations.push(`Knowledge silo analysis capped at ${JournalDB.INSIGHTS_LOCAL_LIMIT} entries; some silos may be incomplete`);
      }
      limitations.push("Note: 'excluding the user themselves' is not applied — all named people in entries are counted");
    }

    if (params.type === "productivity" || params.type === "all") {
      const result = this.productivityPatterns(from, to, params.project);
      if (cnt >= JournalDB.INSIGHTS_LOCAL_LIMIT) {
        limitations.push(`Analysis capped at ${JournalDB.INSIGHTS_LOCAL_LIMIT} entries; some patterns may be incomplete`);
      }
      base.productivity = result;
    }

    if (limitations.length > 0) {
      base.metadata.limitations = [...new Set(limitations)];
    }

    return base;
  }
}
