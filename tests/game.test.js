// Whole-page test: the built index.html runs in two simulated browsers
// (jsdom), one creates a table, the other joins by code, the game starts
// and moves are seen on both sides. Also: a one-device game with bots,
// with no network at all.
// Run: NODE_PATH=/path/to/node_modules node tests/game.test.js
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

function open(name, withNet) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errs.push(String(e.message || e)));
  vc.on('error', e => errs.push(String(e)));
  const dom = new JSDOM(html, {
    url: 'https://example.test/dverolom/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      if (withNet) { w.Peer = FakePeer; w.DVEROLOM_NET = { mqtt: FakeMqtt }; }
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.scrollTo = () => {};
      w.TextEncoder = TextEncoder; w.Element.prototype.animate = function () { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; }; w.TextDecoder = TextDecoder;
    }
  });
  const w = dom.window;
  return { w, errs, $: s => w.document.querySelector(s), name };
}
function click(p, el) { el.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true })); }
function type(p, sel, v) { const e = p.$(sel); e.value = v; e.dispatchEvent(new p.w.Event('input', { bubbles: true })); }

(async () => {
  // ---- two browsers, one table ----
  const A = open('A', true), B = open('B', true);
  await wait(300);
  ok(!A.$('#create').disabled, 'site: "create table" button is enabled');
  ok(!/Claude/.test(A.$('#net').textContent), 'home page does not ask to open Claude: ' + A.$('#net').textContent);
  type(A, '#nm', 'Богдан'); click(A, A.$('#create'));
  await wait(400);
  const code = (A.$('#where').textContent.match(/Стіл ([A-Z]{4})/) || [])[1];
  ok(!!code, 'host sees table code ' + code);
  if (RELAY) FakePeer.noRtc = true;
  type(B, '#nm', 'Друг'); B.$('#code').value = code;
  B.$('#joinf').dispatchEvent(new B.w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(800);
  ok(/Друг/.test(A.$('#tbl').textContent), 'host sees the friend at the table');
  ok(/Богдан/.test(B.$('#tbl').textContent), 'friend sees the host at the table');
  const start = A.$('[data-a=\'{"t":"start"}\']');
  ok(!!start, 'host has "start game" button');
  if (start) click(A, start);
  await wait(800);
  const tA = A.$('#tbl').textContent, tB = B.$('#tbl').textContent;
  ok(!/Чекаємо, поки ведучий почне гру/.test(tB), 'friend left the lobby after the host started');
  const cards = B.w.document.querySelectorAll('#hand [data-card]').length;
  ok(cards > 0, 'friend got a hand of ' + cards + ' cards');
  // chat and emoji reactions travel between browsers
  click(B, B.$('#bChat'));
  B.$('#chi').value = 'Привіт зі столу!';
  B.$('#chf').dispatchEvent(new B.w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(900);
  ok(/Привіт зі столу!/.test(A.$('#tbl').textContent), 'host sees the friend\'s chat message over the table');
  ok(/1/.test(A.$('#chc').textContent) && !A.$('#chc').hidden, 'host gets an unread chat badge');
  click(A, A.$('#bChat'));
  ok(/Друг/.test(A.$('#chl').textContent) && /Привіт зі столу!/.test(A.$('#chl').textContent), 'host chat panel lists the message with the sender');
  const ej = A.$('#hand .emos.ej button');
  ok(!!ej, 'emoji buttons are in the hand bar');
  if (ej) click(A, ej);
  await wait(900);
  ok(!!B.$('.bub.ej'), 'friend sees the host\'s emoji over the host avatar');
  // whoever's turn it is makes a move; both browsers then show the same stage
  const stage = P => (P.$('#stage') || {}).textContent || '';
  const st0 = stage(B);
  let moved = '';
  for (const P of [A, B]) {
    const acts = [...P.w.document.querySelectorAll('#tbl [data-a]')].map(x => x.dataset.a);
    const a = acts.find(x => /"t":"(door|kick|open)"/.test(x)) ;
    if (a) { moved = P.name + ' ' + a; click(P, P.w.document.querySelector(`#tbl [data-a='${a}']`)); break; }
  }
  await wait(2600);
  ok(!!moved, 'current player had a door button: ' + moved);
  ok(stage(B) !== st0 && stage(A).replace(/\s+/g,' ').slice(0,60) === stage(B).replace(/\s+/g,' ').slice(0,60), 'after the move both see the same stage: ' + stage(B).replace(/\s+/g,' ').slice(0, 80));
  // play on for a while: whoever can act presses a turn button
  const log0 = B.$('#tbl').textContent;
  let byFriend = 0;
  for (let k = 0; k < 40; k++) {
    for (const P of [A, B]) {
      const acts = [...P.w.document.querySelectorAll('#tbl [data-a],#sheet [data-a]')].map(x => x.dataset.a)
        .filter(x => /"t":"(kick|fight|run|loot|end|trouble|pass|lvup)"/.test(x));
      if (!acts.length) continue;
      const a = acts[0];
      const el = [...P.w.document.querySelectorAll('[data-a]')].find(x => x.dataset.a === a);
      if (el) { click(P, el); if (P === B) byFriend++; }
    }
    await wait(450);
  }
  await wait(2500);
  ok(byFriend > 0, 'friend pressed ' + byFriend + ' turn buttons over the network');
  const sA = (A.$('#where').textContent + '|' + A.$('#stage').textContent).replace(/\s+/g, ' ');
  const sB = (B.$('#where').textContent + '|' + B.$('#stage').textContent).replace(/\s+/g, ' ');
  ok(sA.split('|')[1].slice(0, 50) === sB.split('|')[1].slice(0, 50), 'after many moves both browsers still agree: ' + sB.slice(0, 90));
  // the friend refreshes: table code join again works
  const errsNet = A.errs.concat(B.errs).filter(e => !/Not implemented|AudioContext|matchMedia/.test(e));
  ok(errsNet.length === 0, 'no page errors (' + errsNet.slice(0, 3).join(' | ') + ')');
  A.w.close(); B.w.close(); FakePeer.reset();

  // ---- one device, bots, no network ----
  const L = open('L', false);
  await wait(300);
  ok(/потрібен інтернет/.test(L.$('#net').textContent), 'without network the page says so and offers one-device play');
  type(L, '#nm', 'Богдан');
  click(L, L.$('#lbot')); click(L, L.$('#lbot'));
  click(L, L.$('#lstart'));
  await wait(500);
  ok(L.w.document.querySelectorAll('#hand [data-card]').length > 0, 'one-device game started with bots, hand is dealt');
  await wait(3000);
  const errsL = L.errs.filter(e => !/Not implemented|AudioContext|matchMedia/.test(e));
  ok(errsL.length === 0, 'no page errors in one-device game (' + errsL.slice(0, 3).join(' | ') + ')');
  L.w.close();
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
