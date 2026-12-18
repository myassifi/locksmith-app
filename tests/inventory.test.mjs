import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/inventory.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { stockThreshold, needsReorder, reorderQuantity, matchesInventorySearch, stockLevel, fitment } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('a configured zero threshold is preserved', () => {
  const item = { quantity: 1, low_stock_threshold: 0 };
  assert.equal(stockThreshold(item), 0);
  assert.equal(needsReorder(item), false);
  assert.equal(reorderQuantity(item), 0);
});

test('items exactly at the threshold appear in reorder and have a positive order quantity', () => {
  const item = { quantity: 3, low_stock_threshold: 3 };
  assert.equal(needsReorder(item), true);
  assert.equal(reorderQuantity(item), 1);
});

test('empty stock always needs attention, including a zero threshold', () => {
  assert.equal(needsReorder({ quantity: 0, low_stock_threshold: 0 }), true);
  assert.equal(reorderQuantity({ quantity: 0, low_stock_threshold: 0 }), 1);
  assert.equal(reorderQuantity({ quantity: 0 }), 4);
});

test('stock level uses one ramp: out at zero, low at or under the threshold', () => {
  assert.equal(stockLevel({ quantity: 0, low_stock_threshold: 0 }), 'out');
  assert.equal(stockLevel({ quantity: 3, low_stock_threshold: 3 }), 'low');
  assert.equal(stockLevel({ quantity: 4, low_stock_threshold: 3 }), 'ok');
  assert.equal(stockLevel({ quantity: 1, low_stock_threshold: 0 }), 'ok');
});

test('search combines terms across vehicle, SKU and chip fields', () => {
  const item = { make: 'Toyota', model: 'Camry', sku: 'TOY-8A', key_type: 'ID46' };
  assert.equal(matchesInventorySearch(item, '  TOYOTA   camry '), true);
  assert.equal(matchesInventorySearch(item, 'camry ID46'), true);
  assert.equal(matchesInventorySearch(item, 'Honda ID46'), false);
});

test('search handles missing optional fields and blank queries', () => {
  assert.equal(matchesInventorySearch({ sku: 'TR47' }, 'tr47'), true);
  assert.equal(matchesInventorySearch({}, ''), true);
  assert.equal(matchesInventorySearch({}, 'remote'), false);
});

const civic = { make: 'Honda', model: 'Civic', year: '2016' };

test('a part fits only when make, model and year are all on record and match', () => {
  assert.equal(fitment({ make: 'Honda', model: 'Civic', year_from: 2016, year_to: 2021 }, civic), 'fits');
  assert.equal(fitment({ make: 'honda', model: 'Accord / Civic', year_from: 2014 }, civic), 'fits');
  assert.equal(fitment({ make: 'Ford', model: 'F-150', year_to: 2014 }, { make: 'Ford', model: 'F150', year: '2012' }), 'fits');
});

test('missing fitment data is never reported as a fit', () => {
  assert.equal(fitment({ make: 'Honda' }, civic), 'possible');
  assert.equal(fitment({ make: 'Honda', model: 'Civic' }, civic), 'possible');
  assert.equal(fitment({ make: 'Honda', year_from: 2016 }, civic), 'possible');
  assert.equal(fitment({ make: 'Honda', model: 'Civic', year_from: 2016 }, { make: 'Honda' }), 'possible');
  assert.equal(fitment({}, civic), 'no');
});

test('contradicting data rules a part out, and partial model names need checking', () => {
  assert.equal(fitment({ make: 'Honda', model: 'Accord', year_from: 2016 }, civic), 'no');
  assert.equal(fitment({ make: 'Honda', model: 'Civic', year_from: 2017 }, civic), 'no');
  assert.equal(fitment({ make: 'Toyota', model: 'Camry', year_from: 2018 }, { make: 'Toyota', model: 'Camry Hybrid', year: '2019' }), 'possible');
  assert.equal(fitment({ make: 'Honda', model: 'Civic', year_from: 2016 }, { make: 'Honda', model: 'C', year: '2016' }), 'no');
});
