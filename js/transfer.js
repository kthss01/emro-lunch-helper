// PC에서 읽은 내역을 링크(QR)로 휴대폰 앱에 넘긴다. 내용은 주소의 # 뒤에 있어 서버로 전송되지 않는다.
export const MARK = '#import=';
const MAX_LINK = 900; // QR 한 장이 화면에서 잘 읽히는 길이
const MAX_INPUT = 20000;
const DAY = 86400000;

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const utc = (ymd) => Date.parse(`${ymd}T00:00:00Z`);

async function pack(records, settings, date) {
  const base = records[0].date;
  const rows = records.map((r) => [(utc(r.date) - utc(base)) / DAY, (r.time || '').replace(':', ''), r.merchant, r.type === 'cancel' ? -r.amount : r.amount, r.category === 'other' ? 1 : 0]);
  const json = JSON.stringify([1, settings.startDay, settings.dailyAmount, date, base, rows]);
  return toB64(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

/** 내역을 링크 여러 개로 나눈다. 같은 날짜는 한 링크에 둔다(중복 판정이 날짜 단위로 맞도록). */
export async function toLinks(appUrl, records, settings, date) {
  const sorted = [...records].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const days = [...Map.groupBy(sorted, (r) => r.date).values()];
  const links = [];
  while (days.length) {
    let n = days.length;
    let link;
    for (;;) {
      link = appUrl + MARK + await pack(days.slice(0, n).flat(), settings, date);
      if (link.length <= MAX_LINK || n === 1) break;
      n = Math.max(1, Math.min(n - 1, Math.floor((n * MAX_LINK) / link.length)));
    }
    links.push(link);
    days.splice(0, n);
  }
  return links;
}

/** 링크나 '#import=…' 문자열을 푼다. 형식이 다르면 오류. */
export async function fromLink(text) {
  const bad = () => new Error('가져오기 링크가 올바르지 않아요.');
  const code = text.slice(text.indexOf(MARK) + MARK.length).trim();
  if (!text.includes(MARK) || code.length > MAX_INPUT || !/^[\w-]+$/.test(code)) throw bad();
  let raw;
  try { raw = JSON.parse(new TextDecoder().decode(await pipe(fromB64(code), new DecompressionStream('deflate-raw')))); } catch { throw bad(); }
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (!Array.isArray(raw) || raw[0] !== 1 || !ymd.test(raw[3]) || !ymd.test(raw[4]) || !Array.isArray(raw[5])) throw bad();
  const [, startDay, dailyAmount, date, base, rows] = raw;
  const records = rows.map((r) => {
    if (!Array.isArray(r)) throw bad();
    const [offset, time, merchant, amount, other] = r;
    if (!Number.isInteger(offset) || offset < 0 || offset > 400 || !Number.isSafeInteger(amount) || !amount) throw bad();
    return {
      date: new Date(utc(base) + offset * DAY).toISOString().slice(0, 10),
      time: /^\d{4}$/.test(time) ? `${time.slice(0, 2)}:${time.slice(2)}` : '',
      merchant: String(merchant).slice(0, 60), amount: Math.abs(amount), type: amount < 0 ? 'cancel' : 'approve',
      category: other ? 'other' : 'lunch', approvalNo: '', memo: '',
    };
  });
  return {
    date, records,
    startDay: Number.isInteger(startDay) && startDay >= 1 && startDay <= 28 ? startDay : 1,
    dailyAmount: Number.isSafeInteger(dailyAmount) && dailyAmount > 0 ? dailyAmount : 0,
  };
}
