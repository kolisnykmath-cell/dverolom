// Pop-up when the turn can't end because of too many cards in hand, and the
// 15-second cooldown between help offers in a fight.
// Run: NODE_PATH=/path/to/node_modules node tests/notify.test.js
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const shim = fs.readFileSync(path.join(ROOT, 'web', 'claude-shim.js'), 'utf8');
html = html.replace(/<link[^>]*fonts[^>]*>/g, '')
  .replace('<script src="web/peerjs.min.js"></script>', '')
  .replace(/<script type="module" src="web\/account\.js[^"]*"><\/script>/, '')
  .replace(/<script src="web\/claude-shim\.js[^"]*"><\/script>/, () => '<script>' + shim + '</script>')
  .replace("\n}\n</script>\n<script>\nif ('serviceWorker'", "\nwindow.__t=function(s){return eval(s)};\n}\n</script>\n<script>\nif ('serviceWorker'");
if (!/window\.__t=/.test(html)) { console.log('FAIL test hook not injected'); process.exit(1); }
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errs.push(String(e.message || e)));
vc.on('error', e => errs.push(String(e)));
const dom = new JSDOM(html, { url: 'https://example.test/dverolom/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) { w.HTMLElement.prototype.scrollIntoView = function () {}; w.scrollTo = () => {};
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.Element.prototype.animate = function () { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; }; } });
const w = dom.window, $ = s => w.document.querySelector(s), E = s => w.__t(s);
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

(async () => {
  await wait(300);
  const nm = $('#nm'); nm.value = 'Богдан'; nm.dispatchEvent(new w.Event('input', { bubbles: true }));
  click($('#ladd'));
  click($('#lstart'));
  await wait(400);
  ok(E('S.g.ph') === 'play', 'local game started with ' + E('S.g.seats.length') + ' players');
  // Too many cards at the end of the turn: pop-up for the player
  E(`(()=>{const g=S.g;g.cur=0;g.cb=null;g.st='end';g.last={r:'loot'};const s=g.seats[0];s.hd=[];for(const id of S.td.splice(0,8))s.hd.push(id);viewSeat=0;pub()})()`);
  await wait(150);
  ok($('#hn').hidden, 'no pop-up on its own when the hand is over the limit');
  const endB = () => w.document.querySelector('[data-a=\'{"t":"end"}\']');
  ok(!!endB() && endB().classList.contains('off'), 'end-turn button looks inactive');
  click(endB()); await wait(50);
  ok(!$('#hn').hidden, 'pop-up shows after pressing «Завершити хід» with too many cards');
  ok(E('S.g.cur') === 0 && E('S.g.st') === 'end', 'turn did not end');
  ok(/Не можна завершити хід/.test($('#hnh').textContent) && /8 карт, а можна лише 5/.test($('#hnt').textContent) && /Позбудься 3/.test($('#hnt').textContent), 'pop-up says why: ' + $('#hnt').textContent);
    ok(/забагато карт/.test(E('A(0,{t:"end"})') || ''), 'engine still refuses to end the turn');
  click($('#hnx')); ok($('#hn').hidden, '«Зрозуміло» closes the pop-up');
  E(`pub()`); await wait(100); ok($('#hn').hidden, 'pop-up stays closed while nothing changes');
  E(`(()=>{const s=S.g.seats[0];const x=s.hd.pop();discard(x);pub()})()`); await wait(100);
  ok($('#hn').hidden, 'pop-up does not come back by itself after a discard');
  click(endB()); await wait(50);
  ok(!$('#hn').hidden && /Позбудься 2/.test($('#hnt').textContent), 'pressing again shows the new count: ' + $('#hnt').textContent);
  E(`(()=>{const s=S.g.seats[0];while(s.hd.length>5)discard(s.hd.pop());pub()})()`); await wait(100);
  ok($('#hn').hidden, 'pop-up hides once the hand fits');
  ok(!!endB() && !endB().classList.contains('off'), 'end-turn button is active');
  // Other players see why the turn waits
  E(`(()=>{const s=S.g.seats[0];for(const id of S.td.splice(0,3))s.hd.push(id);viewSeat=1;pub()})()`); await wait(100);
  const ctr = (w.document.querySelector('.center') || {}).textContent || '';
  if (E('me') === 1) ok(/не може завершити хід: у руці забагато карт \(8 з 5\)/.test(ctr), 'others see that the turn waits on the player: ' + ctr.slice(0, 120));
  else console.log('skip others view: me=' + E('me'));
  // Help offer cooldown
  E(`(()=>{const g=S.g;for(const s of g.seats){s.hd=[];s.eq=[];s.lv=1}g.cur=0;g.st='start';g.cb=null;fightStart(T_=(EFF.findIndex(c=>c.k&&c.t==='m'&&c.lv>=8)+1)*10);S.rdyAt=0;S.oc={}})()`);
  ok(E('S.g.st') === 'fight', 'fight started');
  ok(E('A(1,{t:"offer",q:1})') === undefined, 'first help offer goes through');
  const r2 = E('A(1,{t:"offer",q:0})');
  ok(/через 1[45] с/.test(r2 || ''), 'second offer right away is refused: ' + r2);
  ok(E('S.g.cb.oq[1]') === 1, 'price stays as offered');
  E('S.oc[1]-=15100');
  ok(E('A(1,{t:"offer",q:0})') === undefined && E('S.g.cb.oq[1]') === 0, 'after 15 s a new offer is allowed');
  // UI: buttons disabled with a countdown
  E('offAt[1]=Date.now();viewSeat=1;pub()'); await wait(100);
  if (E('me') === 1) {
    const btns = [...w.document.querySelectorAll('.offer button')];
    ok(btns.length > 0 && btns.every(b => b.disabled), 'offer buttons are disabled during the cooldown (' + btns.length + ')');
    ok(/Наступна пропозиція через 1[45] с/.test((w.document.querySelector('.offer .ocd') || {}).textContent || ''), 'countdown text shows');
    E('offAt[1]=Date.now()-16000'); await wait(1200);
    const b2 = [...w.document.querySelectorAll('.offer button')];
    ok(b2.length > 0 && b2.some(b => !b.disabled) && !w.document.querySelector('.offer .ocd'), 'buttons come back when the cooldown ends');
  } else console.log('skip offer UI: me=' + E('me'));
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log(fails ? fails + ' FAILED' : 'all passed');
  process.exit(fails ? 1 : 0);
})();
