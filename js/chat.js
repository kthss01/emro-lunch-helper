// 채팅+(RCS) 카드 메시지(JSON)에서 화면에 보이는 글자만 뽑아 문자처럼 줄로 만든다.
const SHOWN = ['text', 'title', 'description'];
const LABELS = /^(?:금액|(?:승인|이용|사용|결제|거래)금액|카드|카드명|카드번호|회원명|이름|거래구분|할부|거래시간|거래일시|승인일시|이용일시|일시|사용처|이용처|가맹점명?|가능액|잔액|누적|한도)$/;

function collect(v, out) {
  if (Array.isArray(v)) { for (const x of v) collect(x, out); return; }
  if (!v || typeof v !== 'object') return;
  for (const [k, x] of Object.entries(v)) {
    if (k === 'suggestions') continue; // 버튼
    if (typeof x !== 'string') collect(x, out);
    else if (x.trimStart().startsWith('{')) out.push(...plainText(x).split('\n'));
    else if (SHOWN.includes(k)) out.push(...x.split('\n').map((l) => l.trim()).filter(Boolean));
  }
}
/** 이름이 먼저 다 나오고 값이 뒤에 몰려 있는 배치(두 열)는 짝을 맞춘다. 그대로 두면 가능액 뒤의 결제 금액을 잘못 버린다. */
function pair(lines) {
  const at = lines.findIndex((l, i) => LABELS.test(l) && LABELS.test(lines[i + 1] || ''));
  if (at < 0) return lines;
  let n = 0;
  while (LABELS.test(lines[at + n] || '')) n++;
  if (lines.length < at + 2 * n) return lines;
  return [...lines.slice(0, at), ...lines.slice(at, at + n).flatMap((l, i) => [l, lines[at + n + i]]), ...lines.slice(at + 2 * n)];
}
/** JSON 이 아니면 그대로 돌려준다. */
export function plainText(body) {
  if (!/^\s*[{[]/.test(body)) return body;
  let v;
  try { v = JSON.parse(body); } catch { return body; }
  const out = [];
  collect(v, out);
  return pair(out).join('\n');
}
/** 문의할 때 붙일 견본. 숫자는 0, 이름표가 아닌 한글은 '가'로 바꿔 내용을 알 수 없게 한다. */
export const masked = (text) => text.replace(/\d/g, '0').replace(/[가-힣]+/g, (w) => (LABELS.test(w) || /^(?:승인|취소|승인취소|일시불|원)$/.test(w) ? w : '가'.repeat(w.length))).replace(/[A-Za-z]{2,}/g, (w) => 'a'.repeat(w.length));
