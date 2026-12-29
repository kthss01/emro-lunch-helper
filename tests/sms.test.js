import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSms } from '../js/sms.js';
import { defaultSettings } from '../js/store.js';

// 모두 지어낸 문자다. 실제 문자를 넣지 않는다.
const now = new Date(2026, 11, 28, 13, 0);
const read = (text) => parseSms(text, defaultSettings(), now);
const brief = (text) => read(text).map(({ rec: r }) => [r.date, r.time, r.merchant, r.amount, r.type]);
const expected = [['2026-12-28', '12:10', '가상김밥 본점', 8500, 'approve']];

const FORMATS = {
  '한 줄': '[Web발신]\n신한카드(1234)승인 홍*동 8,500원(일시불)12/28 12:10 가상김밥 본점 누적123,456원',
  '법인 한 줄': '[Web발신]\n신한법인카드(1234) 승인 홍*동 8,500원 12/28 12:10 가상김밥 본점 잔여한도 1,234,567원',
  '줄 나눔': '[Web발신]\n[KB]홍*동님(1*2*)\n12/28 12:10\n8,500원\n가상김밥 본점\n누적 123,456원',
  '국민 기업': '[Web발신]\nKB국민기업카드1234\n홍길동님\n12/28 12:10\n8,500원\n가상김밥 본점\n승인',
  '카드번호 붙음': '[Web발신]\n삼성1234승인 홍*동\n8,500원 일시불\n12/28 12:10 가상김밥 본점\n누적123,456원',
  '누적이 뒤': '[Web발신]\n현대카드 M 승인\n홍*동\n8,500원 일시불\n12/28 12:10\n가상김밥 본점\n누적1,123,456원',
  '금액이 뒤': '[Web발신]\n하나(1*2*)홍*동님12/28 12:10 가상김밥 본점/일시불/8,500원/누적-123,456원',
  '쉼표': '[Web발신]\n롯데카드 8,500원 승인 홍*동 (1*2*) 일시불, 12/28 12:10 가상김밥 본점 누적123,456원',
  '사용으로 끝남': '[Web발신]\nNH농협카드(1*2*) 홍*동님 12/28 12:10 8,500원 가상김밥 본점 사용',
  '비씨': '비씨카드(1234) 홍*동님 8,500원 일시불 12/28 12:10 가상김밥 본점',
  '이름표': '[Web발신]\n[법인카드 승인]\n카드: 1234-****-****-5678\n일시: 2026-12-28 12:10:33\n금액: 8,500원\n가맹점명: 가상김밥 본점\n문의 1588-1234',
  '한글 날짜': '우리카드 승인 12월 28일 12시 10분 가상김밥 본점 8,500원 일시불',
};
FORMATS['하나 가능액'] = '[Web발신]\n하나1234 승인 홍*동\n8,500원 일시불 12/28 12:10\n가상김밥 본점 가능액200,000원';
for (const [name, text] of Object.entries(FORMATS)) test(`승인 문자: ${name}`, () => {
  assert.deepEqual(brief(text), expected);
  assert.doesNotMatch(JSON.stringify(read(text)), /1234|홍|1\*2/);
});
test('취소 문자', () => {
  for (const t of ['[Web발신]\n신한카드(1234)승인취소 홍*동 8,500원(일시불)12/28 12:10 가상김밥 본점', '[Web발신]\n[KB]홍*동님(1*2*)\n12/28 12:10\n-8,500원\n가상김밥 본점\n취소'])
    assert.deepEqual(brief(t), [['2026-12-28', '12:10', '가상김밥 본점', 8500, 'cancel']]);
});
test('카드사 이름으로 시작하는 가맹점은 지우지 않는다', () => {
  for (const m of ['하나로마트', '현대백화점 식당', '삼성웰스토리', '우리분식', '(주)가상푸드', '할인마트', 'CU 가상역점', '국민식당'])
    assert.equal(brief(`[Web발신]\n신한카드(1234)승인 홍*동 8,500원(일시불)12/28 12:10 ${m} 누적123,456원`)[0][2], m);
});
test('할인 금액은 결제 금액이 아니고, 이름에 할인이 있어도 금액을 읽는다', () => {
  assert.equal(brief('삼성카드 승인 할인 500원 8,500원 12/28 12:10 가상김밥')[0][3], 8500);
  assert.equal(brief('삼성카드 승인 12/28 12:10 할인마트 8,500원')[0][3], 8500);
});
test('여러 통, 결제가 아닌 문자', () => {
  const one = FORMATS['한 줄'];
  assert.equal(read(`${one}\n${FORMATS['줄 나눔']}`).length, 2);
  assert.equal(read(`${FORMATS['비씨']}\n\n${FORMATS['비씨']}`).length, 2);
  for (const t of ['', '점심 드셨어요?', '[Web발신]\n인증번호 123456 카드', '[Web발신]\n신한카드 승인거절 8,500원 12/28 12:10 한도초과', '[Web발신]\n카드 결제대금 85,000원 12/28 출금', '카드 USD 12.00 승인 12/28 12:10 SHOP'])
    assert.deepEqual(read(t), [], t);
});
test('연말 문자를 새해에 넣어도 작년, 날짜가 없으면 오늘로 두고 표시, 점심 밖은 중식대 아님', () => {
  assert.equal(parseSms('비씨카드 8,500원 승인 12/31 12:10 가상김밥', defaultSettings(), new Date(2027, 0, 2))[0].rec.date, '2026-12-31');
  const [r] = read('비씨카드 승인 8,500원 가상김밥');
  assert.deepEqual([r.rec.date, r.rec.time, r.rec.merchant, r.guessedDate], ['2026-12-28', '', '가상김밥', true]);
  assert.equal(read('비씨카드 승인 8,500원 12/28 19:10 가상김밥')[0].rec.category, 'other');
});
