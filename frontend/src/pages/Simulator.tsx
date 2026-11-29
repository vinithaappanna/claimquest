import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

const CATEGORIES = [
  "Eligibility",
  "Authorization",
  "Coding",
  "Documentation",
  "Timely Filing",
  "Duplicate",
  "Medical Necessity",
  "Coordination of Benefits",
];

export default function SimulatorPage() {
  const [reductions, setReductions] = useState<Record<string, number>>({
    Eligibility: 0.5,
    Authorization: 0.3,
  });
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const run = useCallback((r: Record<string, number>) => {
    setRunning(true);
    setError(null);
    api
      .simulate(r)
      .then(setResult)
      .catch((e) => setError(e.message))
      .finally(() => {
        setRunning(false);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    run(reductions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (cat: string, v: number) => {
    const next = { ...reductions, [cat]: v };
    setReductions(next);
    run(next);
  };

  if (loading) return <Loading label="Computing baseline..." />;

  return (
    <div>
      <div className="page-head">
        <h2>What-If Simulator</h2>
        <p>Estimate the impact of operational improvements on denials, revenue and processing time.</p>
      </div>

      <div className="grid-3">
        <Card title="Interventions" subtitle="Drag to set the reduction you believe your team can achieve">
          {CATEGORIES.map((cat) => (
            <div className="slider-row" key={cat}>
              <label>{cat}</label>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round((reductions[cat] || 0) * 100)}
                onChange={(e) => set(cat, Number(e.target.value) / 100)}
              />
              <output>{Math.round((reductions[cat] || 0) * 100)}%</output>
            </div>
          ))}
          <button
            className="btn btn-secondary"
            onClick={() => {
              const cleared = Object.fromEntries(CATEGORIES.map((c) => [c, 0]));
              setReductions(cleared);
              run(cleared);
            }}
          >
            Reset all
          </button>
        </Card>

        <div>
          {error ? (
            <ErrorState message={error} onRetry={() => run(reductions)} />
          ) : !result ? null : (
            <>
              <div className="kpi-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <KpiCard label="Denials avoided (hypothetical)" value={result.projected.denials_avoided.toLocaleString()} sub={`${fmtPct(result.baseline.denial_rate)} → ${fmtPct(result.projected.denial_rate)}`} />
                <KpiCard label="Modeled collectible amount" value={fmtMoney(result.projected.modeled_collectible)} sub={`hypothetical · paid-amount basis at ${fmtPct(result.assumptions.recovery_rate, 0)} recovery`} />
              </div>
              <Card title="Projected impact" subtitle={running ? "Updating..." : undefined}>
                <Plot
                  height={280}
                  data={[
                    {
                      x: result.per_category.filter((c: any) => c.reduction_applied > 0).map((c: any) => c.category),
                      y: result.per_category.filter((c: any) => c.reduction_applied > 0).map((c: any) => c.modeled_collectible),
                      type: "bar",
                      marker: { color: TRACE_COLORS.primary },
                      name: "Modeled collectible (hypothetical)",
                    },
                  ]}
                  layout={{ yaxis: { tickprefix: "$", tickformat: "~s" }, showlegend: false }}
                />
                <table className="data" style={{ marginTop: 10 }}>
                  <tbody>
                    {result.impact_table.map((r: any) => (
                      <tr key={r.metric}>
                        <td style={{ fontWeight: 600 }}>{r.metric}</td>
                        <td>{r.baseline}</td>
                        <td style={{ color: "var(--primary-dark)", fontWeight: 700 }}>{r.projected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <Card title="Assumptions">
                <p className="footnote" style={{ marginTop: 0 }}>
                  {result.assumptions.note} Amount basis: {result.assumptions.amount_basis}; recovery rate{" "}
                  {fmtPct(result.assumptions.recovery_rate, 0)}; processing-time elasticity{" "}
                  {result.assumptions.processing_day_elasticity}. Billed charges are not collectible revenue. See
                  docs/product/assumptions.md.
                </p>
                <p style={{ fontSize: 13.5 }}>{result.narrative}</p>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
