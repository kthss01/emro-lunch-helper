// 가상 휴대폰에 앱을 설치하고 지어낸 문자를 보내 자동 입력을 확인한다. 사용: node android/test.mjs <apk> <화면 저장 폴더>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [, , apk, shots] = process.argv;
const PKG = 'io.github.kthss01.lunch';
mkdirSync(shots, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 60000 }).trim();
const sh = (cmd) => adb('shell', cmd);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { const v = await Promise.resolve().then(f).catch(() => null); if (v) { console.log('ok  ', what); return v; } }
  // 문자는 모두 지어낸 것이라 그대로 출력해도 된다.
  const show = (n, f) => { try { console.log(`--- ${n}\n${f()}`); } catch (e) { console.log(`--- ${n}: ${e.message}`); } };
  show('문자함', inbox);
  show('화면', () => sh('dumpsys activity activities | grep -iE "resumedactivity"'));
  show('기록', () => sh('logcat -d -t 400 | grep -iE "kthss01|AndroidRuntime|chromium|SmsProvider|InboundSms|appops" | tail -40'));
  if (page) console.log('--- 앱', await text('#app').catch((e) => e.message), await text('dialog').catch(() => ''));
  try { shot('failed'); } catch { /* 화면을 못 찍어도 원인은 남긴다 */ }
  throw new Error(`실패: ${what}`);
}
const shot = (n) => writeFileSync(`${shots}/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 }));
const pid = () => { try { return sh(`pidof ${PKG}`); } catch { return ''; } };

let page;
async function connect() {
  page?.close();
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid()}`);
  const t = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((x) => x.type === 'page');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  page = ws;
  return true;
}
const js = (expression) => new Promise((ok, no) => {
  const timer = setTimeout(() => no(new Error('응답 없음')), 5000);
  page.onmessage = (e) => { clearTimeout(timer); const r = JSON.parse(e.data).result; if (r.exceptionDetails) no(new Error(JSON.stringify(r.exceptionDetails))); else ok(r.result.value); };
  page.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } }));
});
const click = async (label) => { for (let i = 0; i < 20; i++) { if (await press(label)) return; await sleep(300); } throw new Error(`버튼 없음: ${label}`); };
const press = (label) => js(`(()=>{const b=[...(document.querySelector('dialog')||document).querySelectorAll('button')].find(b=>b.textContent.trim().startsWith('${label}'));b?.click();return !!b})()`);
const records = async () => JSON.parse(await js(`localStorage.getItem('emro-lunch-helper:v1')`)).records;
const text = (s) => js(`document.querySelector('${s}')?.innerText||''`);

const md = sh('date +%m/%d');
const corp = (shop, won, time) => `신한법인카드(1234)승인 홍*동 ${won}원 ${md} ${time} ${shop}`;
const sms = (from, body) => adb('emu', 'sms', 'send', from, body);
// 삼성 메시지의 채팅+ 카드 메시지. 시험 전용 앱(test-im)의 저장소에 넣는다.
const cell = (t) => ({ widget: 'TextView', text: t, width: 'content', textSize: '14dp' });
const card = (no, shop, won, day, time) => JSON.stringify({ messageHeader: '[Web발신]', openrichcardMessage: { card: 'open_rich_card', layout: { widget: 'LinearLayout', orientation: 'vertical', children: [
  { widget: 'LinearLayout', children: [{ widget: 'ImageView', mediaUrl: 'maapfile://x' }, cell('승인')] },
  ...[['금액', won + '원'], ['카드', no], ['회원명', '홍*동'], ['거래구분', '일시불'], ['거래시간', `${day} ${time}`], ['사용처', shop], ['가능액', '187,660원']].map((r) => ({ widget: 'LinearLayout', orientation: 'horizontal', children: r.map(cell) }))] },
  suggestions: [{ action: { displayText: '고객센터', urlAction: { openUrl: { url: 'https://example.com' } } } }] } });
const chat = (at, body) => sh(`content insert --uri content://im/chat --bind address:s:15880000 --bind date:l:${at} --bind body:s:${Buffer.from(body).toString('base64url')}`);
const inbox = () => sh(`content query --uri content://sms/inbox --projection body`);
// 기본 메시지 앱도 같은 문자를 알리므로 이 앱의 알림만 본다.
const notes = () => sh('dumpsys notification --noredact').split('NotificationRecord(').filter((n) => n.split('\n')[0].includes(PKG)).join('');

await until('전화망 연결', () => sh('getprop gsm.operator.alpha').replace(/,/g, ''), 60000);
adb('install', '-r', apk);
adb('install', '-r', apk.replace('lunch.apk', 'im.apk'));
sms('15447000', corp('가상식당', '8,500', '12:10'));
sms('15888900', `삼성5678승인 홍*동 30,000원 일시불 ${md} 12:20 가상마트`);
sms('01000000000', '점심 같이 먹을래? 9,000원이래');
// 예전에 받은 문자. 문자함에 직접 넣으려면 시험용 휴대폰의 쓰기 권한이 필요하다.
const ago = Date.now() - 70 * 86400000, agoDay = new Date(ago).toISOString().slice(0, 10);
adb('root'); await sleep(3000); adb('wait-for-device');
sh('appops set com.android.shell WRITE_SMS allow; appops set --uid 0 WRITE_SMS allow || true');
console.log(sh(`content insert --uri content://sms/inbox --bind address:s:15447000 --bind date:l:${ago} --bind body:s:'${corp('가상찌개', '9,500', '12시 20분').replace(md, agoDay.slice(5).replace('-', '/'))}' 2>&1`));
chat(ago + 86400000, card('신한법인카드1234', '가상채팅', '13,570', new Date(ago + 86400000).toISOString().slice(5, 10).replace('-', '/'), '11:50'));
chat(ago + 86400000, card('삼성5678', '가상채팅마트', '5,000', md, '11:50'));
await until('가상 휴대폰 문자함에 도착', () => ['가상식당', '가상마트', '가상찌개'].every((m) => inbox().includes(m)));

