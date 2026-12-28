import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTable, findHeader, guessMapping, toRecords, parseDate, parseTime, parseAmount } from '../js/importer.js';
import { defaultSettings } from '../js/store.js';

const run = (text, existing) => {
  const rows = parseTable(text);
  const h = findHeader(rows);
  return toRecords(rows.slice(h + 1), guessMapping(rows[h]), defaultSettings(), existing);
};
test('제목 줄·합계 줄이 있는 엑셀 붙여넣기', () => {
  const { items, skipped } = run('법인카드 사용내역\n사용일자\t승인시간\t카드번호\t가맹점명\t공급가액\t합계금액\t승인구분\n2026.12.01\t12:10:22\t1234-****\t김밥집\t8,182\t9,000\t승인\n2026.12.01\t19:30\t1234-****\t고깃집\t10\t50,000\t승인\n2026.12.02\t12:00\t1234-****\t김밥집\t8,182\t9,000\t취소\n합계\t\t\t\t\t68,000\t');
  assert.equal(skipped, 1);
  assert.deepEqual(items.map((i) => [i.rec.amount, i.rec.type, i.rec.category]), [[9000, 'approve', 'lunch'], [50000, 'approve', 'other'], [9000, 'cancel', 'lunch']]);
  assert.equal(JSON.stringify(items).includes('1234'), false);
});
test('CSV 따옴표와 음수 금액, 중복 표시', () => {
  const csv = '이용일시,이용가맹점,이용금액\n2026-12-01 12:31,"식당, 본점","9,500"\n2026-12-02 12:31,"식당, 본점","-9,500"';
  const first = run(csv);
  assert.equal(first.items[0].rec.merchant, '식당, 본점');
  assert.equal(first.items[0].rec.time, '12:31');
  assert.equal(first.items[1].rec.type, 'cancel');
  assert.deepEqual(run(csv, first.items.map((i) => i.rec)).items.map((i) => i.duplicate), [true, true]);
});
test('날짜·시간·금액 표기', () => {
  assert.equal(parseDate('20261201'), '2026-12-01');
  assert.equal(parseDate('26/12/1'), '2026-12-01');
  assert.equal(parseDate('2026년 12월 1일'), '2026-12-01');
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseTime('오후 1:05'), '13:05');
  assert.equal(parseTime('123105'), '12:31');
  assert.equal(parseTime('2026-12-01'), '');
  assert.equal(parseAmount('12,000원'), 12000);
  assert.equal(parseAmount('△3,000'), -3000);
  assert.equal(parseAmount(''), null);
});
