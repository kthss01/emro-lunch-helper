// 안드로이드 앱이 읽은 문자함에서 회사 카드 결제만 골라 새 내역을 만든다. 화면·저장과 무관한 순수 계산.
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

/** 결제 문자가 온 카드별 건수. */
export function cardsIn(messages, settings) {
  const cards = new Map();
  for (const m of messages) if (parseSms(m.body, settings, new Date(m.at)).length) {
    const card = cardOf(m.body, m.from);
    cards.set(card, (cards.get(card) || 0) + 1);
  }
  return cards;
}

/**
 * messages: [{ body, at(ms), from }]. settings.smsCards 에서 true 인 카드만 넣는다.
 * 아직 고르지 않은 카드는 unknown 으로 알리고, 고른 뒤 다시 읽을 수 있게 처리한 것으로 표시하지 않는다.
 */
export function readInbox(messages, data) {
  const { settings } = data;
  const seen = new Set(data.smsSeen);
  const keys = [], records = [], unknown = new Set();
  for (const m of [...messages].sort((a, b) => a.at - b.at)) {
    const key = keyOf(m.body);
    if (seen.has(key)) continue;
    const items = parseSms(m.body, settings, new Date(m.at)); // 날짜가 없는 문자는 받은 날짜를 쓴다
    if (!items.length) continue;
    const card = cardOf(m.body, m.from);
    if (!Object.hasOwn(settings.smsCards, card)) { unknown.add(card); continue; }
    if (!settings.smsCards[card]) continue;
    seen.add(key);
    keys.push(key);
    records.push(...items.map((i) => ({ ...i.rec, merchant: i.rec.merchant || '(가맹점 없음)' })));
  }
  return { fresh: reconcile(records, data.records).fresh, keys, unknown: [...unknown] };
}
