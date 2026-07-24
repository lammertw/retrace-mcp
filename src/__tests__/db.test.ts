import { describe, it, expect, afterAll } from "vitest";
import { JournalDB } from "../db";
import Database from "better-sqlite3";
import path from "path";
import os from "os";
import fs from "fs";

function tmpDbPath(): string {
  return path.join(os.tmpdir(), `retrace-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
}

describe("JournalDB", () => {
  const dbPaths: string[] = [];

  function createDb(dbPath?: string): JournalDB {
    const p = dbPath || tmpDbPath();
    if (!dbPath) dbPaths.push(p);
    return new JournalDB(p);
  }

  afterAll(() => {
    for (const p of dbPaths) {
      try { fs.rmSync(p); } catch {}
      try { fs.rmSync(p + "-wal"); } catch {}
      try { fs.rmSync(p + "-shm"); } catch {}
    }
  });

  describe("schema", () => {
    it("creates v2 schema on fresh install", () => {
      const dbPath = tmpDbPath();
      dbPaths.push(dbPath);
      const db = new JournalDB(dbPath);

      const raw = new Database(dbPath);
      const version = raw.prepare("SELECT value FROM _meta WHERE key = 'schema_version'").get() as { value: string };
      expect(version.value).toBe("2");

      const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
      const tableNames = tables.map(t => t.name);
      expect(tableNames).toContain("projects");
      expect(tableNames).toContain("entries");
      expect(tableNames).toContain("_meta");

      const columns = raw.pragma("table_info(entries)") as { name: string }[];
      const colNames = columns.map(c => c.name);
      expect(colNames).toContain("project_id");

      raw.close();
    });
  });

  describe("logEntry", () => {
    it("creates entry and auto-creates project", () => {
      const db = createDb();
      const entry = db.logEntry({
        content: "Fixed caching bug in Redis layer",
        category: "debugging",
        project: "payment-service",
        tags: ["redis", "cache"],
        people: ["Marcus", "Sarah"],
        refs: ["MOB-1234"],
        component: "cache-layer",
      });

      expect(entry.id).toBe(1);
      expect(entry.content).toBe("Fixed caching bug in Redis layer");
      expect(entry.category).toBe("debugging");
      expect(entry.project).toBe("payment-service");
      expect(entry.tags).toBe("redis,cache");
      expect(entry.people).toBe("Marcus,Sarah");
      expect(entry.refs).toBe("MOB-1234");
      expect(entry.component).toBe("cache-layer");
    });

    it("creates entry without project", () => {
      const db = createDb();
      const entry = db.logEntry({
        content: "General research on MCP protocol",
      });

      expect(entry.id).toBe(1);
      expect(entry.project).toBeNull();
      expect(entry.category).toBe("general");
      expect(entry.source).toBe("agent");
    });

    it("reuses existing project", () => {
      const db = createDb();
      db.logEntry({ content: "First entry", project: "my-app" });
      db.logEntry({ content: "Second entry", project: "my-app" });

      const projects = db.listProjects();
      expect(projects).toHaveLength(1);
      expect(projects[0].name).toBe("my-app");
    });
  });

  describe("query", () => {
    it("filters by category", () => {
      const db = createDb();
      db.logEntry({ content: "Debugging session", category: "debugging" });
      db.logEntry({ content: "Code review", category: "reviewing" });

      const results = db.query({ category: "debugging" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toBe("Debugging session");
    });

    it("filters by project", () => {
      const db = createDb();
      db.logEntry({ content: "Work on A", project: "project-a" });
      db.logEntry({ content: "Work on B", project: "project-b" });

      const results = db.query({ project: "project-a" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toBe("Work on A");
    });

    it("filters by date range", () => {
      const db = createDb();
      db.logEntry({ content: "Old entry", timestamp: "2025-01-01 10:00:00" });
      db.logEntry({ content: "New entry", timestamp: "2025-06-15 10:00:00" });

      const results = db.query({ from: "2025-06-01", to: "2025-07-01" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toBe("New entry");
    });

    it("filters by person", () => {
      const db = createDb();
      db.logEntry({ content: "Paired with Marcus", people: ["Marcus"] });
      db.logEntry({ content: "Solo work" });

      const results = db.query({ person: "Marcus" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toBe("Paired with Marcus");
    });

    it("filters by component", () => {
      const db = createDb();
      db.logEntry({ content: "Auth fix", component: "auth-service" });
      db.logEntry({ content: "Cache fix", component: "cache-layer" });

      const results = db.query({ component: "auth-service" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toBe("Auth fix");
    });

    it("ignores empty search terms without throwing", () => {
      const db = createDb();
      db.logEntry({ content: "Entry one" });
      db.logEntry({ content: "Entry two" });

      const results = db.query({ search: "   " });
      expect(results).toHaveLength(2);
    });

    it("clamps limit to safe bounds", () => {
      const db = createDb();
      for (let i = 0; i < 5; i++) {
        db.logEntry({ content: `Entry ${i}` });
      }

      const zeroLimit = db.query({ limit: 0 });
      expect(zeroLimit).toHaveLength(1);

      const negativeLimit = db.query({ limit: -10 });
      expect(negativeLimit).toHaveLength(1);

      const highLimit = db.query({ limit: 9999 });
      expect(highLimit).toHaveLength(5);
    });
  });

  describe("FTS search", () => {
    it("finds entries by content keyword", () => {
      const db = createDb();
      db.logEntry({ content: "Implemented Redis caching for session data" });
      db.logEntry({ content: "Fixed login button alignment" });

      const results = db.query({ search: "Redis" });
      expect(results).toHaveLength(1);
      expect(results[0].content).toContain("Redis");
    });

    it("finds entries by people field", () => {
      const db = createDb();
      db.logEntry({ content: "Code review", people: ["Alexandra"] });
      db.logEntry({ content: "Solo debugging" });

      const results = db.query({ search: "Alexandra" });
      expect(results).toHaveLength(1);
      expect(results[0].people).toBe("Alexandra");
    });
  });

  describe("semanticSearch", () => {
    it("finds relevant entries via FTS ranking", () => {
      const db = createDb();
      db.logEntry({ content: "Optimized database query performance with indexes" });
      db.logEntry({ content: "Updated button color in CSS" });
      db.logEntry({ content: "Database migration added new column" });

      const results = db.semanticSearch("database performance");
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results[0].content).toContain("database");
    });

    it("returns empty results for whitespace-only query", () => {
      const db = createDb();
      db.logEntry({ content: "Any content" });
      const results = db.semanticSearch("   ");
      expect(results).toHaveLength(0);
    });
  });

  describe("whoKnowsAbout", () => {
    it("aggregates people by topic", () => {
      const db = createDb();
      db.logEntry({ content: "Redis caching implementation", people: ["Marcus"] });
      db.logEntry({ content: "Redis cluster setup", people: ["Marcus", "Sarah"] });
      db.logEntry({ content: "Unrelated work", people: ["Alex"] });

      const results = db.whoKnowsAbout("Redis");
      expect(results.length).toBeGreaterThanOrEqual(1);
      const marcus = results.find(r => r.person === "Marcus");
      expect(marcus).toBeDefined();
      expect(marcus!.entries).toBe(2);
    });

    it("returns empty results for whitespace-only topic", () => {
      const db = createDb();
      db.logEntry({ content: "Redis caching implementation", people: ["Marcus"] });
      const results = db.whoKnowsAbout("   ");
      expect(results).toHaveLength(0);
    });
  });

  describe("getSummary", () => {
    it("returns category and project counts for a date", () => {
      const db = createDb();
      db.logEntry({ content: "Morning coding", category: "coding", project: "app-a", timestamp: "2025-06-15 09:00:00" });
      db.logEntry({ content: "Afternoon review", category: "reviewing", project: "app-a", timestamp: "2025-06-15 14:00:00" });
      db.logEntry({ content: "Deploy fix", category: "deploying", project: "app-b", timestamp: "2025-06-15 16:00:00" });
      db.logEntry({ content: "Different day", category: "coding", timestamp: "2025-06-16 09:00:00" });

      const summary = db.getSummary("2025-06-15");
      expect(summary.entries).toHaveLength(3);
      expect(summary.categories["coding"]).toBe(1);
      expect(summary.categories["reviewing"]).toBe(1);
      expect(summary.categories["deploying"]).toBe(1);
      expect(summary.projects["app-a"]).toBe(2);
      expect(summary.projects["app-b"]).toBe(1);
    });
  });

  describe("deleteEntry", () => {
    it("deletes an entry by id", () => {
      const db = createDb();
      const entry = db.logEntry({ content: "To be deleted" });
      expect(db.query({})).toHaveLength(1);

      const deleted = db.deleteEntry(entry.id);
      expect(deleted).toBe(true);
      expect(db.query({})).toHaveLength(0);
    });

    it("returns false for non-existent id", () => {
      const db = createDb();
      const deleted = db.deleteEntry(999);
      expect(deleted).toBe(false);
    });
  });

  describe("v1 to v2 migration", () => {
    it("migrates v1 schema with project text column to v2 with projects table", () => {
      const dbPath = tmpDbPath();
      dbPaths.push(dbPath);

      // Create a v1 schema manually
      const raw = new Database(dbPath);
      raw.pragma("journal_mode = WAL");
      raw.exec(`
        CREATE TABLE entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          timestamp TEXT NOT NULL DEFAULT (datetime('now')),
          category TEXT NOT NULL DEFAULT 'general',
          project TEXT,
          content TEXT NOT NULL,
          tags TEXT,
          source TEXT NOT NULL DEFAULT 'manual',
          people TEXT,
          refs TEXT,
          component TEXT
        );
        CREATE INDEX idx_entries_timestamp ON entries(timestamp);
        CREATE INDEX idx_entries_category ON entries(category);
        CREATE VIRTUAL TABLE entries_fts USING fts5(
          content, project, tags, people, refs, component,
          content_rowid=id
        );
      `);

      // Insert v1 entries with project as text
      raw.prepare("INSERT INTO entries (content, project, category) VALUES (?, ?, ?)").run("Work on alpha", "alpha", "coding");
      raw.prepare("INSERT INTO entries (content, project, category) VALUES (?, ?, ?)").run("More alpha work", "alpha", "debugging");
      raw.prepare("INSERT INTO entries (content, project, category) VALUES (?, ?, ?)").run("Work on beta", "beta", "coding");
      raw.prepare("INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component) VALUES (?, ?, ?, ?, ?, ?, ?)").run(1, "Work on alpha", "alpha", "", "", "", "");
      raw.prepare("INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component) VALUES (?, ?, ?, ?, ?, ?, ?)").run(2, "More alpha work", "alpha", "", "", "", "");
      raw.prepare("INSERT INTO entries_fts (rowid, content, project, tags, people, refs, component) VALUES (?, ?, ?, ?, ?, ?, ?)").run(3, "Work on beta", "beta", "", "", "", "");
      raw.close();

      // Open with JournalDB — should trigger migration
      const db = new JournalDB(dbPath);

      // Verify migration happened
      const raw2 = new Database(dbPath);
      const version = raw2.prepare("SELECT value FROM _meta WHERE key = 'schema_version'").get() as { value: string };
      expect(version.value).toBe("2");

      // Projects table should exist with 2 projects
      const projects = raw2.prepare("SELECT * FROM projects ORDER BY name").all() as { id: number; name: string }[];
      expect(projects).toHaveLength(2);
      expect(projects[0].name).toBe("alpha");
      expect(projects[1].name).toBe("beta");

      // Component index should exist for upgraded databases too
      const componentIndex = raw2.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_entries_component'").get() as { name: string } | undefined;
      expect(componentIndex?.name).toBe("idx_entries_component");

      // Entries should have project_id linked
      const entries = raw2.prepare("SELECT * FROM entries ORDER BY id").all() as { id: number; project_id: number | null }[];
      expect(entries[0].project_id).toBe(projects[0].id); // alpha
      expect(entries[1].project_id).toBe(projects[0].id); // alpha
      expect(entries[2].project_id).toBe(projects[1].id); // beta

      raw2.close();

      // Verify JournalDB can query the migrated data
      const queryResults = db.query({ project: "alpha" });
      expect(queryResults).toHaveLength(2);
    });
  });
});
