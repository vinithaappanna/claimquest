import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { Badge, Card, ErrorState, Loading, fmtMoney, riskTone, statusTone } from "../components/ui";

export default function ClaimDetailPage() {
  const { claimNumber } = useParams();
  const [claim, setClaim] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!claimNumber) return;
    setLoading(true);
    setError(null);
    api
      .claimDetail(claimNumber)
      .then(setClaim)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [claimNumber]);

  useEffect(load, [load]);

  if (loading) return <Loading label="Loading claim..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!claim) return null;

  const fields: [string, React.ReactNode][] = [
    ["Status", <Badge tone={statusTone(claim.status)}>{claim.status}</Badge>],
    ["Payer", `${claim.payer} (${claim.payer_type.replace(/_/g, " ")})`],
    ["Provider", `${claim.provider} · ${claim.specialty}, ${claim.state}`],
    ["Procedure", `${claim.procedure_code} · ${claim.procedure}`],
    ["Category", claim.category],
    ["Member", `${claim.member_ref} · ${claim.age_band} · ${claim.plan_type}`],
    ["Service date", claim.service_date],
    ["Received", claim.received_date],
    ["Processed", claim.processed_date || "not yet"],
    ["Channel", claim.submission_channel],
    ["Prior auth", claim.prior_auth_obtained === 1 ? "obtained" : claim.prior_auth_obtained === 0 ? "required, not obtained" : "not required"],
    ["Units", claim.units],
    ["Charge", fmtMoney(claim.charge)],
    ["Paid", fmtMoney(claim.paid)],
  ];

  return (
    <div>
      <div className="page-head">
        <h2>
          <Link to="/claims" style={{ color: "inherit", textDecoration: "none" }}>
            Claims
          </Link>{" "}
          / <span className="mono">{claim.claim_number}</span>
        </h2>
        <p>Claim detail, adjudication history and model assessment.</p>
      </div>

      <div className="grid-2">
        <Card title="Claim summary">
          <table className="data">
            <tbody>
              {fields.map(([k, v]) => (
                <tr key={k}>
                  <td style={{ width: 150, color: "#5b6b7f", fontWeight: 600 }}>{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div>
          {claim.status === "denied" && (
            <Card title="Denial analysis" subtitle={`${claim.denial_code} · ${claim.denial_category}`}>
              <p style={{ fontSize: 13.5, marginTop: 0 }}>{claim.denial_description}</p>
              <p style={{ fontSize: 13 }}>
                <strong>Recorded reason category:</strong> {claim.root_cause}
              </p>
              <p style={{ fontSize: 13 }}>
                <strong>Recommended action:</strong> {claim.recommended_action}
              </p>
            </Card>
          )}

          <Card title="Denial-risk assessment" subtitle={claim.model_version ? `Model ${claim.model_version}` : undefined}>
            {claim.risk_score === null || claim.risk_score === undefined ? (
              <p style={{ fontSize: 13 }}>This claim has not been scored yet. Run model training to score it.</p>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                  <span style={{ fontSize: 26, fontWeight: 700 }}>{(claim.risk_score * 100).toFixed(0)}%</span>
                  <Badge tone={riskTone(claim.risk_band)}>{claim.risk_band} risk</Badge>
                </div>
                <ul className="factor-list">
                  {(claim.top_factors || []).map((f: any, i: number) => (
                    <li key={i}>
                      <span>{f.factor}</span>
                      <span style={{ color: f.direction === "raises risk" ? "#c44536" : "#2e7d4f", fontWeight: 600 }}>
                        {f.direction}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="footnote">
                  Model explanations describe associations in synthetic data; they are not causal findings.
                </p>
              </>
            )}
          </Card>

          <Card title="Adjudication history">
            <ul className="timeline">
              {claim.events.map((e: any, i: number) => (
                <li key={i}>
                  <span className="t-date">{e.event_date}</span>
                  <span className="t-type">{e.event_type.replace(/_/g, " ")}</span>
                  <span>{e.note}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
