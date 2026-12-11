import { describe, it, expect } from 'vitest';
import {
  BLANK,
  DEFAULT_CONFIG,
  FIELDS,
  KEY_SEP,
  PRESET_REPORTS,
  REPORT_LEAD_COLUMNS,
  addDays,
  crossTabCsv,
  dateBounds,
  emailCounts,
  fieldValue,
  normalizeConfig,
  priorityBand,
  reportCsv,
  runReport,
  sortRows,
  stateFromZip,
  useCategory,
  valueLabel,
  zip3,
  zonedDay,
  type ReportConfig,
  type ReportEmail,
  type ReportLead,
} from './reports';
import { getPriorityLabel, quantityLabel } from '../pages/api/submit-quote';

const TODAY = '2026-11-17';

function lead(over: Partial<ReportLead> & { id: string }): ReportLead {
  return {
    created_at: '2026-11-10T15:00:00Z',
    status: 'new',
    lost_reason: null,
    lead_score: 40,
    size_preference: '40ft_hc',
    condition_preference: 'wind_water_tight',
    primary_use: 'Farm equipment storage',
    timeline: 'asap',
    site_access: 'easy',
    delivery_zip: '45202',
    in_service_area: true,
    first_touch_source: 'google',
    first_touch_medium: 'organic',
    landing_page: '/',
    referrer: null,
    calculator_result: null,
    confirmation_email_id: null,
    ...over,
  };
}

const LEADS: ReportLead[] = [
  lead({ id: 'a', status: 'won', lead_score: 60, created_at: '2026-11-15T12:00:00Z' }),
  lead({ id: 'b', status: 'lost', lost_reason: 'price', lead_score: 20, size_preference: '20ft', created_at: '2026-10-02T12:00:00Z' }),
  lead({ id: 'c', status: 'lost', lost_reason: 'spam', lead_score: 30, delivery_zip: '40502', first_touch_source: null, referrer: 'https://www.bing.com/search?q=x', created_at: '2026-09-01T12:00:00Z' }),
  lead({ id: 'd', status: 'new', lead_score: 50, size_preference: '20ft', delivery_zip: '46204', created_at: '2026-01-05T12:00:00Z' }),
  lead({ id: 'e', status: 'contacted', lead_score: 10, delivery_zip: '', first_touch_source: null, created_at: '2025-12-31T12:00:00Z' }),
];

const EMAILS: ReportEmail[] = [
  { lead_id: 'a', status: 'sent' },
  { lead_id: 'a', status: 'sent' },
  { lead_id: 'b', status: 'dry_run' },
  { lead_id: 'c', status: 'failed' },
];

const cfg = (over: Partial<ReportConfig>): ReportConfig => ({ ...DEFAULT_CONFIG, ...over });

describe('derived fields', () => {
  it('priority band matches getPriorityLabel in submit-quote (no bulk)', () => {
    for (const s of [0, 10, 29, 30, 49, 50, 51, 120]) expect(priorityBand(s)).toBe(getPriorityLabel(s));
  });

  it('use category mirrors the scoring branches', () => {
    expect(useCategory('Farm equipment')).toBe('Farm / equipment');
    expect(useCategory('Agricultural')).toBe('Farm / equipment');
    expect(useCategory('home workshop')).toBe('Storage / workshop');
    expect(useCategory('office')).toBe('Other');
    expect(useCategory('  ')).toBe(BLANK);
  });

  it('ZIP3 and state from the ZIP prefix', () => {
    expect(zip3('45202')).toBe('452');
    expect(zip3('45202-1234')).toBe('452');
    expect(zip3('4')).toBe(BLANK);
    expect(stateFromZip('45202')).toBe('OH');
    expect(stateFromZip('40502')).toBe('KY');
    expect(stateFromZip('46204')).toBe('IN');
    expect(stateFromZip('25301')).toBe('WV');
    expect(stateFromZip('05501')).toBe('MA'); // exception inside the VT range
    expect(stateFromZip('73301')).toBe('TX'); // exception inside the OK range
    expect(stateFromZip('34001')).toBe('AA (military)');
    expect(stateFromZip('33101')).toBe('FL');
    expect(stateFromZip('')).toBe(BLANK);
  });

  it('source falls back to the referrer domain when no UTM/first-touch source', () => {
    const ctx = { emailedLeadIds: new Set<string>() };
    expect(fieldValue(LEADS[2], 'source', ctx)).toBe('bing.com');
    expect(fieldValue(LEADS[2], 'referrer_domain', ctx)).toBe('bing.com');
    expect(fieldValue(LEADS[0], 'source', ctx)).toBe('google');
    expect(fieldValue(LEADS[4], 'source', ctx)).toBe(BLANK);
  });

  it('buckets dates in Eastern time', () => {
    // 2026-12-01 03:00 UTC is still November 30 in New York.
    expect(zonedDay('2026-12-01T03:00:00Z')).toBe('2026-11-30');
    const l = lead({ id: 'x', created_at: '2026-12-01T03:00:00Z' });
    const ctx = { emailedLeadIds: new Set<string>() };
    expect(fieldValue(l, 'created_month', ctx)).toBe('2026-11');
    expect(fieldValue(l, 'created_week', ctx)).toBe('2026-11-30'); // a Monday
    expect(fieldValue(l, 'created_weekday', ctx)).toBe('Mon');
    expect(valueLabel('created_month', '2026-11')).toBe('Nov 2026');
  });

  it('labels values in plain English', () => {
    expect(valueLabel('status', 'won')).toBe('Won (sale)');
    expect(valueLabel('lost_reason', 'no_response')).toBe('No response');
    expect(valueLabel('size_preference', '40ft_hc')).toBe('40ft High Cube');
    expect(valueLabel('timeline', 'something_new')).toBe('something new');
    expect(valueLabel('landing_page', '/size_guide/')).toBe('/size_guide/');
  });

  it('every field has a label', () => {
    for (const f of FIELDS) expect(f.label.length).toBeGreaterThan(0);
  });
});

