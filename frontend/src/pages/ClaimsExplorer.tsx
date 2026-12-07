import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, exportClaimsCsv } from "../api";
import { useAuth } from "../auth";
import { Badge, Card, EmptyState, ErrorState, Loading, fmtMoney, riskTone, statusTone } from "../components/ui";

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
  const [minRisk, setMinRisk] = useState(searchParams.get("min_risk") || "");
  const [page, setPage] = useState(Number(searchParams.get("page") || 1));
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
    setMinRisk(f.min_risk !== undefined && f.min_risk !== "" ? String(f.min_risk) : "");
    setPage(1);
    setActiveListId(String(wl.id));
  };

  const saveWorklist = async () => {
    const name = listName.trim();
    if (!name) return;
    const filters: Record<string, unknown> = {};
    if (search) filters.search = search;
    if (status) filters.status = status;
    if (payerId) filters.payer_id = Number(payerId);
    if (category) filters.category = category;
    if (minRisk) filters.min_risk = Number(minRisk);
    try {
      const created = await api.createWorklist(name, filters);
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
    setLoading(true);
    setError(null);
    api
      .claims({ search, status, payer_id: payerId, category, min_risk: minRisk, page, page_size: 25 })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [search, status, payerId, category, minRisk, page]);

  useEffect(() => {
    const params: Record<string, string> = {};
    if (search) params.search = search;
    if (status) params.status = status;
    if (payerId) params.payer_id = payerId;
    if (category) params.category = category;
    if (minRisk) params.min_risk = minRisk;
    if (page > 1) params.page = String(page);
    setSearchParams(params, { replace: true });
    load();
  }, [load]);

  const currentFilters = useMemo(() => {
    const f: Record<string, unknown> = {};
    if (search) f.search = search;
    if (status) f.status = status;
    if (payerId) f.payer_id = Number(payerId);
    if (category) f.category = category;
    if (minRisk) f.min_risk = Number(minRisk);
    return f;
  }, [search, status, payerId, category, minRisk]);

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
    <div>
      <div className="page-head">
        <h2>Claims Explorer</h2>
        <p>Search, filter and drill into individual claims.</p>
      </div>

      <Card>
        <div className="filter-bar" style={{ marginBottom: 10 }}>
          <div className="field" style={{ minWidth: 260 }}>
            <label>Worklists</label>
            <select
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
                <button className="btn btn-primary" onClick={saveWorklist}>Save</button>
                <button className="btn btn-secondary" onClick={() => { setSavingList(false); setListName(""); }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button className="btn btn-secondary" onClick={() => setSavingList(true)}>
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
            <select value={status} onChange={(e) => applyFilter(setStatus)(e.target.value)}>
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
            <label>Min denial risk</label>
            <select value={minRisk} onChange={(e) => applyFilter(setMinRisk)(e.target.value)}>
              <option value="">Any</option>
              <option value="0.18">Medium+</option>
              <option value="0.35">High only</option>
            </select>
          </div>
          <button
            className="btn btn-secondary"
            onClick={() => {
              setSearch("");
              setStatus("");
              setPayerId("");
              setCategory("");
              setMinRisk("");
              setPage(1);
              setActiveListId(null);
            }}
          >
            Reset
          </button>
          <button
            className="btn btn-secondary"
            disabled={exporting || !canWrite}
            title={canWrite ? "Download the current filter set as CSV (up to 10,000 rows)" : "CSV export needs the analyst role"}
            onClick={async () => {
              setExporting(true);
              setNotice(null);
              try {
                const { rowCount, capped } = await exportClaimsCsv({ search, status, payer_id: payerId, category, min_risk: minRisk });
                if (capped)
                  setNotice(
                    `Export truncated at the 10,000-row cap - the CSV holds the ${(rowCount ?? 10000).toLocaleString()} most recent matching claims. Refine the filters to export the rest.`
                  );
                else if (rowCount !== null) setNotice(`Exported ${rowCount.toLocaleString()} claims to CSV.`);
              } catch (e: any) {
                setError(e.message);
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

        {loading ? (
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
                    <th style={{ textAlign: "right" }}>Charge</th>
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
