import * as C from '../js/calc.js';
import { h } from '../js/dom.js';
import { findReceiptTables, newOnly, parseAmount, toRecords } from '../js/importer.js';
import { qrMatrix } from '../js/qr.js';
import { defaultSettings } from '../js/store.js';
import { toLinks } from '../js/transfer.js';
import { collect } from './collect.js';

const APP = 'https://kthss01.github.io/emro-lunch-helper/';
const HOSTS = chrome.runtime.getManifest().host_permissions;
const won = (n) => `${n.toLocaleString('ko-KR')}원`;
const today = () => C.toYmd(new Date());
const $ = (s) => document.querySelector(s);

const settings = { ...defaultSettings(), ...(await chrome.storage.local.get(['dailyAmount', 'startDay'])) };
const state = { records: [], off: new Set(), note: '', tabs: 0, scans: [], period: null };

let timer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('on'), 2600); }
const copy = (text, msg) => navigator.clipboard.writeText(text).then(() => toast(msg), () => toast('복사하지 못했어요.'));
const btn = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, label);
const day = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;

async function scan() {
  const tabs = await chrome.tabs.query({ url: HOSTS });
  state.tabs = tabs.length;
  state.scans = [];
  for (const tab of tabs) {
    try {
      const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: collect });
      state.scans.push(...frames.map((f) => f.result).filter(Boolean));
    } catch { /* 닫히는 중이거나 읽을 수 없는 창은 건너뛴다 */ }
  }
  let added = 0, tables = 0;
  for (const s of state.scans) for (const t of findReceiptTables(s.tables)) {
    tables++;
    const rows = toRecords(t.body, t.mapping, settings).items.map((i) => i.rec);
    const fresh = newOnly(rows, state.records); // 여러 쪽을 이어서 읽어도 겹치지 않게
    state.records.push(...fresh);
    added += fresh.length;
  }
  state.records.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
  state.note = !tabs.length ? '열려 있는 비즈플레이 창을 찾지 못했어요.'
    : !tables ? '비즈플레이 창은 찾았지만 사용일자와 금액이 있는 목록을 찾지 못했어요. 법인카드영수증 목록이 보이는 상태인지 확인해 주세요.'
      : `새로 ${added}건을 읽었어요.`;
  await render();
}

// 문제를 고칠 때 쓰는 구조 정보. 머리글 외의 글자와 숫자는 모두 가린다.
const LABEL = /^(?=.{1,12}$)[^\d]*(일자|일시|날짜|시간|시각|금액|합계|가맹점|사용처|이용처|상호|상태|용도|적요|구분|승인|취소|카드|부서|사용자|영수증|결의|번호|내용|메모|선택|세액|통화)[^\d]*$/;
const mask = (s) => (LABEL.test(s) ? s : s.replace(/\d/g, '0').replace(/[^\d\s.,:/()\-]/g, '○').slice(0, 24));
const diagnosis = () => JSON.stringify(state.scans.map((s) => ({ path: s.path.replace(/\d{5,}/g, '0'), shape: s.shape, tables: s.tables.slice(0, 12).map((t) => ({ rows: t.length, cols: Math.max(...t.map((r) => r.length)), sample: t.slice(0, 2).map((r) => r.map(mask)) })) })), null, 1);

function drawQr(text) {
  const m = qrMatrix(text), scale = 6, quiet = 4, size = (m.length + quiet * 2) * scale;
  const canvas = h('canvas', { width: size, height: size, role: 'img', 'aria-label': '휴대폰으로 찍을 QR 코드' });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
  g.fillStyle = '#000';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) g.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale); }));
  return canvas;
}

async function saveSettings(patch) { Object.assign(settings, patch); await chrome.storage.local.set(patch); await render(); }