describe('date ranges', () => {
  it('presets are inclusive day windows ending today', () => {
    expect(dateBounds(cfg({ datePreset: '7d' }), TODAY)).toEqual({ from: '2026-11-11', to: TODAY });
    expect(dateBounds(cfg({ datePreset: '30d' }), TODAY)).toEqual({ from: '2026-10-19', to: TODAY });
    expect(dateBounds(cfg({ datePreset: 'ytd' }), TODAY)).toEqual({ from: '2026-01-01', to: TODAY });
    expect(dateBounds(cfg({ datePreset: 'all' }), TODAY)).toEqual({ from: null, to: null });
    expect(dateBounds(cfg({ datePreset: 'custom', from: '2026-09-01' }), TODAY)).toEqual({ from: '2026-09-01', to: null });
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('filters leads to the window', () => {
    expect(runReport(LEADS, [], cfg({ datePreset: '7d' }), TODAY).leadCount).toBe(1);
    expect(runReport(LEADS, [], cfg({ datePreset: '90d' }), TODAY).leadCount).toBe(3);
    expect(runReport(LEADS, [], cfg({ datePreset: 'ytd' }), TODAY).leadCount).toBe(4);
    expect(runReport(LEADS, [], cfg({ datePreset: 'custom', from: '2026-09-01', to: '2026-10-02' }), TODAY).leadCount).toBe(2);
  });
});

describe('emails', () => {
  it('counts sent always, dry runs only on request, failed never', () => {
    expect(Object.fromEntries(emailCounts(EMAILS, false))).toEqual({ a: 2 });
    expect(Object.fromEntries(emailCounts(EMAILS, true))).toEqual({ a: 2, b: 1 });
  });
});

describe('runReport', () => {
  it('one-way group: counts, rates, totals', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'status' }), TODAY);
    expect(r.rows.map((x) => x.values[0])).toEqual(['new', 'contacted', 'won', 'lost']); // pipeline order
    const lost = r.rows.find((x) => x.values[0] === 'lost')!;
    expect(lost.metrics.leads).toBe(2);
    expect(lost.metrics.pct).toBeCloseTo(0.4);
    expect(lost.metrics.avg_score).toBe(25);
    expect(lost.metrics.lost).toBe(2);
    expect(lost.metrics.emails).toBe(0);
    expect(r.totals).toMatchObject({ leads: 5, won: 1, lost: 2, emails: 2, pct: 1 });
    expect(r.totals.win_rate).toBeCloseTo(0.2);
    expect(r.totals.emailed_pct).toBeCloseTo(0.2);
    expect(r.totals.avg_score).toBe(34);
  });

  it('dry-run toggle changes email metrics', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'status', includeDryRun: true }), TODAY);
    expect(r.totals.emails).toBe(3);
    expect(r.totals.emailed_pct).toBeCloseTo(0.4);
  });

  it('filters: in and not_in, including derived fields', () => {
    const lostOnly = runReport(LEADS, EMAILS, cfg({ groupBy: 'lost_reason', filters: [{ field: 'status', op: 'in', values: ['lost'] }] }), TODAY);
    expect(lostOnly.leadCount).toBe(2);
    expect(lostOnly.rows.map((x) => x.values[0]).sort()).toEqual(['price', 'spam']);
    const notOhio = runReport(LEADS, EMAILS, cfg({ filters: [{ field: 'state', op: 'not_in', values: ['OH'] }] }), TODAY);
    expect(notOhio.leadCount).toBe(3); // KY, IN, blank ZIP
    const emailed = runReport(LEADS, EMAILS, cfg({ filters: [{ field: 'emailed', op: 'in', values: ['yes'] }] }), TODAY);
    expect(emailed.leadCount).toBe(1);
    const empty = runReport(LEADS, EMAILS, cfg({ filters: [{ field: 'status', op: 'in', values: [] }] }), TODAY);
    expect(empty.leadCount).toBe(5); // an empty value list is ignored, not "match nothing"
  });

  it('two-way group: cells, columns, row and column totals', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'size_preference', groupBy2: 'status' }), TODAY);
    expect(r.columns).toEqual(['new', 'contacted', 'won', 'lost']);
    const cell = r.rows.find((x) => x.key === `20ft${KEY_SEP}lost`)!;
    expect(cell.metrics.leads).toBe(1);
    expect(r.rowTotals.get('20ft')!.leads).toBe(2);
    expect(r.rowTotals.get('40ft_hc')!.leads).toBe(3);
    expect(r.colTotals.get('lost')!.leads).toBe(2);
    expect(r.rowTotals.get('40ft_hc')!.emails).toBe(2);
    const sumCells = r.rows.reduce((n, x) => n + x.metrics.leads, 0);
    expect(sumCells).toBe(r.totals.leads);
  });

  it('chronological groups sort oldest first', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'created_month' }), TODAY);
    expect(r.rows.map((x) => x.values[0])).toEqual(['2025-12', '2026-01', '2026-09', '2026-10', '2026-11']);
  });

  it('non-chronological groups sort biggest first', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'size_preference' }), TODAY);
    expect(r.rows.map((x) => x.values[0])).toEqual(['40ft_hc', '20ft']);
  });

  it('header sorting, nulls last', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'status' }), TODAY);
    const byLeadsAsc = sortRows(r.rows, ['status'], { col: 'metric', metric: 'leads' }, 'asc');
    expect(byLeadsAsc[byLeadsAsc.length - 1].values[0]).toBe('lost');
    const byGroupDesc = sortRows(r.rows, ['status'], { col: 'group', index: 0 }, 'desc');
    expect(byGroupDesc.map((x) => x.values[0])).toEqual(['lost', 'won', 'contacted', 'new']);
  });

  it('presets all run', () => {
    for (const p of PRESET_REPORTS) {
      const r = runReport(LEADS, EMAILS, p.config, TODAY);
      expect(r.rows.reduce((n, x) => n + x.metrics.leads, 0)).toBe(r.leadCount);
    }
  });
});

