import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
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

const DEFAULT_SCENARIO: Record<string, number> = { Eligibility: 0.5, Authorization: 0.3 };

// The URL holds whole percentages per category, e.g. ?scenario=custom&Coding=25.
function readScenario(params: URLSearchParams): Record<string, number> {
  if (params.get("scenario") !== "custom") return DEFAULT_SCENARIO;
  const out: Record<string, number> = {};
  for (const cat of CATEGORIES) {
    const n = Number(params.get(cat));
    if (Number.isFinite(n) && n > 0) out[cat] = Math.min(100, Math.round(n / 5) * 5) / 100;
  }
  return out;
}

export default function SimulatorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const reductions = useMemo(() => readScenario(searchParams), [searchParams]);
  const key = JSON.stringify(CATEGORIES.map((c) => reductions[c] || 0));
  // Results are tagged with the scenario they answer, so a slow reply for an
  // earlier slider position is never shown as the current one.
  const [state, setState] = useState<{ key: string; result?: any; error?: string } | null>(null);
  const [lastResult, setLastResult] = useState<any>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setState(null);
    setCopied(null);
    const timer = setTimeout(() => {
      api
        .simulate(reductions)
        .then((result) => { if (active) { setState({ key, result }); setLastResult(result); } })
        .catch((e) => { if (active) setState({ key, error: e.message }); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const current = state?.key === key ? state : null;
  const error = current?.error ?? null;
  const running = !current;
  // While updating, the previous figures stay on screen, dimmed and labelled.
  const result = current?.result ?? (running ? lastResult : null);

  const save = (next: Record<string, number>) => {
    const params: Record<string, string> = { scenario: "custom" };
    for (const cat of CATEGORIES) if (next[cat]) params[cat] = String(Math.round(next[cat] * 100));
    setSearchParams(params, { replace: true });
  };

  const copyLink = async () => {
    save(reductions);
    const params = new URLSearchParams({ scenario: "custom" });
    for (const cat of CATEGORIES) if (reductions[cat]) params.set(cat, String(Math.round(reductions[cat] * 100)));
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/simulator?${params}`);
      setCopied("Link copied. Opening it needs a demo sign-in.");
    } catch {
      setCopied("Couldn't copy. Copy the address from your browser bar instead.");
    }
  };

  const noChange = CATEGORIES.every((c) => !reductions[c]);

  if (!lastResult && running) return <Loading label="Computing baseline..." />;

  return (
    <div className="simulator-page">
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
                aria-label={`${cat} reduction`}
                onChange={(e) => save({ ...reductions, [cat]: Number(e.target.value) / 100 })}
              />
              <output>{Math.round((reductions[cat] || 0) * 100)}%</output>
            </div>
          ))}
          <div className="sim-actions">
            <button className="btn btn-secondary" disabled={noChange} onClick={() => save({})}>Reset all</button>
            <button className="btn btn-secondary" onClick={copyLink}>Copy scenario link</button>
          </div>
          {copied && <p className="footnote" role="status">{copied}</p>}
        </Card>

        <div className={running ? "sim-results sim-stale" : "sim-results"} aria-busy={running}>
          {running && <p className="footnote" role="status">Updating for the new slider positions...</p>}
          {error ? (
            <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />
          ) : !result ? null : (
            <>
              <div className="kpi-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                <KpiCard label="Denials avoided (hypothetical)" value={result.projected.denials_avoided.toLocaleString()} sub={`${fmtPct(result.baseline.denial_rate)} → ${fmtPct(result.projected.denial_rate)}`} />
                <KpiCard label="Modeled collectible amount" value={fmtMoney(result.projected.modeled_collectible)} sub={`hypothetical · paid-amount basis at ${fmtPct(result.assumptions.recovery_rate, 0)} recovery`} />
              </div>
              <Card title="Projected impact">
                {result.per_category.some((c: any) => c.reduction_applied > 0) ? <Plot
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
                /> : <p className="footnote">No reductions set. Move a slider to see a scenario.</p>}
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
      {result && !error && <div className={running ? "sim-results sim-stale" : "sim-results"} aria-busy={running}>
        <Card title="Breakdown by category" subtitle="Hypothetical. Each row scales that category's recorded denials by your reduction">
          <div className="sim-breakdown" tabIndex={0} role="region" aria-label="Scrollable category breakdown">
            <table className="data">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Modeled collectible</th>
                  <th>Denials avoided</th>
                  <th>Recorded denials</th>
                  <th>Billed charges avoided</th>
                </tr>
              </thead>
              <tbody>
                {result.per_category.map((c: any) => (
                  <tr key={c.category} className={c.reduction_applied ? undefined : "sim-unchanged"}>
                    <td>{c.category}<span className="sim-reduction">{fmtPct(c.reduction_applied, 0)} reduction</span></td>
                    <td>{fmtMoney(c.modeled_collectible)}</td>
                    <td>{c.denials_avoided.toLocaleString()}</td>
                    <td>{c.recorded_denials.toLocaleString()}</td>
                    <td>{fmtMoney(c.avoided_billed_charges)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>{fmtMoney(result.projected.modeled_collectible)}</td>
                  <td>{result.projected.denials_avoided.toLocaleString()}</td>
                  <td>{result.baseline.denied.toLocaleString()}</td>
                  <td>{fmtMoney(result.projected.avoided_billed_charges)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="footnote">Rows are rounded, so they may differ from the total by a dollar or a decimal. Scroll sideways on a narrow screen.</p>
        </Card>
      </div>}
    </div>
  );
}
