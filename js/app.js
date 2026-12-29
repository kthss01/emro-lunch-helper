import * as C from './calc.js';
import { HOLIDAYS, hasHolidayData } from './holidays.js';
import { h } from './dom.js';
import * as I from './importer.js';
import { masked } from './chat.js';
import { cardsIn, countInbox, readInbox } from './inbox.js';
import { parseSms } from './sms.js';
import * as store from './store.js';
import { MARK, fromLink } from './transfer.js';

const native = window.LunchNative; // 안드로이드 앱에서만 있다 (android/)
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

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
const ui = { tab: 'home', ym: null, all: false };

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

// 누를 때만 상호를 지도 서비스로 넘긴다. 문자에는 주소가 없어 상호로 검색한다.
const MAPS = [['네이버 지도', 'https://map.naver.com/p/search/'], ['카카오맵', 'https://map.kakao.com/?q=']];
const mapLinks = (name) => h('div', { class: 'row maps', role: 'group', 'aria-label': '지도에서 찾기' }, h('span', { class: 'muted small' }, '지도에서 찾기'), MAPS.map(([label, url]) => h('a', { class: 'btn', href: url + encodeURIComponent(name), target: '_blank', rel: 'noopener noreferrer' }, label)));

/* ── 내역 입력 ──────────────────────────── */
function recordDialog(rec, date = today(), draft = null) {
  const isNew = !rec;
  const r = rec || { date, time: '', merchant: '', amount: '', type: 'approve', category: 'lunch', approvalNo: '', memo: '', ...draft?.rec };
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
    !isNew && r.merchant !== '(가맹점 없음)' && mapLinks(r.merchant),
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
  Object.assign(ui, { tab: 'home', ym: C.periodOf(list.map((r) => r.date).sort().at(-1), data.settings) });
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
const readSince = (ms) => JSON.parse(native.readMessages(ms));
let unknownCards = [];
let checkedAt = '';

/** 문자함과 방금 온 문자를 읽어 회사 카드 결제를 넣는다. 카드를 고른 직후에는 지난 문자 전체를, 그 뒤로는 지난 기간부터 읽는다. */
function syncSms(everything = data.inboxRead < store.INBOX_VERSION) {
  if (!native) return;
  native.setEnabled(data.settings.autoSms);
  const incoming = JSON.parse(native.takeIncoming());
  if (!data.settings.autoSms || !native.hasSms()) return;
  const since = everything ? 0 : new Date(`${C.periodDays(C.shiftMonth(currentPeriod(), -1), data.settings)[0]}T00:00:00`).getTime();
  const messages = [...incoming, ...readSince(since)];
  const { fresh, keys, unknown } = readInbox(messages, data);
  const justNow = messages.filter((m) => Date.now() - m.at < 600000);
  const newCard = fresh.length ? false : readInbox(justNow, data).unknown.length > 0;
  unknownCards = unknown;
  if (everything) data.inboxRead = store.INBOX_VERSION;
  checkedAt = new Date().toTimeString().slice(0, 5);
  if (keys.length) {
    data.records.push(...fresh.map((r) => ({ id: uid(), ...r })));
    data.smsSeen = [...data.smsSeen, ...keys].slice(-store.SEEN_MAX);
  }
  // 열려 있는 입력 창 뒤의 화면만 다시 그린다.
  commit(fresh.length ? `문자에서 ${fresh.length}건 넣었어요` : '');
  if (fresh.length) { // 화면을 보고 있을 때는 앱이 알림을 띄우지 않는다
    const s = C.monthSummary(currentPeriod(), data, today());
    const r = fresh.at(-1);
    native.post(`${r.merchant} ${won(r.amount)} ${r.type === 'cancel' ? '취소' : '사용'}${r.category === 'other' ? ' (중식대 아님)' : ''}${fresh.length > 1 ? ` 외 ${fresh.length - 1}건` : ''}`, s.remaining === null ? '중식대 기준 금액을 설정해 주세요' : `${s.over ? '한도 초과' : '남은 중식대'} ${won(Math.abs(s.remaining))}`);
  } else if (newCard) native.post('새 카드의 결제 문자가 왔어요', '눌러서 회사 카드인지 골라 주세요');
}
function cardDialog() {
  const cards = cardsIn(readSince(0), data.settings);
  for (const c of [...Object.keys(data.settings.smsCards), ...unknownCards]) if (!cards.has(c)) cards.set(c, 0);
  const picked = { ...data.settings.smsCards };
  for (const c of cards.keys()) picked[c] ??= c.includes('법인');
  const rows = [...cards].sort((a, b) => picked[b[0]] - picked[a[0]] || b[1] - a[1]);
  openDialog('회사 카드 고르기', (close) => h('div', { class: 'stack' },
    h('p', {}, cards.size ? '중식대로 쓰는 회사 카드만 골라 주세요. 받아 둔 문자 전체에서 그 카드의 결제를 이력으로 넣어요. 예전에 쓰던 회사 카드도 함께 고르세요.' : `받아 둔 카드 결제 문자를 찾지 못했어요. 켜 두면 다음 결제 문자가 왔을 때 물어볼게요.`),
    cards.size > 0 && h('div', { class: 'scroll' }, h('ul', { class: 'list' }, rows.map(([c, n]) => h('li', {}, h('label', { class: 'item' },
      h('input', { type: 'checkbox', checked: picked[c], onchange: (e) => { picked[c] = e.target.checked; } }),
      h('span', { class: 'grow' }, h('span', {}, c), n > 0 && h('span', { class: 'muted small' }, `결제 문자 ${n}건`))))))),
    h('p', { class: 'muted small' }, '카드 이름과 문자에 적힌 끝자리는 이 휴대폰에만 저장돼요.'),
    h('div', { class: 'row end' }, btn(data.settings.autoSms ? '저장' : '자동 확인 켜기', () => {
      Object.assign(data.settings, { autoSms: true, smsCards: picked });
      close();
      Object.assign(ui, { tab: 'home', ym: currentPeriod() });
      syncSms(true);
    }, 'primary'))));
}
function enableSms() {
  if (C.monthLimit(currentPeriod(), data.settings) === null) { ui.tab = 'settings'; render(true); toast('중식대 금액과 정산 시작일을 먼저 넣어 주세요.'); return; }
  if (native.hasSms()) openCards(); else native.requestSms();
}
/** 문자가 많으면 읽는 동안 화면이 멈추므로 안내를 먼저 그린다. */
function openCards() { toast('문자함을 읽고 있어요'); setTimeout(cardDialog, 60); }
function smsStatus() {
  if (!native) return btn('승인 문자 붙여넣기', pasteSms, 'sms');
  const box = (cls, text, label, go) => h('div', { class: `notice ${cls}` }, h('span', {}, text), btn(label, go, 'text'));
  if (!data.settings.autoSms) return box('', '카드 결제 문자를 읽어 자동으로 넣을 수 있어요.', '켜기', enableSms);
  if (!native.hasSms()) return box('warn', '문자 권한이 꺼져 있어 자동으로 넣지 못하고 있어요.', '허용', () => native.requestSms());
  if (unknownCards.length) return box('warn', `새 카드의 결제 문자가 있어요: ${unknownCards.join(', ')}`, '고르기', openCards);
  return box('', `결제 문자를 자동으로 넣고 있어요. 마지막 확인 ${checkedAt}`, '지금 확인', () => { toast('문자함 전체를 읽고 있어요'); setTimeout(() => { const before = data.records.length; syncSms(true); if (data.records.length === before) toast('새로 넣을 결제가 없어요'); }, 60); });
}
/** 빠진 문자가 있을 때 어디서 막혔는지 보여 준다. */
function inboxDialog() {
  const n = countInbox(readSince(0), data.settings);
  const state = native.chatState();
  const ok = state.startsWith('ok:');
  const rows = [['일반 문자', n.sms], ['긴 문자(LMS)', n.mms], ['채팅+(RCS)', n.chat]];
  const report = [`안드로이드 ${navigator.userAgent.match(/Android [^;)]+/)?.[0] || ''}`, ...rows.map(([l, [a, b]]) => `${l}: ${a} / ${b}`), `채팅+ 상태: ${state}`, n.missed && `읽지 못한 채팅+ 견본:\n${masked(n.missed)}`].filter(Boolean).join('\n');
  openDialog('문자 확인 결과', () => h('div', { class: 'stack' },
    h('ul', { class: 'list' }, rows.map(([l, [found, read]]) => h('li', { class: 'item' }, h('span', { class: 'grow' }, l), h('span', { class: 'num' }, l.startsWith('채팅') && !ok ? '읽지 못함' : found === read ? `결제 ${read}건` : `결제 ${read}건, 결제 아님 ${found - read}건`)))),
    !ok && h('p', {}, '이 휴대폰에서는 채팅+ 메시지를 읽지 못했어요. 메시지 앱 설정에서 채팅+를 끄면 다음 결제부터 일반 문자로 와서 자동으로 들어가요.'),
    h('p', { class: 'muted small' }, '아직 빠진 결제가 있으면 진단 정보를 복사해 개발한 사람에게 보내 주세요. 숫자와 상호, 이름은 다른 글자로 바꿔서 복사해요.'),
    h('div', { class: 'row end' }, btn('진단 정보 복사', () => { native.copy(report); toast('복사했어요'); }, 'primary'))));
}
const deniedDialog = () => confirmDialog('문자 권한이 필요해요', [
  '권한 창이 뜨지 않거나 막혔다면 앱 정보에서 직접 켤 수 있어요.',
  '1. 앱 정보의 권한 → SMS → 허용',
  '2. ‘제한된 설정’이라고 나오면 앱 정보 오른쪽 위 ⋮ → 제한된 설정 허용을 누른 뒤 다시 1번',
], '앱 정보 열기', () => native.openSettings());
/** 앱이 부르는 신호: 문자 도착·화면 복귀(sync), 권한 결과(permission), 공유(shared), 뒤로 가기(back). */
const SIGNALS = {
  sync: () => syncSms(),
  permission: () => { render(); if (!native.hasSms()) deniedDialog(); else if (data.settings.autoSms) syncSms(); else openCards(); },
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
  const left = net.get(r.id);
  const tags = [showDate && dayLabel(r.date), r.time, r.category === 'other' && '중식대 아님',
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
  const nowYm = currentPeriod();
  const lastDay = C.periodDays(ui.ym, data.settings).at(-1);
  const notice = (cls, text, label, go) => h('div', { class: `notice ${cls}` }, h('span', {}, text), label && btn(label, go, 'text'));
  const goTab = (tab) => () => { ui.tab = tab; render(true); };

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

const newest = (a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`);
const historySwitch = () => seg('보기', 'all', [['', '기간별'], ['1', '전체 이력']], ui.all ? '1' : '', (v) => { ui.all = v === '1'; render(); });
/** 모든 정산 기간을 최근 것부터 접어서 보여 준다. */
function historyView() {
  const { net, dangling } = C.resolveNet(data.records);
  const periods = new Map();
  for (const r of [...data.records].sort(newest)) {
    const ym = C.periodOf(r.date, data.settings);
    if (!periods.has(ym)) periods.set(ym, []);
    periods.get(ym).push(r);
  }
  return [
    h('div', { class: 'head' }, h('h1', {}, `전체 이력 ${num(data.records.length)}건`), btn('추가', () => recordDialog(null), 'primary')),
    historySwitch(),
    [...periods].map(([ym, items], i) => {
      const s = C.monthSummary(ym, data, today());
      return h('details', { class: 'period', open: i === 0 },
        h('summary', {}, h('span', { class: 'grow' }, h('strong', {}, `${ym.slice(0, 4)}년 ${rangeLabel(ym)}`), h('span', { class: 'muted small' }, `중식대 ${s.count}건, ${s.usedDays}일`)),
          h('span', { class: 'sum num' }, won(s.used), s.remaining !== null && h('span', { class: `small ${s.over ? 'bad' : 'muted'}` }, s.over ? `${won(-s.remaining)} 초과` : `${won(s.remaining)} 남음`))),
        h('ul', { class: 'list' }, items.map((r) => recordItem(r, net, dangling))));
    }),
    !periods.size && h('div', { class: 'empty' }, '아직 사용 내역이 없어요.'),
  ];
}

function recordsView() {
  if (ui.all) return historyView();
  const { net, dangling } = C.resolveNet(data.records);
  const items = data.records.filter((r) => C.periodOf(r.date, data.settings) === ui.ym).sort(newest);
  return [
    h('div', { class: 'head' }, monthNav(), btn('추가', () => recordDialog(null, defaultDate()), 'primary')),
    historySwitch(),
    items.length > 0 && h('div', { class: 'head list-head' }, h('h2', {}, `사용 내역 ${items.length}건`), btn('가져오기', importDialog, 'text')),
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
    Object.assign(ui, { tab: 'home', ym: currentPeriod() });
    commit(fresh.length ? `${fresh.length}건 저장했어요` : '이미 최신 내역이에요');
  });
}
function takeHash() {
  if (!location.hash.startsWith(MARK)) return;
  const text = location.hash;
  history.replaceState(null, '', location.pathname + location.search); // 방문 기록에 내역이 남지 않게 지운다
  receiveLink(text);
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
      field('정산 시작일', h('select', { onchange: (e) => { s.startDay = Number(e.target.value); ui.ym = currentPeriod(); commit('저장했어요'); } },
        Array.from({ length: 28 }, (_, i) => h('option', { value: i + 1, selected: s.startDay === i + 1 }, i ? `매월 ${i + 1}일 ~ 다음 달 ${i}일` : '매월 1일 ~ 말일')))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.halfDayCounts, onchange: (e) => set('halfDayCounts', e.target.checked) }), '반차인 날도 중식대 지급일로 계산'),
      h('p', { class: 'muted small' }, '휴가와 반차는 현황 달력에서 날짜를 눌러 지정하세요.')),
    h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '가져올 때 중식대로 볼 시간'),
      h('div', { class: 'two' }, [['시작', 'lunchStart'], ['끝', 'lunchEnd']].map(([l, k]) => field(l, h('input', { type: 'time', required: true, value: s[k], onchange: (e) => { if (e.target.value) set(k, e.target.value); else e.target.value = s[k]; } })))),
      h('p', { class: 'muted small' }, '시간 정보가 없는 내역은 중식대로 분류해요.'))),
    native && h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '문자 자동 확인'),
      s.autoSms ? [h('p', { class: 'small' }, `회사 카드: ${Object.keys(s.smsCards).filter((c) => s.smsCards[c]).join(', ') || '없음'}`),
        h('div', { class: 'row' }, btn('카드 고르기', openCards), btn('문자 확인 결과', () => { toast('문자함을 읽고 있어요'); setTimeout(inboxDialog, 60); }), btn('끄기', () => { s.autoSms = false; native.setEnabled(false); commit('자동 확인을 껐어요'); }))]
        : btn('켜기', enableSms),
      btn('승인 문자 직접 붙여넣기', pasteSms))),
    h('section', {}, h('div', { class: 'panel' }, h('h2', {}, '데이터'),
      h('p', { class: 'small' }, '모든 내역은 이 브라우저에만 저장되고 외부로 전송되지 않아요. 브라우저 데이터를 지우면 함께 사라지니 가끔 백업해 주세요.'),
      h('div', { class: 'row' }, btn('백업 저장', () => download(`lunch-backup-${today()}.json`, JSON.stringify(data, null, 2))),
        btn('백업 불러오기', () => pickBackup()),
        btn('전체 삭제', () => confirmDialog('전체 삭제', ['사용 내역과 설정을 모두 지울까요? 백업이 없으면 되돌릴 수 없어요.'], '모두 삭제', () => { data = store.emptyData(); commit('모두 삭제했어요'); }, 'danger'), 'danger')))),
    h('p', { class: 'muted small' }, h('br'), '개인이 만든 비공식 도구이며 비즈플레이와 관련이 없습니다.'),
  ];
}
function pickBackup() {
  h('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => {
    let next;
    try { next = store.sanitize(JSON.parse(await e.target.files[0].text())); } catch (err) { toast(err instanceof SyntaxError ? '백업 파일을 읽지 못했어요.' : err.message); return; }
    confirmDialog('백업 불러오기', [`내역 ${next.records.length}건이 들어 있어요. 지금 이 브라우저에 있는 데이터는 백업 내용으로 바뀝니다.`], '불러오기', () => { data = next; commit('불러왔어요'); });
  } }).click();
}

/* ── 그리기 ─────────────────────────────── */
const VIEWS = { home: ['현황', homeView], records: ['내역', recordsView], settings: ['설정', settingsView] };
function render(toTop = false) {
  $('#app').replaceChildren(...VIEWS[ui.tab][1]().flat(Infinity).filter(Boolean));
  $('#tabs').replaceChildren(...Object.entries(VIEWS).map(([k, [label]]) => h('button', {
    type: 'button', 'aria-current': ui.tab === k ? 'page' : null,
    onclick: () => { ui.tab = k; render(true); },
  }, label)));
  if (toTop) { scrollTo(0, 0); $('#app').focus({ preventScroll: true }); }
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
addEventListener('storage', (e) => { if (e.key === null || e.key.startsWith('emro-lunch-helper')) { document.querySelectorAll('dialog').forEach((d) => d.close()); start(); } });
if (native) addEventListener('lunch-native', (e) => { if (data) SIGNALS[e.detail]?.(); });
else if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
