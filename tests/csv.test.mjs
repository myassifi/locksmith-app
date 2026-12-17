import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/lib/csv.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { csvCell, toCsv } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

test('commas, quotes and line breaks stay inside one cell', () => {
  assert.equal(toCsv([['Dec 17, 2026', 'say "hi"', 'a\nb']]), '"Dec 17, 2026","say ""hi""","a\nb"');
});

test('text that a spreadsheet would run as a formula is defused, numbers are left alone', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(csvCell('+1 555'), '"\'+1 555"');
  assert.equal(csvCell(-5.5), '"-5.5"');
  assert.equal(csvCell(null), '""');
});
