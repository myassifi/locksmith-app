const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const { Operations } = require('../dist/operations');

const serverRoot = path.resolve(__dirname, '..');
const scratch = path.join(serverRoot, 'work');
fs.mkdirSync(scratch, { recursive: true });
const databaseFile = path.join(scratch, `integration-${randomUUID()}.db`);
if (!process.env.TEST_DATABASE_URL) fs.writeFileSync(databaseFile, '');
const databaseUrl = process.env.TEST_DATABASE_URL || `file:${databaseFile.replaceAll('\\', '/')}`;
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const operations = new Operations(prisma);
let child;
let port;
let serverOutput = '';

before(async () => {
  fs.mkdirSync(path.join(scratch, 'uploads', 'invoices'), { recursive: true });
  fs.writeFileSync(path.join(scratch, 'uploads', 'invoices', 'old.pdf'), 'private test invoice');
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--schema', process.env.TEST_DATABASE_URL ? 'prisma/schema.postgres.prisma' : 'prisma/schema.prisma', '--skip-generate'], { cwd: serverRoot, env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'pipe' });
  const net = require('node:net');
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  child = spawn(process.execPath, ['dist/index.js'], { cwd: serverRoot, env: { ...process.env, DATABASE_URL: databaseUrl, JWT_SECRET: randomUUID() + randomUUID(), HOST: '127.0.0.1', PORT: String(port), UPLOAD_DIR: path.join(scratch, 'uploads'), LOGIN_DISABLED: 'false' }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', chunk => { serverOutput += chunk; });
  child.stderr.on('data', chunk => { serverOutput += chunk; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${serverOutput}`);
});
after(async () => {
  if (child && child.exitCode === null) { child.kill(); await new Promise(resolve => child.once('exit', resolve)); }
  await prisma.$disconnect();
  if (!process.env.TEST_DATABASE_URL && fs.existsSync(databaseFile)) fs.unlinkSync(databaseFile);
});

async function fixture(quantity = 10) {
  const user = await prisma.user.create({ data: { email: `${randomUUID()}@example.test`, password: await bcrypt.hash('test-password-only-123', 4) } });
  const item = await prisma.inventoryItem.create({ data: { userId: user.id, itemName: 'Test remote', sku: 'TEST-1', quantity, cost: 12 } });
  return { user, item };
}
const change = (uid, action, body, fn, key = randomUUID()) => operations.mutate(uid, key, action, body, fn);
const jobInput = (item, qty = 2) => ({ jobType: 'spare_key', status: 'completed', inventory: [{ inventoryItemId: item.id, quantityUsed: qty }] });
const getStock = async id => (await prisma.inventoryItem.findUniqueOrThrow({ where: { id } })).quantity;

test('completion, edit, reopen, recomplete and delete apply stock deltas once', async () => {
  const { user, item } = await fixture();
  let input = { ...jobInput(item), status: 'pending' };
  let job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  assert.equal(await getStock(item.id), 10);
  input = { status: 'completed', expectedVersion: job.version };
  job = await change(user.id, 'complete', input, tx => operations.saveJob(tx, user.id, input, job.id));
  assert.equal(await getStock(item.id), 8);
  input = { inventory: [{ inventoryItemId: item.id, quantityUsed: 3 }], expectedVersion: job.version };
  job = await change(user.id, 'parts', input, tx => operations.saveJob(tx, user.id, input, job.id));
  assert.equal(await getStock(item.id), 7);
  assert.equal(job.materialCost, 36);
  input = { status: 'pending', expectedVersion: job.version };
  job = await change(user.id, 'reopen', input, tx => operations.saveJob(tx, user.id, input, job.id));
  assert.equal(await getStock(item.id), 10);
  input = { status: 'completed', expectedVersion: job.version };
  job = await change(user.id, 'recomplete', input, tx => operations.saveJob(tx, user.id, input, job.id));
  assert.equal(await getStock(item.id), 7);
  await change(user.id, 'delete', {}, tx => operations.deleteJob(tx, user.id, job.id));
  assert.equal(await getStock(item.id), 10);
});

test('manual adjustments are versioned, idempotent, and recorded in stock history', async () => {
  const { user, item } = await fixture(4);
  const input = { delta: 3, reason: 'purchased', note: 'Supplier delivery', expectedVersion: item.version };
  const key = randomUUID();
  const adjust = () => change(user.id, 'adjust', input, tx => operations.adjustInventory(tx, user.id, item.id, input), key);
  const first = await adjust();
  const replay = await adjust();
  assert.equal(first.quantity, 7);
  assert.equal(replay.quantity, 7);
  assert.equal(await getStock(item.id), 7);
  const movements = await prisma.inventoryMovement.findMany({ where: { inventoryItemId: item.id } });
  assert.equal(movements.length, 1);
  assert.deepEqual({ type: movements[0].type, delta: movements[0].delta, before: movements[0].quantityBefore, after: movements[0].quantityAfter }, { type: 'purchased', delta: 3, before: 4, after: 7 });
  const stale = { delta: -1, reason: 'used', expectedVersion: item.version };
  await assert.rejects(change(user.id, 'adjust-stale', stale, tx => operations.adjustInventory(tx, user.id, item.id, stale)), /Stock changed/);
});

test('completed and reopened jobs write matching stock movement entries', async () => {
  const { user, item } = await fixture(5);
  const created = await change(user.id, 'create', jobInput(item, 2), tx => operations.saveJob(tx, user.id, jobInput(item, 2)));
  const reopen = { status: 'pending', expectedVersion: created.version };
  await change(user.id, 'reopen', reopen, tx => operations.saveJob(tx, user.id, reopen, created.id));
  const movements = await prisma.inventoryMovement.findMany({ where: { inventoryItemId: item.id }, orderBy: { createdAt: 'asc' } });
  assert.deepEqual(movements.map(movement => [movement.type, movement.delta]), [['job_used', -2], ['job_restored', 2]]);
  assert.equal(await getStock(item.id), 5);
});

test('replaying a lost response returns the same job without deducting twice', async () => {
  const { user, item } = await fixture();
  const input = jobInput(item);
  const key = randomUUID();
  const save = () => change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input), key);
  const [first, second] = await Promise.all([save(), save()]);
  assert.equal(first.id, second.id);
  assert.equal(await getStock(item.id), 8);
  assert.equal(await prisma.job.count({ where: { userId: user.id } }), 1);
});

test('concurrent jobs cannot oversell the last units', async () => {
  const { user, item } = await fixture(2);
  const input = jobInput(item);
  const results = await Promise.allSettled([1, 2].map(() => change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input))));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(await getStock(item.id), 0);
});

test('insufficient stock rolls back every part and job write', async () => {
  const { user, item } = await fixture(1);
  const input = jobInput(item, 2);
  await assert.rejects(change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input)), /Not enough stock/);
  assert.equal(await getStock(item.id), 1);
  assert.equal(await prisma.job.count({ where: { userId: user.id } }), 0);
});

test('a failed completed-job edit preserves the previous parts and stock', async () => {
  const { user, item } = await fixture(3);
  const input = jobInput(item, 2);
  const job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const edit = { ...jobInput(item, 5), expectedVersion: job.version };
  await assert.rejects(change(user.id, 'edit', edit, tx => operations.saveJob(tx, user.id, edit, job.id)), /Not enough stock/);
  assert.equal(await getStock(item.id), 1);
  const saved = await prisma.job.findUniqueOrThrow({ where: { id: job.id }, include: { inventory: true } });
  assert.equal(saved.inventory[0].quantityUsed, 2);
  assert.equal(saved.version, job.version);
});

test('a request key cannot be reused for a different change', async () => {
  const { user, item } = await fixture();
  const key = randomUUID();
  const input = jobInput(item);
  await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input), key);
  const different = jobInput(item, 3);
  await assert.rejects(change(user.id, 'create', different, tx => operations.saveJob(tx, user.id, different), key), /different change/);
  assert.equal(await getStock(item.id), 8);
});

test('historical completed jobs do not change previously managed stock', async () => {
  const { user, item } = await fixture(5);
  const historical = await prisma.job.create({ data: { userId: user.id, jobType: 'spare_key', status: 'completed', inventory: { create: { inventoryItemId: item.id, quantityUsed: 2 } } } });
  const input = { notes: 'Updated note', expectedVersion: 0 };
  const saved = await change(user.id, 'edit', input, tx => operations.saveJob(tx, user.id, input, historical.id));
  assert.equal(saved.stockTracked, false);
  assert.equal(await getStock(item.id), 5);
  await change(user.id, 'delete', {}, tx => operations.deleteJob(tx, user.id, historical.id));
  assert.equal(await getStock(item.id), 5);
});

test('stock cost is snapshotted and does not change when purchase cost changes', async () => {
  const { user, item } = await fixture();
  const input = jobInput(item);
  const job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  await prisma.inventoryItem.update({ where: { id: item.id }, data: { cost: 99 } });
  const edit = { notes: 'Keep original cost', expectedVersion: job.version, inventory: input.inventory };
  const result = await change(user.id, 'edit', edit, tx => operations.saveJob(tx, user.id, edit, job.id));
  assert.equal(result.materialCost, 24);
  assert.equal(await getStock(item.id), 8);
});

test('bulk changes roll back entirely and replay without adding twice', async () => {
  const { user, item } = await fixture(5);
  const other = await prisma.inventoryItem.create({ data: { userId: user.id, itemName: 'Other', quantity: 1 } });
  const invalid = { ids: [item.id, other.id], action: 'subtract', quantity: 2 };
  await assert.rejects(change(user.id, 'bulk', invalid, tx => operations.bulkInventory(tx, user.id, invalid)), /Not enough stock/);
  assert.equal(await getStock(item.id), 5);
  const input = { ids: [item.id, other.id], action: 'add', quantity: 2 };
  const key = randomUUID();
  for (let i = 0; i < 2; i++) await change(user.id, 'bulk', input, tx => operations.bulkInventory(tx, user.id, input), key);
  assert.equal(await getStock(item.id), 7);
  assert.equal(await getStock(other.id), 3);
});

test('stale stock counts and job edits are rejected', async () => {
  const { user, item } = await fixture();
  const input = jobInput(item);
  const job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const stock = { quantity: 10, expectedVersion: 0 };
  await assert.rejects(change(user.id, 'stock', stock, tx => operations.saveInventory(tx, user.id, stock, item.id)), /Stock changed/);
  const invalid = { notes: 'stale', expectedVersion: 99 };
  await assert.rejects(change(user.id, 'job', invalid, tx => operations.saveJob(tx, user.id, invalid, job.id)), /job changed/);
});

test('cross-owner records and injected fields cannot be written', async () => {
  const one = await fixture(); const two = await fixture();
  const input = jobInput(two.item);
  await assert.rejects(change(one.user.id, 'job', input, tx => operations.saveJob(tx, one.user.id, input)), /not found/);
  await assert.rejects(change(one.user.id, 'item', { itemName: 'hijack' }, tx => operations.saveInventory(tx, one.user.id, { itemName: 'hijack' }, two.item.id)), /not found/);
  await assert.rejects(change(one.user.id, 'item', { itemName: 'hijack', userId: two.user.id }, tx => operations.saveInventory(tx, one.user.id, { itemName: 'hijack', userId: two.user.id })), /Unsupported field/);
  assert.equal(await getStock(two.item.id), 10);
  const customer = await prisma.customer.create({ data: { userId: two.user.id, name: 'Other account' } });
  const job = { ...jobInput(one.item), customerId: customer.id };
  await assert.rejects(change(one.user.id, 'job', job, tx => operations.saveJob(tx, one.user.id, job)), /Customer not found/);
});

test('invoice imports validate all rows and replay only once', async () => {
  const { user, item } = await fixture();
  const row = { sku: item.sku, description: 'Remote', quantity: 2, price: 12 };
  const invalid = { items: [row, { ...row, quantity: -1 }] };
  await assert.rejects(change(user.id, 'invoice', invalid, tx => operations.importItems(tx, user.id, invalid)), /nonnegative/);
  assert.equal(await getStock(item.id), 10);
  const input = { items: [row] }; const key = randomUUID();
  for (let i = 0; i < 2; i++) await change(user.id, 'invoice', input, tx => operations.importItems(tx, user.id, input), key);
  assert.equal(await getStock(item.id), 12);
});

test('HTTP login, ownership, input validation, and completion flow', async () => {
  const { user, item } = await fixture();
  const other = await fixture();
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ` ${user.email.toUpperCase()} `, password: 'test-password-only-123' }) });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const send = (url, body, method = 'POST') => fetch(base + url, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(body) });
  assert.equal((await fetch(base + '/api/inventory')).status, 401);
  assert.equal((await send('/auth/signup', { email: 'anything@example.test', password: 'password' })).status, 403);
  assert.equal((await send(`/api/inventory/${other.item.id}`, { itemName: 'stolen' }, 'PUT')).status, 404);
  assert.equal((await send(`/api/inventory/${item.id}`, { userId: other.user.id }, 'PUT')).status, 400);
  const response = await send('/api/jobs', jobInput(item));
  assert.equal(response.status, 200, await response.clone().text());
  const job = await response.json();
  assert.equal(await getStock(item.id), 8);
  assert.equal((await send('/api/jobs', { ...jobInput(item), status: 'scheduled' })).status, 200);
  assert.equal((await send(`/api/inventory/${item.id}`, {}, 'DELETE')).status, 409);
  assert.equal((await send(`/api/jobs/${job.id}`, { status: 'cancelled', expectedVersion: job.version }, 'PUT')).status, 200);
  assert.equal(await getStock(item.id), 10);
  assert.equal((await fetch(base + '/uploads/invoices/old.pdf')).status, 404);
  assert.equal((await fetch(base + '/uploads//invoices/old.pdf')).status, 404);
  assert.equal((await fetch(base + '/uploads/%69nvoices/old.pdf')).status, 404);
  const profile = await send('/auth/profile', { password: 'new-test-password-only-123' }, 'PUT');
  assert.equal(profile.status, 200);
  assert.equal((await fetch(base + '/auth/me', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
  const replacement = await profile.json();
  assert.equal((await fetch(base + '/auth/me', { headers: { Authorization: `Bearer ${replacement.token}` } })).status, 200);
});

test('payments: partial, full, overpay, duplicate request, price and delete guards', async () => {
  const { user, item } = await fixture();
  const input = { ...jobInput(item), price: 200, appointmentTime: '14:30' };
  let job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  assert.equal(job.paymentStatus, 'unpaid');
  assert.equal(job.status, 'completed');
  assert.ok(job.completedAt);
  assert.equal(job.jobNumber, 1001);
  const deposit = { amount: 50, method: 'cash' };
  const key = randomUUID();
  for (let i = 0; i < 2; i++) job = await change(user.id, 'pay', deposit, tx => operations.addPayment(tx, user.id, job.id, deposit), key);
  assert.equal(job.paymentStatus, 'partial');
  assert.equal(await prisma.payment.count({ where: { jobId: job.id } }), 1);
  const tooMuch = { amount: 151, method: 'card' };
  await assert.rejects(change(user.id, 'pay-over', tooMuch, tx => operations.addPayment(tx, user.id, job.id, tooMuch)), /still owed/);
  const cheaper = { price: 10, expectedVersion: job.version };
  await assert.rejects(change(user.id, 'cheaper', cheaper, tx => operations.saveJob(tx, user.id, cheaper, job.id)), /already been paid/);
  const rest = { amount: 150, method: 'zelle' };
  job = await change(user.id, 'pay-rest', rest, tx => operations.addPayment(tx, user.id, job.id, rest));
  assert.equal(job.paymentStatus, 'paid');
  await assert.rejects(change(user.id, 'delete-paid', {}, tx => operations.deleteJob(tx, user.id, job.id)), /payments recorded/);
  job = await change(user.id, 'unpay', {}, tx => operations.removePayment(tx, user.id, job.id, job.payments[0].id));
  assert.equal(job.paymentStatus, 'partial');
  assert.equal(await getStock(item.id), 8);
});

test('status split: scheduled by default, legacy names handled, job numbers increase', async () => {
  const { user } = await fixture();
  const make = input => change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const first = await make({ jobType: 'spare_key', status: 'pending' });
  const second = await make({ jobType: 'spare_key' });
  assert.equal(first.status, 'scheduled');
  assert.equal(second.status, 'scheduled');
  assert.equal(first.completedAt, null);
  assert.deepEqual([first.jobNumber, second.jobNumber], [1001, 1002]);
  await assert.rejects(make({ jobType: 'spare_key', status: 'paid' }), /Record a payment/);
  await assert.rejects(make({ jobType: 'spare_key', appointmentTime: '25:00' }), /Appointment time/);
});

test('another account cannot pay or unpay a job', async () => {
  const one = await fixture(); const two = await fixture();
  const input = { jobType: 'spare_key', price: 100 };
  const job = await change(one.user.id, 'create', input, tx => operations.saveJob(tx, one.user.id, input));
  const pay = { amount: 10, method: 'cash' };
  await assert.rejects(change(two.user.id, 'pay', pay, tx => operations.addPayment(tx, two.user.id, job.id, pay)), /Job not found/);
});

test('invoice import updates the cost of existing parts without rewriting saved jobs', async () => {
  const { user, item } = await fixture();
  const input = jobInput(item);
  const job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const cost = async () => (await prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id } })).cost;
  const buy = { items: [{ sku: item.sku, description: 'Remote', quantity: 1, price: 15.5 }] };
  await change(user.id, 'invoice', buy, tx => operations.importItems(tx, user.id, buy));
  assert.equal(await cost(), 15.5);
  const free = { items: [{ sku: item.sku, description: 'Remote', quantity: 1, price: 0 }] };
  await change(user.id, 'invoice-free', free, tx => operations.importItems(tx, user.id, free));
  assert.equal(await cost(), 15.5);
  const saved = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal(saved.materialCost, 24);
});

test('a deleted job number is never issued again', async () => {
  const { user } = await fixture();
  const make = () => change(user.id, 'create', { jobType: 'spare_key' }, tx => operations.saveJob(tx, user.id, { jobType: 'spare_key' }));
  const first = await make();
  const second = await make();
  await change(user.id, 'delete', {}, tx => operations.deleteJob(tx, user.id, second.id));
  const third = await make();
  assert.deepEqual([first.jobNumber, second.jobNumber, third.jobNumber], [1001, 1002, 1003]);
});

test('deleting a part keeps its history, and importing its SKU brings it back', async () => {
  const { user, item } = await fixture(5);
  const input = jobInput(item);
  const job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  await change(user.id, 'archive', {}, tx => operations.archiveInventory(tx, user.id, item.id));
  const read = () => prisma.inventoryItem.findUniqueOrThrow({ where: { id: item.id }, include: { movements: true } });
  let part = await read();
  assert.ok(part.archivedAt);
  assert.equal(part.quantity, 0);
  assert.deepEqual(part.movements.map(m => m.type).sort(), ['job_used', 'removed']);
  const adjust = { delta: 1, reason: 'purchased', expectedVersion: part.version };
  await assert.rejects(change(user.id, 'adjust', adjust, tx => operations.adjustInventory(tx, user.id, item.id, adjust)), /not found/);
  const buy = { items: [{ sku: item.sku, description: 'Remote', quantity: 4, price: 12 }] };
  await change(user.id, 'invoice', buy, tx => operations.importItems(tx, user.id, buy));
  part = await read();
  assert.equal(part.archivedAt, null);
  assert.equal(part.quantity, 4);
  await change(user.id, 'archive-again', {}, tx => operations.archiveInventory(tx, user.id, item.id));
  const reopen = { status: 'scheduled', expectedVersion: job.version };
  await change(user.id, 'reopen', reopen, tx => operations.saveJob(tx, user.id, reopen, job.id));
  part = await read();
  assert.equal(part.archivedAt, null);
  assert.equal(part.quantity, 2);
});

test('removed payments are voided, keep their record and stop counting', async () => {
  const { user } = await fixture();
  const input = { jobType: 'spare_key', price: 100, status: 'completed' };
  let job = await change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const pay = { amount: 100, method: 'check', reference: 'CHK-204', paidAt: '2026-01-15' };
  job = await change(user.id, 'pay', pay, tx => operations.addPayment(tx, user.id, job.id, pay));
  assert.equal(job.payments[0].reference, 'CHK-204');
  assert.equal(job.payments[0].paidAt.slice(0, 10), '2026-01-15');
  const why = { reason: 'Bounced' };
  const id = job.payments[0].id;
  job = await change(user.id, 'void', why, tx => operations.removePayment(tx, user.id, job.id, id, why));
  assert.equal(job.paymentStatus, 'unpaid');
  assert.equal(job.payments.length, 1);
  assert.equal(job.payments[0].voidReason, 'Bounced');
  await assert.rejects(change(user.id, 'void-again', why, tx => operations.removePayment(tx, user.id, job.id, id, why)), /already removed/);
  await assert.rejects(change(user.id, 'delete', {}, tx => operations.deleteJob(tx, user.id, job.id)), /payments recorded/);
  const again = { amount: 100, method: 'cash' };
  job = await change(user.id, 'pay-again', again, tx => operations.addPayment(tx, user.id, job.id, again));
  assert.equal(job.paymentStatus, 'paid');
  const future = { amount: 1, method: 'cash', paidAt: '2999-01-01' };
  await assert.rejects(change(user.id, 'future', future, tx => operations.addPayment(tx, user.id, job.id, future)), /future/);
});

test('LOGIN_DISABLED opens the API without a token but never lets the password change', async () => {
  const net = require('node:net');
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const openPort = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const open = spawn(process.execPath, ['dist/index.js'], { cwd: serverRoot, env: { ...process.env, DATABASE_URL: databaseUrl, JWT_SECRET: randomUUID() + randomUUID(), HOST: '127.0.0.1', PORT: String(openPort), UPLOAD_DIR: path.join(scratch, 'uploads'), LOGIN_DISABLED: 'true' }, stdio: 'ignore' });
  try {
    const base = `http://127.0.0.1:${openPort}`;
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base + '/health')).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const me = await (await fetch(base + '/auth/me')).json();
    assert.equal(me.loginDisabled, true);
    assert.equal((await fetch(base + '/api/inventory')).status, 200);
    const change = await fetch(base + '/auth/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'a-new-password-123' }) });
    assert.equal(change.status, 403);
    // The other server, started without the setting, still refuses.
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/inventory`)).status, 401);
  } finally {
    open.kill();
    await new Promise(resolve => open.once('exit', resolve));
  }
});

test('mark all paid settles only completed jobs that owe money, once, and each payment can be voided', async () => {
  const { user } = await fixture();
  const make = input => change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const done = await make({ jobType: 'spare_key', status: 'completed', price: 150 });
  const part = await make({ jobType: 'spare_key', status: 'completed', price: 200 });
  const open = await make({ jobType: 'spare_key', status: 'scheduled', price: 99 });
  const free = await make({ jobType: 'spare_key', status: 'completed' });
  const deposit = { amount: 50, method: 'cash' };
  await change(user.id, 'pay', deposit, tx => operations.addPayment(tx, user.id, part.id, deposit));
  const key = randomUUID();
  const run = () => change(user.id, 'mark', {}, tx => operations.markAllPaid(tx, user.id), key);
  const first = await run();
  assert.deepEqual(first, { count: 2, totalCents: 15000 + 15000 });
  assert.deepEqual(await run(), first);
  const again = await change(user.id, 'mark-again', {}, tx => operations.markAllPaid(tx, user.id));
  assert.equal(again.count, 0);
  const state = id => prisma.job.findUniqueOrThrow({ where: { id }, include: { payments: true } });
  assert.equal((await state(done.id)).paymentStatus, 'paid');
  assert.equal((await state(part.id)).payments.reduce((s, p) => s + p.amountCents, 0), 20000);
  assert.equal((await state(open.id)).paymentStatus, 'unpaid');
  assert.equal((await state(free.id)).payments.length, 0);
  const bulk = (await state(done.id)).payments[0];
  assert.equal(bulk.method, 'unrecorded');
  assert.equal(bulk.paidAt.getTime(), (await state(done.id)).completedAt.getTime());
  const why = { reason: 'Not actually paid' };
  const undone = await change(user.id, 'void', why, tx => operations.removePayment(tx, user.id, done.id, bulk.id, why));
  assert.equal(undone.paymentStatus, 'unpaid');
});

test('re-dating moves every payment dated after its job was completed back to that day, once', async () => {
  const { user } = await fixture();
  const make = input => change(user.id, 'create', input, tx => operations.saveJob(tx, user.id, input));
  const job = await make({ jobType: 'spare_key', status: 'completed', price: 100 });
  const other = await make({ jobType: 'spare_key', status: 'completed', price: 80 });
  const august = new Date('2026-08-13T12:00:00.000Z');
  await prisma.job.updateMany({ where: { id: { in: [job.id, other.id] } }, data: { completedAt: august } });
  const today = new Date();
  await prisma.payment.create({ data: { userId: user.id, jobId: job.id, amountCents: 10000, method: 'unrecorded', note: 'Marked paid in bulk', paidAt: today } });
  await prisma.payment.create({ data: { userId: user.id, jobId: other.id, amountCents: 8000, method: 'cash', paidAt: today } });
  const third = await make({ jobType: 'spare_key', status: 'completed', price: 50 });
  await prisma.job.update({ where: { id: third.id }, data: { completedAt: august } });
  await prisma.payment.create({ data: { userId: user.id, jobId: third.id, amountCents: 5000, method: 'cash', paidAt: new Date('2026-08-13T20:00:00.000Z') } });
  const run = () => change(user.id, 'redate' + randomUUID(), {}, tx => operations.redateBulkPayments(tx, user.id));
  assert.deepEqual(await run(), { count: 2, totalCents: 18000 });
  const paidAt = id => prisma.payment.findFirstOrThrow({ where: { jobId: id } }).then(p => p.paidAt.getTime());
  assert.equal(await paidAt(job.id), august.getTime());
  assert.equal(await paidAt(other.id), august.getTime());
  assert.equal(await paidAt(third.id), new Date('2026-08-13T20:00:00.000Z').getTime());
  assert.match((await prisma.payment.findFirstOrThrow({ where: { jobId: other.id } })).note, /Date corrected from/);
  assert.deepEqual(await run(), { count: 0, totalCents: 0 });
});
