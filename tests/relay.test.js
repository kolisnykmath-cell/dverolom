// Players whose direct (WebRTC) connection never opens join through the relay channel.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const FakePeer = require('./fakepeer'), FakeMqtt = require('./fakemqtt');
const shim = fs.readFileSync(path.join(__dirname, '..', 'web', 'claude-shim.js'), 'utf8')
  .replace('var RTC_WAIT = 6000', 'var RTC_WAIT = 300').replace('var HB = 8000, DEAD = 30000', 'var HB = 200, DEAD = 900');
FakeMqtt.setup(['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt']);
FakeMqtt.down.add('wss://broker.hivemq.com:8884/mqtt'); // one broker unreachable
function page() {
  const win = { Peer: FakePeer, setTimeout, clearTimeout, setInterval, clearInterval, console, Promise, DVEROLOM_NET: { mqtt: FakeMqtt } };
  win.window = win; vm.createContext(win); vm.runInContext(shim, win); return win;
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const pages = [page(), page(), page()];
  const rooms = await Promise.all(pages.map(p => p.claude.use('room')));
  const seen = [[], [], []], T = [];
  T[0] = await rooms[0].join('dv-wxyz');
  T[0].onPeers(ch => seen[0] = ch.peers);
  await T[0].presence({ uid: 'u0', host: 1, g: { rv: 1 } });
  await wait(100);
  FakePeer.noRtc = true; // friends on other networks
  const t0 = Date.now();
  [T[1], T[2]] = await Promise.all([1, 2].map(i => rooms[i].join('dv-wxyz')));
  ok(Date.now() - t0 < 3000, 'friends joined through the relay after the direct attempt timed out');
  for (const i of [1, 2]) { T[i].onPeers(ch => seen[i] = ch.peers); await T[i].presence({ uid: 'u' + i, acts: [] }); }
  await wait(200);
  ok(!!T[1].up && !!T[1].up.relay, 'friend uses the relay channel');
  for (let i = 0; i < 3; i++) {
    const u = seen[i].map(p => p.presence.uid).sort().join(',');
    ok(u === 'u0,u1,u2', `player ${i} sees all three (${u})`);
    ok(seen[i].filter(p => p.isMe).length === 1, `player ${i} is marked as self once`);
  }
  await T[0].presence({ g: { rv: 2 } }); await T[2].presence({ acts: [{ n: 1 }] }); await wait(150);
  ok(seen[1].find(p => p.presence.host).presence.g.rv === 2, 'host move reaches relay friend');
  ok(seen[0].find(p => p.presence.uid === 'u2').presence.acts.length === 1, 'relay friend action reaches host');
  await wait(1500);
  ok(seen[1].length === 3 && seen[0].length === 3, 'heartbeats keep everyone at the table');
  T[2].leave(); await wait(150);
  ok(seen[0].length === 2 && seen[1].length === 2, 'relay friend leaving is seen by others');
  await T[0].leave(); await wait(2500);
  ok(T[1].hub, 'remaining friend takes over the table');
  ok(seen[1].length === 1, 'and sees only himself');
  T[1].leave();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
