import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

export default function DashboardPage() {
  const [summary, setSummary] = useState<any>(null);
  const [trend, setTrend] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.dashboardSummary(), api.dashboardTrend()])
      .then(([s, t]) => {
        setSummary(s);
        setTrend(t);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  if (loading) return <Loading label="Loading executive dashboard..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary || trend.length === 0) return <EmptyState title="No data yet" hint="Seed the database to populate the dashboard." />;

  const months = trend.map((t) => t.month.slice(0, 7));

  return (
    <div>
      <div className="page-head">
        <h2>Executive Dashboard</h2>
        <p>
          {summary.from} to {summary.to} · synthetic claims data
        </p>
      </div>

      <div className="kpi-grid">
        <KpiCard label="Claims volume" value={summary.claims.toLocaleString()} sub={`${summary.pending} pending`} delta={summary.deltas.claims} />
        <KpiCard label="Denial rate" value={fmtPct(summary.denial_rate)} sub={`${summary.denied.toLocaleString()} denied`} delta={summary.deltas.denial_rate} invert />
        <KpiCard label="Reimbursement" value={fmtMoney(summary.total_paid)} sub={`of ${fmtMoney(summary.total_charges)} charged`} delta={summary.deltas.total_paid} />
        <KpiCard label="Avg processing time" value={`${summary.avg_processing_days} days`} sub="service to adjudication" delta={summary.deltas.avg_processing_days} invert />
      </div>

      <div className="grid-3">
        <Card title="Claims volume and denial rate" subtitle="Monthly trend over the data window">
          <Plot
            height={340}
            data={[
              {
                x: months,
                y: trend.map((t) => t.claims),
                type: "bar",
                name: "Claims",
                marker: { color: TRACE_COLORS.muted },
                yaxis: "y",
              },
              {
                x: months,
                y: trend.map((t) => t.denial_rate),
                type: "scatter",
                mode: "lines+markers",
                name: "Denial rate",
                line: { color: TRACE_COLORS.danger, width: 3 },
                yaxis: "y2",
              },
            ]}
            layout={{
              margin: { l: 60, r: 70, t: 10, b: 40 },
              yaxis: { title: { text: "Claims", standoff: 8 }, automargin: true },
              yaxis2: {
                title: { text: "Denial rate", standoff: 8 },
                overlaying: "y",
                side: "right",
                tickformat: ".0%",
                gridcolor: "rgba(0,0,0,0)",
                automargin: true,
              },
            }}
          />
        </Card>
        <Card title="Reimbursement by month" subtitle="Paid dollars">
          <Plot
            height={340}
            data={[
              {
                x: months,
                y: trend.map((t) => t.paid),
                type: "scatter",
                mode: "lines",
                fill: "tozeroy",
                name: "Paid",
                line: { color: TRACE_COLORS.primary, width: 2.5 },
              },
            ]}
            layout={{ yaxis: { tickprefix: "$", tickformat: "~s" }, showlegend: false }}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Processing time by month" subtitle="Average days from receipt to adjudication">
          <Plot
            height={300}
            data={[
              {
                x: months,
                y: trend.map((t) => t.avg_processing_days),
                type: "scatter",
                mode: "lines+markers",
                name: "Avg days",
                line: { color: TRACE_COLORS.secondary, width: 2.5 },
              },
            ]}
            layout={{ yaxis: { title: "Days" }, showlegend: false }}
          />
        </Card>
        <Card title="Where to dig deeper" subtitle="Jump into the workflows">
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5 }}>
            <div>
              <strong>Denial mix:</strong> see which reasons, payers and categories drive denials on the{" "}
              <Link to="/denials">Denial Analytics</Link> page.
            </div>
            <div>
              <strong>Get ahead of denials:</strong> review claims the model flags as high risk before they age on the{" "}
              <Link to="/risk">Risk Predictions</Link> page.
            </div>
            <div>
              <strong>Size an intervention:</strong> model hypothetical collectible revenue from reducing specific denial categories in the{" "}
              <Link to="/simulator">What-If Simulator</Link>.
            </div>
            <div>
              <strong>Ask in plain language:</strong> the <Link to="/assistant">AI Assistant</Link> answers questions directly from this data.
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
