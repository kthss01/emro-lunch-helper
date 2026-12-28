import test from 'node:test';
import assert from 'node:assert/strict';
import { toLinks, fromLink } from '../js/transfer.js';
import { newOnly, reconcile, findReceiptTables, parseDate } from '../js/importer.js';

const rec = (date, amount, x = {}) => ({ date, time: '12:10', merchant: '가상식당 본점', amount, type: 'approve', category: 'lunch', approvalNo: '', memo: '', ...x });
const S = { startDay: 14, dailyAmount: 8000 };

test('링크로 보냈다가 풀면 그대로', async () => {
  const list = [rec('2026-12-14', 9000), rec('2026-12-31', 7000, { time: '' }), rec('2027-01-02', 9000, { type: 'cancel' }), rec('2027-01-04', 30000, { category: 'other' })];
  const links = await toLinks('https://example.test/', list, S, '2027-01-05');
  assert.equal(links.length, 1);
  assert.deepEqual(await fromLink(links[0]), { date: '2027-01-05', records: list, ...S });
});
test('많으면 날짜 단위로 나뉘고 합치면 전부', async () => {
  const list = Array.from({ length: 120 }, (_, i) => rec(`2026-12-${String(1 + Math.floor(i / 5)).padStart(2, '0')}`, 5000 + i * 137, { merchant: `가상식당${(i * 7919) % 1000}호점` }));
  const links = await toLinks('https://example.test/', list, S, '2026-12-28');
  assert.ok(links.length > 1);
  assert.ok(links.every((l) => l.length <= 900));
  const parts = await Promise.all(links.map(fromLink));
  assert.deepEqual(parts.flatMap((p) => p.records), list);
  const dates = parts.map((p) => new Set(p.records.map((r) => r.date)));
  assert.equal(dates.reduce((n, d) => n + d.size, 0), new Set(list.map((r) => r.date)).size);
});
test('망가진 링크는 거부', async () => {
  for (const bad of ['', '#import=', '#import=abc', '#import=<b>', 'https://x/#other']) await assert.rejects(fromLink(bad), /올바르지/);
});
test('다시 받아도 중복 저장하지 않고, 같은 날 같은 금액 두 건은 살린다', () => {
  const a = rec('2026-12-14', 9000);
  assert.equal(newOnly([a, { ...a }], []).length, 2);
  assert.equal(newOnly([a, { ...a }], [a]).length, 1);
  assert.equal(newOnly([a, { ...a }], [a, { ...a }]).length, 0);
});
test('머리글과 본문이 나뉜 표, 관계없는 표', () => {
  const menu = [['메뉴', '설정']];
  const head = [['', '사용일자', '가맹점명', '사용금액', '']];
  const body = [['', '2026-12-14', '가상식당', '9,000']];
  const found = findReceiptTables([menu, head, body, menu]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].body, body);
  assert.equal(found[0].mapping.amount, 3);
  assert.equal(findReceiptTables([menu, menu]).length, 0);
});
test('연도 없는 날짜는 가장 가까운 과거', () => {
  const now = new Date(2027, 0, 5);
  assert.equal(parseDate('01.04 12:10', now), '2027-01-04');
  assert.equal(parseDate('12/14', now), '2026-12-14');
  assert.equal(parseDate('합계', now), null);
});
test('문자로 넣은 결제는 비즈플레이에서 이름이 달라도 한 번만', () => {
  const sms = rec('2026-12-14', 9000, { merchant: '가상식당' });
  const biz = rec('2026-12-14', 9000, { merchant: '(주)가상식당 강남점', time: '12:12' });
  assert.deepEqual(reconcile([biz], [sms]), { fresh: [], matched: [{ old: sms, rec: biz }] });
  assert.equal(reconcile([{ ...biz, time: '' }], [sms]).fresh.length, 0);
  for (const x of [{ time: '13:30' }, { amount: 9500 }, { date: '2026-12-15' }, { type: 'cancel' }]) assert.equal(reconcile([{ ...biz, ...x }], [sms]).fresh.length, 1);
  // 같은 날 같은 금액이 두 건이면 하나만 짝짓고, 똑같은 내역이 먼저 짝을 찾는다.
  const other = rec('2026-12-14', 9000, { merchant: '다른식당', time: '' });
  assert.deepEqual(reconcile([other, sms], [sms]).fresh, [other]);
});
