import test from 'node:test';
import assert from 'node:assert/strict';
import { masked } from '../js/chat.js';
import { cardsIn, countInbox, keyOf, readInbox } from '../js/inbox.js';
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
/* 채팅+(RCS) 카드 메시지. 휴대폰 화면과 공개된 openrichcard 규격을 보고 만든 것이다. */
const cell = (text) => ({ widget: 'TextView', text, textSize: '14dp' });
const rows = (d, shop, won) => [['금액', won + '원'], ['카드', '하나1234'], ['회원명', '홍*동'], ['거래구분', '일시불'], ['거래시간', `12/${d} 11:50`], ['사용처', shop], ['가능액', '187,660원']];
const wrap = (d, title, children) => ({ kind: 'chat', at: at(d, 11, 50), from: '15880000', body: JSON.stringify({ messageHeader: '[Web발신]', openrichcardMessage: { layout: { widget: 'LinearLayout', children: [cell(title), ...children] }, suggestions: [{ action: { displayText: '고객센터' } }] } }) });
const chat = (d, shop = '가상밥집', won = '13,570', title = '승인') => wrap(d, title, rows(d, shop, won).map((r) => ({ widget: 'LinearLayout', children: r.map(cell) })));
const HANA = { '하나카드 1234': true };
test('채팅+ 카드 메시지: 줄 배치, 두 열 배치, 겹쳐 담긴 JSON, 설명문', () => {
  const r = rows(17, '가상밥집', '13,570');
  const columns = wrap(17, '승인', [0, 1].map((i) => ({ widget: 'LinearLayout', children: r.map((x) => cell(x[i])) })));
  const nested = { ...chat(17), body: JSON.stringify({ message: chat(17).body }) };
  const card = { ...chat(17), body: JSON.stringify({ message: { generalPurposeCard: { content: { title: '승인', description: r.map((x) => x.join(' : ')).join('\n') } } } }) };
  for (const m of [chat(17), columns, nested, card]) {
    const { fresh } = readInbox([m], make(HANA));
    assert.deepEqual(fresh.map((x) => [x.date, x.time, x.merchant, x.amount, x.type]), [['2026-12-17', '11:50', '가상밥집', 13570, 'approve']], m.body);
    assert.doesNotMatch(JSON.stringify(fresh), /홍|1234/);
  }
  assert.equal(readInbox([chat(17, '가상밥집', '13,570', '승인취소')], make(HANA)).fresh[0].type, 'cancel');
  assert.deepEqual(readInbox([{ ...chat(17), body: '{"깨진' }], make(HANA)).fresh, []);
});
test('같은 카드의 문자와 채팅+를 한 카드로 보고, 양쪽에 저장된 같은 결제는 한 번만 넣는다', () => {
  const sms = { body: '[Web발신]\n하나1234 승인 홍*동\n13,570원 일시불 12/17 11:50\n가상밥집 가능액187,660원', at: at(17, 11, 50), from: '15880000', kind: 'sms' };
  assert.deepEqual([...cardsIn([sms, chat(18)], make().settings)], [['하나카드 1234', 2]]);
  const d = make(HANA);
  assert.deepEqual(apply(d, readInbox([chat(18), chat(17), sms], d)).fresh.map((r) => r.date), ['2026-12-17', '2026-12-18']);
  assert.equal(readInbox([chat(18), chat(17), sms], d).fresh.length, 0);
});
test('날짜가 없는 문자는 글자가 같아도 받은 날마다 넣는다', () => {
  const m = (d) => ({ body: '하나1234 승인 8,500원 가상김밥', at: at(d), from: '1' }), d = make(HANA);
  assert.deepEqual(apply(d, readInbox([m(15), m(16), m(17), m(17)], d)).fresh.map((r) => r.date), ['2026-12-15', '2026-12-16', '2026-12-17']);
  assert.equal(readInbox([m(15), m(16)], d).fresh.length, 0);
});
test('확인 결과와 가린 견본', () => {
  const odd = { ...chat(17), body: JSON.stringify({ layout: { children: ['승인', '카드', '하나1234', '사용처', '가상밥집 CAFE'].map(cell) } }) };
  const n = countInbox([corp(14), chat(17), odd], make().settings);
  assert.deepEqual([n.sms, n.mms, n.chat], [[1, 1], [0, 0], [2, 1]]);
  assert.equal(masked(n.missed), '승인\n카드\n가가0000\n사용처\n가가가가 aaaa');
});
test('앱 1.1 이 상호에 붙인 가능액을 지운다', () => {
  const d = make(); d.records.push({ id: 'x', date: '2026-12-16', time: '12:05', merchant: '가상국밥 가능액200,000원', amount: 11000, type: 'approve', category: 'lunch', approvalNo: '', memo: '' });
  assert.equal(sanitize(d).records[0].merchant, '가상국밥');
});
test('저장값: 원문이 없고 이상한 설정은 버린다', () => {
  const d = make(); apply(d, readInbox([corp(14)], d));
  assert.doesNotMatch(JSON.stringify(d.records) + JSON.stringify(d.smsSeen), /홍|1234|Web/);
  const s = sanitize({ version: 1, records: [], reports: [], smsSeen: ['a', 1], settings: { smsCards: { x: 'y', z: true } } });
  assert.deepEqual([s.smsSeen, s.settings.smsCards], [['a'], { z: true }]);
});
