import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Badge, Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct, riskTone, statusTone } from "../components/ui";

const CALIBRATION_READING: Record<string, string> = {
  within: "Within interval",
  over: "Predicts too high",
  under: "Predicts too low",
};

function calibrationGap(r: { mean_predicted: number; observed_rate: number }) {
  const points = (r.mean_predicted - r.observed_rate) * 100;
  const text = points.toFixed(1);
  return `${points > 0 && text !== "0.0" ? "+" : ""}${text === "-0.0" ? "0.0" : text} pts`;
}

function calibrationSummary(rows: { claims: number; denied: number; mean_predicted: number; observed_rate: number; reading: string }[]) {
  const claims = rows.reduce((n, r) => n + r.claims, 0);
  const observed = rows.reduce((n, r) => n + r.denied, 0) / claims;
  const predicted = rows.reduce((n, r) => n + r.mean_predicted * r.claims, 0) / claims;
  const below = rows.filter(r => r.mean_predicted < r.observed_rate).length;
  const outside = rows.filter(r => r.reading !== "within").length;
  return `All payers: predicted ${fmtPct(predicted)}, observed ${fmtPct(observed)}. Predicted is below observed for ${below} of ${rows.length} payers; ${outside} fall outside the observed interval.`;
}

export default function RiskPage() {
  const [summary, setSummary] = useState<any>(null);
  const [queue, setQueue] = useState<{ key: string; result?: any; error?: string } | null>(null);
  const [payers, setPayers] = useState<{ id: number; name: string }[]>([]);
  const [payer, setPayer] = useState("");
  const [page, setPage] = useState(1);
  const [useCutoff, setUseCutoff] = useState(true);
  const [retry, setRetry] = useState(0);
  const [retro, setRetro] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tune, setTune] = useState<number>(0.25);
  const [tunedState, setTunedState] = useState<{ requested: number; result?: any; error?: string } | null>(null);
  const tuned = tunedState?.requested === tune ? tunedState.result : null;
  const tuneError = tunedState?.requested === tune ? tunedState.error : null;
  const cutoff: number | undefined = useCutoff ? tuned?.applied_threshold : undefined;
  const queueKey = JSON.stringify([payer, page, useCutoff, cutoff, retry]);
  const currentQueue = queue?.key === queueKey ? queue : null;
  const matches = currentQueue?.result;
  const explorerQuery = new URLSearchParams({ status: "pending", min_risk: String(cutoff ?? 0), sort: "risk" });
  if (payer) explorerQuery.set("payer_id", payer);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.predictionsSummary(), api.filters(), api.highRisk(10, "history")])
      .then(([s, filters, r]) => {
        setSummary(s);
        setPayers(filters.payers);
        setRetro(r);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    let active = true;
    const id = setTimeout(() => {
      api.predictionThreshold(tune)
        .then(result => { if (active) setTunedState({ requested: tune, result }); })
        .catch(e => { if (active) setTunedState({ requested: tune, error: e.message }); });
    }, 150);
    return () => { active = false; clearTimeout(id); };
  }, [tune, retry]);

  useEffect(() => {
    if (useCutoff && cutoff === undefined) return;
    let active = true;
    api.highRisk(10, "open", { page, payerId: payer, minRisk: cutoff })
      .then(result => { if (active) setQueue({ key: queueKey, result }); })
      .catch(e => { if (active) setQueue({ key: queueKey, error: e.message }); });
    return () => { active = false; };
  }, [cutoff, page, payer, queueKey, useCutoff]);

  if (loading) return <Loading label="Loading risk predictions..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!summary || summary.scored_claims === 0)
    return <EmptyState title="No predictions yet" hint="Run python -m ml.train to train and score claims." />;

  const m = summary.metrics || {};
  const hold = m.independent_holdout || {};
  const bands = summary.band_distribution || {};

  return (
    <div className="risk-page">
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

        <div className="risk-global"><Card title="Top global risk factors" subtitle="Mean absolute coefficient weight by feature group">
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
        </Card></div>
      </div>

      <Card
        title="Calibration by payer (development split)"
        subtitle="Average predicted risk next to the share of claims actually denied, for the same decided claims. Not the independent holdout."
      >
        {m.dev_payer_calibration?.length ? <>
          <p style={{ fontSize: 13.5, marginTop: 0 }}>{calibrationSummary(m.dev_payer_calibration)}</p>
          <p className="footnote risk-scroll-hint">Scroll the table for the difference, reading, counts and interval.</p>
          <div className="risk-queue-table calibration-table" tabIndex={0} role="region" aria-label="Scrollable calibration table">
            <table className="data">
              <thead>
                <tr>
                  <th>Payer</th>
                  <th style={{ textAlign: "right" }}>Observed</th>
                  <th style={{ textAlign: "right" }}>Predicted</th>
                  <th style={{ textAlign: "right" }}>Predicted minus observed</th>
                  <th>Reading</th>
                  <th style={{ textAlign: "right" }}>Denied / decided</th>
                  <th style={{ textAlign: "right" }}>Observed 95% interval</th>
                </tr>
              </thead>
              <tbody>
                {m.dev_payer_calibration.map((r: any) => (
                  <tr key={r.payer}>
                    <td>{r.payer}</td>
                    <td style={{ textAlign: "right" }}>{fmtPct(r.observed_rate)}</td>
                    <td style={{ textAlign: "right" }}>{fmtPct(r.mean_predicted)}</td>
                    <td style={{ textAlign: "right" }}>{calibrationGap(r)}</td>
                    <td><Badge tone={r.reading === "within" ? "good" : "warn"}>{CALIBRATION_READING[r.reading]}</Badge></td>
                    <td style={{ textAlign: "right" }}>{r.denied.toLocaleString()} / {r.claims.toLocaleString()}</td>
                    <td style={{ textAlign: "right" }}>{fmtPct(r.observed_low)} to {fmtPct(r.observed_high)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="footnote">
            The generator was tuned while watching this split, so agreement here can look better than on new data. A prediction
            inside the interval does not prove the scores are calibrated, and with several payers one can fall outside by chance.
            Averages can also hide errors at high or low scores. Nothing is adjusted from this table. Synthetic data.
          </p>
        </> : <p className="footnote">Retrain the model (python -m ml.train) to see calibration by payer.</p>}
      </Card>

      <Card
        title="Threshold tuner: review workload vs. catch rate"
        subtitle="Pick the risk cutoff for flagging claims. Workload is live on pending claims; precision/recall come from the development split only (not the holdout, which is never used to choose thresholds)."
      >
        <div className="field" style={{ maxWidth: 520 }}>
          <label>Preview cutoff: {tune.toFixed(3)}</label>
          <input
            type="range" min={0.05} max={0.6} step={0.025} value={tune}
            onChange={(e) => { setTune(Number(e.target.value)); if (useCutoff) setPage(1); }}
            aria-label="Risk threshold"
          />
        </div>
        {tuned ? (
          <div className="kpi-grid" style={{ marginTop: 12 }}>
            <KpiCard
              label="All payers: open claims flagged"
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
          <p className="footnote" role="status">{tuneError ? "Threshold view unavailable. You can still show all scores in the queue." : "Loading threshold view..."}</p>
        )}
        <p className="footnote">
          The slider previews workload and can filter the open queue below. It does not retrain the model, change stored scores or bands, or make
          any coverage decision. Synthetic data.
        </p>
      </Card>

      <Card
        title="Actionable open queue"
        subtitle="Synthetic scored pending claims, ranked for documentation review. No coverage or care decisions."
      >
        <div className="risk-queue" aria-label="Open queue results">
          <div className="filter-bar">
            <div className="field">
              <label htmlFor="queue-payer">Queue payer</label>
              <select id="queue-payer" value={payer} onChange={e => { setPayer(e.target.value); setPage(1); }}>
                <option value="">All payers</option>
                {payers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <label className="risk-cutoff"><input type="checkbox" checked={useCutoff} onChange={e => { setUseCutoff(e.target.checked); setPage(1); }} /> Use tuner cutoff</label>
          </div>
          <p className="footnote" role="status">
            {useCutoff ? (cutoff === undefined ? "Waiting for tuner cutoff" : `Score at or above ${cutoff.toFixed(3)} (${fmtPct(cutoff, 1)})`) : "All scored pending claims"}
            {matches ? ` · ${matches.total.toLocaleString()} matching` : ""}. Billed charges are not collectible revenue.
          </p>
          {matches && <div className="queue-handoff">
            <Link className="btn btn-secondary" to={`/claims?${explorerQuery}`}>Open matching claims in Explorer</Link>
            <p className="footnote">Opens the full filtered queue. Analysts can save these exact filters as a worklist or export CSV.</p>
          </div>}
          {currentQueue?.error || (useCutoff && tuneError) ? (
            <ErrorState message={currentQueue?.error ?? tuneError ?? "Queue unavailable"} onRetry={() => setRetry(n => n + 1)} />
          ) : !matches ? (
            <Loading label="Loading open queue..." />
          ) : matches.total === 0 ? (
            <EmptyState title="No pending claims match" hint="Choose another payer, lower the cutoff, or turn the cutoff off." />
          ) : <>
        <p className="footnote risk-scroll-hint">Scroll the table for payer, procedure, billed charge and risk factors.</p>
        <div className="risk-queue-table" tabIndex={0} role="region" aria-label="Scrollable queue table">
          <table className="data">
            <thead>
              <tr>
                <th>Claim #</th>
                <th>Risk</th>
                <th>Service date</th>
                <th>Status</th>
                <th>Payer</th>
                <th>Procedure</th>
                <th style={{ textAlign: "right" }}>Billed charge</th>
                <th>Top factors</th>
              </tr>
            </thead>
            <tbody>
              {matches.items.map((c: any) => (
                <tr key={c.claim_number}>
                  <td>
                    <Link className="risk-claim-number" to={`/claims/${c.claim_number}`}>{c.claim_number}</Link>
                  </td>
                  <td>
                    <Badge tone={riskTone(c.risk_band)}>{fmtPct(c.risk_score, 1)}</Badge>
                  </td>
                  <td>{c.service_date}</td>
                  <td>
                    <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                  </td>
                  <td>{c.payer}</td>
                  <td>{c.procedure.length > 34 ? c.procedure.slice(0, 34) + "…" : c.procedure}</td>
                  <td style={{ textAlign: "right" }}>{fmtMoney(c.charge)}</td>
                  <td style={{ fontSize: 12.5 }}>
                    {(c.top_factors || []).slice(0, 2).map((f: any) => f.factor).join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pager" aria-label="Open queue pagination">
          <button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
          <span>Page {page} of {Math.ceil(matches.total / matches.page_size)}</span>
          <button className="btn btn-secondary" disabled={page * matches.page_size >= matches.total} onClick={() => setPage(p => p + 1)}>Next</button>
        </div>
        </>}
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
                <th style={{ textAlign: "right" }}>Billed charge</th>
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
