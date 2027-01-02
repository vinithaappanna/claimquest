import React, { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Card, EmptyState, ErrorState, Loading } from "../components/ui";

const LABELS: Record<string, string> = {
  "worklist.create": "Worklist created",
  "worklist.delete": "Worklist deleted",
  "claims.export": "CSV export",
};
const FILTER_KEYS = ["search", "status", "payer_id", "category", "denial_code", "from", "to", "min_risk"];
const PAGE_SIZE = 25;

function describeFilters(filters: Record<string, unknown>, meta: any): string {
  const parts = FILTER_KEYS.filter((k) => filters[k] !== undefined && filters[k] !== null && filters[k] !== "").map((k) => {
    const v = String(filters[k]);
    if (k === "search") return `search "${v}"`;
    if (k === "status") return `status ${v}`;
    if (k === "payer_id") return `payer ${meta?.payers.find((p: any) => String(p.id) === v)?.name ?? `#${v}`}`;
    if (k === "category") return `category ${v}`;
    if (k === "denial_code") {
      const reason = meta?.denial_reasons.find((r: any) => r.code === v);
      return `reason ${v}${reason ? ` (${reason.description})` : ""}`;
    }
    if (k === "min_risk") return `denial risk at least ${Math.round(Number(v) * 1000) / 10}%`;
    return `service ${k} ${v}`;
  });
  return parts.join(", ") || "no filters (all claims)";
}

function summary(a: any): string {
  const d = a.detail || {};
  if (a.action === "claims.export")
    return `${(d.rows ?? 0).toLocaleString()} rows${d.capped ? " (capped at the export limit)" : ""}`;
  return `"${d.name ?? "unknown"}"`;
}

function claimsLink(filters: Record<string, unknown>): string {
  const params = new URLSearchParams();
  FILTER_KEYS.forEach((k) => {
    const v = filters[k];
    if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
  });
  const query = params.toString();
  return query ? `/claims?${query}` : "/claims";
}

export default function AuditPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawAction = searchParams.get("action") || "";
  const action = LABELS[rawAction] ? rawAction : "";
  const rawPage = Number(searchParams.get("page"));
  const page = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const [data, setData] = useState<any>(null);
  const [meta, setMeta] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const go = useCallback((nextAction: string, nextPage: number, replace = false) => {
    const params: Record<string, string> = {};
    if (nextAction) params.action = nextAction;
    if (nextPage > 1) params.page = String(nextPage);
    setSearchParams(params, { replace });
  }, [setSearchParams]);

  useEffect(() => {
    api.filters().then(setMeta).catch(() => {});
  }, []);

  const load = useCallback(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.auditLog(page, PAGE_SIZE, action)
      .then((result) => {
        if (!active) return;
        const last = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
        if (page > last) go(action, last, true);
        else { setData(result); setLoading(false); }
      })
      .catch((e) => { if (active) { setError(e.message); setLoading(false); } });
    return () => { active = false; };
  }, [action, page, go]);
  useEffect(load, [load]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="audit-page">
      <div className="page-head">
        <h2>Audit Log</h2>
        <p>Write actions by signed-in users: worklist changes and CSV exports. Analyst role only.</p>
      </div>
      <Card
        title="Recorded actions"
        subtitle="Entries hold filters and counts only, never claim rows. Demo-grade: not tamper-proof, not a compliance record."
      >
        <div className="filter-bar">
          <div className="field">
            <label htmlFor="audit-action">Action</label>
            <select id="audit-action" value={action} onChange={(e) => go(e.target.value, 1)}>
              <option value="">All actions</option>
              {Object.entries(LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        {loading ? (
          <Loading label="Loading audit log..." />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={action ? "No actions of this type yet" : "No actions recorded yet"}
            hint="Save a worklist or export a CSV from the Claims Explorer."
          />
        ) : (
          <>
            <p className="footnote">"Open these claims" applies the recorded filters to the current data. It is not a copy of what was exported.</p>
            <div style={{ overflowX: "auto" }}>
              <table className="data">
                <thead>
                  <tr><th>Time (UTC)</th><th>User</th><th>Action</th><th>Detail</th><th>Claims</th></tr>
                </thead>
                <tbody>
                  {data.items.map((a: any) => {
                    const filters = a.detail?.filters;
                    return (
                      <tr key={a.id}>
                        <td>{a.at.replace("T", " ").slice(0, 19)}</td>
                        <td>{a.actor} ({a.role})</td>
                        <td><strong>{LABELS[a.action] || a.action}</strong></td>
                        <td className="detail">
                          {summary(a)}
                          {filters ? `; ${describeFilters(filters, meta)}` : "; filters not recorded"}
                        </td>
                        <td>{filters ? <Link to={claimsLink(filters)}>Open these claims</Link> : "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span>Page {page} of {totalPages} · {data.total.toLocaleString()} actions</span>
              <button className="btn btn-secondary" disabled={page <= 1} onClick={() => go(action, page - 1)}>Previous</button>
              <button className="btn btn-secondary" disabled={page >= totalPages} onClick={() => go(action, page + 1)}>Next</button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
