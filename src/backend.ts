import { JournalEntry, Project, InsightsParams, InsightsResult } from "./db.js";

export interface JournalBackend {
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
  }): Promise<JournalEntry>;

  query(params: {
    from?: string;
    to?: string;
    category?: string;
    project?: string;
    search?: string;
    person?: string;
    component?: string;
    limit?: number;
  }): Promise<JournalEntry[]>;

  semanticSearch(query: string, limit?: number): Promise<JournalEntry[]>;

  whoKnowsAbout(topic: string, limit?: number): Promise<{ person: string; entries: number; lastActive: string; sample: string }[]>;

  getSummary(date: string): Promise<{
    categories: Record<string, number>;
    projects: Record<string, number>;
    entries: JournalEntry[];
  }>;

  listProjects(): Promise<Project[]>;

  createProject(name: string, description?: string): Promise<Project | null>;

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
  ): Promise<JournalEntry | null>;

  getRelevantContext(params: {
    description: string;
    project?: string;
    component?: string;
  }): Promise<JournalEntry[]>;

  deleteEntry(id: number): Promise<boolean>;

  getInsights(params: InsightsParams): Promise<InsightsResult>;
}
