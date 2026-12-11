import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import AdminNav from './AdminNav';
import { useAdminRole } from './useAdminRole';
import { canSaveReports } from '../lib/admin-roles';
import {
  BLANK,
  DEFAULT_CONFIG,
  EMPTY_METRICS,
  FIELDS,
  FIELD_BY_KEY,
  KEY_SEP,
  METRICS,
  PRESET_REPORTS,
  REPORT_LEAD_COLUMNS,
  compareValues,
  crossTabCsv,
  dateBounds,
  emailCounts,
  fieldValue,
  filterLeads,
  formatMetric,
  normalizeConfig,
  reportCsv,
  runReport,
  sortRows,
  valueLabel,
  zonedDay,
  type DatePreset,
  type FieldKey,
  type MetricKey,
  type ReportConfig,
  type ReportEmail,
  type ReportFilter,
  type ReportLead,
  type SortKey,
} from '../lib/reports';

interface SavedReport {
  id: string;
  name: string;
  config: unknown;
  updated_at: string;
}

const DATE_PRESETS: Array<{ key: DatePreset; label: string }> = [
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
  { key: 'ytd', label: 'This year' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

type CrossSort = { by: 'label' } | { by: 'total' } | { by: 'col'; value: string };

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminReports() {
  const { role, email: myEmail } = useAdminRole();
  // Viewers may run and read saved reports but not save or delete them (RLS enforces the same).
  const canSave = canSaveReports(role);
  const [leads, setLeads] = useState<ReportLead[]>([]);
  const [emails, setEmails] = useState<ReportEmail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<ReportConfig>(PRESET_REPORTS[0].config);
  const [title, setTitle] = useState<string>(PRESET_REPORTS[0].name);
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const [saveName, setSaveName] = useState('');
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const [crossSort, setCrossSort] = useState<{ key: CrossSort; dir: 'asc' | 'desc' }>({ key: { by: 'label' }, dir: 'asc' });

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    try {
      setLoading(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        window.location.href = '/admin/login';
        return;
      }
      const [l, e, s] = await Promise.all([
        supabase.from('leads').select(REPORT_LEAD_COLUMNS).order('created_at', { ascending: true }),
        supabase.from('lead_emails').select('lead_id,status'),
        supabase.from('saved_reports').select('id,name,config,updated_at').order('name'),
      ]);
      if (l.error) throw l.error;
      if (e.error) throw e.error;
      if (s.error) throw s.error;
      setLeads((l.data as unknown as ReportLead[]) || []);
      setEmails((e.data as ReportEmail[]) || []);
      setSaved((s.data as SavedReport[]) || []);
      setError(null);
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadSaved() {
    const { data, error } = await supabase.from('saved_reports').select('id,name,config,updated_at').order('name');
    if (error) setNotice({ kind: 'err', text: `Could not load saved reports: ${error.message}` });
    else setSaved((data as SavedReport[]) || []);
  }

  const today = zonedDay(new Date().toISOString());
  const result = useMemo(() => runReport(leads, emails, config, today), [leads, emails, config, today]);
  const groups: FieldKey[] = config.groupBy2 ? [config.groupBy, config.groupBy2] : [config.groupBy];
  const crossTabMode = groups.length === 2 && config.layout !== 'flat';
  const main = config.mainMetric;
  const mainLabel = METRICS.find((m) => m.key === main)!.label;

  // Values available to filter on: every value present in the date window, before filters.
  const valueOptions = useMemo(() => {
    const counts = emailCounts(emails, config.includeDryRun);
    const ctx = { emailedLeadIds: new Set(counts.keys()) };
    const inWindow = filterLeads(leads, { ...config, filters: [] }, today, ctx);
    return (field: FieldKey, keep: string[]) => {
      const tally = new Map<string, number>();
      for (const lead of inWindow) {
        const v = fieldValue(lead, field, ctx);
        tally.set(v, (tally.get(v) || 0) + 1);
      }
      for (const v of keep) if (!tally.has(v)) tally.set(v, 0);
      return [...tally.entries()].sort((a, b) => compareValues(field, a[0], b[0]));
    };
  }, [leads, emails, config, today]);

  function update(patch: Partial<ReportConfig>) {
    setConfig((c) => {
      const next = { ...c, ...patch };
      if (next.groupBy2 === next.groupBy) next.groupBy2 = null;
      return next;
    });
    setSort(null);
    // An edited preset or saved report is no longer that report; the save box keeps its name so
    // saving again updates the saved report it came from.
    setTitle('Custom report');
  }

  function applyConfig(name: string, c: ReportConfig, savedName = '') {
    setConfig(normalizeConfig(c));
    setTitle(name);
    setSaveName(savedName);
    setSort(null);
    setCrossSort({ key: { by: 'label' }, dir: 'asc' });
    setNotice(null);
  }

  function setFilter(i: number, patch: Partial<ReportFilter>) {
    const filters = config.filters.map((f, j) => (j === i ? { ...f, ...patch } : f));
    update({ filters });
  }

  async function save() {
    const name = saveName.trim();
    if (!name) {
      setNotice({ kind: 'err', text: 'Give the report a name first.' });
      return;
    }
    const existing = saved.find((r) => r.name.trim().toLowerCase() === name.toLowerCase());
    const payload = { name, config };
    const { error } = existing
      ? await supabase.from('saved_reports').update(payload).eq('id', existing.id)
      : await supabase.from('saved_reports').insert(payload);
    if (error) {
      setNotice({ kind: 'err', text: `Save failed: ${error.message}` });
      return;
    }
    setTitle(name);
    setNotice({ kind: 'ok', text: existing ? `Updated "${name}".` : `Saved "${name}".` });
    loadSaved();
  }

  async function remove(r: SavedReport) {
    if (!window.confirm(`Delete the saved report "${r.name}"?`)) return;
    const { error } = await supabase.from('saved_reports').delete().eq('id', r.id);
    if (error) setNotice({ kind: 'err', text: `Delete failed: ${error.message}` });
    else {
      setNotice({ kind: 'ok', text: `Deleted "${r.name}".` });
      loadSaved();
    }
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = '/admin/login';
  }

  /* ---------------------------------------------------------------- flat table */

  const flatRows = sort ? sortRows(result.rows, groups, sort.key, sort.dir) : result.rows;
  const maxMain = Math.max(0, ...result.rows.map((r) => r.metrics[main] ?? 0));

  function clickSort(key: SortKey) {
    setSort((s) => {
      const same = s && JSON.stringify(s.key) === JSON.stringify(key);
      const dir = same ? (s!.dir === 'asc' ? 'desc' : 'asc') : key.col === 'group' ? 'asc' : 'desc';
      return { key, dir };
    });
  }
  function arrow(key: SortKey) {
    if (!sort || JSON.stringify(sort.key) !== JSON.stringify(key)) return '';
    return sort.dir === 'asc' ? ' ▲' : ' ▼';
  }

  /* ---------------------------------------------------------------- cross-tab */

  const cells = new Map(result.rows.map((r) => [r.key, r.metrics]));
  const rowValues = [...new Set(result.rows.map((r) => r.values[0]))];
  const sortedRowValues = [...rowValues].sort((a, b) => {
    const sign = crossSort.dir === 'asc' ? 1 : -1;
    const k = crossSort.key;
    if (k.by === 'label') return sign * compareValues(groups[0], a, b);
    const val = (rv: string) =>
      k.by === 'total' ? result.rowTotals.get(rv)?.[main] ?? null : (cells.get(rv + KEY_SEP + k.value) ?? EMPTY_METRICS)[main];
    const x = val(a);
    const y = val(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return sign * (x - y);
  });
  const maxCell = Math.max(0, ...result.rows.map((r) => r.metrics[main] ?? 0));

  function clickCross(key: CrossSort) {
    setCrossSort((s) => {
      const same = JSON.stringify(s.key) === JSON.stringify(key);
      return { key, dir: same ? (s.dir === 'asc' ? 'desc' : 'asc') : key.by === 'label' ? 'asc' : 'desc' };
    });
  }
  function crossArrow(key: CrossSort) {
    if (JSON.stringify(crossSort.key) !== JSON.stringify(key)) return '';
    return crossSort.dir === 'asc' ? ' ▲' : ' ▼';
  }

  function downloadCsv() {
    const slug = (title || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const csv = crossTabMode
      ? crossTabCsv(result, groups, main, sortedRowValues)
      : reportCsv(result, groups, flatRows);
    download(`sbd-${slug || 'report'}-${today}.csv`, csv);
  }

  const bar = (value: number | null, max: number) => {
    const pct = value && max ? Math.max(2, Math.round((value / max) * 100)) : 0;
    return (
      <div className="rpt-bar" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </div>
    );
  };

  const bounds = dateBounds(config, today);
  const rangeText = bounds.from || bounds.to
    ? `${bounds.from || 'first lead'} to ${bounds.to || 'today'}`
    : 'all time';

  if (loading) return <div className="admin-loading">Loading reports...</div>;
  if (error) return <div className="admin-error">Error: {error}</div>;

  return (
    <div className="admin-reports">
      <header className="admin-header">
        <div className="admin-header-inner">
          <div className="admin-title">
            <h2>Reports</h2>
            <AdminNav current="reports" role={role} email={myEmail} />
          </div>
          <div className="admin-actions">
            <button onClick={loadAll} className="btn-small">Refresh</button>
            <button onClick={handleLogout} className="btn-small btn-ghost">Logout</button>
          </div>
        </div>
      </header>

      <div className="rpt-layout">
        <aside className="rpt-side">
          <h3>Preset reports</h3>
          <ul className="rpt-list">
            {PRESET_REPORTS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`rpt-link ${title === p.name ? 'is-active' : ''}`}
                  data-preset={p.id}
                  onClick={() => applyConfig(p.name, p.config)}
                >
                  {p.name}
                </button>
              </li>
            ))}
          </ul>

          <h3>Saved reports</h3>
          {saved.length === 0 ? (
            <p className="rpt-muted">{canSave ? 'None yet. Build a report and save it below the controls.' : 'None yet.'}</p>
          ) : (
            <ul className="rpt-list">
              {saved.map((r) => (
                <li key={r.id} className="rpt-saved">
                  <button
                    type="button"
                    className={`rpt-link ${title === r.name ? 'is-active' : ''}`}
                    data-saved={r.name}
                    onClick={() => applyConfig(r.name, normalizeConfig(r.config), r.name)}
                  >
                    {r.name}
                  </button>
                  {canSave && (
                    <button type="button" className="rpt-x" title={`Delete ${r.name}`} aria-label={`Delete ${r.name}`} onClick={() => remove(r)}>
                      &times;
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="rpt-main">
          <section className="detail-block rpt-builder">
            <h3>Report builder</h3>
            <div className="rpt-controls">
              <div className="form-group">
                <label htmlFor="rpt-range">Date range (created)</label>
                <select id="rpt-range" value={config.datePreset} onChange={(e) => update({ datePreset: e.target.value as DatePreset })}>
                  {DATE_PRESETS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
              </div>
              {config.datePreset === 'custom' && (
                <>
                  <div className="form-group">
                    <label htmlFor="rpt-from">From</label>
                    <input id="rpt-from" type="date" value={config.from || ''} onChange={(e) => update({ from: e.target.value || undefined })} />
                  </div>
                  <div className="form-group">
                    <label htmlFor="rpt-to">To</label>
                    <input id="rpt-to" type="date" value={config.to || ''} onChange={(e) => update({ to: e.target.value || undefined })} />
                  </div>
                </>
              )}
              <div className="form-group">
                <label htmlFor="rpt-group">Group by</label>
                <select id="rpt-group" value={config.groupBy} onChange={(e) => update({ groupBy: e.target.value as FieldKey })}>
                  {FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="rpt-group2">Then by (cross-tab)</label>
                <select id="rpt-group2" value={config.groupBy2 || ''} onChange={(e) => update({ groupBy2: (e.target.value || null) as FieldKey | null })}>
                  <option value="">(none)</option>
                  {FIELDS.filter((f) => f.key !== config.groupBy).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="rpt-metric">{groups.length === 2 && config.layout !== 'flat' ? 'Cell metric' : 'Bar metric'}</label>
                <select id="rpt-metric" value={main} onChange={(e) => update({ mainMetric: e.target.value as MetricKey })}>
                  {METRICS.map((m) => <option key={m.key} value={m.key} title={m.hint}>{m.label}</option>)}
                </select>
              </div>
              {groups.length === 2 && (
                <div className="form-group">
                  <label htmlFor="rpt-layout">Layout</label>
                  <select id="rpt-layout" value={config.layout || 'crosstab'} onChange={(e) => update({ layout: e.target.value as 'crosstab' | 'flat' })}>
                    <option value="crosstab">Cross-tab</option>
                    <option value="flat">Flat list (all metrics)</option>
                  </select>
                </div>
              )}
              <label className="rpt-check">
                <input type="checkbox" checked={config.includeDryRun} onChange={(e) => update({ includeDryRun: e.target.checked })} />
                Count dry-run emails
              </label>
            </div>

            {FIELD_BY_KEY[config.groupBy].hint && <p className="rpt-muted">{FIELD_BY_KEY[config.groupBy].label}: {FIELD_BY_KEY[config.groupBy].hint}.</p>}

            <div className="rpt-filters">
              <h4>Filters</h4>
              {config.filters.length === 0 && <p className="rpt-muted">No filters: every lead in the date range is counted.</p>}
              {config.filters.map((f, i) => (
                <div className="rpt-filter" key={i} data-filter-index={i}>
                  <div className="rpt-filter-hd">
                    <select aria-label="Filter field" value={f.field} onChange={(e) => setFilter(i, { field: e.target.value as FieldKey, values: [] })}>
                      {FIELDS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </select>
                    <select aria-label="Filter operator" value={f.op} onChange={(e) => setFilter(i, { op: e.target.value as 'in' | 'not_in' })}>
                      <option value="in">is any of</option>
                      <option value="not_in">is none of</option>
                    </select>
                    <button type="button" className="btn-small btn-ghost" onClick={() => update({ filters: config.filters.filter((_, j) => j !== i) })}>Remove</button>
                  </div>
                  <div className="rpt-values">
                    {valueOptions(f.field, f.values).map(([v, n]) => (
                      <label key={v} className="rpt-value">
                        <input
                          type="checkbox"
                          value={v}
                          checked={f.values.includes(v)}
                          onChange={(e) => setFilter(i, { values: e.target.checked ? [...f.values, v] : f.values.filter((x) => x !== v) })}
                        />
                        {valueLabel(f.field, v)} <span className="rpt-muted">({n})</span>
                      </label>
                    ))}
                  </div>
                  {f.values.length === 0 && <p className="rpt-muted">Tick at least one value; an empty filter is ignored.</p>}
                </div>
              ))}
              <button type="button" className="btn-small" onClick={() => update({ filters: [...config.filters, { field: 'status', op: 'in', values: [] }] })}>
                + Add filter
              </button>
            </div>

            {canSave && (
            <div className="rpt-save">
              <input
                type="text"
                aria-label="Report name"
                placeholder="Report name"
                maxLength={120}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
              />
              <button type="button" className="btn-small" onClick={save}>Save report</button>
              <span className="rpt-muted">Saving under an existing name updates it.</span>
            </div>
            )}
            {notice && <p className={`rpt-notice ${notice.kind}`} role="status">{notice.text}</p>}
          </section>

          <section className="rpt-result">
            <div className="rpt-result-hd">
              <div>
                <h1>{title || 'Custom report'}</h1>
                <p className="rpt-summary" data-testid="rpt-summary">
                  <strong>{result.leadCount}</strong> lead{result.leadCount === 1 ? '' : 's'}, {rangeText}
                  {config.filters.some((f) => f.values.length) ? ', filtered' : ''}. Dates in Eastern time.
                </p>
              </div>
              <button type="button" className="btn-small" onClick={downloadCsv} disabled={result.rows.length === 0}>Download CSV</button>
            </div>

            {result.rows.length === 0 ? (
              <p className="rpt-muted">No leads match this report.</p>
            ) : crossTabMode ? (
              <div className="rpt-scroll">
                <table className="rpt-table rpt-cross">
                  <caption className="rpt-muted">{mainLabel} by {FIELD_BY_KEY[groups[0]].label} (rows) and {FIELD_BY_KEY[groups[1]].label} (columns)</caption>
                  <thead>
                    <tr>
                      <th><button type="button" onClick={() => clickCross({ by: 'label' })}>{FIELD_BY_KEY[groups[0]].label}{crossArrow({ by: 'label' })}</button></th>
                      {result.columns.map((c) => (
                        <th key={c} className="num">
                          <button type="button" onClick={() => clickCross({ by: 'col', value: c })}>{valueLabel(groups[1], c)}{crossArrow({ by: 'col', value: c })}</button>
                        </th>
                      ))}
                      <th className="num"><button type="button" onClick={() => clickCross({ by: 'total' })}>Total{crossArrow({ by: 'total' })}</button></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRowValues.map((rv) => (
                      <tr key={rv}>
                        <th scope="row">{valueLabel(groups[0], rv)}</th>
                        {result.columns.map((cv) => {
                          const v = (cells.get(rv + KEY_SEP + cv) ?? EMPTY_METRICS)[main];
                          const pct = v && maxCell ? Math.round((v / maxCell) * 100) : 0;
                          return (
                            <td key={cv} className="num" style={{ background: `linear-gradient(to left, rgba(255,211,0,.5) ${pct}%, transparent ${pct}%)` }}>
                              {formatMetric(main, v)}
                            </td>
                          );
                        })}
                        <td className="num total">{formatMetric(main, result.rowTotals.get(rv)?.[main] ?? null)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total</th>
                      {result.columns.map((cv) => <td key={cv} className="num">{formatMetric(main, result.colTotals.get(cv)?.[main] ?? null)}</td>)}
                      <td className="num total">{formatMetric(main, result.totals[main])}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="rpt-scroll">
                <table className="rpt-table">
                  <thead>
                    <tr>
                      {groups.map((g, i) => (
                        <th key={g}><button type="button" onClick={() => clickSort({ col: 'group', index: i })}>{FIELD_BY_KEY[g].label}{arrow({ col: 'group', index: i })}</button></th>
                      ))}
                      {METRICS.map((m) => (
                        <th key={m.key} className={`num ${m.key === main ? 'is-main' : ''}`} title={m.hint}>
                          <button type="button" onClick={() => clickSort({ col: 'metric', metric: m.key })}>{m.label}{arrow({ col: 'metric', metric: m.key })}</button>
                        </th>
                      ))}
                      <th className="rpt-bar-col">{mainLabel}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flatRows.map((r) => (
                      <tr key={r.key}>
                        {r.labels.map((l, i) => <td key={i} className={r.values[i] === BLANK ? 'rpt-blank' : ''}>{l}</td>)}
                        {METRICS.map((m) => <td key={m.key} className={`num ${m.key === main ? 'is-main' : ''}`}>{formatMetric(m.key, r.metrics[m.key])}</td>)}
                        <td className="rpt-bar-col">{bar(r.metrics[main], maxMain)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      {groups.map((g, i) => <th key={g} scope="row">{i === 0 ? 'Total' : ''}</th>)}
                      {METRICS.map((m) => <td key={m.key} className={`num ${m.key === main ? 'is-main' : ''}`}>{formatMetric(m.key, result.totals[m.key])}</td>)}
                      <td className="rpt-bar-col" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            <p className="rpt-muted rpt-foot">
              Win rate is won leads divided by all leads in the group. Emails sent counts emails sent from the dashboard
              (failed sends never count{config.includeDryRun ? ', dry runs included' : ', dry runs excluded'}).
              Every seller-email field is stored since 17 Nov 2026 (quantity, payment intent, delivery or pickup, rent-to-own bulk
              request, campaign, priority label); leads saved before then show (blank) for those fields.
            </p>
          </section>
        </main>
      </div>

      <style>{`
        .admin-reports { min-height: calc(100vh - 60px); display: flex; flex-direction: column; background: white; }
        .admin-header { border-bottom: 2px solid var(--ink); padding: 16px 24px; background: var(--cream); }
        .admin-header-inner { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
        .admin-title { display: flex; align-items: baseline; gap: 24px; flex-wrap: wrap; }
        .admin-header h2 { font-family: var(--narrow); text-transform: uppercase; margin: 0; font-size: 20px; }
        .admin-actions { display: flex; gap: 12px; align-items: center; }
        .admin-nav { display: flex; gap: 16px; }
        .admin-nav a { font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: .06em; text-decoration: none; color: var(--ink); border-bottom: 1.5px solid transparent; padding-bottom: 2px; }
        .admin-nav a:hover { border-bottom-color: var(--ink); }
        .admin-nav a[aria-current="page"] { border-bottom-color: var(--ink); font-weight: 700; }

        .rpt-layout { display: flex; flex: 1; }
        .rpt-side { width: 260px; flex-shrink: 0; border-right: 2px solid var(--ink); background: var(--cream); padding: 24px 20px; }
        .rpt-side h3, .detail-block h3 { font-family: var(--mono); font-size: 11px; text-transform: uppercase; opacity: .5; margin: 0 0 12px; }
        .rpt-side h3 + * { margin-bottom: 28px; }
        .rpt-list { list-style: none; margin: 0; padding: 0; }
        .rpt-list li { border-bottom: 1.5px solid rgba(11,15,26,.1); }
        .rpt-saved { display: flex; align-items: center; }
        .rpt-link { flex: 1; text-align: left; background: none; border: none; padding: 10px 6px; cursor: pointer; font-family: var(--narrow); text-transform: uppercase; font-weight: 700; font-size: 14px; color: var(--ink); }
        .rpt-link:hover { background: rgba(255,211,0,.15); }
        .rpt-link.is-active { background: var(--yellow); }
        .rpt-x { background: none; border: none; font-size: 18px; cursor: pointer; opacity: .4; padding: 4px 8px; }
        .rpt-x:hover { opacity: 1; color: #b42318; }

        .rpt-main { flex: 1; min-width: 0; padding: 32px 40px; display: flex; flex-direction: column; gap: 32px; }
        .detail-block { border: 1.5px solid var(--ink); padding: 24px; }
        .rpt-controls { display: flex; flex-wrap: wrap; gap: 16px 20px; align-items: flex-end; }
        .rpt-controls .form-group { min-width: 170px; }
        .form-group label { display: block; font-family: var(--mono); font-size: 11px; text-transform: uppercase; margin-bottom: 8px; }
        .rpt-builder select, .rpt-builder input[type=date], .rpt-builder input[type=text] { width: 100%; padding: 9px; border: 1.5px solid var(--ink); font-size: 14px; background: white; }
        .rpt-check { display: flex; gap: 8px; align-items: center; font-size: 13px; padding-bottom: 10px; }
        .rpt-filters { margin-top: 24px; }
        .rpt-filters h4 { font-family: var(--mono); font-size: 11px; text-transform: uppercase; margin: 0 0 10px; }
        .rpt-filter { border: 1.5px dashed rgba(11,15,26,.35); padding: 12px; margin-bottom: 12px; }
        .rpt-filter-hd { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
        .rpt-filter-hd select { width: auto !important; }
        .rpt-values { display: flex; flex-wrap: wrap; gap: 6px 16px; }
        .rpt-value { display: flex; gap: 6px; align-items: center; font-size: 13px; }
        .rpt-save { display: flex; gap: 12px; align-items: center; margin-top: 24px; flex-wrap: wrap; }
        .rpt-save input { max-width: 320px; }
        .rpt-notice { margin: 12px 0 0; font-size: 13px; padding: 8px 12px; border: 1.5px solid var(--ink); }
        .rpt-notice.ok { background: rgba(0,128,0,.08); border-color: #1a7f37; color: #1a7f37; }
        .rpt-notice.err { background: rgba(200,0,0,.06); border-color: #b42318; color: #b42318; }
        .rpt-muted { font-size: 12px; opacity: .6; margin: 6px 0; }

        .rpt-result-hd { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 16px; }
        .rpt-result-hd h1 { font-family: var(--narrow); text-transform: uppercase; font-size: 32px; margin: 0; }
        .rpt-summary { margin: 4px 0 0; font-size: 14px; }
        .rpt-scroll { overflow-x: auto; }
        .rpt-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .rpt-table caption { text-align: left; caption-side: top; }
        .rpt-table th { font-family: var(--mono); font-size: 10px; text-transform: uppercase; text-align: left; padding: 6px 8px; border-bottom: 1.5px solid var(--ink); white-space: nowrap; }
        .rpt-table th button { background: none; border: none; padding: 0; font: inherit; text-transform: inherit; cursor: pointer; color: var(--ink); }
        .rpt-table th button:hover { text-decoration: underline; }
        .rpt-table tbody th { font-family: inherit; font-size: 13px; text-transform: none; border-bottom: 1px solid rgba(11,15,26,.1); font-weight: 600; }
        .rpt-table td { padding: 7px 8px; border-bottom: 1px solid rgba(11,15,26,.1); }
        .rpt-table .num { text-align: right; font-variant-numeric: tabular-nums; }
        .rpt-table .is-main { font-weight: 700; }
        .rpt-table tfoot td, .rpt-table tfoot th { border-top: 2px solid var(--ink); border-bottom: none; font-weight: 700; font-size: 13px; font-family: inherit; text-transform: none; }
        .rpt-table .total { font-weight: 700; border-left: 1.5px solid rgba(11,15,26,.2); }
        .rpt-blank { opacity: .55; font-style: italic; }
        .rpt-bar-col { width: 22%; min-width: 120px; }
        .rpt-bar { height: 12px; background: rgba(11,15,26,.06); }
        .rpt-bar span { display: block; height: 100%; background: var(--ink); }
        .rpt-foot { margin-top: 16px; max-width: 760px; }

        .btn-small { padding: 6px 12px; font-size: 12px; background: var(--ink); color: var(--yellow); border: none; font-family: var(--narrow); font-weight: 700; text-transform: uppercase; cursor: pointer; }
        .btn-small:disabled { opacity: .5; cursor: not-allowed; }
        .rpt-filter-hd .btn-small.btn-ghost { background: none; color: var(--ink); }

        @media (max-width: 900px) {
          .rpt-layout { flex-direction: column; }
          .rpt-side { width: auto; border-right: none; border-bottom: 2px solid var(--ink); }
          .rpt-main { padding: 20px; }
        }
      `}</style>
    </div>
  );
}
