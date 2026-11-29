import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Badge, Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct, riskTone, statusTone } from "../components/ui";

export default function RiskPage() {
  const [summary, setSummary] = useState<any>(null);
  const [highRisk, setHighRisk] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.predictionsSummary(), api.highRisk(25)])
      .then(([s, h]) => {
        setSummary(s);
        setHighRisk(h);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  if (loading) return <Loading label="Loading risk predictions..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary || summary.scored_claims === 0)
    return <EmptyState title="No predictions yet" hint="Run python -m ml.train to train and score claims." />;

  const m = summary.metrics || {};
  const bands = summary.band_distribution || {};

  return (
    <div>
      <div className="page-head">
        <h2>Risk Predictions</h2>
        <p>
          Denial-risk model ({m.model_version || "not trained"}) · predictions on synthetic data, kept separate from actual outcomes.
        </p>
      </div>

      <div className="kpi-grid">
        <KpiCard label="Claims scored" value={summary.scored_claims.toLocaleString()} sub={`bands: ${bands.high || 0} high / ${bands.medium || 0} medium / ${bands.low || 0} low`} />
        <KpiCard label="Open high-risk claims" value={(summary.open_high_risk.count || 0).toLocaleString()} sub={`${fmtMoney(summary.open_high_risk.charges_at_risk)} at risk`} />
        <KpiCard label="ROC-AUC" value={m.roc_auc?.toFixed(3) ?? "-"} sub={`PR-AUC ${m.pr_auc?.toFixed(3) ?? "-"}`} />
        <KpiCard label="Precision / recall / F1" value={m.precision !== undefined ? `${fmtPct(m.precision, 0)} / ${fmtPct(m.recall, 0)} / ${fmtPct(m.f1, 0)}` : "-"} sub={`at ${m.threshold} threshold, temporal test split`} />
      </div>

      <div className="grid-2">
        <Card title="Model performance" subtitle={`Evaluated on the last 3 service months (${(m.test_rows || 0).toLocaleString()} claims), never seen in training`}>
          <div style={{ fontSize: 13.5 }}>
            <p>
              Positive rate on the test window: <strong>{fmtPct(m.positive_rate_test)}</strong>. Confusion matrix at the{" "}
              {m.threshold} threshold: {m.confusion_matrix ? `TP ${m.confusion_matrix.tp.toLocaleString()}, FP ${m.confusion_matrix.fp.toLocaleString()}, FN ${m.confusion_matrix.fn.toLocaleString()}, TN ${m.confusion_matrix.tn.toLocaleString()}` : "-"}.
            </p>
            {m.independent_holdout && (
              <p>
                <strong>Final evaluation on an independent holdout</strong> (fresh dataset, seed {m.independent_holdout.seed},{" "}
                {m.independent_holdout.rows?.toLocaleString()} claims): ROC-AUC{" "}
                <strong>{m.independent_holdout.roc_auc?.toFixed(3)}</strong>, PR-AUC {m.independent_holdout.pr_auc?.toFixed(3)},{" "}
                precision {fmtPct(m.independent_holdout.precision, 0)}, recall {fmtPct(m.independent_holdout.recall, 0)}, F1{" "}
                {fmtPct(m.independent_holdout.f1, 0)}. The top-line numbers above are development results; the generator was
                tuned while watching this split, then frozen before the holdout run.
              </p>
            )}
            <p className="footnote">
              The model ranks risk well but is intentionally conservative at this threshold. Limitations and calibration notes are
              documented in docs/ml-model-card.md. Predictions on synthetic data do not generalize to real claims without retraining.
            </p>
          </div>
        </Card>

        <Card title="Top global risk factors" subtitle="Mean absolute coefficient weight by feature group">
          <Plot
            height={300}
            data={[
              {
                y: (m.feature_importance || []).map((f: any) => f.feature).reverse(),
                x: (m.feature_importance || []).map((f: any) => f.importance).reverse(),
                type: "bar",
                orientation: "h",
                marker: { color: TRACE_COLORS.primary },
              },
            ]}
            layout={{ showlegend: false, margin: { l: 210, r: 24, t: 10, b: 40 } }}
          />
        </Card>
      </div>

      <Card title="Highest-risk claims" subtitle="Ranked by model risk score, with per-claim explanations">
        <div style={{ overflowX: "auto" }}>
          <table className="data">
            <thead>
              <tr>
                <th>Claim #</th>
                <th>Service date</th>
                <th>Status</th>
                <th>Payer</th>
                <th>Procedure</th>
                <th style={{ textAlign: "right" }}>Charge</th>
                <th>Risk</th>
                <th>Top factors</th>
              </tr>
            </thead>
            <tbody>
              {highRisk.items.map((c: any) => (
                <tr key={c.claim_number}>
                  <td>
                    <Link to={`/claims/${c.claim_number}`}>{c.claim_number}</Link>
                  </td>
                  <td>{c.service_date}</td>
                  <td>
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </td>
                  <td>{c.payer}</td>
                  <td>{c.procedure.length > 34 ? c.procedure.slice(0, 34) + "…" : c.procedure}</td>
                  <td style={{ textAlign: "right" }}>{fmtMoney(c.charge)}</td>
                  <td>
                    <Badge tone={riskTone(c.risk_band)}>{(c.risk_score * 100).toFixed(0)}%</Badge>
                  </td>
                  <td style={{ fontSize: 12.5 }}>
                    {(c.top_factors || []).slice(0, 2).map((f: any) => f.factor).join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
