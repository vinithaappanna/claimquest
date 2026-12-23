import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, exportClaimsCsv } from "../api";
import { useAuth } from "../auth";
import { Badge, Card, EmptyState, ErrorState, Loading, fmtMoney, riskTone, statusTone } from "../components/ui";

const RISK_PRESETS = ["", "0", "0.18", "0.35"];
function normalizeRisk(value: unknown): string {
  if (value === null || value === undefined || String(value).trim() === "") return "";
  const risk = Number(value);
  return Number.isFinite(risk) && risk >= 0 && risk <= 1 ? String(risk) : "";
}

export default function ClaimsExplorerPage() {
  const { role } = useAuth();
  const canWrite = role === "analyst";
  const [searchParams, setSearchParams] = useSearchParams();
  const [meta, setMeta] = useState<any>(null);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(searchParams.get("search") || "");
  const [status, setStatus] = useState(searchParams.get("status") || "");
  const [payerId, setPayerId] = useState(searchParams.get("payer_id") || "");
  const [category, setCategory] = useState(searchParams.get("category") || "");
  const [minRisk, setMinRisk] = useState(normalizeRisk(searchParams.get("min_risk")));
  const [denialCode, setDenialCode] = useState(searchParams.get("denial_code") || "");
  const [from, setFrom] = useState(searchParams.get("from") || "");
  const [to, setTo] = useState(searchParams.get("to") || "");
  const invalidRange = !!from && !!to && from > to;
  const [sort, setSort] = useState(searchParams.get("sort") === "risk" ? "risk" : "service_date");
  const [page, setPage] = useState(() => {
    const n = Number(searchParams.get("page"));
    return Number.isSafeInteger(n) && n >= 1 ? n : 1;
  });
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [worklists, setWorklists] = useState<any[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [savingList, setSavingList] = useState(false);
  const [listName, setListName] = useState("");

  const refreshWorklists = useCallback(() => {
    api.worklists().then((r) => setWorklists(r.items || [])).catch(() => {});
  }, []);

  useEffect(refreshWorklists, [refreshWorklists]);

  const applyWorklist = (id: string) => {
    const wl = worklists.find((w) => String(w.id) === id);
    if (!wl) return;
    const f = wl.filters || {};
    setSearch(f.search || "");
    setStatus(f.status || "");
    setPayerId(f.payer_id ? String(f.payer_id) : "");
    setCategory(f.category || "");
    setMinRisk(normalizeRisk(f.min_risk));
    setDenialCode(f.denial_code || "");
    setFrom(f.from || "");
    setTo(f.to || "");
    setPage(1);
    setActiveListId(String(wl.id));
  };

  const currentFilters = useMemo(() => {
    const f: Record<string, string | number> = {};
    if (search) f.search = search;
    if (status) f.status = status;
    if (payerId) f.payer_id = Number(payerId);
    if (category) f.category = category;
    if (denialCode) f.denial_code = denialCode;
    if (from) f.from = from;
    if (to) f.to = to;
    if (minRisk) f.min_risk = Number(minRisk);
    return f;
  }, [search, status, payerId, category, denialCode, from, to, minRisk]);

  const saveWorklist = async () => {
    const name = listName.trim();
    if (!name || invalidRange) return;
    try {
      const created = await api.createWorklist(name, currentFilters);
      setNotice(`Saved worklist \"${name}\". It is now the active worklist.`);
      setListName("");
      setSavingList(false);
      if (created && created.id !== undefined) setActiveListId(String(created.id));
      refreshWorklists();
    } catch (e: any) {
      setNotice(`Could not save worklist: ${e.message}`);
    }
  };

  useEffect(() => {
    api.filters().then(setMeta).catch(() => {});
  }, []);

  const load = useCallback(() => {
    if (invalidRange) return;
    setLoading(true);
    setError(null);
    let active = true;
    api.claims({ ...currentFilters, sort, page, page_size: 25 })
      .then(result => {
        if (!active) return;
        const last = Math.max(1, Math.ceil(result.total / result.page_size));
        if (page > last) setPage(last);
        else { setData(result); setLoading(false); }
      })
      .catch(e => { if (active) { setError(e.message); setLoading(false); } });
    return () => { active = false; };
  }, [currentFilters, invalidRange, sort, page]);

  useEffect(() => {
    const params = Object.fromEntries(Object.entries(currentFilters).map(([key, value]) => [key, String(value)]));
    if (sort === "risk") params.sort = sort;
    if (page > 1) params.page = String(page);
    setSearchParams(params, { replace: true });
    return load();
  }, [load]);

  const filtersEqual = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => String(a[k]) === String(b[k]));
  };

  const activeWorklist = worklists.find((w) => String(w.id) === activeListId);
  const noFiltersActive = Object.keys(currentFilters).length === 0;
  const worklistModified = !!activeWorklist && !noFiltersActive && !filtersEqual(activeWorklist.filters || {}, currentFilters);
  const worklistSelectValue = activeWorklist && !noFiltersActive && !worklistModified ? String(activeWorklist.id) : worklistModified ? "__modified" : "";

  const applyFilter = (setter: (v: string) => void) => (v: string) => {
    setPage(1);
    setter(v);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="claims-explorer">
      <div className="page-head">
        <h2>Claims Explorer</h2>
        <p>Search, filter and drill into individual claims.</p>
      </div>

      <Card>
        <div className="filter-bar" style={{ marginBottom: 10 }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label htmlFor="claim-worklist">Worklists</label>
            <select id="claim-worklist"
              value={worklistSelectValue}
              onChange={(e) => { if (e.target.value && e.target.value !== "__modified") applyWorklist(e.target.value); }}
            >
              <option value="">Apply a saved worklist...</option>
              {worklistModified && (
                <option value="__modified" disabled>
                  {activeWorklist.name} (modified)
                </option>
              )}
              {worklists.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({(w.claims ?? 0).toLocaleString()} claims)
                </option>
              ))}
            </select>
          </div>
          {!canWrite ? (
            <span className="footnote">Viewer role: read-only (saving worklists and CSV export need the analyst role).</span>
          ) : savingList ? (
            <div className="field" style={{ minWidth: 280 }}>
              <label>Name this worklist</label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  placeholder="e.g. High-risk pending"
                  value={listName}
                  onChange={(e) => setListName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") saveWorklist(); }}
                />
                <button className="btn btn-primary" disabled={invalidRange || !listName.trim()} onClick={saveWorklist}>Save</button>
                <button className="btn btn-secondary" onClick={() => { setSavingList(false); setListName(""); }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button className="btn btn-secondary" disabled={invalidRange} onClick={() => setSavingList(true)}>
              Save current filters as worklist
            </button>
          )}
        </div>

        <div className="filter-bar">
          <div className="field" style={{ minWidth: 220 }}>
            <label>Search</label>
            <input
              type="text"
              placeholder="Claim #, procedure, member ref"
              value={search}
              onChange={(e) => applyFilter(setSearch)(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Status</label>
            <select value={status} onChange={(e) => {
              applyFilter(setStatus)(e.target.value);
              // Only denied claims carry a reason; other statuses would always be empty.
              if (e.target.value === "paid" || e.target.value === "pending") setDenialCode("");
            }}>
              <option value="">All</option>
              <option value="paid">Paid</option>
              <option value="denied">Denied</option>
              <option value="pending">Pending</option>
            </select>
          </div>
          <div className="field">
            <label>Payer</label>
            <select value={payerId} onChange={(e) => applyFilter(setPayerId)(e.target.value)}>
              <option value="">All payers</option>
              {meta?.payers.map((p: any) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Category</label>
            <select value={category} onChange={(e) => applyFilter(setCategory)(e.target.value)}>
              <option value="">All categories</option>
              {meta?.procedure_categories.map((c: string) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="claim-denial-reason">Denial reason</label>
            <select id="claim-denial-reason" style={{ maxWidth: 260 }} value={denialCode} onChange={(e) => {
              applyFilter(setDenialCode)(e.target.value);
              if (e.target.value) setStatus("denied");
            }}>
              <option value="">Any reason</option>
              {meta?.denial_reasons.map((r: any) => (
                <option key={r.code} value={r.code}>{r.code} · {r.description}</option>
              ))}
              {denialCode && !meta?.denial_reasons.some((r: any) => r.code === denialCode) && <option value={denialCode}>{denialCode}</option>}
            </select>
          </div>
          <div className="field">
            <label htmlFor="claim-min-risk">Min denial risk</label>
            <select id="claim-min-risk" value={minRisk} onChange={(e) => applyFilter(setMinRisk)(e.target.value)}>
              <option value="">Any score or unscored</option>
              <option value="0">Scored only</option>
              <option value="0.18">At least 18%</option>
              <option value="0.35">At least 35%</option>
              {!RISK_PRESETS.includes(minRisk) && <option value={minRisk}>At least {(Number(minRisk) * 100).toLocaleString("en-US", { maximumFractionDigits: 12 })}%</option>}
            </select>
          </div>
          <div className="field">
            <label htmlFor="claim-sort">Sort order</label>
            <select id="claim-sort" value={sort} onChange={e => { setSort(e.target.value === "risk" ? "risk" : "service_date"); setPage(1); }}>
              <option value="service_date">Newest service date</option>
              <option value="risk">Highest denial risk</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="claim-service-from">Service date from</label>
            <input id="claim-service-from" type="date" value={from} onChange={e => applyFilter(setFrom)(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="claim-service-to">Service date to</label>
            <input id="claim-service-to" type="date" value={to} onChange={e => applyFilter(setTo)(e.target.value)} />
          </div>
          <button
            className="btn btn-secondary"
            onClick={() => {
              setSearch("");
              setStatus("");
              setPayerId("");
              setCategory("");
              setDenialCode("");
              setMinRisk("");
              setFrom("");
              setTo("");
              setSort("service_date");
              setPage(1);
              setActiveListId(null);
            }}
          >
            Reset
          </button>
          <button
            className="btn btn-secondary"
            disabled={exporting || !canWrite || invalidRange}
            title={canWrite ? "Download the current filter set as CSV (up to 10,000 rows)" : "CSV export needs the analyst role"}
            onClick={async () => {
              setExporting(true);
              setNotice(null);
              try {
                const { rowCount, capped } = await exportClaimsCsv(currentFilters);
                if (capped)
                  setNotice(
                    `Export truncated at the 10,000-row cap - the CSV holds the ${(rowCount ?? 10000).toLocaleString()} most recent matching claims. Refine the filters to export the rest.`
                  );
                else if (rowCount !== null) setNotice(`Exported ${rowCount.toLocaleString()} claims to CSV.`);
              } catch (e: any) {
                setNotice(`Could not export CSV: ${e.message}`);
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? "Exporting..." : "Export CSV"}
          </button>
        </div>

        {notice && (
          <div className="notice" role="status" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <span>{notice}</span>
            <button className="btn btn-secondary" style={{ padding: "2px 10px" }} onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}

        {meta?.date_range?.max && <p className="footnote">Synthetic service-date data through {meta.date_range.max}. The latest month may be partial.</p>}

        {invalidRange ? (
          <div role="alert"><EmptyState title="Check the service dates" hint="The from date must be on or before the to date. Change either date to see results." /></div>
        ) : loading ? (
          <Loading label="Loading claims..." />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="No claims match these filters" hint="Try widening the filters or clearing the search." />
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Claim #</th>
                    <th>Service date</th>
                    <th>Status</th>
                    <th>Payer</th>
                    <th>Provider</th>
                    <th>Procedure</th>
                    <th style={{ textAlign: "right" }}>Billed charge</th>
                    <th style={{ textAlign: "right" }}>Paid</th>
                    <th>Denial risk</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((c: any) => (
                    <tr key={c.claim_number}>
                      <td>
                        <Link to={`/claims/${c.claim_number}`}>{c.claim_number}</Link>
                      </td>
                      <td>{c.service_date}</td>
                      <td>
                        <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                      </td>
                      <td>{c.payer}</td>
                      <td>{c.provider}</td>
                      <td>
                        {c.procedure_code} · {c.procedure.length > 36 ? c.procedure.slice(0, 36) + "…" : c.procedure}
                      </td>
                      <td style={{ textAlign: "right" }}>{fmtMoney(c.charge)}</td>
                      <td style={{ textAlign: "right" }}>{fmtMoney(c.paid)}</td>
                      <td>
                        {c.risk_band ? (
                          <Badge tone={riskTone(c.risk_band)}>
                            {c.risk_band} {(c.risk_score * 100).toFixed(0)}%
                          </Badge>
                        ) : (
                          <span style={{ color: "#9fb3c8" }}>unscored</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span>
                Page {data.page} of {totalPages} · {data.total.toLocaleString()} claims
              </span>
              <button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button className="btn btn-secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
