import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/reports.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const r = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const job = (id, price, completed, payments = [], extra = {}) => ({ id, status: 'completed', price, material_cost: 0, job_type: 'spare_key', completed_at: completed, payments, ...extra });

test('periods carry the year and handle month ends', () => {
  const now = new Date(2026, 11, 31, 10);
  const lastMonth = r.resolvePeriod('last_month', undefined, now);
  assert.deepEqual([lastMonth.start.getMonth(), lastMonth.start.getDate(), lastMonth.end.getMonth(), lastMonth.end.getDate()], [10, 1, 10, 30]);
  assert.equal(lastMonth.label, 'November 2026');
  assert.equal(r.resolvePeriod('month', undefined, now).label, 'December 2026');
  assert.equal(r.resolvePeriod('last_year', undefined, now).label, '2025');
  assert.equal(r.resolvePeriod('today', undefined, now).label, 'Dec 31, 2026');
  assert.equal(r.resolvePeriod('last_30', undefined, now).label, 'Dec 2 – Dec 31, 2026');
});

test('a custom range is validated and labelled with the year', () => {
  const now = new Date(2026, 11, 18);
  assert.equal(r.resolvePeriod('custom', { from: '2025-11-20', to: '2026-02-03' }, now).label, 'Nov 20, 2025 – Feb 3, 2026');
  assert.equal(r.resolvePeriod('custom', { from: '2026-12-10', to: '2026-12-10' }, now).label, 'Dec 10, 2026');
  assert.equal(r.resolvePeriod('custom', { from: '2026-12-10', to: '2026-12-01' }, now), null);
  assert.equal(r.resolvePeriod('custom', { from: '2026-02-30', to: '2026-03-01' }, now), null);
  assert.equal(r.resolvePeriod('custom', { from: '', to: '' }, now), null);
});

test('earned, collected and profit stay separate', () => {
  const p = r.resolvePeriod('month', undefined, new Date(2026, 11, 18));
  const jobs = [
    job('a', 100, at(2026, 12, 3), [{ amount: 40, paid_at: at(2026, 12, 3) }], { material_cost: 30 }),
    job('b', 200, at(2026, 11, 20), [{ amount: 200, paid_at: at(2026, 12, 5) }]),
    job('c', 50, at(2026, 12, 9), []),
    { ...job('d', 80, at(2026, 12, 10)), status: 'scheduled' },
  ];
  const t = r.summarize(jobs, p);
  assert.deepEqual([t.jobs, t.earned, t.parts, t.profit, t.collected, t.average], [2, 150, 30, 120, 240, 75]);
});

test('money adds up in cents', () => {
  const p = r.resolvePeriod('month', undefined, new Date(2026, 11, 18));
  const jobs = [job('a', 0.1, at(2026, 12, 3)), job('b', 0.2, at(2026, 12, 3))];
  assert.equal(r.summarize(jobs, p).earned, 0.3);
});

test('owed now counts only completed jobs with a balance', () => {
  const jobs = [job('a', 100, at(2026, 12, 1), [{ amount: 100, paid_at: at(2026, 12, 1) }]), job('b', 90, at(2026, 12, 1), [{ amount: 30, paid_at: at(2026, 12, 2) }]), job('c', 500, at(2026, 12, 1)), { ...job('d', 70, at(2026, 12, 1)), status: 'cancelled' }];
  assert.deepEqual(r.owedNow(jobs).map((e) => [e.job.id, e.owed]), [['c', 500], ['b', 60]]);
});

test('buckets are clipped to the period and labelled with the year', () => {
  const now = new Date(2026, 11, 18);
  const p = r.resolvePeriod('custom', { from: '2026-12-03', to: '2026-12-05' }, now);
  const jobs = [job('a', 10, at(2026, 12, 2)), job('b', 20, at(2026, 12, 4)), job('c', 30, at(2026, 12, 6))];
  const days = r.bucketize(jobs, p, 'day');
  assert.deepEqual(days.map((d) => d.label), ['Thu Dec 3, 2026', 'Fri Dec 4, 2026', 'Sat Dec 5, 2026']);
  assert.deepEqual(days.map((d) => d.earned), [0, 20, 0]);
  const weeks = r.bucketize(jobs, p, 'week');
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0].earned, 20);
  assert.equal(weeks[0].label, 'Dec 3 – Dec 5, 2026');
  const months = r.bucketize(jobs, r.resolvePeriod('year', undefined, now), 'month');
  assert.equal(months.length, 12);
  assert.equal(months[11].label, 'December 2026');
  assert.equal(months[11].earned, 60);
});

test('grain follows the length of the period', () => {
  const now = new Date(2026, 11, 18);
  assert.equal(r.autoGrain(r.resolvePeriod('week', undefined, now)), 'day');
  assert.equal(r.autoGrain(r.resolvePeriod('last_90', undefined, now)), 'week');
  assert.equal(r.autoGrain(r.resolvePeriod('year', undefined, now)), 'month');
});

test('the monthly chart spans year boundaries and shows the year on every month', () => {
  const now = new Date(2026, 1, 10);
  const jobs = [job('a', 100, at(2025, 12, 20)), job('b', 40, at(2026, 2, 1))];
  const six = r.monthlySeries(jobs, r.chartWindow('last_6', now).first, 6);
  assert.deepEqual(six.map((m) => m.label), ['Sep 2025', 'Oct 2025', 'Nov 2025', 'Dec 2025', 'Jan 2026', 'Feb 2026']);
  assert.deepEqual(six.map((m) => m.earned), [0, 0, 0, 100, 0, 40]);
  const last = r.chartWindow('last_year', now);
  assert.deepEqual([last.first.getFullYear(), last.first.getMonth(), last.count], [2025, 0, 12]);
});

test('services are ranked by what they earned', () => {
  const p = r.resolvePeriod('month', undefined, new Date(2026, 11, 18));
  const jobs = [job('a', 100, at(2026, 12, 3), [], { job_type: 'spare_key' }), job('b', 300, at(2026, 12, 4), [], { job_type: 'all_keys_lost' }), job('c', 50, at(2026, 12, 5), [], { job_type: 'spare_key' })];
  assert.deepEqual(r.byService(jobs, p).map((s) => [s.type, s.jobs, s.earned]), [['all_keys_lost', 1, 300], ['spare_key', 2, 150]]);
});

test('all time starts at the first money event', () => {
  const jobs = [job('a', 10, at(2026, 8, 13), [{ amount: 5, paid_at: at(2026, 7, 1) }])];
  const p = r.resolvePeriod('all', undefined, new Date(2026, 11, 18), r.earliestDate(jobs));
  assert.equal(p.label, 'All time, since Jul 1, 2026');
});

test('finds app-recorded payments dated long after their job was completed', () => {
  const jobs = [
    job('a', 100, at(2026, 8, 13), [{ amount: 100, paid_at: at(2026, 12, 18), method: 'unrecorded' }]),
    job('b', 100, at(2026, 8, 13), [{ amount: 100, paid_at: at(2026, 8, 14, 3), method: 'unrecorded' }]),
    job('c', 100, at(2026, 8, 13), [{ amount: 100, paid_at: at(2026, 12, 18), method: 'cash' }]),
  ];
  assert.deepEqual(r.lateAutoPayments(jobs), { count: 1, total: 100 });
});
