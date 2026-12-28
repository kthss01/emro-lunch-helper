import test from 'node:test';
import assert from 'node:assert/strict';
import { cardsIn, keyOf, readInbox } from '../js/inbox.js';
import { cardOf } from '../js/sms.js';
import { emptyData, sanitize } from '../js/store.js';

// 모두 지어낸 문자다.
const at = (d, h = 12, m = 11) => new Date(2026, 11, d, h, m).getTime();
const corp = (d, shop = '가상식당', won = '8,500', word = '승인') => ({ body: `[Web발신]\n신한법인카드(1234)${word} 홍*동 ${won}원 12/${d} 12:10 ${shop}`, at: at(d), from: '15447000' });
const mine = (d) => ({ body: `[Web발신]\n삼성5678승인 홍*동\n30,000원 일시불\n12/${d} 12:20 가상마트`, at: at(d), from: '15888900' });
const make = (cards = { '신한법인카드 1234': true, '삼성카드 5678': false }) => { const d = emptyData(); d.settings.smsCards = cards; return d; };
const apply = (d, r) => { d.records.push(...r.fresh.map((x, i) => ({ id: `${d.records.length + i}`, ...x }))); d.smsSeen.push(...r.keys); return r; };

test('카드 이름', () => {
  assert.equal(cardOf(corp(14).body), '신한법인카드 1234');
  assert.equal(cardOf(mine(14).body), '삼성카드 5678');
  assert.equal(cardOf('[Web발신]\n[KB]홍*동님(1*2*)\n12/28 12:10\n8,500원\n가상김밥'), 'KB카드 1*2*');
  assert.equal(cardOf('NH농협카드(1*2*) 홍*동님 12/28 12:10 8,500원 현대백화점 사용'), 'NH농협카드 1*2*');
  assert.equal(cardOf('카드 승인 8,500원 12/28 12:10 현대백화점', '15880000'), '발신 15880000');
  assert.equal(cardOf(corp(14, '가상식당', '8,500', '승인취소').body), cardOf(corp(15).body));
});
test('회사 카드만 넣고, 다시 읽어도 늘지 않고, 지운 내역은 되살아나지 않는다', () => {
  const d = make(), box = [mine(14), corp(15), corp(14), { body: '점심 먹자', at: at(14), from: '010' }];
  assert.deepEqual(apply(d, readInbox(box, d)).fresh.map((r) => r.date), ['2026-12-14', '2026-12-15']);
  assert.equal(readInbox(box, d).fresh.length, 0);
  d.records.pop();
  assert.equal(readInbox(box, sanitize(JSON.parse(JSON.stringify(d)))).fresh.length, 0);
});
test('고르지 않은 카드는 알리기만 하고 고른 뒤에 넣는다', () => {
  const d = make({});
  assert.deepEqual([...cardsIn([corp(14), corp(15), mine(14)], d.settings)], [['신한법인카드 1234', 2], ['삼성카드 5678', 1]]);
  const r = apply(d, readInbox([corp(14), mine(14)], d));
  assert.deepEqual([r.fresh.length, r.unknown.length], [0, 2]);
  d.settings.smsCards = { '신한법인카드 1234': true };
  assert.equal(readInbox([corp(14), mine(14)], d).fresh.length, 1);
});
test('방송으로 받은 문자와 문자함의 같은 문자는 한 번만, 비즈플레이 내역과도 겹치지 않는다', () => {
  const d = make(), m = corp(14);
  assert.equal(readInbox([m, { ...m, body: m.body.replace(/\n/g, '\r\n') + ' ', at: m.at + 900 }], d).fresh.length, 1);
  assert.equal(keyOf('가 나'), keyOf('가나'));
  d.records.push({ id: 'b', date: '2026-12-14', time: '12:12', merchant: '(주)가상식당 강남점', amount: 8500, type: 'approve', category: 'lunch', approvalNo: '', memo: '' });
  const r = readInbox([m], d);
  assert.deepEqual([r.fresh.length, r.keys.length], [0, 1]);
});
test('여러 해의 문자: 연도는 받은 날짜로 정한다', () => {
  const d = make(), old = (y) => ({ ...corp(20), at: new Date(y, 11, 20, 12, 11).getTime(), body: corp(20, `가상식당${y}`).body });
  assert.deepEqual(readInbox([old(2026), old(2024), old(2025)], d).fresh.map((r) => r.date), ['2024-12-20', '2025-12-20', '2026-12-20']);
});
test('저장값: 원문이 없고 이상한 설정은 버린다', () => {
  const d = make(); apply(d, readInbox([corp(14)], d));
  assert.doesNotMatch(JSON.stringify(d.records) + JSON.stringify(d.smsSeen), /홍|1234|Web/);
  const s = sanitize({ version: 1, records: [], reports: [], smsSeen: ['a', 1], settings: { smsCards: { x: 'y', z: true } } });
  assert.deepEqual([s.smsSeen, s.settings.smsCards], [['a'], { z: true }]);
});
