// Google sign-in, nick, cabinet, friends, invites, invite link and XP: web/account.js with a fake Firebase.
// The fake keeps one shared database for all browsers and follows firestore.rules in the parts the page relies on
// (the rules themselves are checked on the Firestore emulator by tests/rules.emu.mjs).
const path = require('path'), fs = require('fs');
const src = fs.readFileSync(path.join(__dirname, 'game.test.js'), 'utf8');
const head = src.slice(0, src.indexOf('(async () => {'))
  .replace("url: 'https://example.test/dverolom/'", "url: globalThis.__URL || 'https://example.test/dverolom/'")
  .replace('beforeParse(w) {', 'beforeParse(w) { w.__SH = globalThis.__SH;');
const acc = fs.readFileSync(path.join(__dirname, '..', 'web', 'account.js'), 'utf8')
  .replace(/^const VER = .*$/m, "const VER='';")
  .replace(/^const CFG = .*$/m, "const CFG={projectId:'test'};");
globalThis.__SH = { players: {}, nicks: {}, games: {}, friends: {}, reqs: {}, inv: {}, matches: {}, ok: {}, claims: {} };
const mock = (uid, gname) => `(function(){const S=window.__SH,deny=()=>{throw{code:'permission-denied'}},cp=o=>o&&JSON.parse(JSON.stringify(o)),k=(...a)=>a.join('/');
  return{cb:null,me:null,
  onUser(cb){this.cb=cb;cb(this.me)},
  async signIn(){this.me={uid:${JSON.stringify(uid)},name:${JSON.stringify(gname)},photo:''};this.cb(this.me)},
  async signOut(){this.me=null;this.cb(null)},
  async save(u,id,r){if(S.games[k(u,id)])deny();S.games[k(u,id)]=cp(r)},
  async list(u){return Object.entries(S.games).filter(([x])=>x.startsWith(u+'/')).map(([x,d])=>Object.assign({id:x.split('/')[1]},d)).sort((a,b)=>b.ts-a.ts)},
  async profile(u){return cp(S.players[u])||null},
  async nickOwner(n){const x=S.nicks[n.trim().toLowerCase()];return x?x.uid:null},
  async createProfile(u,n){const l=n.toLowerCase();if(S.nicks[l]||S.players[u])deny();S.nicks[l]={uid:u};S.players[u]={nick:n,nk:l,xp:0,wins:0,last:Date.now(),lastMid:''}},
  async setNick(u,o,n){const l=n.toLowerCase();if(S.nicks[l]&&S.nicks[l].uid!==u)deny();if(l!==o.toLowerCase())delete S.nicks[o.toLowerCase()];S.nicks[l]={uid:u};S.players[u].nick=n;S.players[u].nk=l},
  async top(n){return Object.entries(S.players).map(([u,p])=>Object.assign({uid:u},cp(p))).sort((a,b)=>b.xp-a.xp).slice(0,n)},
  async reqSend(to,me,nick){if(!S.players[to]||S.players[me].nick!==nick)deny();S.reqs[k(to,me)]={nick,ts:Date.now()}},
  async reqsIn(u){return Object.entries(S.reqs).filter(([x])=>x.startsWith(u+'/')).map(([x,d])=>Object.assign({uid:x.split('/')[1]},d))},
  async reqOut(to,me){return!!S.reqs[k(to,me)]},
  async reqAccept(me,f){if(!S.reqs[k(me,f)])deny();S.friends[k(me,f)]=1;S.friends[k(f,me)]=1;delete S.reqs[k(me,f)]},
  async reqDecline(me,f){delete S.reqs[k(me,f)]},
  async friends(u){return Object.keys(S.friends).filter(x=>x.startsWith(u+'/')).map(x=>x.split('/')[1])},
  async unfriend(me,f){delete S.friends[k(me,f)];delete S.friends[k(f,me)]},
  async invSend(to,me,code,nick){if(!S.friends[k(to,me)])deny();S.inv[k(to,me)]={code,nick,ts:Date.now()}},
  async invsIn(u){return Object.entries(S.inv).filter(([x])=>x.startsWith(u+'/')).map(([x,d])=>Object.assign({uid:x.split('/')[1]},d))},
  async invDel(me,f){delete S.inv[k(me,f)]},
  async matchCreate(mid,players,winner,me){if(S.matches[mid]||!players.includes(me)||!players.includes(winner))deny();S.matches[mid]={players:players.slice(),winner,by:me}},
  async match(mid){return cp(S.matches[mid])||null},
  async okWrite(mid,me){const m=S.matches[mid];if(!m||!m.players.includes(me)||m.winner===me||S.ok[k(mid,me)])deny();S.ok[k(mid,me)]=1},
  async okHas(mid,u){return!!S.ok[k(mid,u)]},
  async claimed(me,mid){return!!S.claims[k(me,mid)]},
  async claim(me,mid,by){const m=S.matches[mid],p=S.players[me];if(!m||m.winner!==me||!S.ok[k(mid,by)]||by===me||S.claims[k(me,mid)])deny();S.claims[k(me,mid)]={by};p.xp+=100;p.wins+=1;p.lastMid=mid;return{xp:p.xp,wins:p.wins}}}})()`;
