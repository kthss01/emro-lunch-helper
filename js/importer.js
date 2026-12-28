// 엑셀에서 복사한 표(TSV)나 CSV를 사용 내역으로 바꾼다. 카드번호 열은 읽지 않는다.
export const FIELDS = {
  date: { label: '사용일자', required: true, names: ['사용일자', '이용일자', '승인일자', '거래일자', '사용일시', '승인일시', '이용일시', '거래일시', '사용일', '승인일', '이용일', '일자', '날짜'] },
  time: { label: '시간', names: ['사용시간', '승인시간', '이용시간', '거래시간', '승인시각', '시간'] },
  merchant: { label: '가맹점', required: true, names: ['가맹점명', '가맹점', '사용처', '이용처', '이용가맹점', '상호명', '상호'] },
  amount: { label: '금액', required: true, names: ['합계금액', '승인금액', '이용금액', '사용금액', '결제금액', '총금액', '합계', '금액'] },
  status: { label: '승인/취소', names: ['승인구분', '승인상태', '거래구분', '승인취소', '취소여부', '매출구분', '상태', '구분'] },
  approvalNo: { label: '승인번호', names: ['승인번호'] },
};

export function parseTable(text) {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const delim = src.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((c) => c !== ''));
}

const norm = (s) => s.replace(/[\s()[\]_/·]/g, '');

export function guessMapping(header) {
  const cells = header.map(norm);
  const mapping = {};
  const taken = new Set();
  const claim = (field, test) => {
    if (mapping[field] !== undefined) return;
    for (const name of FIELDS[field].names) {
      const i = cells.findIndex((c, idx) => !taken.has(idx) && test(c, name));
      if (i >= 0) { mapping[field] = i; taken.add(i); return; }
    }
  };
  for (const f of Object.keys(FIELDS)) claim(f, (c, n) => c === n);
  for (const f of Object.keys(FIELDS)) claim(f, (c, n) => n.length > 2 && c.includes(n));
  return mapping;
}

/** 제목 줄이 섞여 있어도 머리글을 찾는다. 못 찾으면 -1. */
export function findHeader(rows) {
  return rows.slice(0, 15).findIndex((r) => {
    const m = guessMapping(r);
    return m.date !== undefined && (m.amount !== undefined || m.merchant !== undefined);
  });
}

