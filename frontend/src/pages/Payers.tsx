import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import Plot, { TRACE_COLORS } from "../components/Plot";
import { Badge, Card, EmptyState, ErrorState, Loading, fmtMoney, fmtPct } from "../components/ui";

type SortKey = "claims" | "denial_rate" | "avg_risk";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "claims", label: "Claim volume" },
  { key: "denial_rate", label: "Denial rate" },
  { key: "avg_risk", label: "Avg denial risk" },
];

export default function PayersPage() {
  const [data, setData] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<SortKey>("claims");
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .payerScorecard()
      .then((r) => setData(r.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    if (selected === null) {
      setDetail(null);
      return;
    }
    setDetailLoading(true);
    api
      .payerDetail(selected)
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setDetailLoading(false));
  }, [selected]);

  if (loading) return <Loading label="Loading payer scorecard..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data || data.length === 0)
    return <EmptyState title="No payers in the dataset" hint="Seed the synthetic dataset first." />;

  const rows = [...data].sort((a, b) => b[sort] - a[sort]);
  const selectedRow = data.find((r) => r.payer_id === selected);

  return (
    <div>
      <div className="page-head">
        <h2>Payer Scorecard</h2>
        <p>
          Per-payer claim patterns: volume, denial behavior, modeled risk and processing speed. Select a payer to
          drill in.
        </p>
      </div>

      <Card
        title="All payers"
        subtitle="Money figures are hypothetical, on a historical paid-amount basis (never billed = collectible). Risk figures are denial-lr-v1 model scores, not outcomes."
        action={
          <div className="field" style={{ minWidth: 180, margin: 0 }}>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  Sort: {s.label}
                </option>
              ))}
            </select>
          </div>
        }
      >
        <table className="data">
          <thead>
            <tr>
              <th>Payer</th>
              <th>Type</th>
              <th>Claims</th>
              <th>Denial rate</th>
              <th>Avg risk</th>
              <th>High-risk share</th>
              <th>Paid (hyp.)</th>
              <th>Avg days</th>
              <th>Top denial reasons</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.payer_id}
                onClick={() => setSelected(selected === r.payer_id ? null : r.payer_id)}
                style={{ cursor: "pointer", background: selected === r.payer_id ? "#eef4fb" : undefined }}
              >
                <td><strong>{r.payer}</strong></td>
                <td>{r.payer_type.replace(/_/g, " ")}</td>
                <td>{r.claims.toLocaleString()}</td>
                <td>
                  <Badge tone={r.denial_rate >= 0.2 ? "bad" : r.denial_rate >= 0.12 ? "warn" : "good"}>
                    {fmtPct(r.denial_rate)}
                  </Badge>
                </td>
                <td>{fmtPct(r.avg_risk)}</td>
                <td>{fmtPct(r.high_risk_share)}</td>
                <td>{fmtMoney(r.paid)}</td>
                <td>{r.avg_processing_days}</td>
                <td style={{ fontSize: 12, color: "#5b6b7f" }}>
                  {r.top_reasons.map((t: any) => t.reason).join("; ") || "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {selected !== null && (
        <div style={{ marginTop: 16 }}>
          {detailLoading && <Loading label={`Loading ${selectedRow?.payer || "payer"} detail...`} />}
          {!detailLoading && detail && (
            <>
              <div className="grid-2">
                <Card
                  title={`${detail.payer}: denial reasons`}
                  subtitle="Recorded denials, all reasons"
                  action={
                    <Link className="btn btn-secondary" to={`/claims?payer_id=${detail.payer_id}`}>
                      View claims
                    </Link>
                  }
                >
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Reason</th>
                        <th>Category</th>
                        <th>Denied</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.reasons.map((r: any) => (
                        <tr key={r.code}>
                          <td>{r.code}</td>
                          <td>{r.reason}</td>
                          <td>{r.category}</td>
                          <td>
                            <Link to={`/claims?status=denied&payer_id=${detail.payer_id}&denial_code=${r.code}`} aria-label={`View ${r.denied.toLocaleString()} denied claims for ${r.code}`}>{r.denied.toLocaleString()}</Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>

                <Card title={`${detail.payer}: monthly claims and denials`} subtitle="By service month">
                  <Plot
                    height={320}
                    data={[
                      {
                        x: detail.trend.map((t: any) => t.month),
                        y: detail.trend.map((t: any) => t.claims),
                        type: "bar",
                        name: "Claims",
                        marker: { color: "#1b4965" },
                      },
                      {
                        x: detail.trend.map((t: any) => t.month),
                        y: detail.trend.map((t: any) => t.denied),
                        type: "bar",
                        name: "Denied",
                        marker: { color: TRACE_COLORS.danger },
                      },
                    ]}
                    layout={{ barmode: "group", showlegend: true, margin: { l: 56, r: 24, t: 20, b: 60 } }}
                  />
                </Card>
              </div>

              <div style={{ marginTop: 16 }}>
                <Card
                  title={`${detail.payer}: denial-heavy procedure categories`}
                  subtitle="Claim counts by procedure category, highest denial counts first (top 6)"
                >
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th>Claims</th>
                        <th>Denied</th>
                        <th>Denial rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.categories.map((c: any) => (
                        <tr key={c.category}>
                          <td>{c.category}</td>
                          <td>{c.claims.toLocaleString()}</td>
                          <td>{c.denied.toLocaleString()}</td>
                          <td>{fmtPct(c.claims ? c.denied / c.claims : 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
