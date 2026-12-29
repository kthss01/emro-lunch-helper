// 카드 승인·취소 문자를 사용 내역으로 바꾼다. 문자 원문, 카드번호, 이름은 결과에 넣지 않는다.
import { parseDate, parseTime } from './importer.js';

const TAG = /\[(?:web|국제|국외)\s*발신\]/i;
const NOT_PAYMENT = /거절|승인\s*불가|한도\s*초과|인증번호|입금|결제\s*예정|결제\s*대금|명세서|자동\s*이체/;
const PAYMENT = /승인|취소|카드|일시불|할부|체크|사용|누적/;
// 결제 금액이 아닌 숫자
const OTHER_AMOUNT = [
  /(?:누적|잔액|잔여|한도|가용|이용\s*가능|사용\s*가능|가능\s*액)[^\d]{0,16}\d[\d,]*\s*원/g,
  /누적[^\d]{0,10}\d[\d,]*(?![\d/:.])/g,
  /(?:할인|적립|포인트)\s*(?:금액)?\s*:?\s*\d[\d,]*\s*[원pP점]/g,
];
const AMOUNT = /([-−]?)\s*(\d[\d,]*)\s*원/;
const DATE = String.raw`(?<!\d)(?:(?:\d{4}|\d{2})\s*[-./년]\s*)?\d{1,2}\s*[-./월]\s*\d{1,2}(?!\d)\s*일?(?:\s*\([일월화수목금토]\))?`;
const TIME = String.raw`(?:오전|오후)?\s*(?<!\d)\d{1,2}\s*(?::\s*\d{2}(?::\d{2})?|시\s*\d{1,2}\s*분)`;
const ISSUER = '(?:신한|삼성|KB국민|KB|국민|현대|롯데|우리|하나|비씨|BC|NH농협|NH|농협|IBK기업|IBK|기업|씨티|카카오뱅크|토스뱅크|케이뱅크|수협|광주|전북|제주|신협|새마을)';
const NOISE = [
  /https?:\/\/\S+/g,
  /\[[^\]]*\]/g,
  /\(\s*[\d*xX-]{3,}\s*\)/g,
  new RegExp(`(?<![가-힣A-Za-z])${ISSUER}?\\s*(?:법인|기업|개인|신용|체크|공용)*\\s*카드(?![가-힣])\\s*(?:[\\d*]{3,}(?!\\d))?`, 'g'),
  new RegExp(`(?<![가-힣A-Za-z])${ISSUER}(?:법인|기업|체크)*\\s*(?=[\\d*]{4}|승인|취소)(?:[\\d*]{4})?`, 'g'),
  /[가-힣]\*[가-힣*]*\s*님?/g,
  /(?<![가-힣])[가-힣]{2,4}님(?![가-힣])/g,
  /[\d-]*\*[\d*-]*/g,
  /(?<!\d)\d{2,4}-\d{3,4}(?:-\d{4})?(?!\d)/g,
  /일시불|할부|\d{1,2}\s*개월/g,
  /(?<![가-힣])(?:승인|취소|사용|이용|결제|매입|정상|해외|국내|총|월|당월)+(?:완료|내역|알림|안내|금액|일시|번호)?(?![가-힣])/g,
  /(?<![가-힣])(?:금액|일시|일자|잔액|잔여|한도|누적)(?![가-힣])/g,
];
const trim = (s) => s.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s/,:;|·-]+|[\s/,:;|·-]+$/g, '');

function findMerchant(text) {
  const labeled = text.match(/(?:가맹점명?|사용처|이용처)\s*[::]\s*([^\n]+)/) || text.match(/(?:^|\n)[ \t]*(?:가맹점명?|사용처|이용처)\s+([^\n]+)/);
  let s = labeled ? labeled[1] : text;
  for (const re of NOISE) s = s.replace(re, '\n');
  const parts = s.split(/(\u0001)|\n/).filter(Boolean).map((p) => (p === '\u0001' ? p : trim(p)));
  const named = (list) => list.filter((p) => /[가-힣A-Za-z]/.test(p));
  const at = parts.indexOf('\u0001');
  // 대부분의 문자는 일시 바로 뒤에 가맹점이 온다.
  return (named(parts.slice(at + 1))[0] || named(parts.slice(0, Math.max(at, 0))).at(-1) || '').slice(0, 60);
}

function parseOne(message, settings, now) {
  let s = message.replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\r\n?/g, '\n').replace(TAG, '');
  if (NOT_PAYMENT.test(s) || !PAYMENT.test(s)) return null;
  for (const re of OTHER_AMOUNT) s = s.replace(re, '\n');
  const money = s.match(AMOUNT);
  const amount = money && Number(money[2].replace(/,/g, ''));
  if (!amount) return null;
  s = s.replace(money[0], '\n');

  const when = s.match(new RegExp(`${DATE}\\s*,?\\s*${TIME}`)) || s.match(new RegExp(DATE)) || s.match(new RegExp(TIME));
  const stamp = when ? when[0] : '';
  const clock = stamp.match(new RegExp(TIME))?.[0] || '';
  const day = parseDate(clock ? stamp.replace(clock, '') : stamp, now);
  if (when) s = s.replace(stamp, '\n\u0001\n');
  const time = parseTime(clock.replace(/\s*시\s*(\d{1,2})\s*분/, (_, m) => `:${m.padStart(2, '0')}`).replace(/\s*:\s*/g, ':'));

  return {
    rec: {
      date: day || parseDate(`${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`), time,
      merchant: findMerchant(s), amount,
      type: money[1] || /취소/.test(message) ? 'cancel' : 'approve',
      category: !time || (time >= settings.lunchStart && time <= settings.lunchEnd) ? 'lunch' : 'other',
      approvalNo: '', memo: '',
    },
    guessedDate: !day,
  };
}

/** 어느 카드의 문자인지. 카드사와 문자에 적힌 끝자리만 쓴다. 예: '신한법인카드 1234', 없으면 발신 번호. */
export function cardOf(message, from = '') {
  const s = message.replace(TAG, '');
  const issuer = s.match(new RegExp(`(?<![가-힣A-Za-z])${ISSUER}(?=[\\s\\d(\\]]|법인|기업|개인|신용|체크|공용|카드|승인|취소)`))?.[0];
  const digits = (s.match(/\d{4}-[\d*]{4}-[\d*]{4}-(\d{4})/) || s.match(/\(\s*(?=[^)]*\d)([\d*xX]{3,8})\s*\)/)
    || s.match(/(?<!\d)((?=[\d*]*\d)\d*\*[\d*]*)/) || s.match(new RegExp(`(?:카드|${ISSUER})\\s*(\\d{4})(?!\\d)`)))?.[1];
  if (!issuer && !digits) return from ? `발신 ${from}` : '알 수 없는 카드';
  return `${issuer || ''}${/법인/.test(s) ? '법인' : ''}카드${digits ? ` ${digits}` : ''}`;
}

/** 문자 한 통 또는 여러 통. 결제 문자가 아닌 것은 뺀다. */
export function parseSms(text, settings, now = new Date()) {
  const read = (list) => list.map((m) => parseOne(m, settings, now)).filter(Boolean);
  const tagged = text.split(new RegExp(`(?=${TAG.source})`, 'i')).filter((m) => m.trim());
  if (tagged.length > 1) return read(tagged);
  const blocks = text.split(/\n\s*\n/).filter((m) => m.trim());
  const each = read(blocks);
  return blocks.length > 1 && each.length === blocks.length ? each : read([text]);
}