describe('config and CSV', () => {
  it('normalizeConfig drops junk and keeps valid keys', () => {
    const c = normalizeConfig({ groupBy: 'state', groupBy2: 'state', datePreset: 'bogus', filters: [{ field: 'nope', values: [] }, { field: 'status', op: 'x', values: ['won'] }], mainMetric: 'win_rate', evil: 1 });
    expect(c).toEqual({ datePreset: 'all', from: undefined, to: undefined, groupBy: 'state', groupBy2: null, filters: [{ field: 'status', op: 'in', values: ['won'] }], mainMetric: 'win_rate', includeDryRun: false, layout: 'crosstab' });
    expect(normalizeConfig(null).groupBy).toBe('status');
  });

  it('flat CSV has a header, a row per group and a totals row', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'status' }), TODAY);
    const lines = reportCsv(r, ['status']).trim().split('\r\n');
    expect(lines[0]).toBe('Status,Leads,% of total,Avg score,Won,Win rate,Lost,Emails sent,Leads emailed %');
    expect(lines).toHaveLength(r.rows.length + 2);
    expect(lines[lines.length - 1]).toBe('Total,5,100.0%,34.0,1,20.0%,2,2,20.0%');
  });

  it('CSV quotes commas and neutralises formula-looking text', () => {
    const r = runReport([lead({ id: 'z', primary_use: '=HYPERLINK("x"), farm' })], [], cfg({ groupBy: 'primary_use' }), TODAY);
    const row = reportCsv(r, ['primary_use']).split('\r\n')[1];
    expect(row.startsWith(`"'=hyperlink(""x""), farm"`)).toBe(true);
  });

  it('cross-tab CSV', () => {
    const r = runReport(LEADS, EMAILS, cfg({ groupBy: 'size_preference', groupBy2: 'status' }), TODAY);
    const rows = r.rows.map((x) => x.values[0]).filter((v, i, a) => a.indexOf(v) === i);
    const lines = crossTabCsv(r, ['size_preference', 'status'], 'leads', rows).trim().split('\r\n');
    expect(lines[0]).toBe('Container size \\ Status,New,Contacted,Won (sale),Lost,Total');
    expect(lines).toContain('20ft Standard,1,0,0,1,2');
    expect(lines[lines.length - 1]).toBe('Total,1,1,1,2,5');
  });
});

