// Google sign-in and "Мій кабінет": web/account.js with a fake Firebase.
// A finished game is saved once for each signed-in player, with that player's own place.
const path = require('path'), fs = require('fs');
const src = fs.readFileSync(path.join(__dirname, 'game.test.js'), 'utf8');
const head = src.slice(0, src.indexOf('(async () => {'));
const acc = fs.readFileSync(path.join(__dirname, '..', 'web', 'account.js'), 'utf8')
  .replace(/^import CFG from .*$/m, "const CFG={projectId:'test'};");
// fake Firebase: one in-memory database per browser, rules like firestore.rules (no overwrite)
const mock = uid => `(function(){const DB={};window.__DB=DB;return{cb:null,me:null,
  onUser(cb){this.cb=cb;cb(this.me)},
  async signIn(){this.me={uid:${JSON.stringify(uid)},name:${JSON.stringify(uid)},photo:''};this.cb(this.me)},
  async signOut(){this.me=null;this.cb(null)},
  async save(u,id,r){const k=u+'/'+id;if(DB[k])throw{code:'permission-denied'};DB[k]=JSON.parse(JSON.stringify(r))},
  async list(u){return Object.entries(DB).filter(([k])=>k.startsWith(u+'/')).map(([k,d])=>Object.assign({id:k.split('/')[1]},d)).sort((a,b)=>b.ts-a.ts)}}})()`;
eval(head + `
const base = html.split('botTick()}catch(e){}},350);').join('botTick()}catch(e){}},350);window.__t=c=>eval(c);')
  .replace(/<script type="module" src="web\\/account\\.js[^"]*"><\\/script>/, '');
function openAs(name, uid, net) {
  html = base.replace('</body>', () => '<script>window.__fbMock=' + mock(uid) + ';</script><script>{' + acc + '\\n}</script></body>');
  return open(name, net);
}
const docs = p => Object.values(p.w.__DB || {});
(async () => {
  ok(/<script type="module" src="web\\/account\\.js/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), 'site page loads web/account.js');
  // ---- one device: game ends before signing in, then sign in saves it ----
  const L = openAs('L', 'u1', false);
  await wait(300);
  const btn = () => L.$('#bAcc');
  ok(!!btn() && /Увійти через Google/.test(btn().textContent), 'header shows "Увійти через Google"');
  ok(btn() && btn().parentNode === L.$('header.top'), 'the button sits in the header');
  type(L, '#nm', 'Богдан');
  click(L, L.$('[data-x="lstart"]') || L.$('#lstart'));
  await wait(400);
  ok(L.$('#game') && !L.$('#game').hidden, 'one-device game started');
  L.w.__t("S.g.seats[0].lv=10;S.g.seats[1].lv=6;S.g.ph='over';S.g.win=0;pub()");
  await wait(300);
  ok(/Увійди через Google/.test(L.$('#toast').textContent), 'not signed in: toast asks to sign in to keep the game: ' + L.$('#toast').textContent);
  ok(docs(L).length === 0, 'nothing saved before sign-in');
  L.w.__t("leave()"); await wait(300);
  click(L, btn()); await wait(400);
  ok(/Мій кабінет/.test(btn().textContent), 'after sign-in the button says "Мій кабінет"');
  let d = docs(L);
  ok(d.length === 1 && d[0].place === 1 && d[0].won === true && d[0].of === 2 && d[0].mode === 'local', 'the finished game was saved after sign-in: ' + JSON.stringify(d[0] && { place: d[0].place, won: d[0].won, of: d[0].of, mode: d[0].mode }));
  ok(d[0] && d[0].players.length === 2 && d[0].players[0].me && d[0].players[0].lv === 10, 'players and my level are saved');
  // ---- cabinet ----
  click(L, btn()); await wait(300);
  const cab = L.$('#accv');
  ok(cab && !cab.hidden && /Мій кабінет/.test(cab.textContent), 'cabinet opens');
  ok(/Перемога!/.test(cab.textContent) && /1 з 2/.test(cab.textContent), 'cabinet lists the win, 1 of 2: ' + cab.textContent.replace(/\\s+/g, ' ').slice(0, 200));
  ok(/1\\s*гра/.test(cab.textContent), 'stats count one game');
  click(L, cab.querySelector('[data-acc="close"]')); await wait(100);
  ok(cab.hidden, 'cabinet closes');
  // ---- signed in: next game is saved by itself, once ----
  type(L, '#nm', 'Богдан');
  click(L, L.$('[data-x="lstart"]') || L.$('#lstart'));
  await wait(400);
  L.w.__t("S.g.seats[0].lv=7;S.g.seats[1].lv=10;S.g.ph='over';S.g.win=1;pub();pub();pub()");
  await wait(400);
  d = docs(L);
  ok(d.length === 2, 'second game saved, no duplicates: ' + d.length);
  ok(d.some(x => x.place === 2 && x.won === false), 'second game: place 2, not a win');
  ok(/Гру збережено в кабінеті/.test(L.$('#toast').textContent), 'toast: game saved');
  // ---- online: host and friend each save their own place ----
  const A = openAs('A', 'host', true), B = openAs('B', 'friend', true);
  await wait(300);
  click(A, A.$('#bAcc')); click(B, B.$('#bAcc')); await wait(300);
  type(A, '#nm', 'Богдан'); click(A, A.$('#create'));
  await wait(400);
  const code = (A.$('#where').textContent.match(/Стіл ([A-Z]{4})/) || [])[1];
  type(B, '#nm', 'Оля'); B.$('#code').value = code;
  B.$('#joinf').dispatchEvent(new B.w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(800);
  click(A, A.$('[data-a=\\'{"t":"start"}\\']'));
  await wait(800);
  A.w.__t("S.g.seats.forEach((s,i)=>s.lv=s.u===ME?10:4);S.g.win=S.g.seats.findIndex(s=>s.u===ME);S.g.ph='over';pub()");
  await wait(1200);
  const a = docs(A), b = docs(B);
  ok(a.length === 1 && a[0].place === 1 && a[0].mode === 'online' && a[0].code === code, 'host saved 1st place at table ' + code + ': ' + JSON.stringify(a.map(x => x.place)));
  ok(b.length === 1 && b[0].place === 2 && !b[0].won && b[0].winner === 'Богдан', 'friend saved own 2nd place: ' + JSON.stringify(b.map(x => [x.place, x.winner])));
  const errs = [...L.errs, ...A.errs, ...B.errs].filter(e => !/Could not parse CSS|Not implemented/.test(e));
  ok(!errs.length, 'no page errors: ' + errs.slice(0, 3).join(' | '));
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();`);
