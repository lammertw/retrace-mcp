import { JournalEntry, Project, InsightsParams, InsightsResult } from "./db.js";
import { JournalBackend } from "./backend.js";

/**
 * HTTP proxy backend — delegates all calls to the Retrace cloud API.
 * Activated when RETRACE_API_URL and RETRACE_API_TOKEN environment variables are set.
 */
export class ApiBackend implements JournalBackend {
  private readonly apiUrl: string;
  private readonly token: string;

  constructor(opts: { apiUrl: string; token: string }) {
    this.apiUrl = opts.apiUrl.replace(/\/$/, "");
    this.token = opts.token;
  }

  private async request<T>(path: string, method: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.apiUrl}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.token}`,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "(no body)");
      throw new Error(`Retrace API error ${res.status}: ${text}`);
    }
    return res.json() as Promise<T>;
  }

  async logEntry(params: {
    content: string;
    category?: string;
    project?: string;
    tags?: string[];
    source?: string;
    timestamp?: string;
    people?: string[];
    refs?: string[];
    component?: string;
  }): Promise<JournalEntry> {
    return this.request<JournalEntry>("/api/entries", "POST", params);
  }

  async query(params: {
    from?: string;
    to?: string;
    category?: string;
    project?: string;
    search?: string;
    person?: string;
    component?: string;
    limit?: number;
  }): Promise<JournalEntry[]> {
    const searchParams = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) searchParams.set(k, String(v));
    }
    return this.request<JournalEntry[]>(`/api/entries?${searchParams}`, "GET");
  }

  async semanticSearch(query: string, limit?: number): Promise<JournalEntry[]> {
    const searchParams = new URLSearchParams({ query });
    if (limit !== undefined) searchParams.set("limit", String(limit));
    return this.request<JournalEntry[]>(`/api/entries/search?${searchParams}`, "GET");
  }

  async whoKnowsAbout(topic: string, limit?: number): Promise<{ person: string; entries: number; lastActive: string; sample: string }[]> {
    const searchParams = new URLSearchParams({ topic });
    if (limit !== undefined) searchParams.set("limit", String(limit));
    return this.request<{ person: string; entries: number; lastActive: string; sample: string }[]>(
      `/api/entries/who-knows?${searchParams}`,
      "GET"
    );
  }

  async getSummary(date: string): Promise<{
    categories: Record<string, number>;
    projects: Record<string, number>;
    entries: JournalEntry[];
  }> {
    return this.request<{ categories: Record<string, number>; projects: Record<string, number>; entries: JournalEntry[] }>(
      `/api/entries/summary?date=${encodeURIComponent(date)}`,
      "GET"
    );
  }

  async listProjects(): Promise<Project[]> {
    return this.request<Project[]>("/api/projects", "GET");
  }

  async createProject(name: string, description?: string): Promise<Project | null> {
    try {
      return await this.request<Project>("/api/projects", "POST", { name, description });
    } catch (err) {
      if (err instanceof Error && err.message.includes("409")) return null;
      throw err;
    }
  }

  async editEntry(): Promise<JournalEntry | null> {
    throw new Error("edit_entry is not supported in API proxy mode. Connect to the cloud MCP endpoint instead.");
  }

  async getRelevantContext(params: {
    description: string;
    project?: string;
    component?: string;
  }): Promise<JournalEntry[]> {
    const candidates = await this.semanticSearch(params.description, 100);
    const searchTerms = params.description
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    if (searchTerms.length === 0) return [];

    const now = Date.now();
    const targetProject = params.project?.toLowerCase() ?? null;
    const targetComponent = params.component?.toLowerCase() ?? null;

    const scored = candidates.map((entry) => {
      const contentLower = entry.content.toLowerCase();
      const matchCount = searchTerms.filter((term) => contentLower.includes(term)).length;
      const keywordScore = matchCount * 3;
      const ageDays = (now - new Date(entry.timestamp.replace(" ", "T")).getTime()) / 86400000;
      const recencyScore = Math.max(0, (90 - ageDays) / 90) * 2;
      const projectScore = targetProject && entry.project?.toLowerCase() === targetProject ? 2 : 0;
      const componentScore = targetComponent && entry.component?.toLowerCase() === targetComponent ? 1.5 : 0;
      return { entry, score: keywordScore + recencyScore + projectScore + componentScore };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10).map((s) => s.entry);
  }

  async deleteEntry(id: number): Promise<boolean> {
    const res = await fetch(`${this.apiUrl}/api/entries/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${this.token}` },
    });
    return res.ok;
  }

  async getInsights(params: InsightsParams): Promise<InsightsResult> {
    return this.request<InsightsResult>("/api/entries/insights", "POST", params);
  }
}