eval(head + `
const base = html.split('botTick()}catch(e){}},350);').join('botTick()}catch(e){}},350);window.__t=c=>eval(c);')
  .replace(/<script type="module" src="web\\/account\\.js[^"]*"><\\/script>/, '');
function openAs(name, uid, gname, net, url) {
  globalThis.__URL = url;
  html = base.replace('</body>', () => '<script>window.__fbMock=' + mock(uid, gname || uid) + ';</script><script>{' + acc + '\\n}</script></body>');
  const p = open(name, net);
  globalThis.__URL = undefined;
  return p;
}
const SH = globalThis.__SH;
const docs = uid => Object.entries(SH.games).filter(([k]) => k.startsWith(uid + '/')).map(([, d]) => d);
const txt = el => el ? el.textContent.replace(/\\s+/g, ' ').trim() : '';
async function setNick(P, nick) {
  const i = P.$('#accNick'); ok(!!i && !P.$('#accg').hidden, P.name + ': nick window is open');
  if (!i) return;
  i.value = nick; click(P, P.$('[data-g="nick"]')); await wait(300);
}
(async () => {
  ok(/<script type="module" src="web\\/account\\.js/.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), 'site page loads web/account.js');
  // ---- one device: no sign-in needed; the game is saved after signing in ----
  const L = openAs('L', 'u1', 'Богдан Колісник', false);
  await wait(300);
  const btn = () => L.$('#bAcc');
  ok(!!btn() && /Увійти через Google/.test(btn().textContent), 'header shows "Увійти через Google"');
  ok(btn() && btn().parentNode === L.$('header.top') && !!L.$('#bTop'), 'sign-in and leaders buttons sit in the header');
  ok(!L.$('#accNote').hidden && /увійди через Google/.test(L.$('#accNote').textContent), 'friends panel says that playing with friends needs sign-in');
  type(L, '#nm', 'Богдан');
  click(L, L.$('#lstart'));
  await wait(400);
  ok(L.$('#game') && !L.$('#game').hidden, 'one-device game starts without signing in');
  L.w.__t("S.g.seats[0].lv=10;S.g.seats[1].lv=6;S.g.ph='over';S.g.win=0;pub()");
  await wait(300);
  ok(/Увійди через Google/.test(L.$('#toast').textContent), 'not signed in: toast asks to sign in to keep the game');
  L.w.__t("leave()"); await wait(300);
  click(L, btn()); await wait(400);
  ok(L.$('#accNick') && L.$('#accNick').value === 'Богдан', 'first sign-in asks for a nick, suggests the first name: ' + (L.$('#accNick') || {}).value);
  L.$('#accNick').value = 'Я'; click(L, L.$('[data-g="nick"]')); await wait(100);
  ok(/хоча б з 3/.test(txt(L.$('#accNe'))), 'too short nick is refused: ' + txt(L.$('#accNe')));
  await setNick(L, 'Богдан');
  ok(L.$('#accg').hidden && SH.players.u1 && SH.players.u1.nick === 'Богдан', 'nick saved to the profile');
  ok(/Богдан/.test(btn().textContent) && /1/.test(txt(btn().querySelector('.lv'))), 'header button shows the nick and level 1: ' + txt(btn()));
  ok(L.$('#nm').readOnly && L.$('#nm').value === 'Богдан', 'character name follows the nick');
  ok(L.$('#accNote').hidden, 'sign-in note is gone');
  let d = docs('u1');
  ok(d.length === 1 && d[0].won && d[0].mode === 'local', 'the finished game was saved after sign-in');
  click(L, btn()); await wait(300);
  const cab = L.$('#accv');
  ok(!cab.hidden && /Рівень 1/.test(cab.textContent) && /До рівня 2: ще 100/.test(cab.textContent), 'cabinet shows level 1 and XP to level 2: ' + txt(cab.querySelector('.acclv')));
  ok(/Перемога!/.test(cab.textContent), 'cabinet lists the game');
  click(L, cab.querySelector('[data-acc="nick"]')); await wait(100);
  await setNick(L, 'Дверолом');
  ok(SH.players.u1.nick === 'Дверолом' && !SH.nicks['богдан'] && SH.nicks['дверолом'], 'nick changed in the cabinet, old one freed');
  ok(L.$('#nm').value === 'Дверолом', 'character name follows the new nick');
  click(L, cab.querySelector('[data-acc="close"]')); await wait(100);
  // a second account cannot take the same nick
  const M = openAs('M', 'u9', 'Дверолом', false);
  await wait(300);
  click(M, M.$('#bAcc')); await wait(300);
  M.$('#accNick').value = 'ДВЕРОЛОМ'; click(M, M.$('[data-g="nick"]')); await wait(300);
  ok(/уже зайнятий/.test(txt(M.$('#accNe'))), 'a taken nick is refused: ' + txt(M.$('#accNe')));
  click(M, M.$('[data-g="no"]')); M.w.close();
  L.w.close();

  // ---- online: creating a table needs sign-in; the friend joins by invite link ----
  const A = openAs('A', 'ua', 'Оля Петренко', true);
  await wait(300);
  click(A, A.$('#create')); await wait(300);
  ok(!A.$('#accg').hidden && /Увійди, щоб грати з друзями/.test(A.$('#accg').textContent), 'not signed in: "create table" asks to sign in');
  ok(A.$('#game').hidden, 'no table before sign-in');
  click(A, A.$('[data-g="in"]')); await wait(300);
  await setNick(A, 'Оля');
  await wait(500);
  const code = (A.$('#where').textContent.match(/Стіл ([A-Z]{4})/) || [])[1];
  ok(!!code && !A.$('#game').hidden, 'after sign-in and nick the table opens: ' + code);
  ok(A.$('.acclob input') && A.$('.acclob input').value === 'https://example.test/dverolom/?t=' + code, 'lobby shows the invite link: ' + (A.$('.acclob input') || {}).value);
  ok(/Оля/.test(txt(A.$('.lseat'))) && /1/.test(txt(A.$('.lseat .flv'))), 'host seat shows the level badge: ' + txt(A.$('.lseat')));
  const B = openAs('B', 'ub', 'Максим', true, 'https://example.test/dverolom/?t=' + code);
  await wait(500);
  ok(!B.$('#accg').hidden && new RegExp('за столом ' + code).test(B.$('#accg').textContent), 'invite link without sign-in: asks to sign in for table ' + code);
  click(B, B.$('[data-g="in"]')); await wait(300);
  await setNick(B, 'Макс');
  await wait(900);
  ok(!B.$('#game').hidden && /Оля/.test(B.$('#tbl').textContent), 'after sign-in the link takes the friend straight to the table');
  ok(/Макс/.test(A.$('#tbl').textContent), 'host sees the friend at the table');
  ok(!/[?&]t=/.test(B.w.location.search), 'the code is removed from the address after joining');
  const seats = A.w.__t('S.g.seats.map(s=>s.fu+":"+s.fl).join(",")');
  ok(seats === 'ua:1,ub:1', 'seats carry the accounts and levels: ' + seats);
  // friends: Оля adds Макс by nick, Макс accepts
  click(A, A.$('#bAcc')); await wait(300);
  click(A, A.$('[data-tab="friends"]')); await wait(100);
  A.$('#accFn').value = 'макс'; click(A, A.$('[data-acc="add"]')); await wait(300);
  ok(/Запит надіслано: Макс\\./.test(txt(A.$('#accFe'))), 'friend request sent by nick: ' + txt(A.$('#accFe')));
  click(A, A.$('[data-acc="close"]'));
  B.w.__t("leave()"); await wait(300);
  B.w.dispatchEvent(new B.w.Event('online')); // nudge: reload requests
  click(B, B.$('#bAcc')); await wait(400);
  click(B, B.$('[data-tab="friends"]')); await wait(300);
  ok(/Оля/.test(txt(B.$('#accv'))) && !!B.$('[data-fa="ua"]'), 'friend sees the request: ' + txt(B.$('#accBody')).slice(0, 80));
  click(B, B.$('[data-fa="ua"]')); await wait(400);
  ok(SH.friends['ua/ub'] && SH.friends['ub/ua'], 'request accepted: friends on both sides');
  click(B, B.$('[data-acc="close"]'));
  // Оля calls Макс back to her table from the lobby
  A.w.document.dispatchEvent(new A.w.Event('visibilitychange')); await wait(400);
  const call = [...A.w.document.querySelectorAll('[data-accl="inv"]')].find(b => b.dataset.u === 'ub');
  ok(!!call && /Макс/.test(call.textContent), 'lobby has a "call" button for the friend');
  if (call) click(A, call); await wait(300);
  ok(SH.inv['ub/ua'] && SH.inv['ub/ua'].code === code, 'invite written for the friend');
  B.w.__t('void 0'); B.w.document.dispatchEvent(new B.w.Event('visibilitychange')); await wait(400);
  ok(!B.$('#acci').hidden && new RegExp('Оля кличе тебе за стіл ' + code).test(B.$('#acci').textContent), 'friend sees the invite: ' + txt(B.$('#acci')));
  click(B, B.$('[data-ib="go"]')); await wait(900);
  ok(!B.$('#game').hidden && /Оля/.test(B.$('#tbl').textContent) && !SH.inv['ub/ua'], 'the invite takes the friend to the table and is cleared');
  // the game ends: Оля wins; Макс confirms, Оля gets 100 XP
  click(A, A.$('[data-a=\\'{"t":"start"}\\']')); await wait(900);
  A.w.__t("S.g.seats.forEach((s,i)=>s.lv=s.u===ME?10:4);S.g.win=S.g.seats.findIndex(s=>s.u===ME);S.g.ph='over';pub()");
  await wait(6000);
  const mids = Object.keys(SH.matches);
  ok(mids.length === 1 && SH.matches[mids[0]].winner === 'ua' && SH.ok[mids[0] + '/ub'], 'the result is recorded and confirmed by the friend: ' + JSON.stringify(SH.matches));
  ok(SH.players.ua.xp === 100 && SH.players.ua.wins === 1 && SH.players.ub.xp === 0, 'winner got 100 XP, the other player none: ' + SH.players.ua.xp + '/' + SH.players.ub.xp);
  ok(/2/.test(txt(A.$('#bAcc .lv'))), 'winner header shows level 2: ' + txt(A.$('#bAcc')));
  ok(docs('ua').length === 1 && docs('ub').length === 1 && docs('ub')[0].winner === 'Оля', 'each player has the game in the cabinet');
  // leaders
  click(B, B.$('#bTop')); await wait(300);
  const rows = [...B.w.document.querySelectorAll('#accv li')].map(txt);
  ok(rows.length >= 3 && /Оля/.test(rows[0]) && /100 досвіду/.test(rows[0]) && /друг/.test(rows[0]), 'leader table: Оля first with 100 XP, marked as a friend: ' + rows[0]);
  ok(rows.some(r => /Макс.*це ти/.test(r)), 'own row is marked');
  const errs = [...A.errs, ...B.errs].filter(e => !/Could not parse CSS|Not implemented/.test(e));
  ok(!errs.length, 'no page errors: ' + errs.slice(0, 3).join(' | '));
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();`);
