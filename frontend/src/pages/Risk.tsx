import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Badge, Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct, riskTone, statusTone } from "../components/ui";

export default function RiskPage() {
  const [summary, setSummary] = useState<any>(null);
  const [highRisk, setHighRisk] = useState<any>(null);
  const [retro, setRetro] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tune, setTune] = useState<number>(0.25);
  const [tuned, setTuned] = useState<any>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.predictionsSummary(), api.highRisk(25, "open"), api.highRisk(10, "history")])
      .then(([s, h, r]) => {
        setSummary(s);
        setHighRisk(h);
        setRetro(r);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const id = setTimeout(() => {
      api.predictionThreshold(tune).then(setTuned).catch(() => setTuned(null));
    }, 150);
    return () => clearTimeout(id);
  }, [tune]);

  if (loading) return <Loading label="Loading risk predictions..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary || summary.scored_claims === 0)
    return <EmptyState title="No predictions yet" hint="Run python -m ml.train to train and score claims." />;

  const m = summary.metrics || {};
  const hold = m.independent_holdout || {};
  const bands = summary.band_distribution || {};

  return (
    <div>
      <div className="page-head">
        <h2>Risk Predictions</h2>
        <p>
          Denial-risk model ({m.model_version || "not trained"}) · final metrics from an independent holdout · synthetic data,
          kept separate from actual outcomes.
        </p>
      </div>

      <div className="kpi-grid">
        <KpiCard
          label="Independent holdout ROC-AUC (final)"
          value={hold.roc_auc !== undefined ? hold.roc_auc.toFixed(3) : "-"}
          sub={`PR-AUC ${hold.pr_auc?.toFixed(3) ?? "-"} · ${(hold.rows || 0).toLocaleString()} claims, seed ${hold.seed ?? "-"}`}
        />
        <KpiCard
          label="Holdout precision / recall / F1"
          value={hold.precision !== undefined ? `${fmtPct(hold.precision, 0)} / ${fmtPct(hold.recall, 0)} / ${fmtPct(hold.f1, 0)}` : "-"}
          sub={`at ${m.threshold} threshold`}
        />
        <KpiCard
          label="Open queue: high-risk pending claims"
          value={(summary.open_high_risk.count || 0).toLocaleString()}
          sub={`${fmtMoney(summary.open_high_risk.charges_at_risk)} billed on unadjudicated claims`}
        />
        <KpiCard
          label="Claims scored"
          value={summary.scored_claims.toLocaleString()}
          sub={`bands: ${bands.high || 0} high / ${bands.medium || 0} medium / ${bands.low || 0} low`}
        />
      </div>

      <div className="grid-2">
        <Card
          title="Final evaluation: independent holdout"
          subtitle={`Fresh ${(hold.rows || 0).toLocaleString()}-claim sample (seed ${hold.seed ?? "-"}), generator frozen before this run`}
        >
          <div style={{ fontSize: 13.5 }}>
            <p>
              ROC-AUC <strong>{hold.roc_auc?.toFixed(3)}</strong> · PR-AUC {hold.pr_auc?.toFixed(3)} · precision{" "}
              {fmtPct(hold.precision, 0)} · recall {fmtPct(hold.recall, 0)} · F1 {fmtPct(hold.f1, 0)} at the {m.threshold}{" "}
              threshold. Positive rate {fmtPct(hold.positive_rate)}. Confusion matrix:{" "}
              {hold.confusion_matrix
                ? `TP ${hold.confusion_matrix.tp.toLocaleString()}, FP ${hold.confusion_matrix.fp.toLocaleString()}, FN ${hold.confusion_matrix.fn.toLocaleString()}, TN ${hold.confusion_matrix.tn.toLocaleString()}`
                : "-"}
              .
            </p>
            <p>
              <strong>Development results (not final):</strong> seed-42 temporal split, last 3 service months ({" "}
              {(m.test_rows || 0).toLocaleString()} claims): ROC-AUC {m.roc_auc?.toFixed(3)}, PR-AUC {m.pr_auc?.toFixed(3)},{" "}
              precision {fmtPct(m.precision, 0)}, recall {fmtPct(m.recall, 0)}, F1 {fmtPct(m.f1, 0)}. The generator was tuned
              while watching this split, then frozen; the holdout above is the only untouched evaluation.
            </p>
            <p className="footnote">
              Absolute performance is modest; ranking adds value over random triage inside this synthetic world only.
              Limitations and calibration notes are documented in docs/ml-model-card.md. Predictions on synthetic data do not
              generalize to real claims without retraining.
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

      <Card
        title="Threshold tuner: review workload vs. catch rate"
        subtitle="Pick the risk cutoff for flagging claims. Workload is live on pending claims; precision/recall come from the development split only (not the holdout, which is never used to choose thresholds)."
      >
        <div className="field" style={{ maxWidth: 520 }}>
          <label>Flag pending claims with risk score at or above {tune.toFixed(3)}</label>
          <input
            type="range" min={0.05} max={0.6} step={0.025} value={tune}
            onChange={(e) => setTune(Number(e.target.value))}
            aria-label="Risk threshold"
          />
        </div>
        {tuned ? (
          <div className="kpi-grid" style={{ marginTop: 12 }}>
            <KpiCard
              label="Open claims flagged"
              value={`${tuned.open_queue.flagged.toLocaleString()} of ${tuned.open_queue.pending_total.toLocaleString()}`}
              sub={`${fmtPct(tuned.open_queue.flagged_share)} of the pending queue`}
            />
            <KpiCard
              label="Billed charges flagged"
              value={fmtMoney(tuned.open_queue.billed_charges)}
              sub="billed amount on pending claims, not collectible revenue"
            />
            <KpiCard
              label="Precision / recall (dev split)"
              value={`${fmtPct(tuned.development_split.precision, 0)} / ${fmtPct(tuned.development_split.recall, 0)}`}
              sub={`F1 ${fmtPct(tuned.development_split.f1, 0)} · ${fmtPct(tuned.development_split.flagged_share)} of dev claims flagged`}
            />
            <KpiCard
              label="Model default threshold"
              value={`${m.threshold}`}
              sub={tuned.applied_threshold === m.threshold ? "currently selected" : `selected: ${tuned.applied_threshold}`}
            />
          </div>
        ) : (
          <p className="footnote">Loading threshold view...</p>
        )}
        <p className="footnote">
          Moving the slider changes only this view; it does not retrain the model, change stored scores or bands, or make
          any coverage decision. Synthetic data.
        </p>
      </Card>

      <Card
        title="Actionable open queue"
        subtitle="Unadjudicated (pending) claims ranked by predicted risk, with per-claim explanations"
      >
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

      <Card
        title="Retrospective scoring (not actionable)"
        subtitle="Already-adjudicated claims shown for illustration only - separate from the open queue"
      >
        <p className="footnote" style={{ marginTop: 0 }}>
          These claims are already paid or denied, so there is nothing to work. Their scores are also partly in-sample: the
          model trained on earlier months of this same synthetic dataset. They are shown to illustrate explanations, not as
          validated performance or a worklist.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="data">
            <thead>
              <tr>
                <th>Claim #</th>
                <th>Service date</th>
                <th>Status</th>
                <th>Payer</th>
                <th style={{ textAlign: "right" }}>Charge</th>
                <th>Risk</th>
              </tr>
            </thead>
            <tbody>
              {(retro?.items || []).map((c: any) => (
                <tr key={c.claim_number}>
                  <td>
                    <Link to={`/claims/${c.claim_number}`}>{c.claim_number}</Link>
                  </td>
                  <td>{c.service_date}</td>
                  <td>
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </td>
                  <td>{c.payer}</td>
                  <td style={{ textAlign: "right" }}>{fmtMoney(c.charge)}</td>
                  <td>
                    <Badge tone={riskTone(c.risk_band)}>{(c.risk_score * 100).toFixed(0)}%</Badge>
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
