import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, EmptyState, ErrorState, Loading, fmtMoney, fmtPct } from "../components/ui";

function claimsLink(scope: Record<string, string>, denialCode?: string) {
  const qs = new URLSearchParams({ status: "denied", ...scope });
  if (denialCode) qs.set("denial_code", denialCode);
  return `/claims?${qs}`;
}

export default function DenialsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const payerParam = searchParams.get("payer_id") || "";
  const payerId = /^[1-9]\d{0,8}$/.test(payerParam) ? payerParam : "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const invalidRange = !!from && !!to && from > to;
  const scope = useMemo(() => {
    const s: Record<string, string> = {};
    if (payerId) s.payer_id = payerId;
    if (from) s.from = from;
    if (to) s.to = to;
    return s;
  }, [payerId, from, to]);
  const scopeKey = new URLSearchParams(scope).toString();
  const scoped = scopeKey !== "";

  const [meta, setMeta] = useState<any>(null);
  // Results are tagged with the scope they were fetched for, so figures and
  // drill-through links never mix two scopes.
  const [result, setResult] = useState<{ key: string; data: any } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api.filters().then(setMeta).catch(() => {});
  }, []);

  useEffect(() => {
    if (invalidRange) return;
    let active = true;
    setError(null);
    api
      .denialsSummary(scopeKey)
      .then((data) => { if (active) setResult({ key: scopeKey, data }); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [scopeKey, invalidRange, attempt]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(scopeKey);
    if (value) next.set(key, value);
    else next.delete(key);
    setSearchParams(next, { replace: true });
  };

  const data = result && result.key === scopeKey ? result.data : null;
  const totals = data?.totals;

  const filters = (
    <Card>
      <div className="filter-bar">
        <div className="field">
          <label htmlFor="denial-payer">Payer</label>
          <select id="denial-payer" value={payerId} onChange={(e) => setFilter("payer_id", e.target.value)}>
            <option value="">All payers</option>
            {meta?.payers.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            {payerId && !meta?.payers.some((p: any) => String(p.id) === payerId) && <option value={payerId}>Payer #{payerId}</option>}
          </select>
        </div>
        <div className="field">
          <label htmlFor="denial-from">Service date from</label>
          <input id="denial-from" type="date" value={from} onChange={(e) => setFilter("from", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="denial-to">Service date to</label>
          <input id="denial-to" type="date" value={to} onChange={(e) => setFilter("to", e.target.value)} />
        </div>
        <button className="btn btn-secondary" disabled={!scoped} onClick={() => setSearchParams({}, { replace: true })}>Reset</button>
      </div>
      {totals && !invalidRange && (
        <div className="scope-summary" role="status">
          <span>
            <strong>{totals.denied.toLocaleString()} denied</strong> of {totals.decided.toLocaleString()} decided claims
            {totals.denial_rate !== null && <> = <strong>{fmtPct(totals.denial_rate)}</strong> denial rate</>}
            {" "}· {totals.pending.toLocaleString()} pending not counted in the rate
          </span>
          {totals.denied > 0 && <Link className="btn btn-primary" to={claimsLink(scope)}>View denied claims</Link>}
        </div>
      )}
      {meta?.date_range?.max && <p className="footnote" style={{ marginBottom: 0 }}>Synthetic service-date data through {meta.date_range.max}. The latest month, and months cut by a date filter, are partial.</p>}
    </Card>
  );

  let body: React.ReactNode = null;
  if (invalidRange)
    body = <div role="alert"><EmptyState title="Check the service dates" hint="The from date must be on or before the to date. Change either date to see results." /></div>;
  else if (error) body = <ErrorState message={error} onRetry={() => setAttempt(attempt + 1)} />;
  else if (!data) body = <Loading label="Loading denial analytics..." />;
  else if (totals.denied === 0)
    body = <EmptyState title="No denied claims in this scope" hint="Change the payer or service dates, or reset the filters." />;

  const head = (
    <div className="page-head">
      <h2>Denial Analytics</h2>
      <p>Reasons, payer patterns and procedure categories behind recorded denials.</p>
    </div>
  );
  if (body) return <div className="denials-page">{head}{filters}{body}</div>;

  return (
    <div className="denials-page">
      {head}
      {filters}

      <div className="grid-2">
        <Card title="Denial rate by payer" subtitle="Ordered by claim volume">
          <Plot
            height={320}
            data={[
              {
                x: data.by_payer.map((p: any) => p.payer),
                y: data.by_payer.map((p: any) => p.denial_rate),
                type: "bar",
                marker: { color: TRACE_COLORS.series },
                customdata: data.by_payer.map((p: any) => [p.denied, p.decided]),
                hovertemplate: "%{x}<br>%{y:.1%}: %{customdata[0]:,} denied / %{customdata[1]:,} decided<extra></extra>",
              },
            ]}
            layout={{ xaxis: { automargin: true }, yaxis: { tickformat: ".0%", title: "Denial rate" }, showlegend: false, margin: { l: 56, r: 24, t: 20, b: 110 } }}
          />
        </Card>

        <Card title="Denial rate trend" subtitle="Monthly">
          <Plot
            height={320}
            data={[
              {
                x: data.trend.map((t: any) => t.month.slice(0, 7)),
                y: data.trend.map((t: any) => t.denial_rate),
                type: "scatter",
                mode: "lines+markers",
                line: { color: TRACE_COLORS.danger, width: 3 },
                customdata: data.trend.map((t: any) => [t.denied, t.decided]),
                hovertemplate: "%{x}<br>%{y:.1%}: %{customdata[0]:,} denied / %{customdata[1]:,} decided<extra></extra>",
              },
            ]}
            layout={{ xaxis: { type: "category", nticks: 8, tickangle: 0, automargin: true }, yaxis: { tickformat: ".0%", rangemode: "tozero" }, showlegend: false }}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Denials by procedure category" subtitle="Share of decided claims denied; hover for counts">
          <Plot
            height={320}
            data={[
              {
                x: data.by_category.map((c: any) => c.category),
                y: data.by_category.map((c: any) => c.denial_rate),
                type: "bar",
                marker: { color: TRACE_COLORS.secondary },
                name: "Denial rate",
                customdata: data.by_category.map((c: any) => [c.denied, c.decided]),
                hovertemplate: "%{x}<br>%{y:.1%}: %{customdata[0]:,} denied / %{customdata[1]:,} decided<extra></extra>",
              },
            ]}
            layout={{ xaxis: { automargin: true }, yaxis: { tickformat: ".0%" }, showlegend: false, margin: { l: 56, r: 24, t: 20, b: 110 } }}
          />
        </Card>

        <Card title="Modeled collectible by denial category" subtitle="Hypothetical: historical paid-amount basis x 65% recovery (documented assumption), not realized revenue. Paid ratios use all synthetic history; denied claims follow the filters">
          <Plot
            height={320}
            data={[
              {
                labels: data.root_causes.map((r: any) => r.category),
                values: data.root_causes.map((r: any) => r.est_recoverable),
                type: "pie",
                hole: 0.45,
                marker: { colors: TRACE_COLORS.series },
                textinfo: "label+percent",
              },
            ]}
            layout={{ showlegend: false }}
          />
        </Card>
      </div>

      <Card title="Denial reasons" subtitle="Recorded reason labels (not proven root causes). Select a denied count to open those claims">
        <p className="footnote" style={{ marginTop: 0 }}>
          Recommended actions are workflow and documentation steps for staff. ClaimQuest never restricts care and
          never makes or automates coverage decisions; medical-necessity categories mean documenting criteria and
          checking payer policy, and every coverage decision stays with humans.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="data">
            <thead>
              <tr>
                <th>Code</th>
                <th>Reason</th>
                <th>Category</th>
                <th style={{ textAlign: "right" }}>Denied</th>
                <th style={{ textAlign: "right" }}>Share</th>
                <th style={{ textAlign: "right" }}>Billed charges</th>
                <th>Recommended action</th>
              </tr>
            </thead>
            <tbody>
              {data.by_reason.map((r: any) => (
                <tr key={r.code}>
                  <td className="mono">{r.code}</td>
                  <td>{r.description}</td>
                  <td>{r.category}</td>
                  <td style={{ textAlign: "right" }}>
                    <Link to={claimsLink(scope, r.code)} aria-label={`View ${r.denied.toLocaleString()} denied claims for ${r.code}`}>{r.denied.toLocaleString()}</Link>
                  </td>
                  <td style={{ textAlign: "right" }}>{fmtPct(r.share)}</td>
                  <td style={{ textAlign: "right" }}>{fmtMoney(r.charges_at_stake)}</td>
                  <td style={{ fontSize: 12.5, maxWidth: 340 }}>{r.recommended_action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
