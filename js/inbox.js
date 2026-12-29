// 안드로이드 앱이 읽은 문자함에서 회사 카드 결제만 골라 새 내역을 만든다. 화면·저장과 무관한 순수 계산.
import { plainText } from './chat.js';
import { reconcile } from './importer.js';
import { cardOf, parseSms } from './sms.js';

/** 이미 처리한 문자인지 알아보는 짧은 값(cyrb53). 원문은 저장하지 않는다. */
export function keyOf(body) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of body.replace(/\s+/g, '')) {
    const c = ch.codePointAt(0);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (at) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** 문자 한 통에서 읽은 결제. 채팅+ 카드 메시지는 글자만 뽑아 문자처럼 읽는다. */
function readOne(m, settings) {
  const body = plainText(m.body);
  const items = parseSms(body, settings, new Date(m.at)); // 날짜가 없는 문자는 받은 날짜를 쓴다
  // 날짜가 적히지 않은 문자는 다른 날에도 글자까지 똑같을 수 있어 받은 날짜로 구분한다.
  return { m, body, items, card: items.length ? cardOf(body, m.from) : '', key: keyOf(items.some((i) => i.guessedDate) ? body + dayOf(m.at) : body) };
}

/** 결제 문자가 온 카드별 건수. */
export function cardsIn(messages, settings) {
  const cards = new Map();
  for (const { items, card } of messages.map((m) => readOne(m, settings))) if (items.length) cards.set(card, (cards.get(card) || 0) + 1);
  return cards;
}
/** 종류별로 찾은 문자와 결제로 읽은 문자 수, 읽지 못한 채팅+ 카드 하나. */
export function countInbox(messages, settings) {
  const n = { sms: [0, 0], mms: [0, 0], chat: [0, 0] };
  let missed = '';
  for (const { m, body, items } of messages.map((m) => readOne(m, settings))) {
    const c = n[m.kind] || n.sms;
    c[0]++;
    if (items.length) c[1]++; else if (m.kind === 'chat' && /승인/.test(body)) missed ||= body;
  }
  return { ...n, missed };
}

/**
 * messages: [{ body, at(ms), from, kind('sms'|'mms'|'chat') }]. settings.smsCards 에서 true 인 카드만 넣는다.
 * 아직 고르지 않은 카드는 unknown 으로 알리고, 고른 뒤 다시 읽을 수 있게 처리한 것으로 표시하지 않는다.
 */
export function readInbox(messages, data) {
  const { settings } = data;
  const seen = new Set(data.smsSeen);
  const keys = [], texts = [], chats = [], unknown = new Set();
  for (const m of [...messages].sort((a, b) => a.at - b.at)) {
    const { items, card, key } = readOne(m, settings);
    if (!items.length || seen.has(key)) continue;
    if (!Object.hasOwn(settings.smsCards, card)) { unknown.add(card); continue; }
    if (!settings.smsCards[card]) continue;
    seen.add(key);
    keys.push(key);
    (m.kind === 'chat' ? chats : texts).push(...items.map((i) => ({ ...i.rec, merchant: i.rec.merchant || '(가맹점 없음)' })));
  }
  // 같은 결제가 문자와 채팅+ 양쪽에 저장되는 기종이 있어 문자를 먼저 넣고 채팅+를 견준다.
  const fromText = reconcile(texts, data.records).fresh;
  const fromChat = reconcile(chats, [...data.records, ...fromText]).fresh;
  const order = (r) => `${r.date} ${r.time}`;
  return { fresh: [...fromText, ...fromChat].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)), keys, unknown: [...unknown] };
}
