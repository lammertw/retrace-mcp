import Database from "better-sqlite3";
import path from "path";
import os from "os";
import fs from "fs";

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
    if (ftsCount < entryCount) {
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

  deleteEntry(id: number): boolean {
    const info = this.db.prepare("DELETE FROM entries WHERE id = ?").run(id);
    if (info.changes > 0) {
      this.db.prepare("DELETE FROM entries_fts WHERE rowid = ?").run(id);
    }
    return info.changes > 0;
  }
}
