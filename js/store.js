// 데이터는 이 브라우저의 localStorage 에만 저장한다. 서버 전송 없음.
const KEY = 'emro-lunch-helper:v1';

export const defaultSettings = () => ({
  limitMode: 'daily',
  startDay: 1,
  dailyAmount: 0,
  monthlyAmount: 0,
  halfDayCounts: true,
  lunchStart: '10:30',
  lunchEnd: '14:30',
  purpose: '중식대',
  template: '{월}월 중식대 ({일수}일)',
  dayOverrides: {},
  autoSms: false, // 안드로이드 앱에서만 쓴다
  smsSince: '',
  smsCards: {}, // 카드 이름 → 회사 카드인지
});
export const emptyData = () => ({ version: 1, syncedAt: '', smsSeen: [], settings: defaultSettings(), records: [], reports: [] });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** 백업 파일이나 저장본을 검사해 알려진 필드만 남긴다. */
export function sanitize(raw) {
  if (!isObj(raw) || raw.version !== 1 || !Array.isArray(raw.records) || !Array.isArray(raw.reports)) {
    throw new Error('이 앱의 백업 파일이 아닙니다.');
  }
  const base = defaultSettings();
  const given = isObj(raw.settings) ? raw.settings : {};
  const settings = Object.fromEntries(Object.keys(base).map((k) => [k, typeof given[k] === typeof base[k] ? given[k] : base[k]]));
  if (!Number.isInteger(settings.startDay) || settings.startDay < 1 || settings.startDay > 28) settings.startDay = 1;
  settings.dayOverrides = Object.fromEntries(
    Object.entries(isObj(settings.dayOverrides) ? settings.dayOverrides : {}).filter(([d, k]) => YMD.test(d) && ['work', 'half', 'off'].includes(k)),
  );
  settings.smsCards = Object.fromEntries(Object.entries(isObj(settings.smsCards) ? settings.smsCards : {}).filter(([k, v]) => k.length <= 40 && typeof v === 'boolean'));
  if (!YMD.test(settings.smsSince)) settings.smsSince = '';
  const records = raw.records.map((r) => {
    if (!isObj(r) || !r.id || !YMD.test(r.date) || !(Number.isFinite(r.amount) && r.amount > 0)) throw new Error('사용 내역에 잘못된 값이 있습니다.');
    return {
      id: String(r.id), date: r.date, time: String(r.time || ''), merchant: String(r.merchant || ''), amount: r.amount,
      type: r.type === 'cancel' ? 'cancel' : 'approve', category: r.category === 'other' ? 'other' : 'lunch',
      approvalNo: String(r.approvalNo || ''), memo: String(r.memo || ''),
    };
  });
  const reports = raw.reports.map((p) => {
    if (!isObj(p) || !p.id || !Array.isArray(p.recordIds)) throw new Error('결재 내역에 잘못된 값이 있습니다.');
    return {
      id: String(p.id), recordIds: p.recordIds.map(String), title: String(p.title || ''), purpose: String(p.purpose || ''),
      total: Number(p.total) || 0, submittedAt: String(p.submittedAt || ''),
      status: ['submitted', 'approved', 'rejected'].includes(p.status) ? p.status : 'submitted',
    };
  });
  return { version: 1, syncedAt: YMD.test(raw.syncedAt) ? raw.syncedAt : '', smsSeen: Array.isArray(raw.smsSeen) ? raw.smsSeen.filter((k) => typeof k === 'string').slice(-1000) : [], settings, records, reports };
}

export function load() {
  const text = localStorage.getItem(KEY);
  return text ? sanitize(JSON.parse(text)) : emptyData();
}
export const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
export const rawText = () => localStorage.getItem(KEY) || '';
export const clear = () => localStorage.removeItem(KEY);