export function parseDate(s = '', now = new Date()) {
  const m = s.match(/(\d{4}|\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/) || s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) {
    // 연도 없이 '12.14'처럼 나오면 오늘 이전의 가장 가까운 날로 본다.
    const md = s.match(/^\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/);
    if (!md) return null;
    const year = now.getFullYear();
    const guess = (y) => parseDate(`${y}-${md[1]}-${md[2]}`);
    const same = guess(year);
    return same && new Date(`${same}T00:00:00`) <= now ? same : guess(year - 1);
  }
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const d = new Date(y, m[2] - 1, Number(m[3]));
  if (d.getMonth() !== m[2] - 1 || d.getDate() !== Number(m[3])) return null;
  return `${y}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
}
export function parseTime(s = '') {
  const m = s.match(/(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})/i) || s.match(/^()(\d{2})(\d{2})(?:\d{2})?$/) || s.match(/^()\d{8}\s*(\d{2})(\d{2})(?:\d{2})?$/);
  if (!m) return '';
  let h = Number(m[2]);
  if (/오후|PM/i.test(m[1] || '') && h < 12) h += 12;
  if (/오전|AM/i.test(m[1] || '') && h === 12) h = 0;
  return h < 24 && Number(m[3]) < 60 ? `${String(h).padStart(2, '0')}:${m[3]}` : '';
}
export function parseAmount(s = '') {
  const digits = s.replace(/[^\d.]/g, '');
  if (!digits) return null;
  const n = Math.round(Number(digits));
  if (!Number.isFinite(n)) return null;
  return /^\s*[-−△▲(]/.test(s) ? -n : n;
}

const sameRecord = (a, b) => {
  if (a.type !== b.type || a.amount !== b.amount || a.date !== b.date) return false;
  if (a.approvalNo && b.approvalNo) return a.approvalNo === b.approvalNo;
  return a.merchant === b.merchant && (!a.time || !b.time || a.time === b.time);
};

const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** 문자와 비즈플레이는 가맹점 이름이 다르게 나온다. 날짜와 금액이 같고 시간이 5분 안(또는 한쪽에 없음)이면 같은 결제로 본다. */
export const similar = (a, b) => a.type === b.type && a.amount === b.amount && a.date === b.date
  && !(a.approvalNo && b.approvalNo && a.approvalNo !== b.approvalNo)
  && (!a.time || !b.time || Math.abs(minutes(a.time) - minutes(b.time)) <= 5);

/** 받은 내역을 이미 있는 내역과 한 건씩 짝지어 새 내역(fresh)과 이름만 다른 짝(matched)으로 나눈다. */
export function reconcile(records, existing) {
  const rest = [...existing];
  const take = (r, same) => { const i = rest.findIndex((e) => same(e, r)); return i < 0 ? null : rest.splice(i, 1)[0]; };
  const left = records.filter((r) => !take(r, sameRecord)); // 똑같은 것부터 모두 짝지은 뒤 비슷한 것을 찾는다
  const matched = [];
  const fresh = left.filter((rec) => { const old = take(rec, similar); if (old) matched.push({ old, rec }); return !old; });
  return { fresh, matched };
}

/** 이미 있는 내역을 뺀다. 같은 날 같은 곳에서 같은 금액을 두 번 쓴 경우를 위해 건수까지 맞춰 본다. */
export function newOnly(records, existing) {
  const rest = [...existing];
  return records.filter((r) => {
    const i = rest.findIndex((e) => sameRecord(e, r));
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}

/**
 * 화면에서 읽은 표들에서 사용 내역 표를 찾는다.
 * 머리글과 본문이 서로 다른 표로 나뉜 화면(고정 머리글)은 바로 뒤 표와 합친다.
 */
export function findReceiptTables(tables) {
  const width = (rows) => Math.max(0, ...rows.map((r) => r.length));
  const found = [];
  tables.forEach((rows, i) => {
    const at = findHeader(rows);
    if (at < 0) return;
    const mapping = guessMapping(rows[at]);
    if (mapping.date === undefined || mapping.amount === undefined) return;
    let body = rows.slice(at + 1);
    if (!body.length && tables[i + 1] && findHeader(tables[i + 1]) < 0 && [0, 1].includes(rows[at].length - width(tables[i + 1]))) body = tables[i + 1];
    if (body.length) found.push({ header: rows[at], mapping, body });
  });
  return found;
}

export function toRecords(rows, mapping, settings, existing = []) {
  const out = [];
  let skipped = 0;
  const cell = (r, f) => (mapping[f] === undefined ? '' : r[mapping[f]] ?? '');
  for (const r of rows) {
    const date = parseDate(cell(r, 'date'));
    const amount = parseAmount(cell(r, 'amount'));
    if (!date || !amount) { skipped++; continue; }
    const time = parseTime(cell(r, 'time')) || parseTime(cell(r, 'date'));
    const rec = {
      date, time,
      merchant: cell(r, 'merchant') || '(가맹점 없음)',
      amount: Math.abs(amount),
      type: amount < 0 || /취소|환불|^Y$/i.test(cell(r, 'status')) ? 'cancel' : 'approve',
      category: !time || (time >= settings.lunchStart && time <= settings.lunchEnd) ? 'lunch' : 'other',
      approvalNo: cell(r, 'approvalNo'),
      memo: '',
    };
    const duplicate = existing.some((e) => sameRecord(e, rec) || similar(e, rec)) || out.some((o) => sameRecord(o.rec, rec));
    out.push({ rec, duplicate });
  }
  return { items: out, skipped };
}
