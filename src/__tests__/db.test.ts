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

    it("migrates v1 database (project TEXT column, no FTS) to v2 without crashing", () => {
      const dbPath = tmpDbPath();
      dbPaths.push(dbPath);

      // Simulate a v1 database: entries table with 'project' TEXT, no _meta, no entries_fts
      const raw = new Database(dbPath);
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
        INSERT INTO entries (content, project) VALUES ('old entry', 'legacy-project');
      `);
      raw.close();

      // Opening JournalDB must not throw even though entries_fts doesn't exist yet
      expect(() => new JournalDB(dbPath)).not.toThrow();

      // After migration: FTS should exist and be queryable
      const db = new JournalDB(dbPath);
      const results = db.semanticSearch("legacy");
      expect(results.length).toBeGreaterThan(0);
      expect(results[0].project).toBe("legacy-project");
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

  describe("createProject", () => {
    it("creates a new project", () => {
      const db = createDb();
      const project = db.createProject("billing-service", "Payment billing");
      expect(project).not.toBeNull();
      expect(project!.name).toBe("billing-service");
      expect(project!.description).toBe("Payment billing");
    });

    it("returns null when project already exists", () => {
      const db = createDb();
      db.createProject("billing-service");
      expect(db.createProject("billing-service")).toBeNull();
    });
  });

  describe("editEntry", () => {
    it("updates provided fields and refreshes search index", () => {
      const db = createDb();
      const entry = db.logEntry({
        content: "Initial content",
        category: "coding",
        project: "alpha",
        tags: ["old"],
      });

      const updated = db.editEntry(entry.id, {
        content: "Updated Redis caching fix",
        tags: ["redis", "cache"],
      });

      expect(updated).not.toBeNull();
      expect(updated!.content).toBe("Updated Redis caching fix");
      expect(updated!.tags).toBe("redis,cache");
      expect(updated!.project).toBe("alpha");

      const recalled = db.semanticSearch("Redis caching");
      expect(recalled.some((e) => e.id === entry.id)).toBe(true);
    });

    it("returns null for missing entry", () => {
      const db = createDb();
      expect(db.editEntry(999, { content: "nope" })).toBeNull();
    });
  });

  describe("getRelevantContext", () => {
    it("returns scored entries matching the description", () => {
      const db = createDb();
      db.logEntry({
        content: "Fixed Redis TTL misconfiguration in mobile cache layer",
        project: "forbes-mobile",
        component: "cache-layer",
        timestamp: "2025-07-01 10:00:00",
      });
      db.logEntry({
        content: "Unrelated meeting notes",
        timestamp: "2025-07-02 10:00:00",
      });

      const results = db.getRelevantContext({
        description: "caching bug in mobile app",
        project: "forbes-mobile",
        component: "cache-layer",
      });

      expect(results.length).toBeGreaterThan(0);
      expect(results[0].content).toContain("Redis TTL");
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

  describe("exportAll", () => {
    it("returns all entries with no limit", () => {
      const db = createDb();
      for (let i = 0; i < 5; i++) {
        db.logEntry({ content: `Entry ${i}` });
      }
      const entries = db.exportAll();
      expect(entries).toHaveLength(5);
    });

    it("returns entries ordered ascending by timestamp", () => {
      const db = createDb();
      db.logEntry({ content: "Later entry", timestamp: "2025-06-15 14:00:00" });
      db.logEntry({ content: "Earlier entry", timestamp: "2025-06-15 09:00:00" });

      const entries = db.exportAll();
      expect(entries[0].content).toBe("Earlier entry");
      expect(entries[1].content).toBe("Later entry");
    });

    it("filters by from date", () => {
      const db = createDb();
      db.logEntry({ content: "Old", timestamp: "2025-01-01 10:00:00" });
      db.logEntry({ content: "New", timestamp: "2025-06-15 10:00:00" });

      const entries = db.exportAll({ from: "2025-06-01" });
      expect(entries).toHaveLength(1);
      expect(entries[0].content).toBe("New");
    });

    it("filters by to date", () => {
      const db = createDb();
      db.logEntry({ content: "Old", timestamp: "2025-01-01 10:00:00" });
      db.logEntry({ content: "New", timestamp: "2025-06-15 10:00:00" });

      const entries = db.exportAll({ to: "2025-03-01" });
      expect(entries).toHaveLength(1);
      expect(entries[0].content).toBe("Old");
    });

    it("filters by project", () => {
      const db = createDb();
      db.logEntry({ content: "Alpha work", project: "alpha" });
      db.logEntry({ content: "Beta work", project: "beta" });
      db.logEntry({ content: "No project" });

      const entries = db.exportAll({ project: "alpha" });
      expect(entries).toHaveLength(1);
      expect(entries[0].content).toBe("Alpha work");
    });

    it("returns empty array when no entries match", () => {
      const db = createDb();
      db.logEntry({ content: "Some entry", timestamp: "2025-01-01 10:00:00" });

      const entries = db.exportAll({ from: "2025-12-01" });
      expect(entries).toHaveLength(0);
    });

    it("returns all fields correctly", () => {
      const db = createDb();
      db.logEntry({
        content: "Full entry",
        category: "debugging",
        project: "my-app",
        tags: ["tag1", "tag2"],
        people: ["Alice"],
        refs: ["JIRA-1"],
        component: "auth",
        source: "agent",
      });

      const entries = db.exportAll();
      expect(entries).toHaveLength(1);
      const e = entries[0];
      expect(e.content).toBe("Full entry");
      expect(e.category).toBe("debugging");
      expect(e.project).toBe("my-app");
      expect(e.tags).toBe("tag1,tag2");
      expect(e.people).toBe("Alice");
      expect(e.refs).toBe("JIRA-1");
      expect(e.component).toBe("auth");
    });

    it("exports more entries than MAX_LIMIT", () => {
      const db = createDb();
      // Add more entries than the 200 query limit
      for (let i = 0; i < 205; i++) {
        db.logEntry({ content: `Entry ${i}` });
      }
      const entries = db.exportAll();
      expect(entries).toHaveLength(205);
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

  describe("getInsights", () => {
    // Helper: seed n entries spread across the last 28 days
    function seedEntries(db: JournalDB, n: number, overrides: Record<string, unknown> = {}) {
      const now = new Date();
      for (let i = 0; i < n; i++) {
        const ts = new Date(now.getTime() - ((n - 1 - i) * 24 * 60 * 60 * 1000 * 28) / Math.max(n - 1, 1));
        db.logEntry({
          content: `Filler entry number ${i} about general work`,
          category: "general",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
          ...overrides,
        } as Parameters<JournalDB["logEntry"]>[0]);
      }
    }

    it("returns insufficient data when fewer than 20 entries", () => {
      const db = createDb();
      seedEntries(db, 5);
      const result = db.getInsights({ type: "all" });
      expect(result.metadata.insufficientData).toBe(true);
      expect(result.metadata.message).toContain("Insufficient data");
      expect(result.metadata.message).toContain("5");
      expect(result.recurringIssues).toBeUndefined();
      expect(result.knowledgeSilos).toBeUndefined();
      expect(result.productivity).toBeUndefined();
    });

    it("window field is populated in response", () => {
      const db = createDb();
      seedEntries(db, 25);
      const result = db.getInsights({ type: "productivity" });
      expect(result.window.from).toBeTruthy();
      expect(result.window.to).toBeTruthy();
      expect(result.window.totalEntries).toBe(25);
    });

    it("recurring-issues: groups 4 similar Redis debugging entries", () => {
      const db = createDb();
      seedEntries(db, 16);
      const now = new Date();
      for (let i = 0; i < 4; i++) {
        const ts = new Date(now.getTime() - (20 - i * 3) * 24 * 60 * 60 * 1000);
        db.logEntry({
          content: "Redis cache TTL misconfiguration causing stale responses in production",
          category: "debugging",
          project: "payment-service",
          component: "cache-layer",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
        });
      }
      const result = db.getInsights({ type: "recurring-issues" });
      expect(result.recurringIssues).toBeDefined();
      expect(result.recurringIssues!.length).toBeGreaterThanOrEqual(1);
      expect(result.recurringIssues![0].occurrences).toBeGreaterThanOrEqual(3);
      expect(result.recurringIssues![0].project).toBe("payment-service");
      expect(result.recurringIssues![0].component).toBe("cache-layer");
      expect(result.recurringIssues![0].suggestion.length).toBeGreaterThan(0);
    });

    it("recurring-issues: groups 3 similar auth-token debugging entries", () => {
      const db = createDb();
      seedEntries(db, 17);
      const now = new Date();
      for (let i = 0; i < 3; i++) {
        const ts = new Date(now.getTime() - (25 - i * 7) * 24 * 60 * 60 * 1000);
        db.logEntry({
          content: "Auth token expiry refresh failing during long session not working correctly",
          category: "debugging",
          project: "auth-service",
          component: "token-refresh",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
        });
      }
      const result = db.getInsights({ type: "recurring-issues" });
      expect(result.recurringIssues).toBeDefined();
      expect(result.recurringIssues!.length).toBeGreaterThanOrEqual(1);
      expect(result.recurringIssues![0].occurrences).toBeGreaterThanOrEqual(3);
    });

    it("recurring-issues: does not flag groups with fewer than 3 entries", () => {
      const db = createDb();
      seedEntries(db, 20);
      const now = new Date();
      for (let i = 0; i < 2; i++) {
        const ts = new Date(now.getTime() - (5 + i) * 24 * 60 * 60 * 1000);
        db.logEntry({ content: "Redis cache failure unique issue", category: "debugging", project: "my-app", timestamp: ts.toISOString().replace("T", " ").slice(0, 19) });
      }
      const result = db.getInsights({ type: "recurring-issues" });
      expect(result.recurringIssues).toEqual([]);
    });

    it("recurring-issues: returns empty array when no debugging entries exist", () => {
      const db = createDb();
      seedEntries(db, 20, { category: "coding" });
      const result = db.getInsights({ type: "recurring-issues" });
      expect(result.recurringIssues).toEqual([]);
    });

    it("knowledge-silos: flags component with 1 person as high risk", () => {
      const db = createDb();
      seedEntries(db, 12);
      const now = new Date();
      for (let i = 0; i < 10; i++) {
        const ts = new Date(now.getTime() - (25 - i) * 24 * 60 * 60 * 1000);
        db.logEntry({
          content: `Payment service stripe work item ${i}`,
          people: ["Marcus"],
          project: "payment-service",
          component: "stripe",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
        });
      }
      const result = db.getInsights({ type: "knowledge-silos" });
      expect(result.knowledgeSilos).toBeDefined();
      const ps = result.knowledgeSilos!.find(s => s.project === "payment-service");
      expect(ps).toBeDefined();
      expect(ps!.riskLevel).toBe("high");
      expect(ps!.people).toContain("Marcus");
    });

    it("knowledge-silos: flags component with 2 people as medium risk", () => {
      const db = createDb();
      seedEntries(db, 12);
      const now = new Date();
      for (let i = 0; i < 10; i++) {
        const ts = new Date(now.getTime() - (25 - i) * 24 * 60 * 60 * 1000);
        db.logEntry({
          content: `Auth service oauth work ${i}`,
          people: ["Alice", "Bob"],
          project: "auth-service",
          component: "oauth",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
        });
      }
      const result = db.getInsights({ type: "knowledge-silos" });
      expect(result.knowledgeSilos).toBeDefined();
      const auth = result.knowledgeSilos!.find(s => s.project === "auth-service");
      expect(auth).toBeDefined();
      expect(auth!.riskLevel).toBe("medium");
    });

    it("knowledge-silos: does not flag component with 3+ people", () => {
      const db = createDb();
      seedEntries(db, 20);
      const now = new Date();
      for (let i = 0; i < 5; i++) {
        const ts = new Date(now.getTime() - (10 - i) * 24 * 60 * 60 * 1000);
        db.logEntry({
          content: `Distributed work on infra ${i}`,
          people: ["Alice", "Bob", "Carol"],
          project: "infra",
          component: "networking",
          timestamp: ts.toISOString().replace("T", " ").slice(0, 19),
        });
      }
      const result = db.getInsights({ type: "knowledge-silos" });
      const infra = result.knowledgeSilos?.find(s => s.project === "infra" && s.component === "networking");
      expect(infra).toBeUndefined();
    });

    it("knowledge-silos: notes missing people field in limitations", () => {
      const db = createDb();
      seedEntries(db, 22); // no people field in seedEntries
      const result = db.getInsights({ type: "knowledge-silos" });
      expect(result.metadata.limitations).toBeDefined();
      expect(result.metadata.limitations!.some(l => l.toLowerCase().includes("people"))).toBe(true);
    });

    it("productivity: computes daily metrics correctly", () => {
      const db = createDb();
      const now = new Date();
      for (let d = 0; d < 5; d++) {
        const day = new Date(now.getTime() - (20 - d * 2) * 24 * 60 * 60 * 1000);
        const dayStr = day.toISOString().replace("T", " ").slice(0, 10);
        for (let i = 0; i < 5; i++) {
          db.logEntry({ content: `Work day ${d} item ${i}`, timestamp: `${dayStr} 0${i + 9}:00:00` });
        }
      }
      const result = db.getInsights({ type: "productivity" });
      expect(result.productivity).toBeDefined();
      expect(result.productivity!.metrics.totalEntries).toBe(25);
      expect(result.productivity!.window.workingDays).toBe(5);
      const breakdown = result.productivity!.categoryBreakdown;
      const total = Object.values(breakdown).reduce((s, v) => s + v, 0);
      expect(total).toBeCloseTo(1.0, 1);
      expect(result.productivity!.observations.length).toBeGreaterThanOrEqual(1);
      expect(result.productivity!.timing.mostProductiveDay).not.toBeNull();
      expect(result.productivity!.timing.leastProductiveDay).not.toBeNull();
    });

    it("productivity: identifies deep work day (≤2 projects)", () => {
      const db = createDb();
      const now = new Date();
      for (let d = 0; d < 5; d++) {
        const day = new Date(now.getTime() - (20 - d * 2) * 24 * 60 * 60 * 1000);
        const dayStr = day.toISOString().replace("T", " ").slice(0, 10);
        for (let i = 0; i < 5; i++) {
          db.logEntry({ content: `Deep coding ${d}-${i}`, project: "single-project", timestamp: `${dayStr} 09:0${i}:00` });
        }
      }
      const result = db.getInsights({ type: "productivity" });
      expect(result.productivity!.metrics.deepWorkDays).toBeGreaterThanOrEqual(1);
    });

    it("productivity: identifies fragmented day (≥4 projects)", () => {
      const db = createDb();
      seedEntries(db, 16);
      const now = new Date();
      const day = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
      const dayStr = day.toISOString().replace("T", " ").slice(0, 10);
      const projects = ["proj-a", "proj-b", "proj-c", "proj-d", "proj-e"];
      for (const proj of projects) {
        for (let i = 0; i < 4; i++) {
          db.logEntry({ content: `Work on ${proj}`, project: proj, timestamp: `${dayStr} 0${i + 9}:00:00` });
        }
      }
      const result = db.getInsights({ type: "productivity" });
      expect(result.productivity!.metrics.fragmentedDays).toBeGreaterThanOrEqual(1);
    });

    it("productivity: identifies peak hours", () => {
      const db = createDb();
      const now = new Date();
      for (let i = 0; i < 25; i++) {
        const h = 9 + (i % 3); // hours 9, 10, 11
        const day = new Date(now.getTime() - (20 - Math.floor(i / 5)) * 24 * 60 * 60 * 1000);
        const dayStr = day.toISOString().replace("T", " ").slice(0, 10);
        db.logEntry({ content: `Morning entry ${i}`, timestamp: `${dayStr} ${String(h).padStart(2, "0")}:00:00` });
      }
      const result = db.getInsights({ type: "productivity" });
      expect([9, 10, 11]).toContain(result.productivity!.timing.peakHours[0]);
    });

    it("productivity: category breakdown matches actual distribution", () => {
      const db = createDb();
      const now = new Date();
      // 10 coding (2 days x 5), 5 debugging, 5 reviewing = 20 total
      for (let d = 0; d < 2; d++) {
        const day = new Date(now.getTime() - (18 - d * 2) * 24 * 60 * 60 * 1000);
        const dayStr = day.toISOString().replace("T", " ").slice(0, 10);
        for (let i = 0; i < 5; i++) {
          db.logEntry({ content: `Coding task ${d}-${i}`, category: "coding", timestamp: `${dayStr} 09:00:00` });
        }
      }
      const now2 = new Date();
      const day5 = new Date(now2.getTime() - 2 * 24 * 60 * 60 * 1000);
      const d5Str = day5.toISOString().replace("T", " ").slice(0, 10);
      for (let j = 0; j < 5; j++) {
        db.logEntry({ content: `Debug ${j}`, category: "debugging", timestamp: `${d5Str} 09:0${j}:00` });
        db.logEntry({ content: `Review ${j}`, category: "reviewing", timestamp: `${d5Str} 14:0${j}:00` });
      }
      const result = db.getInsights({ type: "productivity" });
      const bd = result.productivity!.categoryBreakdown;
      expect(bd["coding"]).toBeCloseTo(0.5, 1);
      expect(bd["debugging"]).toBeCloseTo(0.25, 1);
      expect(bd["reviewing"]).toBeCloseTo(0.25, 1);
    });

    it("type: all returns all three sections", () => {
      const db = createDb();
      seedEntries(db, 20);
      const now = new Date();
      for (let i = 0; i < 5; i++) {
        const ts = new Date(now.getTime() - (10 - i) * 24 * 60 * 60 * 1000);
        db.logEntry({ content: `Extra entry with people ${i}`, people: ["Charlie"], project: "side-project", timestamp: ts.toISOString().replace("T", " ").slice(0, 19) });
      }
      const result = db.getInsights({ type: "all" });
      expect(Array.isArray(result.recurringIssues)).toBe(true);
      expect(Array.isArray(result.knowledgeSilos)).toBe(true);
      expect(result.productivity).toBeDefined();
      expect(result.productivity!.metrics).toBeDefined();
    });

    it("project filter scopes results to specified project", () => {
      const db = createDb();
      const now = new Date();
      for (let i = 0; i < 25; i++) {
        const ts = new Date(now.getTime() - (25 - i) * 24 * 60 * 60 * 1000);
        db.logEntry({ content: `Project A entry ${i}`, project: "project-a", timestamp: ts.toISOString().replace("T", " ").slice(0, 19) });
        db.logEntry({ content: `Project B entry ${i}`, project: "project-b", timestamp: ts.toISOString().replace("T", " ").slice(0, 19) });
      }
      const result = db.getInsights({ type: "productivity", project: "project-a" });
      expect(result.productivity).toBeDefined();
      expect(result.productivity!.metrics.totalEntries).toBeLessThanOrEqual(25);
    });
  });
});
