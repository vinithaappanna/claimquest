import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

const PERIODS = [
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "182", label: "Last 182 days", days: 182 },
  { key: "365", label: "Last 365 days", days: 365 },
  { key: "all", label: "All data", days: null },
];

function daysBefore(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function change(value: number | null, unit: string, better: "up" | "down" | "neither") {
  if (value === null || value === undefined) return null;
  const shown = Math.abs(value).toFixed(1);
  if (shown === "0.0") return { text: `No change vs prior`, tone: "flat" as const };
  const tone = better === "neither" ? "flat" : (value > 0) === (better === "up") ? "good" : "bad";
  return { text: `${value > 0 ? "+" : "-"}${shown}${unit} vs prior`, tone: tone as "good" | "bad" | "flat" };
}

export default function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const period = PERIODS.find((p) => p.key === searchParams.get("period")) ?? PERIODS[1];
  const [base, setBase] = useState<{ trend: any[]; min: string; max: string } | null>(null);
  // Tagged with its period so figures and links never mix two periods.
  const [state, setState] = useState<{ key: string; summary: any } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([api.dashboardTrend(), api.filters()])
      .then(([trend, meta]) => { if (active) setBase({ trend, ...meta.date_range }); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    if (!base?.max) return;
    let active = true;
    const to = base.max;
    const from = period.days ? daysBefore(to, period.days - 1) : base.min;
    api
      .dashboardSummary(from, to)
      .then((summary) => { if (active) setState({ key: period.key, summary }); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [base, period.key, attempt]);

  if (error) return <ErrorState message={error} onRetry={() => { setError(null); setAttempt(attempt + 1); }} />;
  if (base && base.trend.length === 0) return <EmptyState title="No data yet" hint="Seed the database to populate the dashboard." />;
  if (!base || !state) return <Loading label="Loading executive dashboard..." />;

  const { trend } = base;
  const summary = state.summary;
  const updating = state.key !== period.key;
  const prior = summary.prior_period;
  const scope = `from=${summary.from}&to=${summary.to}`;
  const percent = (v: number | null) => (v === null || v === undefined ? null : v * 100);
  // Pending claims have no payment yet. When this period has more of them than
  // the earlier one, a paid comparison mostly measures the backlog, and the
  // other adjudication figures are provisional, so none is coloured good or bad.
  const unsettled = !!prior && summary.pending > prior.pending;
  const settled = (c: ReturnType<typeof change>) => (c && unsettled ? { ...c, tone: "flat" as const } : c);

  const months = trend.map((t) => t.month.slice(0, 7));

  return (
    <div className="dashboard-page">
      <div className="page-head">
        <h2>Executive Dashboard</h2>
        <p>Service dates {summary.from} to {summary.to} · synthetic claims data</p>
      </div>

      <Card>
        <div className="filter-bar">
          <div className="field">
            <label htmlFor="dash-period">Period</label>
            <select id="dash-period" value={period.key} onChange={(e) => setSearchParams({ period: e.target.value }, { replace: true })}>
              {PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          {!updating && <>
            <Link className="btn btn-secondary" to={`/claims?${scope}`}>View these claims</Link>
            <Link className="btn btn-secondary" to={`/denials?${scope}`}>Denial analytics for this period</Link>
          </>}
        </div>
        <p className="footnote" role="status" style={{ marginBottom: 0 }}>
          {updating ? "Updating..." : prior
            ? `Compared with ${prior.from} to ${prior.to}, the same number of days just before.`
            : "No comparison: the data does not hold a full earlier period of this length."}
          {!updating && summary.pending > 0 && ` ${summary.pending.toLocaleString()} claims in this period are still pending${prior ? ` (${prior.pending.toLocaleString()} in the earlier one)` : ""}, so denial rate, paid total and processing time can still change.`}
        </p>
      </Card>

      <div className={updating ? "kpi-grid dash-stale" : "kpi-grid"} aria-busy={updating}>
        <KpiCard label="Claims volume" value={summary.claims.toLocaleString()} sub={`${summary.pending.toLocaleString()} pending`}
          change={change(percent(summary.deltas.claims), "%", "neither")} />
        <KpiCard label="Denial rate" value={summary.claims > summary.pending ? fmtPct(summary.denial_rate) : "N/A"}
          sub={`${summary.denied.toLocaleString()} denied of ${(summary.claims - summary.pending).toLocaleString()} decided`}
          change={settled(change(summary.denial_rate_change_points, " pts", "down"))} />
        <KpiCard label="Reimbursement" value={fmtMoney(summary.total_paid)} sub={`paid, of ${fmtMoney(summary.total_charges)} billed`}
          change={unsettled ? { text: "Not compared: pending claims are unpaid", tone: "flat" } : change(percent(summary.deltas.total_paid), "%", "up")} />
        <KpiCard label="Avg processing time" value={`${summary.avg_processing_days} days`} sub="receipt to adjudication"
          change={settled(change(percent(summary.deltas.avg_processing_days), "%", "down"))} />
      </div>

      <div className="grid-3">
        <Card title="Claims volume and denial rate" subtitle={`All months, not just the selected period. Data through ${base.max}; the latest month may be partial`}>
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
        <Card title="Reimbursement by month" subtitle="Paid dollars by service month, all months">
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
            layout={{ yaxis: { title: "Days", rangemode: "tozero" }, showlegend: false }}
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
