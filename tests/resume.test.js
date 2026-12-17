// Closing the tab and opening the site again puts you back at the same table:
// first the friend's tab, then the host's tab. Run: NODE_PATH=... node tests/resume.test.js
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const FakePeer = require('./fakepeer');
const ROOT = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
// RELAY=1: the friend's direct connection never opens, so the whole game runs over the relay channel
const RELAY = !!process.env.RELAY;
const FakeMqtt = require('./fakemqtt');
FakeMqtt.setup(['wss://public.cloud.shiftr.io', 'wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt']);
let shim = fs.readFileSync(path.join(ROOT, 'web', 'claude-shim.js'), 'utf8');
if (RELAY) shim = shim.replace('var RTC_WAIT = 6000', 'var RTC_WAIT = 200');
html = html.replace(/<link[^>]*fonts[^>]*>/g, '')
  .replace('<script src="web/peerjs.min.js"></script>', '')
  .replace(/<script type="module" src="web\/account\.js[^"]*"><\/script>/, '')
  .replace(/<script src="web\/claude-shim\.js[^"]*"><\/script>/, () => '<script>' + shim + '</script>');

let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));

function open(name, seed) {
  const errs = [], vc = new VirtualConsole(), peers = [], mq = [];
  vc.on('jsdomError', e => errs.push(String(e.message || e)));
  class P extends FakePeer { constructor(...a) { super(...a); peers.push(this); } }
  const dom = new JSDOM(html, {
    url: 'https://example.test/dverolom/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      for (const [k, v] of Object.entries(seed || {})) w.localStorage.setItem(k, v);
      w.Peer = P; w.DVEROLOM_NET = { mqtt: { connect: (u, o) => { const c = FakeMqtt.connect(u, o); mq.push(c); return c; } } };
      w.HTMLElement.prototype.scrollIntoView = function () {}; w.scrollTo = () => {};
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.Element.prototype.animate = function () { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; };
    }
  });
  const w = dom.window;
  return { w, errs, name, $: s => w.document.querySelector(s),
    close() { const st = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); st[k] = w.localStorage.getItem(k); }
      peers.forEach(p => p.destroy()); mq.forEach(c => c.kill()); w.close(); return st; } };
}
function click(p, el) { el.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true })); }
function type(p, sel, v) { const e = p.$(sel); e.value = v; e.dispatchEvent(new p.w.Event('input', { bubbles: true })); }
const hand = P => P.w.document.querySelectorAll('#hand [data-card]').length;
const inGame = P => !P.$('#game').hidden;
(async () => {
  let A = open('A'), B = open('B');
  await wait(300);
  type(A, '#nm', 'Богдан'); click(A, A.$('#create'));
  await wait(400);
  const code = (A.$('#where').textContent.match(/Стіл ([A-Z]{4})/) || [])[1];
  type(B, '#nm', 'Дівчина'); B.$('#code').value = code;
  B.$('#joinf').dispatchEvent(new B.w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(800);
  click(A, A.$('[data-a=\'{"t":"start"}\']'));
  await wait(900);
  const h0 = hand(B);
  ok(h0 > 0, 'friend has a hand of ' + h0);
  // the friend closes the tab and opens the site again
  const sB = B.close(); await wait(400);
  B = open('B2', sB); await wait(2500);
  ok(inGame(B), 'friend is back in the game without pressing anything');
  ok(hand(B) === h0, 'friend got the same seat and hand back: ' + hand(B));
  ok(/Богдан/.test(B.$('#tbl').textContent), 'friend sees the host again');
  // the host closes the tab and opens the site again
  const seats0 = A.$('#tbl').textContent.replace(/\s+/g, ' ').slice(0, 40);
  const sA = A.close(); await wait(400);
  A = open('A2', sA); await wait(2500);
  ok(inGame(A), 'host is back at the table without pressing anything');
  ok(/Дівчина/.test(A.$('#tbl').textContent), 'host sees the friend again');
  ok(hand(B) === h0 && hand(A) > 0, 'both still hold their cards');
  // a move still goes through after both came back
  let moved = false;
  for (const P of [A, B]) {
    const el = [...P.w.document.querySelectorAll('#tbl [data-a]')].find(x => /"t":"kick"/.test(x.dataset.a));
    if (el) { click(P, el); moved = P.name; break; }
  }
  await wait(1500);
  const stA = A.$('#stage').textContent.replace(/\s+/g, ' ').slice(0, 30), stB = B.$('#stage').textContent.replace(/\s+/g, ' ').slice(0, 30);
  ok(moved && !/Відчинити двері/.test(stA), 'after both returned, ' + moved + ' opened a door: ' + stA);
  ok(stA === stB, 'both see the same stage: ' + stB);
  // leaving on purpose does not pull you back next time
  click(B, B.$('#exit')); await wait(300);
  const sB2 = B.close(); B = open('B3', sB2); await wait(2000);
  ok(!inGame(B), 'after "leave the table" the next visit starts at the menu');
  ok(![A, B].some(P => P.errs.length), 'no page errors ' + A.errs.concat(B.errs).join(' | ').slice(0, 200));
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