describe('every-field columns (20261117030000_lead_all_fields.sql)', () => {
  const ctx = { emailedLeadIds: new Set<string>() };
  // f: 2 to 4, rent-to-own, pickup, campaign, live form. g: bulk, over-cap RTO, email import.
  // The LEADS fixture rows (a to e) predate the columns, so every new field is blank for them.
  const NEW: ReportLead[] = [
    lead({ id: 'f', lead_score: 70, quantity: '2_4', payment_intent: 'rent_to_own', receive_method: 'pickup', rto_bulk_requested: false, utm_campaign: 'crm_check', priority_label: 'Priority', import_source: null }),
    lead({ id: 'g', status: 'won', lead_score: 80, quantity: '20_plus', payment_intent: 'not_sure', receive_method: 'delivery', rto_bulk_requested: true, utm_campaign: null, priority_label: 'BULK - Priority', import_source: 'email_import' }),
    lead({ id: 'h', lead_score: 35, quantity: '1', payment_intent: 'buy_outright', receive_method: 'delivery', rto_bulk_requested: false, utm_campaign: 'Spring_Sale', priority_label: 'Standard' }),
  ];
  const ALL = [...LEADS, ...NEW];

  it('the page selects every new column and never raw_fields or PII', () => {
    const cols = REPORT_LEAD_COLUMNS.split(',');
    for (const c of ['quantity', 'payment_intent', 'receive_method', 'rto_bulk_requested', 'utm_campaign', 'priority_label', 'import_source']) {
      expect(cols).toContain(c);
    }
    for (const c of ['raw_fields', 'name', 'email', 'phone', 'buyer_notes', 'import_ref']) expect(cols).not.toContain(c);
  });

  it('each new field is a group-by option with the requested label', () => {
    const labels = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]));
    expect(labels).toMatchObject({
      quantity: 'Quantity',
      payment_intent: 'Payment intent',
      receive_method: 'Delivery or pickup',
      rto_bulk_requested: 'Rent-to-own bulk request',
      utm_campaign: 'Campaign (utm_campaign)',
      priority_label: 'Priority label (as shown in email)',
      import_source: 'Import source',
    });
  });

  it('raw values, with blank for leads saved before the columns existed', () => {
    const [f, g] = NEW;
    expect(fieldValue(f, 'quantity', ctx)).toBe('2_4');
    expect(fieldValue(f, 'payment_intent', ctx)).toBe('rent_to_own');
    expect(fieldValue(f, 'receive_method', ctx)).toBe('pickup');
    expect(fieldValue(f, 'rto_bulk_requested', ctx)).toBe('no');
    expect(fieldValue(g, 'rto_bulk_requested', ctx)).toBe('yes');
    expect(fieldValue(f, 'utm_campaign', ctx)).toBe('crm_check');
    expect(fieldValue(g, 'utm_campaign', ctx)).toBe(BLANK);
    expect(fieldValue(g, 'priority_label', ctx)).toBe('BULK - Priority');
    expect(fieldValue(f, 'import_source', ctx)).toBe('live_form');
    expect(fieldValue(g, 'import_source', ctx)).toBe('email_import');
    const old = LEADS[0];
    for (const k of ['quantity', 'payment_intent', 'receive_method', 'rto_bulk_requested', 'utm_campaign', 'priority_label'] as const) {
      expect(fieldValue(old, k, ctx)).toBe(BLANK);
    }
    // An old live-form lead has import_source null: it came from the live form.
    expect(fieldValue(old, 'import_source', ctx)).toBe('live_form');
  });

  it('labels match the form and the seller email', () => {
    for (const q of ['1', '2_4', '5_9', '10_19', '20_plus']) expect(valueLabel('quantity', q)).toBe(quantityLabel(q));
    expect(valueLabel('payment_intent', 'rent_to_own')).toBe('Rent-to-own');
    expect(valueLabel('payment_intent', 'buy_outright')).toBe('Buy outright');
    expect(valueLabel('payment_intent', 'not_sure')).toBe('Not sure yet');
    expect(valueLabel('receive_method', 'pickup')).toBe('Self pick-up');
    expect(valueLabel('receive_method', 'delivery')).toBe('Tilt-bed delivery');
    expect(valueLabel('rto_bulk_requested', 'yes')).toBe('Yes');
    expect(valueLabel('import_source', 'email_import')).toBe('Email import');
    expect(valueLabel('import_source', 'live_form')).toBe('Live form');
    // Campaign names and priority labels are shown verbatim (no underscore swap).
    expect(valueLabel('utm_campaign', 'crm_check')).toBe('crm_check');
    expect(valueLabel('priority_label', 'BULK - Priority')).toBe('BULK - Priority');
    // An imported free-text value still reads.
    expect(valueLabel('payment_intent', 'Lease_maybe')).toBe('Lease maybe');
  });

  it('priority label agrees with getPriorityLabel, bulk included', () => {
    for (const [score, bulk] of [[80, true], [55, false], [35, false], [10, false]] as const) {
      const label = getPriorityLabel(score, bulk);
      expect(fieldValue(lead({ id: 'x', priority_label: label }), 'priority_label', ctx)).toBe(label);
    }
  });

  it('Leads by payment intent preset counts each intent, blanks last', () => {
    const preset = PRESET_REPORTS.find((p) => p.name === 'Leads by payment intent');
    expect(preset).toBeDefined();
    expect(preset!.config.groupBy).toBe('payment_intent');
    const r = runReport(ALL, EMAILS, preset!.config, TODAY);
    const counts = Object.fromEntries(r.rows.map((x) => [x.labels[0], x.metrics.leads]));
    expect(counts).toEqual({ 'Rent-to-own': 1, 'Not sure yet': 1, 'Buy outright': 1, [BLANK]: 5 });
    expect(r.rows[0].values[0]).toBe(BLANK); // biggest first
    const byIntentWon = Object.fromEntries(r.rows.map((x) => [x.values[0], x.metrics.won]));
    expect(byIntentWon.not_sure).toBe(1);
  });

  it('group by campaign, filter by delivery or pickup and by import source', () => {
    const byCampaign = runReport(ALL, EMAILS, cfg({ groupBy: 'utm_campaign' }), TODAY);
    expect(Object.fromEntries(byCampaign.rows.map((x) => [x.labels[0], x.metrics.leads]))).toEqual({ crm_check: 1, Spring_Sale: 1, [BLANK]: 6 });
    const pickups = runReport(ALL, EMAILS, cfg({ groupBy: 'status', filters: [{ field: 'receive_method', op: 'in', values: ['pickup'] }] }), TODAY);
    expect(pickups.leadCount).toBe(1);
    const imported = runReport(ALL, EMAILS, cfg({ groupBy: 'import_source' }), TODAY);
    expect(imported.rows.map((x) => [x.labels[0], x.metrics.leads])).toEqual([['Live form', 7], ['Email import', 1]]);
  });

  it('quantity and priority label groups read in their natural order, not by count', () => {
    const q = runReport(ALL, EMAILS, cfg({ groupBy: 'quantity' }), TODAY);
    expect(q.rows.map((x) => x.values[0])).toEqual(['1', '2_4', '20_plus', BLANK]);
    const p = runReport(ALL, EMAILS, cfg({ groupBy: 'priority_label' }), TODAY);
    expect(p.rows.map((x) => x.values[0])).toEqual(['BULK - Priority', 'Priority', 'Standard', BLANK]);
  });

  it('new fields survive normalizeConfig (saved reports)', () => {
    const c = normalizeConfig({ groupBy: 'payment_intent', groupBy2: 'utm_campaign', filters: [{ field: 'rto_bulk_requested', op: 'in', values: ['yes'] }] });
    expect(c.groupBy).toBe('payment_intent');
    expect(c.groupBy2).toBe('utm_campaign');
    expect(c.filters).toEqual([{ field: 'rto_bulk_requested', op: 'in', values: ['yes'] }]);
  });
});
