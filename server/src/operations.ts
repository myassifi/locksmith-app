import { Prisma, PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { ApiError, object, text, number, fields, date } from './validation';

export const jobInclude = { customer: true, inventory: { include: { inventoryItem: true } }, payments: { orderBy: { paidAt: 'asc' as const } } };
export const jobStatuses = ['scheduled', 'in_progress', 'completed', 'cancelled'];
export const paymentMethods = ['cash', 'card', 'zelle', 'venmo', 'cashapp', 'check', 'other'];
export const toCents = (amount: number) => Math.round(amount * 100);
export const paidCentsOf = (payments: { amountCents: number; voidedAt?: Date | null }[]) =>
  payments.reduce((sum, payment) => sum + (payment.voidedAt ? 0 : payment.amountCents), 0);
export function paymentStatusFor(price: number, paidCents: number) {
  if (paidCents <= 0) return 'unpaid';
  return paidCents >= toCents(price) ? 'paid' : 'partial';
}
const completed = (status: string) => status === 'completed';
const inventoryTextFields = ['sku', 'fccId', 'category', 'make', 'model', 'keyType', 'module', 'supplier', 'imageUrl'] as const;

export function inventoryData(value: unknown, partial = false) {
  const body = object(value);
  fields(body, ['itemName', ...inventoryTextFields, 'quantity', 'cost', 'price', 'yearFrom', 'yearTo', 'lowStockThreshold', 'expectedVersion']);
  const data: Prisma.InventoryItemUncheckedUpdateInput = {};
  if (!partial || body.itemName !== undefined) data.itemName = text(body.itemName, 'Item name', true)!;
  for (const key of inventoryTextFields) if (body[key] !== undefined) data[key] = text(body[key], key);
  if (typeof data.sku === 'string') data.sku = data.sku.toUpperCase();
  for (const key of ['quantity', 'lowStockThreshold', 'cost', 'price'] as const) {
    if (body[key] !== undefined) data[key] = number(body[key], key, key === 'quantity' || key === 'lowStockThreshold');
  }
  for (const key of ['yearFrom', 'yearTo'] as const) if (body[key] !== undefined) data[key] = body[key] === null ? null : number(body[key], key, true);
  return data;
}

export class Operations {
  constructor(private prisma: PrismaClient) {}

  // The receipt and mutation commit together. Retries after a lost response are safe.
  async mutate(userId: string, key: string | undefined, action: string, body: unknown, fn: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    if (!key || !/^[a-zA-Z0-9_-]{16,128}$/.test(key)) throw new ApiError(400, 'A valid Idempotency-Key is required');
    const hash = createHash('sha256').update(JSON.stringify({ action, body })).digest('hex');
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async tx => {
          const receipt = await tx.mutationReceipt.findUnique({ where: { userId_key: { userId, key } } });
          if (receipt) {
            if (receipt.requestHash !== hash) throw new ApiError(409, 'This request key was already used for a different change');
            return JSON.parse(receipt.response);
          }
          const result = await fn(tx);
          const response = JSON.stringify(result);
          await tx.mutationReceipt.create({ data: { userId, key, requestHash: hash, response } });
          return JSON.parse(response);
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 15000 });
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (attempt < 4 && ['P2034', 'P2002', 'P1008', 'P2028'].includes(code || '')) {
          await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)));
          continue;
        }
        throw error;
      }
    }
  }

  async saveInventory(tx: Prisma.TransactionClient, userId: string, value: unknown, id?: string) {
    const body = object(value);
    const data = inventoryData(body, !!id);
    const before = id ? await tx.inventoryItem.findFirst({ where: { id, userId, archivedAt: null } }) : null;
    if (id && !before) throw new ApiError(404, 'Item not found');
    if (before && body.quantity !== undefined) {
      if (body.expectedVersion !== before.version) throw new ApiError(409, 'Stock changed. Refresh this item before saving its count.');
    }
    const from = body.yearFrom !== undefined ? body.yearFrom : before?.yearFrom;
    const to = body.yearTo !== undefined ? body.yearTo : before?.yearTo;
    if (typeof from === 'number' && typeof to === 'number' && from > to) throw new ApiError(400, 'End year must be after start year');
    if (typeof data.sku === 'string') {
      const items = await tx.inventoryItem.findMany({ where: { userId, archivedAt: null }, select: { id: true, sku: true } });
      if (items.some(item => item.id !== id && item.sku?.trim().toUpperCase() === data.sku)) throw new ApiError(409, 'This SKU already exists');
    }
    if (before) {
      const updated = await tx.inventoryItem.update({ where: { id: before.id, userId, version: before.version }, data: { ...data, version: { increment: 1 } } });
      if (body.quantity !== undefined && updated.quantity !== before.quantity) {
        await tx.inventoryMovement.create({ data: {
          userId,
          inventoryItemId: before.id,
          type: 'correction',
          delta: updated.quantity - before.quantity,
          quantityBefore: before.quantity,
          quantityAfter: updated.quantity,
          reason: 'Inventory item edited',
        } });
      }
      return updated;
    }
    return tx.inventoryItem.create({ data: { ...data, itemName: data.itemName as string, userId } as Prisma.InventoryItemUncheckedCreateInput });
  }

  async adjustInventory(tx: Prisma.TransactionClient, userId: string, id: string, value: unknown) {
    const body = object(value);
    fields(body, ['delta', 'reason', 'note', 'expectedVersion']);
    const delta = body.delta;
    if (typeof delta !== 'number' || !Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100000000) throw new ApiError(400, 'Quantity change must be a nonzero whole number');
    const reason = text(body.reason, 'Reason', true)!;
    if (!['purchased', 'used', 'damaged', 'returned', 'correction'].includes(reason)) throw new ApiError(400, 'Choose a valid adjustment reason');
    const note = text(body.note, 'Note');
    const item = await tx.inventoryItem.findFirst({ where: { id, userId, archivedAt: null } });
    if (!item) throw new ApiError(404, 'Item not found');
    if (body.expectedVersion !== item.version) throw new ApiError(409, 'Stock changed. Refresh before adjusting it.');
    const quantityAfter = item.quantity + delta;
    if (quantityAfter < 0) throw new ApiError(409, `Only ${item.quantity} units are available`);
    const updated = await tx.inventoryItem.update({
      where: { id: item.id, userId, version: item.version },
      data: { quantity: quantityAfter, version: { increment: 1 } },
    });
    await tx.inventoryMovement.create({ data: {
      userId,
      inventoryItemId: item.id,
      type: reason,
      delta,
      quantityBefore: item.quantity,
      quantityAfter,
      reason: note || reason,
    } });
    return updated;
  }

  async bulkInventory(tx: Prisma.TransactionClient, userId: string, value: unknown) {
    const body = object(value);
    fields(body, ['ids', 'action', 'quantity', 'supplier', 'lowStockThreshold', 'versions']);
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 500 || body.ids.some(id => typeof id !== 'string')) throw new ApiError(400, 'Select 1–500 items');
    const ids = [...new Set(body.ids as string[])].sort();
    const items = await tx.inventoryItem.findMany({ where: { userId, id: { in: ids }, archivedAt: null } });
    if (items.length !== ids.length) throw new ApiError(404, 'One or more items are unavailable');
    const action = body.action || 'add';
    if (!['add', 'subtract', 'set'].includes(String(action))) throw new ApiError(400, 'Invalid stock action');
    const quantity = body.quantity === undefined ? undefined : number(body.quantity, 'Quantity', true);
    const supplier = body.supplier === undefined ? undefined : text(body.supplier, 'Supplier');
    const threshold = body.lowStockThreshold === undefined ? undefined : number(body.lowStockThreshold, 'Low stock threshold', true);
    if (quantity === undefined && supplier === undefined && threshold === undefined) throw new ApiError(400, 'Choose a change to apply');
    const versions = body.versions === undefined ? {} : object(body.versions);
    for (const item of items) {
      if (quantity !== undefined && action === 'set' && versions[item.id] !== item.version) throw new ApiError(409, 'Stock changed. Refresh before setting counts.');
      const next = quantity === undefined ? item.quantity : action === 'add' ? item.quantity + quantity : action === 'subtract' ? item.quantity - quantity : quantity;
      if (next < 0) throw new ApiError(409, `Not enough stock for ${item.itemName}. No items were changed.`);
      await tx.inventoryItem.update({ where: { id: item.id, userId, version: item.version }, data: { quantity: next, supplier, lowStockThreshold: threshold, version: { increment: 1 } } });
      if (next !== item.quantity) await tx.inventoryMovement.create({ data: {
        userId,
        inventoryItemId: item.id,
        type: 'correction',
        delta: next - item.quantity,
        quantityBefore: item.quantity,
        quantityAfter: next,
        reason: `Bulk stock ${action}`,
      } });
    }
    return { success: true, count: items.length };
  }

  async saveJob(tx: Prisma.TransactionClient, userId: string, value: unknown, id?: string) {
    const body = object(value);
    fields(body, ['customerId', 'jobType', 'serviceType', 'vehicleDetails', 'vehicleYear', 'status', 'price', 'materialCost', 'miles', 'jobDate', 'appointmentTime', 'notes', 'inventory', 'expectedVersion']);
    const before = id ? await tx.job.findFirst({ where: { id, userId }, include: jobInclude }) : null;
    if (id && !before) throw new ApiError(404, 'Job not found');
    if (before && body.expectedVersion !== before.version) throw new ApiError(409, 'This job changed. Refresh before editing it.');
    const data: Prisma.JobUncheckedUpdateInput = {};
    for (const key of ['customerId', 'serviceType', 'vehicleDetails', 'vehicleYear', 'notes'] as const) if (body[key] !== undefined) data[key] = text(body[key], key);
    if (!before || body.jobType !== undefined) data.jobType = text(body.jobType, 'Job type', true)!;
    for (const key of ['price', 'miles'] as const) if (body[key] !== undefined) data[key] = number(body[key], key);
    if (body.jobDate !== undefined) data.jobDate = date(body.jobDate, 'Job date');
    let status = body.status === undefined ? before?.status || 'scheduled' : text(body.status, 'Status', true)!;
    if (status === 'pending') status = 'scheduled'; // name used before the status split
    if (status === 'paid') throw new ApiError(400, 'Record a payment instead of setting the status to paid. Refresh the app if you see this.');
    if (!jobStatuses.includes(status)) throw new ApiError(400, 'Invalid job status');
    data.status = status;
    if (body.appointmentTime !== undefined) {
      const time = text(body.appointmentTime, 'Appointment time');
      if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ApiError(400, 'Appointment time must look like 14:30');
      data.appointmentTime = time;
    }
    if (completed(status) && !(before && completed(before.status))) data.completedAt = new Date();
    else if (!completed(status)) data.completedAt = null;
    if (typeof data.customerId === 'string' && !await tx.customer.findFirst({ where: { id: data.customerId, userId } })) throw new ApiError(404, 'Customer not found');
    let selections: Array<{ inventoryItemId: string; quantityUsed: number; unitCost: number }>;
    if (body.inventory === undefined) selections = (before?.inventory || []).map(link => ({ inventoryItemId: link.inventoryItemId, quantityUsed: link.quantityUsed, unitCost: link.unitCost }));
    else {
      if (!Array.isArray(body.inventory) || body.inventory.length > 500) throw new ApiError(400, 'Invalid inventory selection');
      const unique = new Set<string>();
      selections = [];
      for (const raw of body.inventory) {
        const entry = object(raw);
        fields(entry, ['inventoryItemId', 'quantityUsed']);
        const itemId = text(entry.inventoryItemId, 'Inventory item', true)!;
        const quantityUsed = number(entry.quantityUsed, 'Parts used', true);
        if (!quantityUsed || unique.has(itemId)) throw new ApiError(400, 'Parts must have positive quantities and cannot be duplicated');
        unique.add(itemId);
        const item = await tx.inventoryItem.findFirst({ where: { id: itemId, userId } });
        if (!item) throw new ApiError(404, 'Inventory item not found');
        const old = before?.inventory.find(link => link.inventoryItemId === itemId);
        if (item.archivedAt && !old) throw new ApiError(404, 'Inventory item not found');
        selections.push({ inventoryItemId: itemId, quantityUsed, unitCost: before?.stockTracked && old ? old.unitCost : item.cost });
      }
    }
    // Existing jobs are deliberately exempt until their historical counts are reconciled.
    const tracked = before ? before.stockTracked : true;
    const deltas = new Map<string, number>();
    if (tracked && before && completed(before.status)) for (const link of before.inventory) deltas.set(link.inventoryItemId, -link.quantityUsed);
    if (tracked && completed(status)) for (const link of selections) deltas.set(link.inventoryItemId, (deltas.get(link.inventoryItemId) || 0) + link.quantityUsed);
    const jobId = before?.id || randomUUID();
    await this.adjustStock(tx, userId, deltas, before?.id);
    if (tracked) data.materialCost = selections.reduce((sum, link) => sum + link.unitCost * link.quantityUsed, 0);
    else if (body.materialCost !== undefined) data.materialCost = number(body.materialCost, 'Material cost');
    const links = selections.map(link => ({ ...link }));
    const price = typeof data.price === 'number' ? data.price : before?.price ?? 0;
    const paidCents = paidCentsOf(before?.payments || []);
    if (paidCents > toCents(price)) throw new ApiError(409, 'The price is less than what has already been paid. Remove a payment first.');
    data.paymentStatus = paymentStatusFor(price, paidCents);
    if (before) return tx.job.update({ where: { id: before.id, userId, version: before.version }, data: { ...data, version: { increment: 1 }, inventory: { deleteMany: {}, create: links } }, include: jobInclude });
    const last = await tx.job.findFirst({ where: { userId, jobNumber: { not: null } }, orderBy: { jobNumber: 'desc' }, select: { jobNumber: true } });
    // The counter only moves forward, so a deleted job's number is never issued again.
    const owner = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { lastJobNumber: true } });
    const jobNumber = Math.max(owner.lastJobNumber, last?.jobNumber ?? 1000) + 1;
    await tx.user.update({ where: { id: userId }, data: { lastJobNumber: jobNumber } });
    return tx.job.create({ data: { ...data, jobNumber, id: jobId, jobType: data.jobType as string, userId, stockTracked: true, inventory: { create: links } } as Prisma.JobUncheckedCreateInput, include: jobInclude });
  }

  async addPayment(tx: Prisma.TransactionClient, userId: string, jobId: string, value: unknown) {
    const body = object(value);
    fields(body, ['amount', 'method', 'note', 'reference', 'paidAt']);
    const amountCents = toCents(number(body.amount, 'Payment amount'));
    if (amountCents <= 0) throw new ApiError(400, 'Payment amount must be more than zero');
    const method = text(body.method, 'Payment method', true)!;
    if (!paymentMethods.includes(method)) throw new ApiError(400, 'Choose a valid payment method');
    const job = await tx.job.findFirst({ where: { id: jobId, userId }, include: { payments: true } });
    if (!job) throw new ApiError(404, 'Job not found');
    if (job.status === 'cancelled') throw new ApiError(409, "Cancelled jobs can't take payments");
    let paidAt = new Date();
    if (body.paidAt) {
      // A calendar day (yyyy-MM-dd), stored at midday so it shows as the same day everywhere.
      const day = text(body.paidAt, 'Payment date', true)!;
      paidAt = date(`${day}T12:00:00.000Z`, 'Payment date');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || paidAt.getTime() > Date.now() + 36 * 3600 * 1000) throw new ApiError(400, "The payment date can't be in the future");
    }
    const paid = paidCentsOf(job.payments);
    const balance = toCents(job.price) - paid;
    if (balance <= 0) throw new ApiError(409, job.price > 0 ? 'This job is already paid in full' : 'Set a price on the job before taking payment');
    if (amountCents > balance) throw new ApiError(409, `Only $${(balance / 100).toFixed(2)} is still owed`);
    await tx.payment.create({ data: { userId, jobId, amountCents, method, paidAt, note: text(body.note, 'Note'), reference: text(body.reference, 'Reference') } });
    return tx.job.update({ where: { id: job.id, userId, version: job.version }, data: { paymentStatus: paymentStatusFor(job.price, paid + amountCents), version: { increment: 1 } }, include: jobInclude });
  }

  /**
   * Records a full payment on every completed job that still owes money, dated the day the job was
   * completed so reports don't pile it all into today. Method is "unrecorded"; each payment can still
   * be removed on its own job.
   */
  async markAllPaid(tx: Prisma.TransactionClient, userId: string) {
    const jobs = await tx.job.findMany({ where: { userId, status: 'completed', paymentStatus: { not: 'paid' }, price: { gt: 0 } }, include: { payments: true } });
    const owing = jobs
      .map(job => ({ job, owed: toCents(job.price) - paidCentsOf(job.payments) }))
      .filter(entry => entry.owed > 0);
    if (!owing.length) return { count: 0, totalCents: 0 };
    await tx.payment.createMany({
      data: owing.map(({ job, owed }) => ({
        userId,
        jobId: job.id,
        amountCents: owed,
        method: 'unrecorded',
        note: 'Marked paid in bulk',
        paidAt: job.completedAt ?? new Date(job.jobDate.getTime() + 12 * 3600 * 1000),
      })),
    });
    await tx.job.updateMany({
      where: { userId, id: { in: owing.map(({ job }) => job.id) } },
      data: { paymentStatus: 'paid', version: { increment: 1 } },
    });
    return { count: owing.length, totalCents: owing.reduce((sum, { owed }) => sum + owed, 0) };
  }

  /**
   * Finishing a job is when the money is collected, so a payment belongs to the day its job was completed.
   * Moves any payment dated more than a day and a half after that back to it, and notes the old date.
   */
  async redateBulkPayments(tx: Prisma.TransactionClient, userId: string) {
    const payments = await tx.payment.findMany({ where: { userId, voidedAt: null, job: { completedAt: { not: null } } }, include: { job: { select: { completedAt: true } } } });
    const late = payments.filter(payment => payment.job.completedAt && payment.paidAt.getTime() > payment.job.completedAt.getTime() + 36 * 3600 * 1000);
    for (const payment of late) {
      const was = payment.paidAt.toISOString().slice(0, 10);
      const note = [payment.note, `Date corrected from ${was}`].filter(Boolean).join(' · ').slice(0, 500);
      await tx.payment.update({ where: { id: payment.id }, data: { paidAt: payment.job.completedAt!, note } });
    }
    return { count: late.length, totalCents: late.reduce((sum, payment) => sum + payment.amountCents, 0) };
  }

  /** Voids rather than deletes: the record stays with the date and reason, and stops counting. */
  async removePayment(tx: Prisma.TransactionClient, userId: string, jobId: string, paymentId: string, value: unknown = {}) {
    const body = object(value);
    fields(body, ['reason']);
    const job = await tx.job.findFirst({ where: { id: jobId, userId }, include: { payments: true } });
    if (!job) throw new ApiError(404, 'Job not found');
    const payment = job.payments.find(entry => entry.id === paymentId);
    if (!payment) throw new ApiError(404, 'Payment not found');
    if (payment.voidedAt) throw new ApiError(409, 'This payment was already removed');
    await tx.payment.update({ where: { id: payment.id }, data: { voidedAt: new Date(), voidReason: text(body.reason, 'Reason') } });
    const paid = paidCentsOf(job.payments) - payment.amountCents;
    return tx.job.update({ where: { id: job.id, userId, version: job.version }, data: { paymentStatus: paymentStatusFor(job.price, paid), version: { increment: 1 } }, include: jobInclude });
  }

  private async adjustStock(tx: Prisma.TransactionClient, userId: string, deltas: Map<string, number>, jobId?: string) {
    for (const [id, delta] of [...deltas].sort(([a], [b]) => a.localeCompare(b))) {
      if (!delta) continue;
      const before = await tx.inventoryItem.findFirst({ where: { id, userId } });
      if (!before) throw new ApiError(409, 'An inventory item is unavailable. No changes were saved.');
      const result = await tx.inventoryItem.updateMany({ where: { id, userId, ...(delta > 0 ? { quantity: { gte: delta } } : {}) }, data: { quantity: { decrement: delta }, version: { increment: 1 }, ...(delta < 0 ? { archivedAt: null } : {}) } });
      if (result.count !== 1) throw new ApiError(409, 'Not enough stock for this job, or an item is unavailable. No changes were saved.');
      await tx.inventoryMovement.create({ data: {
        userId,
        inventoryItemId: id,
        jobId,
        type: delta > 0 ? 'job_used' : 'job_restored',
        delta: -delta,
        quantityBefore: before.quantity,
        quantityAfter: before.quantity - delta,
        reason: delta > 0 ? 'Used on completed job' : 'Restored from reopened or removed job',
      } });
    }
  }

  async deleteJob(tx: Prisma.TransactionClient, userId: string, id: string) {
    const job = await tx.job.findFirst({ where: { id, userId }, include: { inventory: true, payments: true } });
    if (!job) throw new ApiError(404, 'Job not found');
    if (job.payments.length) throw new ApiError(409, 'This job has payments recorded, so it stays in your books. Cancel it instead of deleting it.');
    if (job.stockTracked && completed(job.status)) await this.adjustStock(tx, userId, new Map(job.inventory.map(link => [link.inventoryItemId, -link.quantityUsed])), job.id);
    await tx.job.delete({ where: { id, userId } });
    return { success: true };
  }

  /** "Deleting" a part hides it and writes its units off; its movement history stays. */
  async archiveInventory(tx: Prisma.TransactionClient, userId: string, id: string) {
    const item = await tx.inventoryItem.findFirst({ where: { id, userId, archivedAt: null } });
    if (!item) throw new ApiError(404, 'Item not found');
    if (await tx.jobInventory.count({ where: { inventoryItemId: id, job: { status: { in: ['scheduled', 'in_progress'] } } } })) {
      throw new ApiError(409, 'An open job uses this part. Finish that job or take the part off it first.');
    }
    await tx.inventoryItem.update({ where: { id, userId, version: item.version }, data: { archivedAt: new Date(), quantity: 0, version: { increment: 1 } } });
    if (item.quantity > 0) {
      await tx.inventoryMovement.create({ data: { userId, inventoryItemId: id, type: 'removed', delta: -item.quantity, quantityBefore: item.quantity, quantityAfter: 0, reason: 'Part deleted' } });
    }
    return { success: true };
  }

  async saveCustomer(tx: Prisma.TransactionClient, userId: string, value: unknown, id?: string) {
    const body = object(value);
    fields(body, ['name', 'email', 'phone', 'address', 'notes', 'nextFollowUpAt']);
    const data: Prisma.CustomerUncheckedUpdateInput = {};
    if (!id || body.name !== undefined) data.name = text(body.name, 'Customer name', true)!;
    for (const key of ['email', 'phone', 'address', 'notes'] as const) if (body[key] !== undefined) data[key] = text(body[key], key);
    if (body.nextFollowUpAt !== undefined) data.nextFollowUpAt = body.nextFollowUpAt ? date(body.nextFollowUpAt, 'Follow-up date') : null;
    if (id) return tx.customer.update({ where: { id, userId }, data });
    return tx.customer.create({ data: { ...data, name: data.name as string, userId } as Prisma.CustomerUncheckedCreateInput });
  }

  async importItems(tx: Prisma.TransactionClient, userId: string, value: unknown) {
    const body = object(value);
    fields(body, ['items']);
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 500) throw new ApiError(400, 'Choose 1–500 invoice items');
    const results = [];
    for (const raw of body.items) {
      const item = object(raw);
      fields(item, ['sku', 'description', 'price', 'quantity', 'total', 'supplier', 'category']);
      const sku = text(item.sku, 'SKU', true)!.toUpperCase();
      const quantity = number(item.quantity, 'Quantity', true);
      if (!quantity) throw new ApiError(400, 'Invoice quantities must be positive');
      const cost = number(item.price, 'Unit cost');
      const name = text(item.description, 'Item description', true)!;
      const candidates = await tx.inventoryItem.findMany({ where: { userId }, select: { id: true, sku: true, archivedAt: true } });
      const sameSku = candidates.filter(candidate => candidate.sku?.trim().toUpperCase() === sku);
      let matches = sameSku.filter(candidate => !candidate.archivedAt);
      // Restocking a deleted part brings it back, history and all.
      if (!matches.length) matches = sameSku.sort((a, b) => b.archivedAt!.getTime() - a.archivedAt!.getTime()).slice(0, 1);
      if (matches.length > 1) throw new ApiError(409, `Resolve duplicate SKU ${sku} before importing`);
      const existing = matches[0];
      const updated = existing
        // The latest purchase price becomes the part's cost; jobs already saved keep the cost they were given.
        // A zero-priced line (free replacement) leaves the cost alone.
        ? await tx.inventoryItem.update({ where: { id: existing.id, userId }, data: { quantity: { increment: quantity }, archivedAt: null, ...(cost > 0 ? { cost } : {}), version: { increment: 1 } } })
        : await tx.inventoryItem.create({ data: { userId, sku, itemName: name, quantity, cost, supplier: text(item.supplier, 'Supplier'), category: text(item.category, 'Category'), lowStockThreshold: 3 } });
      await tx.inventoryMovement.create({ data: {
        userId,
        inventoryItemId: updated.id,
        type: 'purchased',
        delta: quantity,
        quantityBefore: updated.quantity - quantity,
        quantityAfter: updated.quantity,
        reason: 'Invoice import',
      } });
      results.push({ sku, action: existing ? 'updated' : 'added', quantity, newTotal: updated.quantity });
    }
    return { success: true, message: `${results.length} items processed`, results };
  }
}
