import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Card, EmptyState, ErrorState, Loading, fmtMoney, fmtPct } from "../components/ui";

export default function DenialsPage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .denialsSummary()
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  if (loading) return <Loading label="Loading denial analytics..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data || data.by_reason.length === 0)
    return <EmptyState title="No denials in the dataset" hint="The quality gates keep denial data consistent; seed again if empty." />;

  return (
    <div>
      <div className="page-head">
        <h2>Denial Analytics</h2>
        <p>Reasons, payer patterns and procedure categories behind recorded denials.</p>
      </div>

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
              },
            ]}
            layout={{ yaxis: { tickformat: ".0%", title: "Denial rate" }, showlegend: false, margin: { l: 56, r: 24, t: 20, b: 110 } }}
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
              },
            ]}
            layout={{ yaxis: { tickformat: ".0%" }, showlegend: false }}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title="Denials by procedure category" subtitle="Rate and volume">
          <Plot
            height={320}
            data={[
              {
                x: data.by_category.map((c: any) => c.category),
                y: data.by_category.map((c: any) => c.denial_rate),
                type: "bar",
                marker: { color: TRACE_COLORS.secondary },
                name: "Denial rate",
              },
            ]}
            layout={{ yaxis: { tickformat: ".0%" }, showlegend: false, margin: { l: 56, r: 24, t: 20, b: 110 } }}
          />
        </Card>

        <Card title="Modeled collectible by denial category" subtitle="Hypothetical: historical paid-amount basis x 65% recovery (documented assumption), not realized revenue">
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

      <Card title="Top denial reasons" subtitle="Recorded reason labels (not proven root causes) and the action ClaimQuest recommends">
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
                <th style={{ textAlign: "right" }}>Charges at stake</th>
                <th>Recommended action</th>
              </tr>
            </thead>
            <tbody>
              {data.by_reason.map((r: any) => (
                <tr key={r.code}>
                  <td className="mono">{r.code}</td>
                  <td>{r.description}</td>
                  <td>{r.category}</td>
                  <td style={{ textAlign: "right" }}>{r.denied.toLocaleString()}</td>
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