async function render() {
  const now = C.periodOf(today(), settings);
  const periods = [...new Set([now, ...state.records.map((r) => C.periodOf(r.date, settings))])].sort().reverse();
  if (!periods.includes(state.period)) state.period = now;
  const shown = state.records.filter((r) => C.periodOf(r.date, settings) === state.period);
  const chosen = shown.filter((r) => !state.off.has(r));
  const sum = C.monthSummary(state.period, { settings, records: chosen.map((r, i) => ({ ...r, id: String(i) })), reports: [] }, today());
  const links = chosen.length ? await toLinks(APP, chosen, settings, today()) : [];
  const label = (ym) => { const d = C.periodDays(ym, settings); return `${d[0].slice(0, 4)}년 ${day(d[0])}~${day(d.at(-1))}`; };

  $('#app').replaceChildren(
    h('div', { class: 'head' }, h('h1', {}, '비즈플레이 내역 읽기'), btn('다시 읽기', scan, 'primary')),
    h('div', { class: 'panel' },
      h('ol', {}, h('li', {}, '크롬에서 비즈플레이에 로그인하고 카드영수증의 법인카드영수증 목록을 여세요.'),
        h('li', {}, '이번 정산 기간이 모두 보이게 조회하고 ‘다시 읽기’를 누르세요. 여러 쪽이면 쪽을 넘길 때마다 다시 누르면 이어서 모아요.'),
        h('li', {}, '아래 QR을 휴대폰 카메라로 찍으세요.')),
      h('div', { class: 'two' },
        h('label', { class: 'field' }, '1일 중식대 (원)', h('input', { id: 'daily', inputmode: 'numeric', autocomplete: 'off', value: settings.dailyAmount ? settings.dailyAmount.toLocaleString('ko-KR') : '', onchange: (e) => saveSettings({ dailyAmount: Math.abs(parseAmount(e.target.value) || 0) }) })),
        h('label', { class: 'field' }, '정산 시작일', h('select', { id: 'start', onchange: (e) => saveSettings({ startDay: Number(e.target.value) }) },
          Array.from({ length: 28 }, (_, i) => h('option', { value: i + 1, selected: settings.startDay === i + 1 }, `매월 ${i + 1}일`)))))),
    h('p', { class: `notice ${state.records.length ? '' : 'warn'}`, id: 'note' }, state.note),
    ...(state.records.length ? [
      h('section', {}, h('div', { class: 'head' }, h('label', { class: 'field grow' }, '정산 기간', h('select', { onchange: (e) => { state.period = e.target.value; render(); } }, periods.map((p) => h('option', { value: p, selected: p === state.period }, label(p)))))),
        h('div', { class: 'ticket' }, h('div', { class: 'ticket-main', id: 'summary' },
          h('p', { class: 'label' }, sum.limit === null ? '사용한 중식대' : sum.over ? '한도 초과 금액' : '남은 중식대'),
          h('p', { class: 'value num' }, won(sum.limit === null ? sum.used : Math.abs(sum.remaining))),
          sum.limit !== null && h('p', { class: 'label num' }, `${won(sum.limit)} 중 ${won(sum.used)} 사용 (휴가는 휴대폰 앱 달력에서 반영)`)))),
      h('section', {}, h('div', { class: 'head' }, h('h2', {}, '휴대폰으로 보내기')),
        links.length ? h('div', { class: 'panel' }, links.length > 1 && h('p', {}, `내역이 많아 QR이 ${links.length}개예요. 차례로 모두 찍어 주세요.`),
          h('div', { class: 'qrs' }, links.map((l, i) => h('figure', {}, drawQr(l), h('figcaption', { class: 'row' }, links.length > 1 && `${i + 1} / ${links.length}`, h('a', { class: 'btn', href: l, target: '_blank', rel: 'noopener' }, '이 PC 앱에서 열기'), btn('링크 복사', () => copy(l, '링크를 복사했어요')))))),
          h('p', { class: 'muted small' }, 'QR과 링크에는 날짜, 가맹점, 금액이 들어 있어요. 다른 사람에게 보내지 마세요.'))
          : h('p', { class: 'muted' }, '보낼 내역을 골라 주세요.')),
      h('section', {}, h('div', { class: 'head' }, h('h2', {}, `읽은 내역 ${shown.length}건`)),
        h('ul', { class: 'list' }, shown.map((r) => h('li', {}, h('label', { class: 'item' },
          h('input', { type: 'checkbox', checked: !state.off.has(r), onchange: (e) => { if (e.target.checked) state.off.delete(r); else state.off.add(r); render(); } }),
          h('span', { class: 'grow' }, h('span', {}, r.merchant), h('span', { class: 'muted small' }, [day(r.date), r.time, r.type === 'cancel' && '결제 취소', r.category === 'other' && '점심시간 밖이라 중식대에서 제외'].filter(Boolean).join(', '))),
          h('span', { class: 'sum num' }, `${r.type === 'cancel' ? '−' : ''}${won(r.amount)}`))))))] : []),
    h('section', {}, h('details', {}, h('summary', {}, '목록이 제대로 읽히지 않나요?'),
      h('div', { class: 'stack' }, h('p', { class: 'muted small' }, '화면 구조만 복사해요. 가맹점과 이름은 ○, 숫자는 0으로 가려집니다. 보내기 전에 내용을 확인해 주세요.'), btn('구조 정보 복사', () => copy(diagnosis(), '구조 정보를 복사했어요'), '', { disabled: !state.scans.length })))),
  );
}
await scan();
