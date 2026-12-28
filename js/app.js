import * as C from './calc.js';
import { HOLIDAYS, hasHolidayData } from './holidays.js';
import { h } from './dom.js';
import * as I from './importer.js';
import { cardsIn, readInbox } from './inbox.js';
import { parseSms } from './sms.js';
import * as store from './store.js';
import { MARK, fromLink } from './transfer.js';

const native = window.LunchNative; // 안드로이드 앱에서만 있다 (android/)
const BIZPLAY = 'https://www.bizplay.co.kr/';
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const STATUS = { submitted: '결재 중', approved: '완료', rejected: '반려' };

/* ── 도구 ───────────────────────────────── */
const $ = (s) => document.querySelector(s);
const uid = () => crypto.randomUUID();
const num = (n) => n.toLocaleString('ko-KR');
const won = (n) => `${num(n)}원`;
const today = () => C.toYmd(new Date());
const dayLabel = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일 (${WEEK[C.weekday(d)]})`;
const monthLabel = (ym) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const rangeLabel = (ym) => { const days = C.periodDays(ym, data.settings); return `${md(days[0])}~${md(days.at(-1))}`; };
const currentPeriod = () => C.periodOf(today(), data.settings);
const defaultDate = () => (ui.ym === currentPeriod() ? today() : C.periodDays(ui.ym, data.settings)[0]);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}
async function copy(text, label) {
  if (native) { native.copy(text); toast(`${label} 복사했어요`); return; }
  try { await navigator.clipboard.writeText(text); toast(`${label} 복사했어요`); }
  catch { toast('복사하지 못했어요. 글자를 길게 눌러 복사해 주세요.'); }
}
function download(name, text, type = 'application/json') {
  if (native) { native.saveFile(name, text); return; }
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ── 상태 ───────────────────────────────── */
let data;
const ui = { tab: 'home', ym: null, selected: null, purpose: null, title: null };

function commit(msg) {
  try { store.save(data); } catch { toast('저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.'); return; }
  render();
  if (msg) toast(msg);
}

/* ── 공통 조각 ──────────────────────────── */
const btn = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, label);
const field = (label, input) => h('label', { class: 'field' }, label, input);
const seg = (label, name, options, value, onchange) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label },
  options.map(([v, text]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === value, onchange: () => onchange?.(v) }), h('span', {}, text))));
const monthNav = () => h('div', { class: 'month' },
  h('button', { type: 'button', 'aria-label': '이전 달', onclick: () => { ui.ym = C.shiftMonth(ui.ym, -1); render(); } }, '‹'),
  h('h1', {}, data.settings.startDay === 1 ? monthLabel(ui.ym) : [h('span', { class: 'year' }, `${ui.ym.slice(0, 4)}년 `), rangeLabel(ui.ym)]),
  h('button', { type: 'button', 'aria-label': '다음 달', onclick: () => { ui.ym = C.shiftMonth(ui.ym, 1); render(); } }, '›'));

function openDialog(title, build) {
  const d = h('dialog', { 'aria-label': title });
  const close = () => d.close();
  d.append(h('div', { class: 'head' }, h('h2', {}, title), btn('닫기', close, 'text')), build(close));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
}
function confirmDialog(title, body, action, run, cls = 'primary') {
  openDialog(title, (close) => h('div', { class: 'stack' }, body.map((t) => h('p', {}, t)),
    h('div', { class: 'row end' }, btn('취소', close), btn(action, () => { close(); run(); }, cls))));
}

/* ── 내역 입력 ──────────────────────────── */
function recordDialog(rec, date = today(), draft = null) {
  const isNew = !rec;
  const r = rec || { date, time: '', merchant: '', amount: '', type: 'approve', category: 'lunch', approvalNo: '', memo: '', ...draft?.rec };
  const locked = !isNew && C.lockedRecords(data.reports).get(r.id);
  if (locked) {
    openDialog('사용 내역', () => h('div', { class: 'stack' },
      h('p', {}, `${dayLabel(r.date)} ${r.merchant}, ${won(r.amount)}`),
      h('p', { class: 'muted' }, `‘${locked.title}’ 결의서에 묶여 있어 수정할 수 없어요. 결재 화면에서 결의서를 반려로 바꾸거나 되돌리면 수정할 수 있어요.`)));
    return;
  }
  const recent = [...new Set([...data.records].reverse().map((x) => x.merchant))].slice(0, 12);
  openDialog(draft ? '문자 내용 확인' : isNew ? '사용 내역 추가' : '사용 내역 수정', (close) => {
    const form = h('form', { onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const amount = I.parseAmount(f.get('amount'));
      if (!amount || amount < 0) { form.elements.amount.setCustomValidity('금액을 숫자로 입력해 주세요.'); form.reportValidity(); return; }
      const next = { ...r, id: r.id || uid(), date: f.get('date'), time: f.get('time'), merchant: f.get('merchant').trim(), amount, type: f.get('type'), category: f.get('category'), memo: f.get('memo').trim() };
      if (isNew) data.records.push(next); else data.records[data.records.findIndex((x) => x.id === r.id)] = next;
      close();
      if (draft) savedFromSms([next]); else commit(isNew ? '추가했어요' : '수정했어요');
    } },
    draft?.notes.map((t) => h('p', { class: 'notice warn' }, t)),
    seg('구분', 'type', [['approve', '결제'], ['cancel', '결제 취소']], r.type),
    field('금액', h('input', { name: 'amount', inputmode: 'numeric', required: true, autocomplete: 'off', value: r.amount ? num(r.amount) : '', oninput: (e) => e.target.setCustomValidity('') })),
    field('가맹점', h('input', { name: 'merchant', required: true, maxlength: 60, list: 'merchants', autocomplete: 'off', value: r.merchant })),
    h('datalist', { id: 'merchants' }, recent.map((m) => h('option', { value: m }))),
    h('div', { class: 'two' },
      field('날짜', h('input', { name: 'date', type: 'date', required: true, value: r.date })),
      field('시간 (선택)', h('input', { name: 'time', type: 'time', value: r.time }))),
    seg('분류', 'category', [['lunch', '중식대'], ['other', '중식대 아님']], r.category),
    field('메모 (선택)', h('input', { name: 'memo', maxlength: 100, value: r.memo })),
    h('div', { class: 'row end' },
      !isNew && btn('삭제', () => { close(); confirmDialog('내역 삭제', [`${dayLabel(r.date)} ${r.merchant} ${won(r.amount)} 내역을 삭제할까요? 되돌릴 수 없어요.`], '삭제', () => { data.records = data.records.filter((x) => x.id !== r.id); commit('삭제했어요'); }, 'danger'); }, 'danger'),
      h('button', { class: 'btn primary grow' }, isNew ? '추가' : '저장')));
    return form;
  });
}

/* ── 카드 승인 문자 ─────────────────────── */
function savedFromSms(list) {
  Object.assign(ui, { tab: 'home', ym: C.periodOf(list.map((r) => r.date).sort().at(-1), data.settings), selected: null });
  const s = C.monthSummary(ui.ym, data, today());
  commit(s.remaining === null ? `${list.length}건 추가했어요` : `${list.length}건 추가했어요. ${s.over ? '한도 초과' : '남은 중식대'} ${won(Math.abs(s.remaining))}`);
}
/** 문자를 읽어 확인 화면을 연다. 결제 문자가 아니면 false. */
function openSms(text) {
  const items = parseSms(text, data.settings);
  if (!items.length) return false;
  const known = (r) => data.records.some((e) => I.similar(e, r));
  if (items.length === 1) {
    const [{ rec, guessedDate }] = items;
    recordDialog(null, rec.date, { rec, notes: [
      known(rec) && '날짜와 금액이 같은 내역이 이미 있어요. 같은 결제면 추가하지 말고 닫아 주세요.',
      guessedDate && '문자에 날짜가 없어 오늘로 넣었어요.',
      !rec.merchant && '가맹점을 읽지 못했어요. 직접 입력해 주세요.',
    ].filter(Boolean) });
    return true;
  }
  const { fresh } = I.reconcile(items.map((i) => i.rec), data.records);
  const chosen = new Set(fresh);
  openDialog('문자 내용 확인', (close) => {
    const save = btn('', () => {
      const added = [...chosen].map((r) => ({ id: uid(), ...r, merchant: r.merchant || '(가맹점 없음)' }));
      data.records.push(...added);
      close();
      savedFromSms(added);
    }, 'primary');
    const count = () => { save.textContent = `${chosen.size}건 추가`; save.disabled = !chosen.size; };
    count();
    return h('div', { class: 'stack' },
      h('ul', { class: 'list' }, items.map(({ rec: r, guessedDate }) => h('li', {}, h('label', { class: 'item' },
        h('input', { type: 'checkbox', checked: chosen.has(r), onchange: (e) => { if (e.target.checked) chosen.add(r); else chosen.delete(r); count(); } }),
        h('span', { class: 'grow' }, h('span', {}, r.merchant || '(가맹점 없음)'), h('span', { class: 'muted small' }, [dayLabel(r.date), r.time, guessedDate && '날짜 없음, 오늘로 넣음', r.type === 'cancel' && '결제 취소', r.category === 'other' && '중식대 아님', !fresh.includes(r) && '이미 있음'].filter(Boolean).join(', '))),
        h('span', { class: 'sum num' }, `${r.type === 'cancel' ? '−' : ''}${won(r.amount)}`))))),
      h('div', { class: 'row end' }, save));
  });
  return true;
}
function smsDialog(text = '') {
  openDialog('승인 문자 넣기', (close) => {
    const area = h('textarea', { rows: 6, value: text, placeholder: '카드 승인 문자를 붙여넣으세요' });
    const next = () => { if (openSms(area.value)) close(); else toast('결제 금액을 찾지 못했어요. 문자 전체를 붙여넣어 주세요.'); };
    return h('div', { class: 'stack' },
      text && h('p', { class: 'notice warn' }, '결제 문자로 읽지 못했어요. 내용을 고치거나 직접 입력해 주세요.'),
      field('승인·취소 문자', area),
      h('p', { class: 'muted small' }, '금액, 날짜, 시간, 가맹점만 저장하고 문자 원문과 카드번호는 저장하지 않아요.'),
      h('div', { class: 'row end' }, btn('직접 입력', () => { close(); recordDialog(null); }), btn('다음', next, 'primary')));
  });
}
async function pasteSms() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* 허용하지 않으면 직접 붙여넣는다 */ }
  if (!text || !openSms(text)) smsDialog();
}

/* ── 문자 자동 확인 (안드로이드 앱) ─────────── */
const startOf = (ymd) => new Date(`${ymd}T00:00:00`).getTime();
const readSince = (ymd) => JSON.parse(native.readMessages(startOf(ymd)));
let unknownCards = [];
let checkedAt = '';

/** 문자함과 방금 온 문자를 읽어 회사 카드 결제를 넣는다. */
function syncSms() {
  if (!native) return;
  native.setEnabled(data.settings.autoSms);
  const incoming = JSON.parse(native.takeIncoming());
  if (!data.settings.autoSms || !native.hasSms()) return;
  const old = C.periodDays(C.shiftMonth(currentPeriod(), -1), data.settings)[0];
  const since = data.settings.smsSince > old ? data.settings.smsSince : old;
  const { fresh, keys, unknown } = readInbox([...incoming, ...readSince(since)], data);
  unknownCards = unknown;
  checkedAt = new Date().toTimeString().slice(0, 5);
  if (keys.length) {
    data.records.push(...fresh.map((r) => ({ id: uid(), ...r })));
    data.smsSeen = [...data.smsSeen, ...keys].slice(-1000);
    ui.selected = null;
  }
  // 열려 있는 입력 창 뒤의 화면만 다시 그린다.
  commit(fresh.length ? `문자에서 ${fresh.length}건 넣었어요` : '');
  if (!incoming.length) return;
  if (fresh.length) {
    const s = C.monthSummary(currentPeriod(), data, today());
    const r = fresh.at(-1);
    native.post(`${r.merchant} ${won(r.amount)} ${r.type === 'cancel' ? '취소' : '사용'}${r.category === 'other' ? ' (중식대 아님)' : ''}`, s.remaining === null ? '중식대 기준 금액을 설정해 주세요' : `${s.over ? '한도 초과' : '남은 중식대'} ${won(Math.abs(s.remaining))}`);
  } else if (unknown.length) native.post('새 카드의 결제 문자가 왔어요', '눌러서 회사 카드인지 골라 주세요');
}
function cardDialog() {
  const since = data.settings.smsSince || C.periodDays(currentPeriod(), data.settings)[0];
  const cards = cardsIn(readSince(since), data.settings);
  for (const c of [...Object.keys(data.settings.smsCards), ...unknownCards]) if (!cards.has(c)) cards.set(c, 0);
  const picked = { ...data.settings.smsCards };
  for (const c of cards.keys()) picked[c] ??= c.includes('법인');
  openDialog('회사 카드 고르기', (close) => h('div', { class: 'stack' },
    h('p', {}, cards.size ? '중식대로 쓰는 회사 카드만 골라 주세요. 고르지 않은 카드의 문자는 넣지 않아요.' : `${dayLabel(since)}부터 온 카드 결제 문자를 찾지 못했어요. 켜 두면 다음 결제 문자가 왔을 때 물어볼게요.`),
    cards.size > 0 && h('ul', { class: 'list' }, [...cards].map(([c, n]) => h('li', {}, h('label', { class: 'item' },
      h('input', { type: 'checkbox', checked: picked[c], onchange: (e) => { picked[c] = e.target.checked; } }),
      h('span', { class: 'grow' }, h('span', {}, c), n > 0 && h('span', { class: 'muted small' }, `결제 문자 ${n}건`)))))),
    h('p', { class: 'muted small' }, '카드 이름과 문자에 적힌 끝자리는 이 휴대폰에만 저장돼요.'),
    h('div', { class: 'row end' }, btn(data.settings.autoSms ? '저장' : '자동 확인 켜기', () => {
      Object.assign(data.settings, { autoSms: true, smsSince: since, smsCards: picked });
      close();
      Object.assign(ui, { tab: 'home', ym: currentPeriod() });
      syncSms();
    }, 'primary'))));
}
function enableSms() {
  if (C.monthLimit(currentPeriod(), data.settings) === null) { ui.tab = 'settings'; render(true); toast('중식대 금액과 정산 시작일을 먼저 넣어 주세요.'); return; }
  if (native.hasSms()) cardDialog(); else native.requestSms();
}
function smsStatus() {
  if (!native) return btn('승인 문자 붙여넣기', pasteSms, 'sms');
  const box = (cls, text, label, go) => h('div', { class: `notice ${cls}` }, h('span', {}, text), btn(label, go, 'text'));
  if (!data.settings.autoSms) return box('', '카드 결제 문자를 읽어 자동으로 넣을 수 있어요.', '켜기', enableSms);
  if (!native.hasSms()) return box('warn', '문자 권한이 꺼져 있어 자동으로 넣지 못하고 있어요.', '허용', () => native.requestSms());
  if (unknownCards.length) return box('warn', `새 카드의 결제 문자가 있어요: ${unknownCards.join(', ')}`, '고르기', cardDialog);
  return box('', `결제 문자를 자동으로 넣고 있어요. 마지막 확인 ${checkedAt}`, '지금 확인', () => { syncSms(); toast('문자함을 확인했어요'); });
}
const deniedDialog = () => confirmDialog('문자 권한이 필요해요', [
  '권한 창이 뜨지 않거나 막혔다면 앱 정보에서 직접 켤 수 있어요.',
  '1. 앱 정보의 권한 → SMS → 허용',
  '2. ‘제한된 설정’이라고 나오면 앱 정보 오른쪽 위 ⋮ → 제한된 설정 허용을 누른 뒤 다시 1번',
], '앱 정보 열기', () => native.openSettings());
/** 앱이 부르는 신호: 문자 도착·화면 복귀(sync), 권한 결과(permission), 공유(shared), 뒤로 가기(back). */
const SIGNALS = {
  sync: syncSms,
  permission: () => { render(); if (!native.hasSms()) deniedDialog(); else if (data.settings.autoSms) syncSms(); else cardDialog(); },
  shared: () => { const t = native.takeShared(); if (!t) return; if (t.includes(MARK)) receiveLink(t); else if (!openSms(t)) smsDialog(t); },
  back: () => { const d = [...document.querySelectorAll('dialog')].at(-1); if (d) d.close(); else if (ui.tab !== 'home') { ui.tab = 'home'; render(true); } else native.leave(); },
};

/** 안드로이드 공유로 받은 문자. 꺼내면서 지운다. */
async function takeShared() {
  if (!('caches' in window)) return;
  const inbox = await caches.open('emro-lunch-inbox');
  const hit = await inbox.match('shared');
  if (!hit) return;
  await inbox.delete('shared');
  const text = await hit.text();
  if (text.includes(MARK)) receiveLink(text); else if (!openSms(text)) smsDialog(text);
}

function recordItem(r, net, dangling, showDate = true) {
  const locked = C.lockedRecords(data.reports).get(r.id);
  const left = net.get(r.id);
  const tags = [showDate && dayLabel(r.date), r.time, r.category === 'other' && '중식대 아님', locked && STATUS[locked.status],
    r.type === 'cancel' && (dangling.has(r.id) ? '원거래를 찾지 못해 금액에 반영 안 함' : '결제 취소'),
    r.type !== 'cancel' && left === 0 && '취소됨', r.type !== 'cancel' && left > 0 && left < r.amount && '부분 취소', r.memo].filter(Boolean);
  return h('li', {}, h('button', { type: 'button', class: 'item', onclick: () => recordDialog(r) },
    h('span', { class: 'grow' }, h('span', {}, r.merchant), h('span', { class: 'muted small' }, tags.join(', '))),
    h('span', { class: 'sum num' },
      r.type === 'cancel' ? h('span', { class: 'muted' }, `−${won(r.amount)}`)
        : [left < r.amount && h('span', { class: 'strike small' }, won(r.amount)), left < r.amount ? ' ' : null, (left > 0 || left === r.amount) && won(left)])));
}

/* ── 현황 ───────────────────────────────── */
function dayDialog(date) {
  const { net, dangling } = C.resolveNet(data.records);
  const items = data.records.filter((r) => r.date === date);
  openDialog(dayLabel(date), (close) => h('div', { class: 'stack' },
    HOLIDAYS[date] && h('p', { class: 'muted' }, HOLIDAYS[date]),
    items.length ? h('ul', { class: 'list', onclick: close }, items.map((r) => recordItem(r, net, dangling, false))) : h('p', { class: 'muted' }, '이날 사용 내역이 없어요.'),
    btn('이 날짜에 내역 추가', () => { close(); recordDialog(null, date); }, 'primary'),
    h('div', { class: 'field' }, '근무 여부',
      seg('근무 여부', 'kind', [['', '기본'], ['work', '근무'], ['half', '반차'], ['off', '휴무']], data.settings.dayOverrides[date] || '', (v) => {
        if (v) data.settings.dayOverrides[date] = v; else delete data.settings.dayOverrides[date];
        commit();
      }),
      h('span', {}, '기본은 평일 근무, 주말·공휴일 휴무예요.'))));
}

function calendar(s) {
  const days = C.periodDays(ui.ym, data.settings);
  const cells = [...Array(C.weekday(days[0])).fill(null), ...days];
  while (cells.length % 7) cells.push(null);
  const now = today();
  const cell = (d) => {
    if (!d) return h('td');
    const kind = C.dayKind(d, data.settings);
    const spent = s.byDay.get(d);
    const over = spent && data.settings.limitMode === 'daily' && data.settings.dailyAmount && spent > data.settings.dailyAmount;
    const note = { half: '반차', off: '휴무', holiday: '공휴일' }[kind] || (data.settings.dayOverrides[d] === 'work' ? '근무' : '');
    const rest = ['weekend', 'holiday', 'off'].includes(kind);
    return h('td', {}, h('button', {
      type: 'button', class: [rest && 'rest', kind === 'holiday' && 'holiday', d === now && 'today'].filter(Boolean).join(' '),
      'aria-label': [dayLabel(d), d === now && '오늘', HOLIDAYS[d] || note, spent && won(spent), over && '1일 기준 초과'].filter(Boolean).join(', '),
      onclick: () => dayDialog(d),
    }, h('span', { class: 'd num' }, d === days[0] && data.settings.startDay > 1 || d.endsWith('-01') && data.settings.startDay > 1 ? md(d) : String(Number(d.slice(8))), over && h('span', { class: 'bad' }, '▲')),
    spent ? h('span', { class: `a num ${over ? 'bad' : ''}` }, num(spent)) : note && h('span', { class: 'k' }, note)));
  };
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  return h('table', { class: 'cal' }, h('thead', {}, h('tr', {}, WEEK.map((w) => h('th', { scope: 'col' }, w)))), h('tbody', {}, weeks.map((w) => h('tr', {}, w.map(cell)))));
}

function homeView() {
  const s = C.monthSummary(ui.ym, data, today());
  const open = C.openRecords(data);
  const nowYm = currentPeriod();
  const lastDay = C.periodDays(ui.ym, data.settings).at(-1);
  const past = open.filter((r) => C.periodOf(r.date, data.settings) < nowYm);
  const notice = (cls, text, label, go) => h('div', { class: `notice ${cls}` }, h('span', {}, text), label && btn(label, go, 'text'));
  const goTab = (tab) => () => { ui.tab = tab; ui.selected = null; render(true); };

  const ticket = h('div', { class: 'ticket' },
    h('div', { class: 'ticket-main' },
      h('p', { class: 'label' }, s.limit === null ? '사용 금액' : s.over ? '한도 초과 금액' : '남은 중식대'),
      h('p', { class: 'value num' }, num(s.limit === null ? s.used : Math.abs(s.remaining)), h('small', {}, '원')),
      s.limit !== null && [h('progress', { max: s.limit || 1, value: Math.min(s.used, s.limit), 'aria-label': '한도 대비 사용액' }),
        h('p', { class: 'label num' }, `${won(s.limit)} 중 ${won(s.used)} 사용`)]),
    h('dl', { class: 'ticket-stub num' }, [
      ['하루 사용 가능', s.perDay === null ? '–' : won(s.perDay)],
      ['남은 근무일', `${s.daysLeft}일`],
      ['하루 평균', s.average === null ? '–' : won(s.average)],
    ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))));

  return [
    h('div', { class: 'head' }, monthNav(), btn('추가', () => recordDialog(null, defaultDate()), 'primary')),
    ticket,
    smsStatus(),
    data.syncedAt && ui.ym === nowYm && h('p', { class: 'muted small synced' }, `비즈플레이 내역은 ${dayLabel(data.syncedAt)}에 마지막으로 맞췄어요`),
    s.limit === null && notice('', '중식대 기준 금액을 넣으면 한도와 하루 사용 가능 금액을 계산해요.', '설정하기', goTab('settings')),
    !hasHolidayData(lastDay) && notice('warn', `${lastDay.slice(0, 4)}년 공휴일 정보가 없어 평일을 모두 근무일로 계산했어요. 달력에서 휴무로 바꿔 주세요.`),
    s.over && notice('bad', `한도를 ${won(-s.remaining)} 넘었어요.`),
    !s.over && s.willExceed && notice('warn', `지금처럼 쓰면 기간이 끝날 때 ${won(s.forecast - s.limit)} 초과할 것으로 보여요.`),
    s.dangling.length > 0 && notice('warn', `원거래를 찾지 못한 취소 ${s.dangling.length}건은 금액에 반영하지 않았어요.`, '내역 보기', goTab('records')),
    past.length > 0 && notice('warn', `지난 기간에 결재를 올리지 않은 영수증이 ${past.length}건 있어요.`, '결재로', goTab('reports')),
    !past.length && ui.ym === nowYm && s.daysLeft <= 3 && open.length > 0 && notice('', `정산 기간이 곧 끝나요. 결재 올릴 영수증이 ${open.length}건 있어요.`, '결재로', goTab('reports')),
    h('section', {}, h('div', { class: 'head' }, h('h2', {}, '달력'), h('span', { class: 'muted small' }, `근무일 ${s.workdays}일`)), calendar(s)),
  ];
}

/* ── 내역 ───────────────────────────────── */
function trend() {
  const months = Array.from({ length: 6 }, (_, i) => C.monthSummary(C.shiftMonth(ui.ym, i - 5), data, today()));
  const max = Math.max(1, ...months.map((m) => m.used));
  const NS = 'http://www.w3.org/2000/svg';
  const bar = (m) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const rect = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ width: `${(m.used / max) * 100}%`, height: 12, rx: 3 })) rect.setAttribute(k, v);
    svg.append(rect);
    return svg;
  };
  return h('table', { class: 'trend num' },
    h('thead', {}, h('tr', {}, ['월', '', '사용', '잔여'].map((t) => (t ? h('th', { scope: 'col' }, t) : h('td'))))),
    h('tbody', {}, months.map((m) => h('tr', {},
      h('th', { scope: 'row' }, `${m.ym.slice(2, 4)}.${m.ym.slice(5)}`), h('td', { class: 'bar' }, bar(m)), h('td', {}, num(m.used)),
      h('td', { class: m.over ? 'bad' : '' }, m.remaining === null || !m.count ? '–' : num(m.remaining))))));
}

function recordsView() {
  const { net, dangling } = C.resolveNet(data.records);
  const items = data.records.filter((r) => C.periodOf(r.date, data.settings) === ui.ym).sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  return [
    h('div', { class: 'head' }, monthNav(), btn('추가', () => recordDialog(null, defaultDate()), 'primary')),
    items.length > 0 && h('div', { class: 'head' }, h('h2', {}, `사용 내역 ${items.length}건`), btn('가져오기', importDialog, 'text')),
    items.length ? h('ul', { class: 'list' }, items.map((r) => recordItem(r, net, dangling)))
      : h('div', { class: 'empty' }, '이 기간의 사용 내역이 없어요.', h('div', { class: 'row' }, btn('표 붙여넣어 가져오기', importDialog))),
    h('section', {}, h('div', { class: 'head' }, h('h2', {}, '최근 6개월'), data.settings.startDay > 1 && h('span', { class: 'muted small' }, `${data.settings.startDay}일 시작 기준`)), trend()),
  ];
}

function importDialog() {
  openDialog('사용 내역 가져오기', (close) => {
    const wrap = h('div', { class: 'stack' });
    const first = () => {
      const area = h('textarea', { rows: 7, placeholder: '사용일자\t가맹점명\t합계금액\n2026-12-01\t김밥집\t9,000' });
      const next = () => {
        if (area.value.includes(MARK)) { close(); receiveLink(area.value); return; }
        const rows = I.parseTable(area.value);
        if (!rows.length) { toast('붙여넣은 내용이 없어요.'); return; }
        second(rows);
      };
      wrap.replaceChildren(
        h('p', { class: 'muted small' }, '비즈플레이나 카드사 화면, 엑셀에서 머리글까지 포함해 표를 복사한 뒤 붙여넣으세요. 날짜, 가맹점, 금액 열이 필요하고 카드번호 열은 저장하지 않아요.'),
        field('표 붙여넣기', area),
        field('또는 CSV 파일', h('input', { type: 'file', accept: '.csv,.tsv,.txt', onchange: async (e) => {
          const file = e.target.files[0];
          if (!file) return;
          const buf = await file.arrayBuffer();
          try { area.value = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { area.value = new TextDecoder('euc-kr').decode(buf); }
          next();
        } })),
        h('div', { class: 'row end' }, btn('다음', next, 'primary')));
    };
    const second = (rows) => {
      const hi = I.findHeader(rows);
      const header = hi >= 0 ? rows[hi] : rows[0].map((_, i) => `${i + 1}번째 열`);
      const body = rows.slice(hi + 1);
      const mapping = hi >= 0 ? I.guessMapping(header) : {};
      const preview = h('div', { class: 'stack' });
      const draw = () => {
        const missing = Object.entries(I.FIELDS).filter(([k, f]) => f.required && mapping[k] === undefined).map(([, f]) => f.label);
        if (missing.length) { preview.replaceChildren(h('p', { class: 'notice warn' }, `${missing.join(', ')} 열을 골라 주세요.`)); return; }
        const { items, skipped } = I.toRecords(body, mapping, data.settings, data.records);
        const chosen = new Set(items.filter((i) => !i.duplicate));
        const save = btn('', () => {
          for (const i of chosen) data.records.push({ id: uid(), ...i.rec });
          ui.ym = C.periodOf([...chosen].map((i) => i.rec.date).sort().at(-1), data.settings);
          ui.selected = null;
          close();
          commit(`${chosen.size}건 가져왔어요`);
        }, 'primary');
        const count = () => { save.textContent = `${chosen.size}건 가져오기`; save.disabled = !chosen.size; };
        count();
        const dup = items.filter((i) => i.duplicate).length;
        preview.replaceChildren(
          h('p', { class: 'small muted' }, [`${items.length}건을 읽었어요.`, dup && `이미 있거나 겹쳐 보이는 ${dup}건은 선택을 뺐어요.`, skipped && `날짜나 금액이 없는 ${skipped}줄은 건너뛰었어요.`].filter(Boolean).join(' ')),
          h('div', { class: 'scroll' }, h('ul', { class: 'list' }, items.map((i) => h('li', {}, h('label', { class: 'item' },
            h('input', { type: 'checkbox', checked: chosen.has(i), onchange: (e) => { if (e.target.checked) chosen.add(i); else chosen.delete(i); count(); } }),
            h('span', { class: 'grow' }, h('span', {}, i.rec.merchant), h('span', { class: 'muted small' }, [dayLabel(i.rec.date), i.rec.time, i.rec.category === 'other' && '중식대 아님', i.duplicate && '중복'].filter(Boolean).join(', '))),
            h('span', { class: 'sum num' }, `${i.rec.type === 'cancel' ? '−' : ''}${won(i.rec.amount)}`)))))),
          h('div', { class: 'row end' }, btn('다시 붙여넣기', first), save));
      };
      wrap.replaceChildren(
        h('details', { open: !['date', 'merchant', 'amount'].every((k) => mapping[k] !== undefined) }, h('summary', {}, '열 연결 확인'),
          h('div', { class: 'two' }, Object.entries(I.FIELDS).map(([k, f]) => field(f.label, h('select', { onchange: (e) => { if (e.target.value === '') delete mapping[k]; else mapping[k] = Number(e.target.value); draw(); } },
            h('option', { value: '' }, '없음'), header.map((name, i) => h('option', { value: i, selected: mapping[k] === i }, name || `${i + 1}번째 열`))))))),
        preview);
      draw();
    };
    first();
    return wrap;
  });
}

/* ── PC에서 보낸 링크 받기 ───────────────── */
async function receiveLink(text) {
  let got;
  try { got = await fromLink(text); } catch (e) { toast(e.message); return; }
  const { fresh, matched } = I.reconcile(got.records, data.records);
  const setup = !data.settings.dailyAmount && data.settings.limitMode === 'daily' && got.dailyAmount > 0;
  const lunch = fresh.filter((r) => r.category === 'lunch').length;
  confirmDialog('비즈플레이 내역 받기', [
    matched.length > 0 && `날짜와 금액이 같은 ${matched.length}건은 이미 넣은 결제로 보고 다시 더하지 않아요: ${matched.slice(0, 5).map(({ old, rec }) => `${md(rec.date)} ${old.merchant} → ${rec.merchant} ${won(rec.amount)}`).join(', ')}${matched.length > 5 ? ` 외 ${matched.length - 5}건` : ''}`,
    fresh.length ? `${got.records.length}건 중 새 내역 ${fresh.length}건(중식대 ${lunch}건)을 저장할까요?` : `${got.records.length}건 모두 이미 있는 내역이에요. 가져온 날짜만 갱신할까요?`,
    setup && `중식대 기준도 1일 ${won(got.dailyAmount)}, 매월 ${got.startDay}일 시작으로 맞춥니다.`,
  ].filter(Boolean), fresh.length ? '저장' : '갱신', () => {
    if (setup) Object.assign(data.settings, { dailyAmount: got.dailyAmount, startDay: got.startDay });
    // 비즈플레이 이름으로 맞춘다. 취소와 짝지어진 이름은 바꾸면 연결이 끊기므로 둔다.
    const cancelled = new Set(data.records.filter((r) => r.type === 'cancel').map((r) => r.merchant));
    for (const { old, rec } of matched) {
      if (!cancelled.has(old.merchant)) old.merchant = rec.merchant;
      old.time ||= rec.time;
    }
    for (const r of fresh) data.records.push({ id: uid(), ...r });
    if (got.date > data.syncedAt) data.syncedAt = got.date;
    Object.assign(ui, { tab: 'home', ym: currentPeriod(), selected: null });
    commit(fresh.length ? `${fresh.length}건 저장했어요` : '이미 최신 내역이에요');
  });
}
function takeHash() {
  if (!location.hash.startsWith(MARK)) return;
  const text = location.hash;
  history.replaceState(null, '', location.pathname + location.search); // 방문 기록에 내역이 남지 않게 지운다
  receiveLink(text);
}

/* ── 결재 ───────────────────────────────── */
function reportsView() {
  const open = C.openRecords(data);
  // 정산 기간 단위로 올리므로 가장 오래된 미결의 기간만 먼저 고른다.
  if (!ui.selected) ui.selected = new Set(open.filter((r) => C.periodOf(r.date, data.settings) === C.periodOf(open[0].date, data.settings)).map((r) => r.id));
  const chosen = open.filter((r) => ui.selected.has(r.id));
  const total = chosen.reduce((s, r) => s + r.net, 0);
  // 입력 중 다시 그리면 바로 이어 누른 버튼이 사라지므로, 값은 누르는 시점에 읽는다.
  const purpose = () => ui.purpose ?? data.settings.purpose;
  const title = () => ui.title ?? (chosen.length ? C.fillTemplate(data.settings.template, chosen, data.settings) : '');
  const tsv = () => ['사용일자\t가맹점\t금액\t용도\t적요', ...chosen.map((r) => [r.date, r.merchant, r.net, purpose(), title()].map((v) => String(v).replace(/[\t\n]/g, ' ').replace(/^[=+@-]/, "'$&")).join('\t'))].join('\n');
  const summary = () => [title(), `용도: ${purpose()}`, `합계: ${won(total)} (${chosen.length}건)`, '', ...chosen.map((r) => `${dayLabel(r.date)} ${r.merchant} ${won(r.net)}`)].join('\n');

  const submit = () => confirmDialog('상신 완료로 기록', [
    `${chosen.length}건, ${won(total)}을 비즈플레이에서 이미 상신했나요?`,
    '이 앱은 결재를 직접 올리지 않아요. 비즈플레이에서 상신한 뒤 기록하면 같은 영수증을 두 번 올리는 실수를 막아 줘요.',
  ], '상신했어요', () => {
    try {
      data.reports.push(C.createReport(data, { id: uid(), recordIds: chosen.map((r) => r.id), title: title(), purpose: purpose(), date: today() }));
    } catch (e) { toast(e.message); return; }
    ui.selected = null; ui.purpose = null; ui.title = null;
    commit('상신 완료로 기록했어요');
  });

  return [
    h('div', { class: 'head' }, h('h1', {}, '결재 준비'), h('a', { class: 'btn', href: BIZPLAY, target: '_blank', rel: 'noopener noreferrer' }, '비즈플레이 열기')),
    !open.length ? h('div', { class: 'empty' }, '결재 올릴 중식대 영수증이 없어요.') : [
      h('div', { class: 'head' }, h('h2', {}, `미결의 영수증 ${open.length}건`),
        btn(chosen.length === open.length ? '모두 해제' : '모두 선택', () => { ui.selected = new Set(chosen.length === open.length ? [] : open.map((r) => r.id)); render(); }, 'text')),
      h('ul', { class: 'list' }, open.map((r) => h('li', {}, h('label', { class: 'item' },
        h('input', { type: 'checkbox', checked: ui.selected.has(r.id), 'data-key': r.id, onchange: (e) => { if (e.target.checked) ui.selected.add(r.id); else ui.selected.delete(r.id); render(); } }),
        h('span', { class: 'grow' }, h('span', {}, r.merchant), h('span', { class: 'muted small' }, dayLabel(r.date))),
        h('span', { class: 'sum num' }, won(r.net)))))),
      h('section', {}, h('div', { class: 'panel' },
        h('div', { class: 'head' }, h('h2', {}, '선택 합계'), h('strong', { class: 'num' }, `${won(total)} (${chosen.length}건)`)),
        field('용도', h('input', { value: purpose(), onchange: (e) => { ui.purpose = e.target.value.trim(); } })),
        field('적요', h('input', { value: title(), onchange: (e) => { ui.title = e.target.value.trim() || null; } })),
        h('div', { class: 'row' },
          btn('적요 복사', () => copy(title(), '적요를'), '', { disabled: !chosen.length }),
          btn('요약 복사', () => copy(summary(), '요약을'), '', { disabled: !chosen.length }),
          btn('엑셀용 표 복사', () => copy(tsv(), '표를'), '', { disabled: !chosen.length })),
        btn('비즈플레이에서 상신했어요', submit, 'primary', { disabled: !chosen.length })))],
    data.reports.length > 0 && h('section', {}, h('div', { class: 'head' }, h('h2', {}, '결의서 기록')),
      h('ul', { class: 'list' }, [...data.reports].reverse().map((p) => {
        const nowTotal = C.reportTotal(p, data.records);
        return h('li', {}, h('button', { type: 'button', class: 'item', onclick: () => reportDialog(p) },
          h('span', { class: 'grow' }, h('span', {}, p.title || '제목 없음'), h('span', { class: 'muted small' }, `${dayLabel(p.submittedAt)} 상신, ${p.recordIds.length}건`),
            p.status !== 'rejected' && nowTotal !== p.total && h('span', { class: 'bad small' }, `상신 후 결제 취소로 현재 금액은 ${won(nowTotal)}이에요`)),
          h('span', { class: 'sum' }, h('span', { class: 'num' }, won(p.total)), h('span', { class: `small ${p.status === 'rejected' ? 'bad' : 'muted'}` }, ` ${STATUS[p.status]}`))));
      }))),
  ];
}

function reportDialog(p) {
  const byId = new Map(data.records.map((r) => [r.id, r]));
  const others = C.lockedRecords(data.reports.filter((x) => x.id !== p.id));
  const conflict = p.recordIds.some((id) => others.has(id));
  openDialog(p.title || '결의서', (close) => h('div', { class: 'stack' },
    h('pre', {}, [`용도: ${p.purpose}`, `합계: ${won(p.total)}`, '', ...p.recordIds.map((id) => byId.get(id)).map((r) => (r ? `${dayLabel(r.date)} ${r.merchant} ${won(r.amount)}` : '(삭제된 내역)'))].join('\n')),
    h('div', { class: 'field' }, '결재 상태',
      conflict ? h('span', {}, '반려된 영수증을 다른 결의서로 다시 올려서 상태를 바꿀 수 없어요.')
        : seg('결재 상태', 'status', Object.entries(STATUS), p.status, (v) => { p.status = v; ui.selected = null; commit(`${STATUS[v]}(으)로 바꿨어요`); }),
      h('span', {}, '반려로 바꾸면 영수증이 다시 미결의 목록에 나와요.')),
    btn('기록 삭제', () => { close(); confirmDialog('결의서 기록 삭제', ['이 앱의 기록만 삭제돼요. 비즈플레이에 올린 결재는 그대로 남아요. 묶인 영수증은 다시 미결의로 돌아갑니다.'], '삭제', () => { data.reports = data.reports.filter((x) => x.id !== p.id); ui.selected = null; commit('삭제했어요'); }, 'danger'); }, 'danger')));
}

/* ── 설정 ───────────────────────────────── */
function settingsView() {
  const s = data.settings;
  const set = (k, v, redraw) => { s[k] = v; if (redraw) commit(); else { try { store.save(data); toast('저장했어요'); } catch { toast('저장하지 못했어요.'); } } };
  const money = (k) => h('input', { inputmode: 'numeric', autocomplete: 'off', placeholder: '0', value: s[k] ? num(s[k]) : '', onchange: (e) => { const v = Math.abs(I.parseAmount(e.target.value) || 0); e.target.value = v ? num(v) : ''; set(k, v); } });
  return [
    h('div', { class: 'head' }, h('h1', {}, '설정')),
    h('div', { class: 'panel' }, h('h2', {}, '중식대 기준'),
      seg('한도 방식', 'mode', [['daily', '1일 금액 × 근무일'], ['monthly', '월 고정 금액']], s.limitMode, (v) => set('limitMode', v, true)),
      s.limitMode === 'daily' ? field('1일 중식대 (원)', money('dailyAmount')) : field('월 중식대 (원)', money('monthlyAmount')),
      field('정산 시작일', h('select', { onchange: (e) => { s.startDay = Number(e.target.value); ui.ym = currentPeriod(); ui.selected = null; commit('저장했어요'); } },
        Array.from({ length: 28 }, (_, i) => h('option', { value: i + 1, selected: s.startDay === i + 1 }, i ? `매월 ${i + 1}일 ~ 다음 달 ${i}일` : '매월 1일 ~ 말일')))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.halfDayCounts, onchange: (e) => set('halfDayCounts', e.target.checked) }), '반차인 날도 중식대 지급일로 계산'),
      h('p', { class: 'muted small' }, '휴가와 반차는 현황 달력에서 날짜를 눌러 지정하세요.')),
    h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '가져올 때 중식대로 볼 시간'),
      h('div', { class: 'two' }, [['시작', 'lunchStart'], ['끝', 'lunchEnd']].map(([l, k]) => field(l, h('input', { type: 'time', required: true, value: s[k], onchange: (e) => { if (e.target.value) set(k, e.target.value); else e.target.value = s[k]; } })))),
      h('p', { class: 'muted small' }, '시간 정보가 없는 내역은 중식대로 분류해요.'))),
    native && h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '문자 자동 확인'),
      s.autoSms ? [h('p', { class: 'small' }, `회사 카드: ${Object.keys(s.smsCards).filter((c) => s.smsCards[c]).join(', ') || '없음'}`),
        h('div', { class: 'row' }, btn('카드 고르기', cardDialog), btn('끄기', () => { s.autoSms = false; native.setEnabled(false); commit('자동 확인을 껐어요'); }))]
        : btn('켜기', enableSms),
      btn('승인 문자 직접 붙여넣기', pasteSms))),
    h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '결재 기본값'),
      field('용도', h('input', { value: s.purpose, onchange: (e) => set('purpose', e.target.value.trim()) })),
      field('적요 형식', h('input', { value: s.template, onchange: (e) => set('template', e.target.value.trim()) })),
      h('p', { class: 'muted small' }, '{기간}, {월}, {일수}, {건수}, {합계}는 선택한 영수증 값으로 바뀌어요.'))),
    h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '데이터'),
      h('p', { class: 'small' }, '모든 내역은 이 브라우저에만 저장되고 외부로 전송되지 않아요. 브라우저 데이터를 지우면 함께 사라지니 가끔 백업해 주세요.'),
      h('div', { class: 'row' }, btn('백업 저장', () => download(`lunch-backup-${today()}.json`, JSON.stringify(data, null, 2))),
        btn('백업 불러오기', () => pickBackup()),
        btn('전체 삭제', () => confirmDialog('전체 삭제', ['사용 내역, 결의서 기록, 설정을 모두 지울까요? 백업이 없으면 되돌릴 수 없어요.'], '모두 삭제', () => { data = store.emptyData(); ui.selected = null; commit('모두 삭제했어요'); }, 'danger'), 'danger')))),
    h('p', { class: 'muted small' }, h('br'), '개인이 만든 비공식 도구이며 비즈플레이와 관련이 없습니다.'),
  ];
}
function pickBackup() {
  h('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => {
    let next;
    try { next = store.sanitize(JSON.parse(await e.target.files[0].text())); } catch (err) { toast(err instanceof SyntaxError ? '백업 파일을 읽지 못했어요.' : err.message); return; }
    confirmDialog('백업 불러오기', [`내역 ${next.records.length}건, 결의서 ${next.reports.length}건이 들어 있어요. 지금 이 브라우저에 있는 데이터는 백업 내용으로 바뀝니다.`], '불러오기', () => { data = next; ui.selected = null; commit('불러왔어요'); });
  } }).click();
}

/* ── 그리기 ─────────────────────────────── */
const VIEWS = { home: ['현황', homeView], records: ['내역', recordsView], reports: ['결재', reportsView], settings: ['설정', settingsView] };
function render(toTop = false) {
  const key = document.activeElement?.dataset?.key;
  $('#app').replaceChildren(...VIEWS[ui.tab][1]().flat(Infinity).filter(Boolean));
  const open = C.openRecords(data).length;
  $('#tabs').replaceChildren(...Object.entries(VIEWS).map(([k, [label]]) => h('button', {
    type: 'button', 'aria-current': ui.tab === k ? 'page' : null,
    onclick: () => { ui.tab = k; ui.selected = null; render(true); },
  }, label, k === 'reports' && open > 0 && h('span', { class: 'badge num', 'aria-label': `미결의 ${open}건` }, String(open)))));
  if (toTop) { scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
  else if (key) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function start() {
  try { data = store.load(); } catch {
    $('#app').replaceChildren(h('div', { class: 'panel' }, h('h1', {}, '저장된 데이터를 읽지 못했어요'), h('p', {}, '원본을 파일로 저장한 뒤 새로 시작할 수 있어요.'),
      h('div', { class: 'row' }, btn('원본 저장', () => download('lunch-backup-broken.json', store.rawText())), btn('비우고 새로 시작', () => { store.clear(); start(); }, 'danger'))));
    return;
  }
  ui.ym = currentPeriod();
  render();
  takeHash();
  if (native) { try { syncSms(); SIGNALS.shared(); } finally { native.finished(); } } else takeShared().catch(() => {});
}
start();
addEventListener('hashchange', () => { if (data) takeHash(); });
// 다른 탭에서 바꾼 내용을 덮어쓰지 않도록 다시 읽는다.
addEventListener('storage', (e) => { if (e.key === null || e.key.startsWith('emro-lunch-helper')) { document.querySelectorAll('dialog').forEach((d) => d.close()); ui.selected = null; start(); } });
if (native) addEventListener('lunch-native', (e) => { if (data) SIGNALS[e.detail]?.(); });
else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
