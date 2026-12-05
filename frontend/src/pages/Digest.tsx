import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Card, EmptyState, ErrorState, KpiCard, Loading, fmtMoney, fmtPct } from "../components/ui";

export default function DigestPage() {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api.digestPreview().then(setD).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  if (loading) return <Loading label="Building digest preview..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d || !d.available) return <EmptyState title="No claims yet" hint="Seed the synthetic dataset first." />;

  const change = d.denial_rate_change;
  return (
    <div>
      <div className="page-head">
        <h2>Digest Preview</h2>
        <p>What a periodic claims digest would say, built from the last two service months in the data. Preview only: nothing is emailed or scheduled.</p>
      </div>
      <div className="kpi-grid">
        <KpiCard label={`Denial rate, ${d.month}`} value={d.denial_rate !== null ? fmtPct(d.denial_rate) : "-"}
          sub={change === null ? "no prior month" : `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)} pts vs ${d.prev_month}`} />
        <KpiCard label="Claims this month" value={d.claims.toLocaleString()} sub={`data through ${d.data_through}; latest month may be partial`} />
        <KpiCard label="Highest-denial payer" value={d.worst_payer ? d.worst_payer.payer : "-"}
          sub={d.worst_payer ? `${fmtPct(d.worst_payer.denial_rate)} of ${d.worst_payer.decided.toLocaleString()} decided` : "needs 30+ decided claims"} />
        <KpiCard label="Open high-risk queue" value={d.open_queue.high_risk_pending.toLocaleString()}
          sub={`${fmtMoney(d.open_queue.billed_charges)} billed, not collectible`} />
      </div>
      <Card title="Digest text" subtitle="The summary lines a recipient would see. Synthetic data.">
        <ul style={{ fontSize: 14, lineHeight: 1.7, paddingLeft: 18 }}>
          {d.summary_lines.map((l: string) => <li key={l}>{l}</li>)}
        </ul>
        <p className="footnote">
          Denial rate is denied divided by decided (paid plus denied) claims. Model-based queue figures are scores, not
          outcomes. <Link to="/risk">Open the risk queue</Link>
        </p>
      </Card>
    </div>
  );
}
