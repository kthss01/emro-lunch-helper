import test from 'node:test';
import assert from 'node:assert/strict';
import { monthLimit, monthSummary, resolveNet, openRecords, createReport, fillTemplate, dayKind, shiftMonth, reportTotal, periodDays, periodOf } from '../js/calc.js';
import { HOLIDAYS } from '../js/holidays.js';
import { emptyData, sanitize } from '../js/store.js';

let n = 0;
const rec = (date, amount, extra = {}) => ({ id: `r${++n}`, date, time: '', merchant: '식당', amount, type: 'approve', category: 'lunch', approvalNo: '', memo: '', ...extra });
const make = (records = [], settings = {}) => { const d = emptyData(); Object.assign(d.settings, { dailyAmount: 10000 }, settings); d.records = records; return d; };

test('공휴일: 2026년 평일 16일, 2027년 평일 15일', () => {
  const weekdays = (y) => Object.keys(HOLIDAYS).filter((d) => d.startsWith(y) && ![0, 6].includes(new Date(`${d}T00:00:00`).getDay())).length;
  assert.equal(weekdays('2026'), 16);
  assert.equal(weekdays('2027'), 15);
});
test('1일 기준 한도 = 금액 × 근무일 (공휴일·휴가·반차 반영)', () => {
  assert.equal(monthLimit('2026-12', make().settings), 220000); // 평일 23일 - 성탄절
  assert.equal(monthLimit('2026-12', make([], { dayOverrides: { '2026-12-28': 'off', '2026-12-26': 'work', '2026-12-29': 'half' }, halfDayCounts: false }).settings), 210000);
  assert.equal(monthLimit('2026-12', make([], { dailyAmount: 0 }).settings), null);
  assert.equal(monthLimit('2026-12', make([], { limitMode: 'monthly', monthlyAmount: 150000 }).settings), 150000);
});
test('사용자 지정이 공휴일보다 우선', () => {
  assert.equal(dayKind('2026-12-25', make().settings), 'holiday');
  assert.equal(dayKind('2026-12-25', { dayOverrides: { '2026-12-25': 'work' } }), 'work');
});
test('남은 근무일: 오늘 먹었으면 오늘 제외', () => {
  const before = monthSummary('2026-12', make([rec('2026-12-01', 9000)]), '2026-12-28');
  assert.equal(before.daysLeft, 4);
  assert.equal(before.perDay, Math.floor(211000 / 4));
  assert.equal(monthSummary('2026-12', make([rec('2026-12-28', 9000)]), '2026-12-28').daysLeft, 3);
  assert.equal(monthSummary('2026-11', make(), '2026-12-28').daysLeft, 0);
});
test('초과 예상과 이미 초과를 구분', () => {
  const s = monthSummary('2026-12', make([rec('2026-12-28', 60000)], { limitMode: 'monthly', monthlyAmount: 100000 }), '2026-12-28');
  assert.equal(s.willExceed, true);
  assert.equal(s.over, false);
  const o = monthSummary('2026-12', make([rec('2026-12-28', 60000)], { limitMode: 'monthly', monthlyAmount: 50000 }), '2026-12-28');
  assert.equal(o.over, true);
  assert.equal(o.perDay, 0);
});
test('취소: 원거래 월에서 차감, 부분 취소, 원거래 없는 취소는 무시', () => {
  const a = rec('2026-11-30', 9000), b = rec('2026-12-02', 12000);
  const full = rec('2026-12-01', 9000, { type: 'cancel' });
  const part = rec('2026-12-03', 2000, { type: 'cancel' });
  const lost = rec('2026-12-03', 5000, { type: 'cancel', merchant: '다른집' });
  const { net, dangling } = resolveNet([a, b, full, part, lost]);
  assert.equal(net.get(a.id), 0);
  assert.equal(net.get(b.id), 10000);
  assert.deepEqual([...dangling], [lost.id]);
  assert.equal(monthSummary('2026-12', make([a, b, full, part, lost]), '2026-12-28').used, 10000);
});
test('중식 외 내역은 한도에서 제외', () => {
  assert.equal(monthSummary('2026-12', make([rec('2026-12-01', 9000, { category: 'other' })]), '2026-12-28').used, 0);
});
test('중복 상신 방지, 반려하면 다시 선택 가능', () => {
  const d = make([rec('2026-12-01', 9000), rec('2026-12-02', 8000)]);
  const ids = d.records.map((r) => r.id);
  const report = createReport(d, { id: 'p1', recordIds: [ids[0], ids[0]], title: 't', purpose: 'p', date: '2026-12-28' });
  assert.equal(report.total, 9000);
  d.reports.push(report);
  assert.deepEqual(openRecords(d).map((r) => r.id), [ids[1]]);
  assert.throws(() => createReport(d, { id: 'p2', recordIds: ids, title: 't', purpose: 'p', date: '2026-12-28' }), /이미 상신/);
  report.status = 'rejected';
  assert.equal(openRecords(d).length, 2);
});
test('상신 뒤 취소되면 현재 합계가 달라진다', () => {
  const d = make([rec('2026-12-01', 9000)]);
  const p = createReport(d, { id: 'p', recordIds: [d.records[0].id], title: '', purpose: '', date: '2026-12-02' });
  d.records.push(rec('2026-12-03', 9000, { type: 'cancel' }));
  assert.equal(reportTotal(p, d.records), 0);
  assert.equal(p.total, 9000);
});
test('적요 틀 채우기와 월 이동', () => {
  assert.equal(fillTemplate('{월}월 중식대 {일수}일 {건수}건 {합계}원', [{ date: '2026-12-01', net: 9000 }, { date: '2026-12-01', net: 1000 }], { startDay: 1 }), '12월 중식대 1일 2건 10,000원');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});
test('백업 검사: 형식이 다르면 거부, 모르는 필드는 제거', () => {
  assert.throws(() => sanitize({ hello: 1 }));
  assert.throws(() => sanitize({ version: 1, records: [{ id: 1, date: 'x', amount: 1 }], reports: [] }));
  const ok = sanitize({ version: 1, settings: { dailyAmount: '9', evil: 1, dayOverrides: { x: 'off' } }, records: [], reports: [] });
  assert.equal(ok.settings.dailyAmount, 0);
  assert.equal('evil' in ok.settings, false);
  assert.deepEqual(ok.settings.dayOverrides, {});
});
test('14일 시작 정산 기간: 달과 해를 넘긴다', () => {
  const st = { startDay: 14 };
  const days = periodDays('2026-12', st);
  assert.deepEqual([days[0], days.at(-1), days.length], ['2026-12-14', '2027-01-13', 31]);
  assert.equal(periodOf('2026-12-13', st), '2026-11');
  assert.equal(periodOf('2026-12-14', st), '2026-12');
  assert.equal(periodOf('2027-01-13', st), '2026-12');
  // 평일 23일 - 성탄절 - 신정
  assert.equal(monthLimit('2026-12', make([], st).settings), 210000);
  const s = monthSummary('2026-12', make([rec('2026-12-13', 9000), rec('2026-12-14', 8000), rec('2027-01-13', 7000)], st), '2026-12-28');
  assert.equal(s.used, 15000);
  assert.equal(fillTemplate('{기간} 중식대', [{ date: '2027-01-04', net: 1 }], st), '12/14~1/13 중식대');
});
test('정산 시작일이 범위를 벗어나면 1일로', () => {
  assert.equal(sanitize({ version: 1, settings: { startDay: 31 }, records: [], reports: [] }).settings.startDay, 1);
});
