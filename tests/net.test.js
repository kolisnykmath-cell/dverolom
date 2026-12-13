// Adapter test: three players at one table, presence reaches everyone,
// and the table survives when the relaying browser leaves.
// Run: NODE_PATH=<dir with jsdom> node tests/net.test.js  (jsdom not needed here)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const FakePeer = require('./fakepeer');
const shim = fs.readFileSync(path.join(__dirname, '..', 'web', 'claude-shim.js'), 'utf8');

function page() {
  const win = { Peer: FakePeer, setTimeout, clearTimeout, setInterval, clearInterval, console, Promise, DVEROLOM_NET: { mqtt: require('./fakemqtt') } };
  win.window = win; vm.createContext(win); vm.runInContext(shim, win); return win;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  const pages = [page(), page(), page()];
  const rooms = await Promise.all(pages.map(p => p.claude.use('room')));
  ok(rooms.every(Boolean), 'room is available on the site');
  ok((await pages[0].claude.use('db')) === null, 'db is null, so the game falls back to localStorage');
  const seen = [[], [], []];
  const T = [];
  for (let i = 0; i < 3; i++) {
    T[i] = await rooms[i].join('dv-abcd');
    T[i].onPeers(ch => { seen[i] = ch.peers; });
    await T[i].presence({ uid: 'u' + i, nm: 'P' + i, acts: [] });
    await wait(30);
  }
  await wait(100);
  ok(T[0].hub && !T[1].hub && !T[2].hub, 'first browser relays, others connect to it');
  for (let i = 0; i < 3; i++) {
    const u = seen[i].map(p => p.presence.uid).sort().join(',');
    ok(u === 'u0,u1,u2', `player ${i} sees all three (${u})`);
    ok(seen[i].filter(p => p.isMe).length === 1 && seen[i].find(p => p.isMe).presence.uid === 'u' + i, `player ${i} is marked as self once`);
  }
  // host-style partial update keeps earlier fields
  await T[1].presence({ host: 1, g: { code: 'ABCD', rv: 7 } });
  await wait(60);
  const h = seen[2].find(p => p.presence.host);
  ok(h && h.presence.uid === 'u1' && h.presence.g.rv === 7, 'partial presence update merges and reaches others');
  // the relaying browser leaves
  await T[0].leave();
  await wait(3000);
  const hubs = [T[1], T[2]].filter(t => t.hub).length;
  ok(hubs === 1, 'one of the remaining browsers took over relaying');
  for (const i of [1, 2]) {
    const u = seen[i].map(p => p.presence.uid).sort().join(',');
    ok(u === 'u1,u2', `after leave, player ${i} sees u1,u2 (${u})`);
  }
  const h2 = seen[2].find(p => p.presence.host);
  ok(h2 && h2.presence.g.rv === 7, 'game host state survives the relay change');
  // a separate table code is isolated
  const other = await rooms[0].join('dv-zzzz');
  let os = []; other.onPeers(ch => os = ch.peers); await other.presence({ uid: 'x' }); await wait(50);
  ok(os.length === 1, 'another table code is a separate table');
  [T[1], T[2], other].forEach(t => t.leave());
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