sh(`am start -W -n ${PKG}/.MainActivity`);
await until('앱 화면 열림', () => connect());
await until('화면 그려짐', async () => /켜기/.test(await text('#app')));
await click('켜기');
await until('금액이 없으면 설정으로 안내', async () => /중식대 기준/.test(await text('#app')));
await js(`(()=>{const m=document.querySelector('input[inputmode=numeric]');m.value='10000';m.dispatchEvent(new Event('change',{bubbles:true}));const s=document.querySelector('select');s.value='14';s.dispatchEvent(new Event('change',{bubbles:true}));return 1})()`);
await click('켜기');
await until('권한 요청 창', () => /permissioncontroller/.test(sh('dumpsys activity activities | grep -i resumedactivity')));
shot('1-permission');
for (const p of ['READ_SMS', 'RECEIVE_SMS', 'POST_NOTIFICATIONS']) sh(`pm grant ${PKG} android.permission.${p}`);
sh('input keyevent BACK');
await sleep(1000);
await until('권한이 있으면 카드 고르기', async () => { if (!/회사 카드 고르기/.test(await text('dialog'))) await click('켜기'); const t = await text('dialog'); return /신한법인카드 1234/.test(t) && /삼성카드 5678/.test(t); });
shot('2-cards');
await click('자동 확인 켜기');
await until('받아 둔 문자에서 회사 카드만, 70일 전 것까지', async () => { const r = await records(); return r.length === 3 && r.some((x) => x.merchant === '가상채팅' && x.amount === 13570 && x.time === '11:50') && r.some((x) => x.merchant === '가상식당' && x.amount === 8500) && r.some((x) => x.merchant === '가상찌개' && x.date === agoDay); });
await sleep(3000); shot('3-home');

sms('15447000', corp('가상국수', '9,000', '12:15'));
await until('앱이 열려 있을 때 온 문자', async () => (await records()).some((r) => r.merchant === '가상국수'));

await sleep(6000); // 저장소가 디스크에 쓰일 시간
page.close(); page = null;
sh('input keyevent HOME');
await until("앱 프로세스 종료", () => { sh(`am kill ${PKG}`); return !pid(); });
sms('15888900', `삼성5678승인 홍*동 5,000원 일시불 ${md} 12:30 가상문구`);
sms('15447000', corp('가상분식', '7,000', '12:40'));
await until('앱이 꺼져 있을 때 온 문자의 알림', () => /가상분식 7,000원 사용/.test(notes()) && /남은 중식대/.test(notes()));
if (/가상문구/.test(notes())) throw new Error('개인 카드 문자를 알렸다');
sh('cmd statusbar expand-notifications'); await sleep(1500); shot('4-notification'); sh('cmd statusbar collapse');

await sleep(6000);
await until('다시 앱 프로세스 종료', () => { sh(`am kill ${PKG}`); return !pid(); });
chat(Date.now(), card('신한법인카드1234', '가상채팅분식', '6,000', md, '12:45'));
await until('앱이 꺼져 있을 때 온 채팅+의 알림', () => /가상채팅분식 6,000원 사용/.test(notes()), 60000);
await sleep(6000);
await until('세 번째 프로세스 종료', () => { sh(`am kill ${PKG}`); return !pid(); });
chat(Date.now(), card('신한법인카드1234', '가상채팅국밥', '6,500', md, '12:46'));
await until('다음 채팅+도 계속 알림', () => /가상채팅국밥 6,500원 사용/.test(notes()), 60000);

sh(`am start -W -n ${PKG}/.MainActivity`);
await until('다시 열기', () => connect());
await until('모두 한 번씩만 7건', async () => (await records()).map((r) => r.merchant).sort().join() === '가상국수,가상분식,가상식당,가상찌개,가상채팅,가상채팅국밥,가상채팅분식');
await click('내역'); await js(`(()=>{document.querySelector('input[name=all][value="1"]').click();return 1})()`); await sleep(500); shot('5-history'); await click('현황');
await click('설정'); await click('문자 확인 결과'); await until('문자 확인 결과', async () => /채팅\+\(RCS\)\s*결제 4건/.test(await text('dialog'))); shot('7-inbox'); sh('input keyevent BACK'); await sleep(500); await click('현황');
sh(`am start -W -a android.intent.action.SEND -t text/plain -n ${PKG}/.MainActivity --es android.intent.extra.TEXT '${corp('가상카페', '4,500', '12:50').replace(/[()*]/g, (c) => c)}'`);
await until('공유로 받은 문자', async () => /문자 내용 확인/.test(await text('dialog')));
sh('input keyevent BACK');
await until('뒤로 가기로 창 닫기', async () => !(await text('dialog')));
await sleep(500); shot('6-end');
const raw = await js(`localStorage.getItem('emro-lunch-helper:v1')`);
if (/홍|Web발신/.test(raw)) throw new Error('원문이 저장됐다');
console.log('ALL PASSED'); process.exit(0);
