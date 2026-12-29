import React from "react";

export function KpiCard({
  label,
  value,
  sub,
  delta,
  invert = false,
  change,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: number | null;
  invert?: boolean;
  change?: { text: string; tone: "good" | "bad" | "flat" } | null;
}) {
  let deltaEl = null;
  if (delta !== undefined && delta !== null) {
    const good = invert ? delta < 0 : delta > 0;
    deltaEl = (
      <span className={`kpi-delta ${good ? "delta-good" : "delta-bad"}`}>
        {delta > 0 ? "+" : ""}
        {(delta * 100).toFixed(1)}% vs prior
      </span>
    );
  }
  if (change) deltaEl = <span className={`kpi-delta delta-${change.tone}`}>{change.text}</span>;
  return (
    <div className="card kpi-card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-foot">
        {sub && <span className="kpi-sub">{sub}</span>}
        {deltaEl}
      </div>
    </div>
  );
}

export function Card({ title, subtitle, children, action }: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="card">
      {(title || action) && (
        <div className="card-head">
          <div>
            {title && <h3>{title}</h3>}
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function Loading({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="state-box">
      <div className="spinner" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-box error-state">
      <p className="state-title">Something went wrong</p>
      <p>{message}</p>
      {onRetry && (
        <button className="btn btn-secondary" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="state-box">
      <p className="state-title">{title}</p>
      {hint && <p>{hint}</p>}
    </div>
  );
}

export function Badge({ tone, children }: { tone: "good" | "bad" | "warn" | "neutral"; children: React.ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function statusTone(status: string): "good" | "bad" | "warn" {
  return status === "paid" ? "good" : status === "denied" ? "bad" : "warn";
}

export function riskTone(band: string | null | undefined): "bad" | "warn" | "good" | "neutral" {
  if (band === "high") return "bad";
  if (band === "medium") return "warn";
  if (band === "low") return "good";
  return "neutral";
}

export const fmtMoney = (n: number | null | undefined) =>
  n === null || n === undefined ? "-" : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

export const fmtPct = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "-" : `${(n * 100).toFixed(digits)}%`;
