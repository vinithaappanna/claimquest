export interface AppealDraft {
  template_version: string;
  checklist: string[];
  letter: string;
}

const BASE = "/api";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  return localStorage.getItem("cq_token");
}
export function setToken(token: string | null) {
  if (token) localStorage.setItem("cq_token", token);
  else localStorage.removeItem("cq_token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...options, headers });
  if (res.status === 401) {
    setToken(null);
    if (!path.startsWith("/auth/")) window.location.href = "/login";
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
    } catch {}
    throw new ApiError(res.status, detail);
  }
  return res.json() as Promise<T>;
}

export async function exportClaimsCsv(
  params: Record<string, string | number | undefined>
): Promise<{ rowCount: number | null; capped: boolean }> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  });
  const token = getToken();
  const res = await fetch(`${BASE}/claims/export?${qs}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (res.status === 401) {
    setToken(null);
    window.location.href = "/login";
    return { rowCount: null, capped: false };
  }
  if (!res.ok) throw new ApiError(res.status, `Export failed (${res.status})`);
  const rowCount = Number(res.headers.get("X-Export-Row-Count")) || null;
  const capped = res.headers.get("X-Export-Capped") === "true";
  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^";]+)/);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = match ? match[1] : "claimquest-claims.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { rowCount, capped };
}

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; user: { username: string; role: string } }>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  me: () => request<{ username: string; role: string }>("/auth/me"),
  filters: () => request<any>("/meta/filters"),
  dashboardSummary: (from?: string, to?: string) =>
    request<any>(`/dashboard/summary${from && to ? `?from=${from}&to=${to}` : ""}`),
  dashboardTrend: () => request<any[]>("/dashboard/trend"),
  claims: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])
    ).toString();
    return request<any>(`/claims?${qs}`);
  },
  auditLog: (page: number, limit: number, action?: string) =>
    request<any>(`/audit?page=${page}&limit=${limit}${action ? `&action=${action}` : ""}`),
  worklists: () => request<any>("/worklists"),
  createWorklist: (name: string, filters: Record<string, unknown>) =>
    request<any>("/worklists", { method: "POST", body: JSON.stringify({ name, filters }) }),
  deleteWorklist: (id: number) => request<any>(`/worklists/${id}`, { method: "DELETE" }),
  claimDetail: (claimNumber: string) => request<any>(`/claims/${encodeURIComponent(claimNumber)}`),
  appealDraft: (claimNumber: string) =>
    request<AppealDraft>(`/claims/${encodeURIComponent(claimNumber)}/appeal-draft`),
  digestPreview: (month = "") => request<any>(`/digest/preview${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  denialsSummary: (query = "") => request<any>(`/denials/summary${query ? `?${query}` : ""}`),
  payerScorecard: () => request<any>("/payers/scorecard"),
  payerDetail: (id: number) => request<any>(`/payers/${id}`),
  predictionsSummary: () => request<any>("/predictions/summary"),
  predictionThreshold: (t: number) => request<any>(`/predictions/threshold?threshold=${t}`),
  highRisk: (limit = 20, scope: "open" | "history" = "open", filters?: { page: number; payerId: string; minRisk?: number }) => {
    const qs = new URLSearchParams({ limit: String(limit), scope });
    if (filters) {
      qs.set("page", String(filters.page));
      if (filters.payerId) qs.set("payer_id", filters.payerId);
      if (filters.minRisk !== undefined) qs.set("min_risk", String(filters.minRisk));
    }
    return request<any>(`/predictions/high-risk?${qs}`);
  },
  simulate: (reductions: Record<string, number>) =>
    request<any>("/simulator", { method: "POST", body: JSON.stringify({ reductions }) }),
  assistantSuggestions: () => request<{ questions: string[] }>("/assistant/suggestions"),
  ask: (question: string, context?: { last_intent?: string | null; payer?: string | null } | null) =>
    request<any>("/assistant", { method: "POST", body: JSON.stringify({ question, context: context ?? undefined }) }),
  insights: () => request<any>("/insights"),
};
