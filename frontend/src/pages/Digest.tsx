import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

export default function DigestPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const wanted = searchParams.get("month") ?? "";
  // Tagged with the requested month so one month's text is never shown as another's.
  const [state, setState] = useState<{ key: string; data?: any; error?: string; status?: number } | null>(null);
  const [months, setMonths] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setState(null);
    setCopied(null);
    api.digestPreview(wanted)
      .then((data) => { if (active) { setState({ key: wanted, data }); setMonths(data.months ?? []); } })
      .catch((e) => { if (active) setState({ key: wanted, error: e.message, status: e.status }); });
    return () => { active = false; };
  }, [wanted, attempt]);

  if (!state || state.key !== wanted) return <Loading label="Building digest preview..." />;
  if (state.error) {
    // A month that does not exist (or is not a month) gets a way back, not a retry loop.
    if (state.status === 404 || state.status === 422)
      return <div>
        <EmptyState title="No digest for that month" hint="The data holds no claims for the month in this link." />
        <button className="btn btn-secondary" onClick={() => setSearchParams({}, { replace: true })}>Show the latest month</button>
      </div>;
    return <ErrorState message={state.error} onRetry={() => setAttempt(attempt + 1)} />;
  }
  const d = state.data;
  if (!d || !d.available) return <EmptyState title="No claims yet" hint="Seed the synthetic dataset first." />;

  const change = d.denial_rate_change;
  const scope = `from=${d.covered_from}&to=${d.covered_to}`;
  const text = [`ClaimQuest digest preview, ${d.month} (synthetic data)`, ...d.summary_lines.map((l: string) => `- ${l}`)].join("\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Digest text copied. Nothing was sent.");
    } catch {
      setCopied("Couldn't copy. Select the lines above and copy them instead.");
    }
  };

  return (
    <div className="digest-page">
      <div className="page-head">
        <h2>Digest Preview</h2>
        <p>What a monthly claims digest would say, compared with the month before. Preview only: nothing is emailed or scheduled.</p>
      </div>
      <Card>
        <div className="filter-bar">
          <div className="field">
            <label htmlFor="digest-month">Service month</label>
            <select id="digest-month" value={d.month} onChange={(e) => setSearchParams({ month: e.target.value })}>
              {months.map((m, i) => <option key={m} value={m}>{m}{i === 0 ? " (latest)" : ""}</option>)}
            </select>
          </div>
          <Link className="btn btn-secondary" to={`/claims?${scope}`}>View these claims</Link>
          <Link className="btn btn-secondary" to={`/denials?${scope}`}>Denial analytics for this month</Link>
        </div>
        <p className="footnote" style={{ marginBottom: 0 }}>
          {d.partial ? `Partial month: claims cover ${d.covered_from} to ${d.covered_to}, so claim counts are not a full month.` : "Full service month."}
          {d.pending > 0 && ` ${d.pending.toLocaleString()} claims are still pending, so the denial rate can still change.`}
        </p>
      </Card>
      <div className="kpi-grid">
        <KpiCard label={`Denial rate, ${d.month}`} value={d.denial_rate !== null ? fmtPct(d.denial_rate) : "N/A"}
          sub={change === null ? "no prior month to compare" : `${change > 0 ? "+" : ""}${(change * 100).toFixed(1)} pts vs ${d.prev_month}`} />
        <KpiCard label="Claims in month" value={d.claims.toLocaleString()} sub={`${d.decided.toLocaleString()} decided, ${d.pending.toLocaleString()} pending`} />
        <KpiCard label="Highest-denial payer" value={d.worst_payer ? d.worst_payer.payer : "-"}
          sub={d.worst_payer ? `${fmtPct(d.worst_payer.denial_rate)} of ${d.worst_payer.decided.toLocaleString()} decided` : "needs 30+ decided claims"} />
        {d.open_queue
          ? <KpiCard label="Open high-risk queue now" value={d.open_queue.high_risk_pending.toLocaleString()}
              sub={`all months · ${fmtMoney(d.open_queue.billed_charges)} billed, not collectible`} />
          : <KpiCard label="Open high-risk queue" value="Not shown" sub="only the latest month's digest includes today's queue" />}
      </div>
      <Card title="Digest text" subtitle="The summary lines a recipient would see. Synthetic data.">
        <ul className="digest-lines">
          {d.summary_lines.map((l: string) => <li key={l}>{l}</li>)}
        </ul>
        <div className="digest-actions">
          <button className="btn btn-secondary" onClick={copy}>Copy digest text</button>
          {d.worst_payer && <Link className="btn btn-secondary" to={`/claims?status=denied&payer_id=${d.worst_payer.payer_id}&${scope}`}>{d.worst_payer.payer} denials</Link>}
          {d.top_reason && <Link className="btn btn-secondary" to={`/claims?status=denied&denial_code=${d.top_reason.code}&${scope}`}>{d.top_reason.code} claims ({d.top_reason.denied.toLocaleString()})</Link>}
          {d.open_queue && <Link className="btn btn-secondary" to="/risk">Open the risk queue</Link>}
        </div>
        {copied && <p className="footnote" role="status">{copied}</p>}
        <p className="footnote">
          Denial rate is denied divided by decided (paid plus denied) claims. The highest-denial payer needs at least 30 decided
          claims in the month. Model-based queue figures are scores, not outcomes.
        </p>
      </Card>
    </div>
  );
}
