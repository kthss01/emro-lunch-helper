// 데이터는 이 브라우저의 localStorage 에만 저장한다. 서버 전송 없음.
export const SEEN_MAX = 5000; // 처리한 문자 표시를 남기는 개수
export const INBOX_VERSION = 2; // 읽는 방법이 늘면 올린다. 저장된 값이 작으면 문자함 전체를 한 번 다시 읽는다.
const KEY = 'emro-lunch-helper:v1';

export const defaultSettings = () => ({
  limitMode: 'daily',
  startDay: 1,
  dailyAmount: 0,
  monthlyAmount: 0,
  halfDayCounts: true,
  lunchStart: '10:30',
  lunchEnd: '14:30',
  dayOverrides: {},
  autoSms: false, // 안드로이드 앱에서만 쓴다
  smsCards: {}, // 카드 이름 → 회사 카드인지
});
export const emptyData = () => ({ version: 1, syncedAt: '', inboxRead: 0, smsSeen: [], settings: defaultSettings(), records: [], reports: [] });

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
  const records = raw.records.map((r) => {
    if (!isObj(r) || !r.id || !YMD.test(r.date) || !(Number.isFinite(r.amount) && r.amount > 0)) throw new Error('사용 내역에 잘못된 값이 있습니다.');
    return {
      id: String(r.id), date: r.date, time: String(r.time || ''), merchant: String(r.merchant || '').replace(/\s*가능액\s*[\d,]+\s*원?$/, ''), /* 앱 1.1 이 함께 넣은 글자 */ amount: r.amount,
      type: r.type === 'cancel' ? 'cancel' : 'approve', category: r.category === 'other' ? 'other' : 'lunch',
      approvalNo: String(r.approvalNo || ''), memo: String(r.memo || ''),
    };
  });
  // 결재 기능은 뺐다. 예전에 기록한 것이 사라지지 않게 값만 이어서 저장한다.
  const reports = raw.reports.map((p) => {
    if (!isObj(p) || !p.id || !Array.isArray(p.recordIds)) throw new Error('결재 내역에 잘못된 값이 있습니다.');
    return {
      id: String(p.id), recordIds: p.recordIds.map(String), title: String(p.title || ''), purpose: String(p.purpose || ''),
      total: Number(p.total) || 0, submittedAt: String(p.submittedAt || ''),
      status: ['submitted', 'approved', 'rejected'].includes(p.status) ? p.status : 'submitted',
    };
  });
  return { version: 1, syncedAt: YMD.test(raw.syncedAt) ? raw.syncedAt : '', inboxRead: Number.isInteger(raw.inboxRead) ? raw.inboxRead : 0, smsSeen: Array.isArray(raw.smsSeen) ? raw.smsSeen.filter((k) => typeof k === 'string').slice(-SEEN_MAX) : [], settings, records, reports };
}

export function load() {
  const text = localStorage.getItem(KEY);
  return text ? sanitize(JSON.parse(text)) : emptyData();
}
export const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
export const rawText = () => localStorage.getItem(KEY) || '';
export const clear = () => localStorage.removeItem(KEY);
