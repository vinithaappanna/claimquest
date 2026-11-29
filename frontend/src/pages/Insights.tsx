import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

export default function InsightsPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .insights()
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  if (loading) return <Loading label="Loading product insights..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return null;

  const p = data.product;
  const b = data.business;
  const funnelSteps = [
    { label: "View dashboard", users: p.funnel.dashboard },
    { label: "Explore claims", users: p.funnel.claims_explorer },
    { label: "Review risk predictions", users: p.funnel.risk_predictions },
    { label: "Run simulator", users: p.funnel.simulator },
  ];

  return (
    <div>
      <div className="page-head">
        <h2>Product Insights</h2>
        <p>{data.note}</p>
      </div>

      <div className="kpi-grid">
        <KpiCard label="Weekly active users" value={String(p.wau)} sub={`${p.total_users} total users · ${p.accounts} accounts`} delta={p.wau_change} />
        <KpiCard label="Denial rate (outcome KPI)" value={fmtPct(b.denial_rate)} sub="business outcome the product targets" delta={b.denial_rate_delta} invert />
        <KpiCard label="Reimbursement tracked" value={fmtMoney(b.total_paid)} sub="in the connected dataset" />
        <KpiCard label="Avg processing time" value={`${b.avg_processing_days} days`} delta={b.avg_processing_delta} invert />
      </div>

      <div className="grid-2">
        <Card title="Feature adoption" subtitle="Share of users who used each feature at least once">
          <Plot
            height={320}
            data={[
              {
                y: p.adoption.map((a: any) => a.feature.replace(/_/g, " ")).reverse(),
                x: p.adoption.map((a: any) => a.adoption_rate).reverse(),
                type: "bar",
                orientation: "h",
                marker: { color: TRACE_COLORS.primary },
              },
            ]}
            layout={{ xaxis: { tickformat: ".0%" }, showlegend: false, margin: { l: 150, r: 24, t: 10, b: 40 } }}
          />
        </Card>

        <Card title="Adoption funnel" subtitle="Dashboard → explorer → risk → simulator">
          <Plot
            height={320}
            data={[
              {
                type: "funnel",
                y: funnelSteps.map((s) => s.label),
                x: funnelSteps.map((s) => s.users),
                marker: { color: [TRACE_COLORS.secondary, TRACE_COLORS.primary, TRACE_COLORS.accent, TRACE_COLORS.warning] },
                textinfo: "value+percent initial",
              },
            ]}
            layout={{ showlegend: false }}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Assistant adoption" subtitle="Monthly distinct users of the AI assistant (fastest-growing feature)">
          <Plot
            height={300}
            data={[
              {
                x: p.assistant_monthly_users.map((r: any) => r.month.slice(0, 7)),
                y: p.assistant_monthly_users.map((r: any) => r.users),
                type: "scatter",
                mode: "lines+markers",
                line: { color: TRACE_COLORS.accent, width: 3 },
              },
            ]}
            layout={{ yaxis: { title: "Users" }, showlegend: false }}
          />
        </Card>

        <Card title="Usage by feature" subtitle="Events and distinct users">
          <table className="data">
            <thead>
              <tr>
                <th>Feature</th>
                <th style={{ textAlign: "right" }}>Users</th>
                <th style={{ textAlign: "right" }}>Events</th>
                <th style={{ textAlign: "right" }}>Adoption</th>
              </tr>
            </thead>
            <tbody>
              {p.adoption.map((a: any) => (
                <tr key={a.feature}>
                  <td style={{ textTransform: "capitalize" }}>{a.feature.replace(/_/g, " ")}</td>
                  <td style={{ textAlign: "right" }}>{a.users}</td>
                  <td style={{ textAlign: "right" }}>{a.events.toLocaleString()}</td>
                  <td style={{ textAlign: "right" }}>{fmtPct(a.adoption_rate, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
