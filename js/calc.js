// 화면과 무관한 순수 계산. 날짜는 모두 'YYYY-MM-DD', 월은 'YYYY-MM' 문자열로 다룬다.
import { HOLIDAYS } from './holidays.js';

const pad = (n) => String(n).padStart(2, '0');
export const toYmd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const weekday = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};
/** 정산 기간의 날짜들. 기간은 시작하는 달(ym)로 부른다. 시작일이 14일이면 '2026-12' = 12/14~1/13. */
export function periodDays(ym, settings) {
  const start = settings.startDay || 1;
  const [y, m] = ym.split('-').map(Number);
  const days = [];
  const end = new Date(y, m, start);
  for (let d = new Date(y, m - 1, start); d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) days.push(toYmd(d));
  return days;
}
/** 날짜가 속한 정산 기간(ym). */
export function periodOf(ymd, settings) {
  const ym = ymd.slice(0, 7);
  return Number(ymd.slice(8)) >= (settings.startDay || 1) ? ym : shiftMonth(ym, -1);
}
export function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** 'work' | 'half' | 'off' | 'weekend' | 'holiday' — 사용자가 지정한 값이 항상 우선한다. */
export function dayKind(ymd, settings) {
  const override = settings.dayOverrides?.[ymd];
  if (override) return override;
  if (HOLIDAYS[ymd]) return 'holiday';
  const w = weekday(ymd);
  return w === 0 || w === 6 ? 'weekend' : 'work';
}
export function isEligible(ymd, settings) {
  const kind = dayKind(ymd, settings);
  return kind === 'work' || (kind === 'half' && settings.halfDayCounts);
}

/** 정산 기간 한도. 기준 금액이 아직 없으면 null. */
export function monthLimit(ym, settings) {
  if (settings.limitMode === 'monthly') return settings.monthlyAmount || null;
  if (!settings.dailyAmount) return null;
  return settings.dailyAmount * periodDays(ym, settings).filter((d) => isEligible(d, settings)).length;
}

const stamp = (r) => `${r.date} ${r.time || ''}`;

/**
 * 취소 건을 원거래에 연결해 승인 건별 실사용액을 구한다.
 * 원거래를 못 찾은 취소는 금액에 반영하지 않고 dangling 으로 돌려준다(한도가 부풀지 않도록).
 */
export function resolveNet(records) {
  const net = new Map();
  const dangling = new Set();
  const approvals = records.filter((r) => r.type !== 'cancel');
  for (const r of approvals) net.set(r.id, r.amount);

  const cancels = records.filter((r) => r.type === 'cancel').sort((a, b) => stamp(a).localeCompare(stamp(b)));
  for (const c of cancels) {
    const candidates = approvals
      .filter((a) => a.date <= c.date && net.get(a.id) >= c.amount)
      .filter((a) => (a.approvalNo && c.approvalNo ? a.approvalNo === c.approvalNo : a.merchant === c.merchant))
      .sort((a, b) => (b.amount === c.amount) - (a.amount === c.amount) || stamp(b).localeCompare(stamp(a)));
    if (candidates.length) net.set(candidates[0].id, net.get(candidates[0].id) - c.amount);
    else dangling.add(c.id);
  }
  return { net, dangling };
}

export function monthSummary(ym, data, today) {
  const { settings, records } = data;
  const { net, dangling } = resolveNet(records);
  const lunches = records.filter((r) => r.type !== 'cancel' && r.category === 'lunch' && periodOf(r.date, settings) === ym && net.get(r.id) > 0);

  const byDay = new Map();
  for (const r of lunches) byDay.set(r.date, (byDay.get(r.date) || 0) + net.get(r.id));
  const used = [...byDay.values()].reduce((a, b) => a + b, 0);

  const workdays = periodDays(ym, settings).filter((d) => isEligible(d, settings));
  // 오늘 이미 먹었으면 오늘은 남은 날에서 뺀다.
  const left = workdays.filter((d) => d > today || (d === today && !byDay.has(d)));
  const limit = monthLimit(ym, settings);
  const remaining = limit === null ? null : limit - used;
  const average = byDay.size ? Math.round(used / byDay.size) : null;
  const forecast = average === null ? null : used + average * left.length;

  return {
    ym, limit, used, remaining, average, forecast, byDay,
    count: lunches.length,
    usedDays: byDay.size,
    workdays: workdays.length,
    daysLeft: left.length,
    perDay: remaining === null || !left.length ? null : Math.max(0, Math.floor(remaining / left.length)),
    over: remaining !== null && remaining < 0,
    willExceed: limit !== null && forecast !== null && left.length > 0 && forecast > limit,
    dangling: records.filter((r) => dangling.has(r.id) && periodOf(r.date, settings) === ym),
  };
}

/* ── 결재 ─────────────────────────────── */

/** 상신·완료 상태의 결의서에 묶인 영수증 id → 결의서. 반려된 결의서는 영수증을 놓아준다. */
export function lockedRecords(reports) {
  const map = new Map();
  for (const rep of reports) if (rep.status !== 'rejected') for (const id of rep.recordIds) map.set(id, rep);
  return map;
}
export function openRecords(data) {
  const { net } = resolveNet(data.records);
  const locked = lockedRecords(data.reports);
  return data.records
    .filter((r) => r.type !== 'cancel' && r.category === 'lunch' && net.get(r.id) > 0 && !locked.has(r.id))
    .map((r) => ({ ...r, net: net.get(r.id) }))
    .sort((a, b) => stamp(a).localeCompare(stamp(b)));
}
export function reportTotal(report, records) {
  const { net } = resolveNet(records);
  return report.recordIds.reduce((sum, id) => sum + (net.get(id) || 0), 0);
}
const short = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
export function fillTemplate(template, rows, settings) {
  const periods = rows.map((r) => periodOf(r.date, settings)).sort();
  const months = [...new Set(rows.map((r) => Number(r.date.slice(5, 7))))];
  const values = {
    기간: rows.length ? `${short(periodDays(periods[0], settings)[0])}~${short(periodDays(periods.at(-1), settings).at(-1))}` : '',
    월: months.join('·'),
    일수: new Set(rows.map((r) => r.date)).size,
    건수: rows.length,
    합계: rows.reduce((s, r) => s + r.net, 0).toLocaleString('ko-KR'),
  };
  return template.replace(/\{(기간|월|일수|건수|합계)\}/g, (_, k) => values[k]);
}
export function createReport(data, { id, recordIds, title, purpose, date }) {
  const open = new Map(openRecords(data).map((r) => [r.id, r]));
  const ids = [...new Set(recordIds)];
  if (!ids.length) throw new Error('선택한 영수증이 없습니다.');
  if (ids.some((x) => !open.has(x))) throw new Error('이미 상신했거나 취소된 영수증이 포함되어 있습니다.');
  const total = ids.reduce((s, x) => s + open.get(x).net, 0);
  return { id, recordIds: ids, title, purpose, total, submittedAt: date, status: 'submitted' };
}
