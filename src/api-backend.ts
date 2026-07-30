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
