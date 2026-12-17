// Help-offer price chosen on the friend's own device must reach the host as chosen.
const path = require('path');
process.argv[2] = process.argv[2] || '';
const src = require('fs').readFileSync(path.join(__dirname, 'game.test.js'), 'utf8');
// reuse the harness header (everything before the async main)
const head = src.slice(0, src.indexOf('(async () => {'));
eval(head + `
html = html.split('botTick()}catch(e){}},350);').join('botTick()}catch(e){}},350);window.__t=c=>eval(c);');
(async () => {
  const A = open('A', true), B = open('B', true);
  await wait(300);
  type(A, '#nm', 'Богдан'); click(A, A.$('#create'));
  await wait(400);
  const code = (A.$('#where').textContent.match(/Стіл ([A-Z]{4})/) || [])[1];
  type(B, '#nm', 'Дівчина'); B.$('#code').value = code;
  B.$('#joinf').dispatchEvent(new B.w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(800);
  click(A, A.$('[data-a=\\'{"t":"start"}\\']'));
  await wait(800);
  A.w.__t("S.g.cur=0;fightStart(idOf('troll'));S.g.cb.xt=2;pub()");
  await wait(900);
  const btns = () => [...B.w.document.querySelectorAll('#stage [data-a]')].filter(x => /"t":"offer"/.test(x.dataset.a));
  ok(btns().length > 2, 'friend sees offer buttons: ' + btns().map(x => x.textContent).join(','));
  for (const n of [0, 2, 1]) {
    const b = btns().find(x => JSON.parse(x.dataset.a).q === n);
    ok(!!b, 'friend has a button for ' + n);
    if (b) click(B, b);
    await wait(900);
    const oq = A.w.__t('JSON.stringify(S.g.cb&&S.g.cb.oq)');
    ok(oq === JSON.stringify({ 1: n }), 'host got the friend price ' + n + ': ' + oq);
    const shown = (B.$('#stage .offer') || {}).textContent || '';
    ok(new RegExp('Твоя ціна: ' + n).test(shown), 'friend sees own price ' + n + ': ' + shown.slice(0, 60));
    const hostSees = (A.$('#stage') || {}).textContent || '';
    ok(new RegExp('допоможе за ' + n).test(hostSees), 'fighter sees the offer for ' + n);
    if (n === 0) ok(btns().every(x => x.disabled) && /Наступна пропозиція через/.test(shown), 'friend must wait 15 s before the next offer');
    // pretend 15 s have passed
    B.w.__t('for(const k in offAt)offAt[k]-=16000'); A.w.__t('if(S.oc)for(const k in S.oc)S.oc[k]-=16000');
    await wait(1200);
  }
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();`);
