import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { Card, EmptyState, ErrorState, Loading } from "../components/ui";

const LABELS: Record<string, string> = {
  "worklist.create": "Worklist created",
  "worklist.delete": "Worklist deleted",
  "claims.export": "CSV export",
};

function describe(a: any): string {
  const d = a.detail || {};
  if (a.action === "claims.export") {
    const f = Object.entries(d.filters || {}).map(([k, v]) => `${k}=${v}`).join(", ") || "no filters";
    return `${(d.rows ?? 0).toLocaleString()} rows${d.capped ? " (capped at the export limit)" : ""}; ${f}`;
  }
  if (a.action === "worklist.create") {
    const f = Object.entries(d.filters || {}).map(([k, v]) => `${k}=${v}`).join(", ") || "no filters";
    return `"${d.name}"; ${f}`;
  }
  if (a.action === "worklist.delete") return `"${d.name ?? "unknown"}" (id ${d.worklist_id})`;
  return JSON.stringify(d);
}

export default function AuditPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api.auditLog(100).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  if (loading) return <Loading label="Loading audit log..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div>
      <div className="page-head">
        <h2>Audit Log</h2>
        <p>Write actions by signed-in users: worklist changes and CSV exports. Analyst role only.</p>
      </div>
      <Card
        title="Recent actions"
        subtitle={`Showing ${data.items.length} of ${data.total.toLocaleString()}. Entries hold filters and counts only, never claim rows. Demo-grade: not tamper-proof, not a compliance record.`}
      >
        {data.items.length === 0 ? (
          <EmptyState title="No actions recorded yet" hint="Save a worklist or export a CSV from the Claims Explorer." />
        ) : (
          <table className="data">
            <thead>
              <tr><th>Time (UTC)</th><th>User</th><th>Role</th><th>Action</th><th>Detail</th></tr>
            </thead>
            <tbody>
              {data.items.map((a: any) => (
                <tr key={a.id}>
                  <td>{a.at.replace("T", " ").slice(0, 19)}</td>
                  <td>{a.actor}</td>
                  <td>{a.role}</td>
                  <td>{LABELS[a.action] || a.action}</td>
                  <td style={{ fontSize: 12.5, color: "#5b6b7f" }}>{describe(a)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
