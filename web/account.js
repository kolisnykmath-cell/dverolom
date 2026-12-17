/* Дверолом: вхід через Google, нік, досвід і рівні, таблиця лідерів, друзі й запрошення.
   Працює лише на сайті. Налаштування проєкту Firebase лежать у web/firebase-config.js;
   поки там null, кнопки входу немає і сторінка поводиться як раніше.
   Звертання до бази зібрані в web/fbapi.js (їх перевіряє tests/rules.emu.mjs з правилами firestore.rules).
   Гра кличе:
     window.dvGate(код, ведучий) перед тим, як сісти за стіл: true, коли гравець увійшов і має нік;
     window.dvLobby(код) у лобі: посилання для друзів і кнопки «Покликати»;
     window.dvOver(підсумок) один раз, коли партія закінчилася.
   Гра читає window.dvAcc ({uid, nick, lvl}), щоб передати за стіл свій акаунт і рівень. */
const VER = new URL(import.meta.url).searchParams.get('v') || '';
// налаштування беремо з тією ж версією, що й цей файл, щоб браузер не тримав старі з кешу
const CFG = (await import('./firebase-config.js?v=' + VER).catch(() => ({ default: null }))).default;

const ON = 'dv_acc_on', Q = 'dv_acc_q', LATE = 'dv_acc_late', MQ = 'dv_acc_mq', SEEN = 'dv_acc_inv', PEND = 'dv_acc_pend';
const XP_WIN = 100;
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const ss = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) {} },
};
const say = t => { try { window.toast ? window.toast(t) : alert(t); } catch (e) {} };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEYS = ['ts', 'mode', 'code', 'place', 'of', 'lv', 'won', 'winner', 'turns', 'players'];
const clean = r => {
  const o = {};
  for (const k of KEYS) o[k] = r[k];
  o.ts = Math.round(+o.ts || Date.now()); o.place = o.place | 0; o.of = o.of | 0; o.lv = o.lv | 0; o.turns = o.turns | 0;
  o.won = !!o.won; o.mode = o.mode === 'local' ? 'local' : 'online'; o.code = String(o.code || '').slice(0, 8); o.winner = String(o.winner || '').slice(0, 24);
  o.players = (o.players || []).slice(0, 6).map(p => ({ n: String(p.n || '').slice(0, 24), lv: p.lv | 0, r: String(p.r || '').slice(0, 24), c: String(p.c || '').slice(0, 24), bot: !!p.bot, me: !!p.me, win: !!p.win, place: p.place | 0 }));
  return o;
};
/* рівень: 2-й за 100 досвіду, 3-й за 300, 4-й за 600, далі щоразу на 100 більше */
const lvlOf = xp => { let L = 1; while (50 * L * (L + 1) <= (xp || 0)) L++; return L; };
const lvlBase = L => 50 * (L - 1) * L;
const nickKey = n => String(n || '').trim().toLowerCase();
const nickNorm = n => String(n || '').replace(/\s+/g, ' ').trim();
const nickBad = n => n.length < 3 ? 'Нік має бути хоча б з 3 символів' : n.length > 16 ? 'Нік може мати до 16 символів'
  : !/^[\p{L}\p{N}][\p{L}\p{N} _.’'-]*$/u.test(n) ? 'У ніку можуть бути літери, цифри, пробіл і знаки _ . - ’' : '';

let fb = null, loading = null, user = null, prof = null, profFor = null, friends = [], reqs = [];
let readyRes; const ready = new Promise(r => { readyRes = r; });

async function load() {
  if (fb) return fb;
  if (!loading) loading = (async () => {
    if (window.__fbMock) return window.__fbMock;
    const [{ initializeApp }, A, F, { makeApi }] = await Promise.all([import('./fb/app.js'), import('./fb/auth.js'), import('./fb/firestore-lite.js'), import('./fbapi.js?v=' + VER)]);
    const app = initializeApp(CFG), auth = A.getAuth(app), db = F.getFirestore(app);
    auth.languageCode = 'uk';
    A.getRedirectResult(auth).catch(() => {});
    return makeApi(A, F, auth, db);
  })();
  fb = await loading.catch(e => { loading = null; readyRes(); throw e; });
  fb.onUser(setUser);
  return fb;
}
const waitReady = () => Promise.race([ready, new Promise(r => setTimeout(r, 6000))]);

/* ---------- профіль і нік ---------- */
function publish() {
  window.dvAcc = user && prof ? { uid: user.uid, nick: prof.nick, lvl: lvlOf(prof.xp) } : null;
  const nm = document.getElementById('nm');
  if (nm) {
    if (window.dvAcc) {
      nm.readOnly = true; nm.title = 'Це твій нік. Змінити його можна в кабінеті.';
      if (nm.value !== prof.nick.slice(0, 16)) { nm.value = prof.nick.slice(0, 16); nm.dispatchEvent(new Event('input', { bubbles: true })); }
    } else { nm.readOnly = false; nm.title = ''; }
  }
  paintBtn(); paintNote();
}
async function loadProf() {
  if (!user) return null;
  const uid = user.uid;
  try { const p = await fb.profile(uid); if (user && user.uid === uid) { prof = p; profFor = uid; } }
  catch (e) { if (user && user.uid === uid) profFor = null; }
  publish();
  return prof;
}
async function loadFriends() {
  if (!user || !prof) { friends = []; reqs = []; return; }
  try {
    const [ids, rq] = await Promise.all([fb.friends(user.uid), fb.reqsIn(user.uid)]);
    reqs = rq;
    const ps = await Promise.all(ids.map(id => fb.profile(id).catch(() => null)));
    friends = ids.map((id, i) => ({ uid: id, nick: ps[i] ? ps[i].nick : '…', xp: ps[i] ? ps[i].xp || 0 : 0 })).sort((a, b) => a.nick.localeCompare(b.nick, 'uk'));
  } catch (e) {}
  paintBtn();
  // лобі вже на екрані: оновлюємо лише кнопки «Покликати»
  const lob = document.querySelector('.acclob[data-c]');
  if (lob) { const t = document.createElement('div'); t.innerHTML = window.dvLobby(lob.dataset.c); if (t.firstElementChild) lob.replaceWith(t.firstElementChild); }
}

/* ---------- збереження результатів у кабінет ---------- */
async function flush() {
  if (!user || !fb) return;
  const q = (ls.get(Q) || []).filter(x => x && x.uid === user.uid);
  const rest = (ls.get(Q) || []).filter(x => !x || x.uid !== user.uid);
  const left = [];
  let saved = 0;
  for (const x of q) {
    try { await fb.save(user.uid, x.id, x.r); saved++; } catch (e) {
      // уже збережено раніше (правила не дозволяють переписувати) — не повторюємо
      if (e && /permission/i.test(e.code || '') && x.tries > 0) continue;
      left.push(Object.assign(x, { tries: (x.tries || 0) + 1 }));
    }
  }
  ls.set(Q, rest.concat(left.slice(-30)));
  if (saved) { say(saved === 1 ? 'Гру збережено в кабінеті' : `Ігор збережено в кабінеті: ${saved}`); if (!view.hidden && tab === 'games') openCab(); }
}
function queue(r) {
  const q = ls.get(Q) || [];
  if (q.some(x => x.uid === user.uid && x.id === r.id)) return;
  q.push({ uid: user.uid, id: r.id, r: clean(r) });
  ls.set(Q, q.slice(-30));
}

/* ---------- досвід за перемогу в онлайн-грі ----------
   Хто переміг, отримує 100 досвіду, коли хоча б один інший гравець того ж столу
   підтвердив у базі ту саму перемогу. Підтвердження кожен браузер робить сам. */
function queueMatch(r) {
  const fus = Array.isArray(r.fus) ? r.fus.filter(x => typeof x === 'string' && x) : [];
  if (r.mode !== 'online' || !r.mid || !r.wfu || fus.length < 2 || fus.length !== (r.fus || []).length || !fus.includes(user.uid)) return;
  const q = ls.get(MQ) || [];
  if (q.some(x => x.uid === user.uid && x.mid === r.mid)) return;
  q.push({ uid: user.uid, mid: String(r.mid).slice(0, 60), fus, wfu: r.wfu, t: Date.now(), n: 0 });
  ls.set(MQ, q.slice(-20));
}
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && b.every(x => a.includes(x));
let mqBusy = false, mqTimer = 0;
async function runMatches() {
  if (mqBusy || !user || !fb || !prof) return;
  mqBusy = true; clearTimeout(mqTimer);
  const me = user.uid;
  let q = ls.get(MQ) || [];
  const keep = [];
  for (const x of q) {
    if (!x || x.uid !== me) { if (x && Date.now() - x.t < 86400e3) keep.push(x); continue; }
    if (Date.now() - x.t > 86400e3) continue;
    try {
      let m = await fb.match(x.mid);
      if (!m) { try { await fb.matchCreate(x.mid, x.fus, x.wfu, me); } catch (e) {} m = await fb.match(x.mid); }
      if (!m) { keep.push(x); continue; }
      if (!sameSet(m.players, x.fus) || m.winner !== x.wfu) continue; // у базі не та гра, що була за столом: нічого не підтверджуємо
      if (x.wfu !== me) { if (!(await fb.okHas(x.mid, me))) await fb.okWrite(x.mid, me); continue; }
      if (await fb.claimed(me, x.mid)) continue;
      let by = null;
      for (const u of x.fus) if (u !== me && await fb.okHas(x.mid, u)) { by = u; break; }
      if (!by) { keep.push(x); continue; }
      const before = lvlOf(prof.xp);
      const got = await fb.claim(me, x.mid, by);
      prof = Object.assign({}, prof, got);
      const L = lvlOf(prof.xp);
      say(L > before ? `+${XP_WIN} досвіду за перемогу. Новий рівень: ${L}!` : `+${XP_WIN} досвіду за перемогу`);
      publish();
    } catch (e) {
      x.n = (x.n || 0) + 1;
      if (x.n < 6) keep.push(x);
    }
  }
  q = keep; ls.set(MQ, q);
  mqBusy = false;
  const mine = q.filter(x => x.uid === me);
  if (mine.length) mqTimer = setTimeout(runMatches, Math.min(60000, 4000 * (1 + Math.min(...mine.map(x => x.n || 0)) + (Date.now() - Math.min(...mine.map(x => x.t))) / 30000)));
}

window.dvOver = r => {
  if (!r || !r.id) return;
  if (user) { queue(r); flush(); queueMatch(r); runMatches(); return; }
  ls.set(LATE, r);
  if (ls.get(ON) && !fb) { load().catch(() => {}); return; }
  say('Увійди через Google на головній, і цю гру буде збережено в кабінеті');
};
addEventListener('online', () => { flush(); runMatches(); });

/* ---------- вигляд ---------- */
const css = document.createElement('style');
css.textContent = `
#bAcc,#bTop{display:inline-flex;align-items:center;gap:8px}
#bAcc img,#bAcc .ini{width:26px;height:26px;border-radius:50%;object-fit:cover;flex:none}
#bAcc .ini,.accf .ini{display:grid;place-items:center;background:var(--fire);color:#1b120c;font-weight:800;font-size:14px}
#bAcc .g{width:18px;height:18px;flex:none}
#bAcc .lv,#bAcc .dot{display:inline-grid;place-items:center;box-sizing:border-box;min-width:22px;height:22px;padding:0 6px;border-radius:999px;font-weight:800;font-size:12px;line-height:1;text-shadow:none;font-variant-numeric:lining-nums tabular-nums}
#bAcc .lv{background:var(--gold);color:#2a1406}
#bAcc .dot{background:var(--red);color:#fff}
body:has(#home[hidden]) #bAcc,body:has(#home[hidden]) #bTop{display:none}
#accNote{margin:0;color:var(--gold);font-weight:600}
#accNote[hidden]{display:none}
.accm{position:fixed;inset:0;z-index:60;background:#0b0705cc;display:flex;justify-content:center;align-items:flex-start;padding:4vh 12px;overflow:auto}
.accm[hidden]{display:none}
.accm .box{width:min(760px,100%);background:var(--s1);border:1px solid var(--line);border-radius:20px;padding:20px;display:flex;flex-direction:column;gap:16px;box-shadow:0 30px 60px -20px #000}
.accm.sm .box{width:min(440px,100%);margin-top:10vh}
.accm h2{margin:0;font-family:'Ruslan Display',serif;font-weight:400;color:var(--gold);font-size:26px}
.accm p{margin:0;line-height:1.5}
.accm .dim{color:var(--dim)}
.accm .err{color:var(--red);font-weight:600;min-height:1.2em}
.accm input[type=text]{width:100%;font-size:18px}
.accm .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.accm .row>input{flex:1;min-width:160px}
.accm .end{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
.accm .end button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:auto;height:auto;min-height:44px;padding:10px 18px;flex:0 0 auto}
.accm button svg,.accm button img{width:20px;height:20px;flex:none}
#accv .hd{display:flex;align-items:center;gap:14px}
#accv .hd img,#accv .hd .ini{width:56px;height:56px;border-radius:50%;object-fit:cover}
#accv .hd .ini{display:grid;place-items:center;background:var(--fire);color:#1b120c;font-weight:800;font-size:26px}
#accv .who{flex:1;min-width:0}
#accv .who p{margin:2px 0 0;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#accv .x{min-width:44px;padding:0}
.acclv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 14px;align-items:center;background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:12px 14px}
.acclv .big{grid-row:1/3;display:grid;place-items:center;line-height:1;text-shadow:none;font-variant-numeric:lining-nums;width:64px;height:64px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9a8,var(--gold) 45%,#a8780f);color:#2a1406;font-weight:900;font-size:28px;box-shadow:0 0 0 3px #6b4a12,0 6px 14px #0008}
.acclv .t{font-weight:700;color:var(--ink)}
.acclv .bar{height:14px;border-radius:999px;background:#0006;border:1px solid var(--line);overflow:hidden}
.acclv .bar i{display:block;height:100%;background:linear-gradient(90deg,#e5731d,var(--gold));border-radius:999px}
.acclv .t small{color:var(--dim);font-weight:500}
#accv .tabs{display:flex;gap:8px;flex-wrap:wrap}
#accv .tabs button[aria-selected=true]{background:var(--gold);color:#2a1406;border-color:var(--gold)}
#accv .stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
#accv .st{background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
#accv .st b{display:block;font-size:28px;color:var(--parch);line-height:1.1}
#accv .st span{color:var(--dim);font-size:13px}
#accv ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
#accv ol.gm li{display:grid;grid-template-columns:54px minmax(0,1fr);gap:4px 12px;align-items:center;background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
#accv ol.gm li.won{border-color:#b8892e;background:linear-gradient(90deg,#3b2a12,var(--s2) 60%)}
#accv .pl{grid-row:1/3;text-align:center;font-weight:800;font-size:26px;line-height:1;color:var(--parch)}
#accv .pl small{display:block;font-size:11px;font-weight:600;color:var(--dim);margin-top:3px}
#accv .l1{font-weight:700;color:var(--ink)}
#accv .l1 .d{color:var(--dim);font-weight:500}
#accv .l2{font-size:13px;color:var(--dim);line-height:1.45}
#accv .l2 .me{color:var(--gold);font-weight:700}
#accv .empty{color:var(--dim);text-align:center;padding:24px 8px;line-height:1.5}
.accp{display:flex;align-items:center;gap:12px;background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:8px 12px}
.accp .nk{flex:1;min-width:0;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.accp .nk small{color:var(--dim);font-weight:500;margin-left:6px}
.accp .bd{flex:none;display:grid;place-items:center;min-width:34px;height:34px;padding:0 6px;border-radius:999px;background:var(--gold);color:#2a1406;font-weight:900}
.accp.me{border-color:var(--gold);background:linear-gradient(90deg,#3b2a12,var(--s2) 70%)}
.accp .rk{flex:none;width:34px;text-align:center;font-weight:800;font-size:20px;color:var(--parch)}
.acch{margin:4px 0 -6px;font-size:15px;color:var(--parch)}
#accv .ft{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;color:var(--dim);font-size:13px}
#acci{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:59;width:min(520px,calc(100% - 24px));background:var(--s1);border:2px solid var(--gold);border-radius:16px;padding:12px 14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;box-shadow:0 20px 40px -10px #000}
#acci[hidden]{display:none}
#acci p{margin:0;flex:1;min-width:180px;font-weight:600}
.acclob{display:flex;flex-direction:column;gap:8px;margin:10px auto 0;max-width:520px;text-align:left}
.acclob .lk{display:flex;gap:8px;flex-wrap:wrap}
.acclob .lk input{flex:1;min-width:150px;font-size:13px}
.acclob .fr{display:flex;flex-wrap:wrap;gap:6px}
.acclob .fr button{font-size:14px}
@media(max-width:560px){#accv .stats b{font-size:22px}.accm h2{font-size:21px}#bTop span{display:none}}
`;
document.head.appendChild(css);

const G_ICON = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const myName = () => (prof && prof.nick) || (user && user.name) || '?';
const face = cls => user && user.photo ? `<img src="${esc(user.photo)}" alt="" referrerpolicy="no-referrer" class="${cls || ''}">` : `<span class="ini">${esc(myName().trim()[0] || '?').toUpperCase()}</span>`;

const btn = document.createElement('button');
btn.id = 'bAcc'; btn.type = 'button';
const topBtn = document.createElement('button');
topBtn.id = 'bTop'; topBtn.type = 'button'; topBtn.innerHTML = '🏆 <span>Лідери</span>'; topBtn.setAttribute('aria-label', 'Таблиця лідерів');
const mk = (id, label, sm) => { const v = document.createElement('div'); v.id = id; v.className = 'accm' + (sm ? ' sm' : ''); v.hidden = true; v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', label); return v; };
const view = mk('accv', 'Мій кабінет'), gate = mk('accg', 'Вхід', true);
const bar = document.createElement('div'); bar.id = 'acci'; bar.hidden = true; bar.setAttribute('role', 'status');
const note = document.createElement('p'); note.id = 'accNote'; note.hidden = true;

function paintBtn() {
  const n = reqs.length;
  btn.innerHTML = user ? `${face()}<span>${prof ? esc(prof.nick) : 'Мій кабінет'}</span>${prof ? `<span class="lv" title="Рівень">${lvlOf(prof.xp)}</span>` : ''}${n ? `<span class="dot" title="Запити в друзі">${n}</span>` : ''}`
    : `${G_ICON}<span>Увійти через Google</span>`;
  btn.setAttribute('aria-label', user ? `Мій кабінет${prof ? ', рівень ' + lvlOf(prof.xp) : ''}${n ? ', запитів у друзі: ' + n : ''}` : 'Увійти через Google');
}
function paintNote() {
  note.hidden = !!(user && prof);
  note.textContent = user ? 'Щоб грати з друзями, обери нік.' : 'Щоб грати з друзями, увійди через Google. На одному пристрої можна грати і без входу.';
}
function setUser(u) {
  const was = user && user.uid;
  user = u;
  if (!u || u.uid !== was) { prof = null; profFor = null; friends = []; reqs = []; }
  readyRes();
  if (u) {
    ls.set(ON, 1);
    const late = ls.get(LATE);
    if (late && Date.now() - (late.ts || 0) < 3 * 3600e3) { queue(late); queueMatch(late); }
    ls.del(LATE);
    flush();
    loadProf().then(p => {
      const pend = ss.get(PEND);
      if (!p && profFor === u.uid && gate.hidden && !gateDone && (askNickOnce || pend)) {
        // перший вхід (зокрема після переходу на сторінку Google і назад): одразу просимо нік
        askNickOnce = false;
        gateDone = okNick => { if (okNick && pend) { ss.set(PEND, pend); setTimeout(resumePend, 1500); } else ss.del(PEND); };
        openNick(pend ? (pend.host ? 'Створи стіл і клич друзів.' : pend.code ? `Тебе чекають за столом ${pend.code}.` : '') : null);
      }
      if (p) { loadFriends(); runMatches(); pollInv(); setTimeout(resumePend, 1500); }
    });
  }
  publish();
  if (!view.hidden) { if (u) openCab(); else closeCab(); }
}
let askNickOnce = false;

async function signIn() {
  btn.disabled = true;
  try { await load(); askNickOnce = true; await fb.signIn(); return true; }
  catch (e) {
    askNickOnce = false;
    const c = (e && e.code) || '';
    if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return false;
    if (c === 'auth/unauthorized-domain') say('Вхід ще не дозволено для цього сайту: у Firebase треба додати адресу сайту в Authorized domains');
    else if (c === 'auth/network-request-failed' || !navigator.onLine) say('Немає зв’язку з Google. Перевір інтернет і спробуй ще раз');
    else say('Не вдалося увійти через Google. Спробуй ще раз');
    return false;
  } finally { btn.disabled = false; }
}

/* ---------- вікно входу й ніка ---------- */
let gateDone = null;
function finishGate(v) { const f = gateDone; gateDone = null; gate.hidden = true; gate.innerHTML = ''; if (f) f(v); }
function gateSignIn(why) {
  gate.innerHTML = `<div class="box"><h2>Увійди, щоб грати з друзями</h2><p>${esc(why)}</p><p class="dim">Вхід через Google потрібен для гри за столом з друзями. Потім ти обереш нік, який бачитимуть інші гравці. На одному пристрої можна грати і без входу.</p>
    <div class="end"><button data-g="no">Скасувати</button><button class="go" data-g="in">${G_ICON} Увійти через Google</button></div></div>`;
  gate.hidden = false;
  gate.querySelector('[data-g="in"]').focus();
}
function openNick(why) {
  const cur = prof ? prof.nick : '';
  const sug = cur || nickNorm((user && user.name || '').split(/\s+/)[0]).slice(0, 16);
  gate.innerHTML = `<div class="box"><h2>${cur ? 'Змінити нік' : 'Обери нік'}</h2>${why ? `<p>${esc(why)}</p>` : ''}
    <p class="dim">Нік бачать друзі за столом і всі гравці в таблиці лідерів. ${cur ? '' : 'Змінити його можна пізніше в кабінеті.'}</p>
    <form class="row" data-g="nickf"><input type="text" id="accNick" maxlength="16" autocomplete="off" aria-label="Нік" value="${esc(sug)}"></form>
    <p class="err" id="accNe" role="alert"></p>
    <div class="end"><button data-g="no">${cur ? 'Скасувати' : 'Пізніше'}</button><button class="go" data-g="nick">Зберегти нік</button></div></div>`;
  gate.hidden = false;
  const i = gate.querySelector('#accNick'); i.focus(); i.select();
}
async function saveNick() {
  const i = gate.querySelector('#accNick'), er = gate.querySelector('#accNe'), b = gate.querySelector('[data-g="nick"]');
  const n = nickNorm(i.value);
  const bad = nickBad(n);
  if (bad) { er.textContent = bad; i.focus(); return; }
  if (prof && prof.nick === n) return finishGate(true);
  b.disabled = true; er.textContent = '';
  try {
    const own = await fb.nickOwner(n);
    if (own && own !== user.uid) { er.textContent = `Нік «${n}» уже зайнятий. Спробуй інший.`; i.focus(); return; }
    if (prof) await fb.setNick(user.uid, prof.nick, n); else await fb.createProfile(user.uid, n);
    const first = !prof;
    await loadProf();
    if (!prof) { er.textContent = 'Не вдалося зберегти нік. Спробуй ще раз.'; return; }
    say(first ? `Вітаємо, ${n}!` : `Готово: тепер твій нік ${n}`);
    loadFriends(); runMatches(); pollInv();
    finishGate(true);
    if (!view.hidden) openCab();
  } catch (e) {
    const den = /permission/i.test((e && e.code) || '');
    // правила бази ще старі: у них немає ніків, тож навіть перевірка ніка заборонена
    let old = false; if (den) { try { await fb.nickOwner('~'); } catch (x) { old = /permission/i.test((x && x.code) || ''); } }
    er.textContent = old ? 'База гри ще не оновлена: потрібні нові правила Firestore. Спробуй трохи пізніше.' : den ? `Нік «${n}» уже зайнятий. Спробуй інший.` : 'Не вдалося зберегти нік. Перевір інтернет і спробуй ще раз.';
  } finally { if (b.isConnected) b.disabled = false; }
}
gate.addEventListener('submit', e => { e.preventDefault(); saveNick(); });
gate.addEventListener('click', async e => {
  if (e.target === gate) return finishGate(false);
  const b = e.target.closest('[data-g]'); if (!b) return;
  const k = b.dataset.g;
  if (k === 'no') finishGate(false);
  if (k === 'nick') saveNick();
  if (k === 'in') {
    const why = gate.querySelector('p') ? gate.querySelector('p').textContent : '';
    b.disabled = true;
    const okIn = await signIn();
    askNickOnce = false;
    if (b.isConnected) b.disabled = false;
    if (!okIn || !user) return;
    await loadProf();
    if (prof) return finishGate(true);
    if (profFor === user.uid) openNick(why); else { say('Не вдалося завантажити профіль. Перевір інтернет і спробуй ще раз'); finishGate(false); }
  }
});

/* гра питає перед тим, як сісти за стіл */
window.dvGate = async (code, host) => {
  if (ls.get(ON) && !fb) await load().catch(() => {});
  if (fb) await waitReady();
  if (user && !prof && profFor !== user.uid) await loadProf();
  if (user && prof) { ss.del(PEND); return true; }
  if (gateDone) finishGate(false);
  const why = host ? 'Створи стіл і клич друзів.' : code ? `Тебе чекають за столом ${code}.` : '';
  ss.set(PEND, { code: code || '', host: !!host, t: Date.now() });
  const r = await new Promise(res => { gateDone = res; if (user) openNick(why); else gateSignIn(why); });
  ss.del(PEND);
  return r;
};
/* після входу з перенаправленням сторінка відкривається заново: продовжуємо, куди йшли */
function resumePend() {
  const p = ss.get(PEND); ss.del(PEND);
  if (!p || Date.now() - p.t > 10 * 60e3 || !prof || gateDone) return;
  if (document.getElementById('home') && document.getElementById('home').hidden) return;
  if (p.host) { const c = document.getElementById('create'); if (c && !c.disabled) c.click(); }
  else if (p.code && window.dvJoin) window.dvJoin(p.code);
}

/* ---------- кабінет ---------- */
const pl = (n, f) => f[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 1 : 2];
const DATE = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const MEDAL = ['', '🥇', '🥈', '🥉'];
function row(g) {
  const ps = (g.players || []).slice().sort((a, b) => (a.place || 9) - (b.place || 9));
  const who = ps.map(p => `<span class="${p.me ? 'me' : ''}">${p.win ? '👑 ' : ''}${esc(p.n)}${p.me ? ' (ти)' : ''}${p.bot ? ' (бот)' : ''}, рівень ${p.lv}</span>`).join('; ');
  const where = g.mode === 'local' ? 'на одному пристрої' : `онлайн, стіл ${esc(g.code)}`;
  return `<li class="${g.won ? 'won' : ''}"><div class="pl">${MEDAL[g.place] || g.place}<small>${g.place} з ${g.of}</small></div>
    <div class="l1">${g.won ? 'Перемога!' : `${g.place} місце`} <span class="d">${esc(DATE.format(new Date(g.ts)))}, ${where}</span></div>
    <div class="l2">${who}${g.turns ? `. Ходів: ${g.turns}` : ''}</div></li>`;
}
function lvlBlock(p) {
  const xp = p.xp || 0, L = lvlOf(xp), a = lvlBase(L), b = lvlBase(L + 1), pc = Math.round(100 * (xp - a) / (b - a));
  return `<div class="acclv"><div class="big" aria-hidden="true">${L}</div><div class="t">Рівень ${L} <small>${xp} досвіду, перемог: ${p.wins || 0}</small></div>
    <div><div class="bar" role="progressbar" aria-label="Досвід до рівня ${L + 1}" aria-valuemin="${a}" aria-valuemax="${b}" aria-valuenow="${xp}"><i style="width:${pc}%"></i></div>
    <p class="dim" style="font-size:13px;margin-top:4px">До рівня ${L + 1}: ще ${b - xp} досвіду. Кожна перемога за столом з друзями дає ${XP_WIN}.</p></div></div>`;
}
let tab = 'games';
function frame(inner) {
  const tabs = [['games', 'Мої ігри'], ['friends', `Друзі${reqs.length ? ` (${reqs.length})` : ''}`], ['top', 'Лідери']];
  view.innerHTML = `<div class="box"><div class="hd accf">${face()}<div class="who"><h2>${user ? esc(myName()) : 'Таблиця лідерів'}</h2>${user ? `<p>${prof ? `<button data-acc="nick">Змінити нік</button>` : `<button class="go" data-acc="nick">Обрати нік</button>`}</p>` : ''}</div><button class="x" data-acc="close" aria-label="Закрити">✕</button></div>
    ${user && prof ? lvlBlock(prof) : ''}
    ${user ? `<div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>` : ''}
    <div id="accBody">${inner}</div>
    ${user ? `<div class="ft"><span>Гра зберігається сама, коли партія закінчується.</span><button data-acc="out">Вийти з акаунта</button></div>` : `<div class="ft"><span>Увійди через Google, щоб грати з друзями й потрапити в таблицю.</span><button data-acc="in">Увійти через Google</button></div>`}</div>`;
}
async function openCab(t) {
  if (t) tab = t;
  if (!user && tab !== 'top') tab = 'top';
  view.hidden = false;
  if (tab === 'games') return showGames();
  if (tab === 'friends') { showFriends(); await loadFriends(); if (!view.hidden && tab === 'friends') showFriends(); return; }
  if (tab === 'games' && user && prof) loadFriends().then(() => { if (!view.hidden && tab === 'games') { const t = view.querySelector('[data-tab="friends"]'); if (t) t.textContent = `Друзі${reqs.length ? ` (${reqs.length})` : ''}`; } });
  return showTop();
}
async function showGames() {
  frame('<p class="empty">Завантажую твої ігри…</p>');
  let games;
  try { games = await fb.list(user.uid); }
  catch (e) { frame('<p class="empty">Не вдалося завантажити ігри. Перевір інтернет і відкрий кабінет ще раз.</p>'); return; }
  if (view.hidden || tab !== 'games') return;
  const n = games.length, w = games.filter(g => g.won).length, avg = n ? (games.reduce((s, g) => s + (g.place || 0), 0) / n) : 0;
  const stats = `<div class="stats"><div class="st"><b>${n}</b><span>${pl(n, ['гра', 'гри', 'ігор'])}</span></div><div class="st"><b>${w}</b><span>${pl(w, ['перемога', 'перемоги', 'перемог'])}</span></div><div class="st"><b>${n ? avg.toFixed(1).replace('.', ',') : '–'}</b><span>середнє місце</span></div></div>`;
  frame(stats + (n ? `<ol class="gm">${games.map(row).join('')}</ol>` : '<p class="empty">Тут з’являться твої ігри. Дограй партію до кінця, і результат збережеться сам.</p>'));
  const x = view.querySelector('.x'); if (x) x.focus();
}
function showFriends() {
  if (!prof) { frame('<p class="empty">Щоб додавати друзів, спершу обери нік.</p>'); return; }
  const rq = reqs.map(r => `<div class="accp"><span class="nk">${esc(r.nick)}<small>хоче дружити</small></span><button class="go" data-fa="${esc(r.uid)}">Прийняти</button><button data-fd="${esc(r.uid)}">Відхилити</button></div>`).join('');
  const fr = friends.map(f => `<div class="accp"><span class="bd" title="Рівень">${lvlOf(f.xp)}</span><span class="nk">${esc(f.nick)}</span><button data-fx="${esc(f.uid)}" aria-label="Видалити з друзів: ${esc(f.nick)}">Видалити</button></div>`).join('');
  frame(`<form class="row" data-acc="addf"><input type="text" id="accFn" maxlength="16" placeholder="Нік друга" autocomplete="off" aria-label="Нік друга"><button class="go" data-acc="add">Надіслати запит</button></form><p class="err" id="accFe" role="status"></p>
    ${rq ? `<h3 class="acch">Запити в друзі</h3>${rq}` : ''}
    <h3 class="acch">Друзі</h3>${fr || '<p class="empty">Друзів поки немає. Введи нік друга вгорі, і він отримає запит. Коли друг прийме його, ти зможеш кликати його за свій стіл.</p>'}`);
}
async function showTop() {
  frame('<p class="empty">Завантажую таблицю лідерів…</p>');
  let top;
  try { await load(); top = await fb.top(50); }
  catch (e) { frame('<p class="empty">Не вдалося завантажити таблицю. Перевір інтернет і спробуй ще раз.</p>'); return; }
  if (view.hidden || tab !== 'top') return;
  const fr = new Set(friends.map(f => f.uid));
  const list = top.map((p, i) => `<li class="accp${user && p.uid === user.uid ? ' me' : ''}"><span class="rk">${MEDAL[i + 1] || i + 1}</span><span class="bd" title="Рівень">${lvlOf(p.xp)}</span><span class="nk">${esc(p.nick)}${user && p.uid === user.uid ? '<small>це ти</small>' : fr.has(p.uid) ? '<small>друг</small>' : ''}</span><span class="dim">${p.wins || 0} ${pl(p.wins || 0, ['перемога', 'перемоги', 'перемог'])} · ${p.xp || 0} досвіду</span></li>`).join('');
  frame(list ? `<ol>${list}</ol>` : '<p class="empty">Ще ніхто не переміг за столом з друзями. Перша перемога дасть місце в таблиці.</p>');
}
function closeCab() { view.hidden = true; view.innerHTML = ''; }

async function addFriend() {
  const i = view.querySelector('#accFn'), er = view.querySelector('#accFe');
  const n = nickNorm(i.value);
  if (!n) { i.focus(); return; }
  er.textContent = 'Шукаю…';
  try {
    const uid = await fb.nickOwner(n);
    if (!uid) { er.textContent = `Гравця з ніком «${n}» не знайдено`; return; }
    if (uid === user.uid) { er.textContent = 'Це твій власний нік'; return; }
    if (friends.some(f => f.uid === uid)) { er.textContent = `${n} уже у твоїх друзях`; return; }
    if (reqs.some(r => r.uid === uid)) { await fb.reqAccept(user.uid, uid); await loadFriends(); showFriends(); say(`${n} тепер у друзях`); return; }
    await fb.reqSend(uid, user.uid, prof.nick);
    const their = await fb.profile(uid).catch(() => null);
    i.value = ''; er.textContent = `Запит надіслано: ${their ? their.nick : n}. Коли друг прийме його, він з’явиться в списку.`;
  } catch (e) { er.textContent = 'Не вдалося надіслати запит. Перевір інтернет і спробуй ще раз'; }
}

btn.addEventListener('click', () => { user ? (prof ? openCab(tab === 'top' ? 'games' : tab) : openNick(null)) : signIn(); });
topBtn.addEventListener('click', () => openCab('top'));
view.addEventListener('submit', e => { e.preventDefault(); addFriend(); });
view.addEventListener('click', async e => {
  if (e.target === view) return closeCab();
  const t = e.target.closest('[data-tab]'); if (t) return openCab(t.dataset.tab);
  const fa = e.target.closest('[data-fa]'), fd = e.target.closest('[data-fd]'), fx = e.target.closest('[data-fx]');
  try {
    if (fa) { fa.disabled = true; await fb.reqAccept(user.uid, fa.dataset.fa); await loadFriends(); showFriends(); say('Додано в друзі'); return; }
    if (fd) { fd.disabled = true; await fb.reqDecline(user.uid, fd.dataset.fd); await loadFriends(); showFriends(); return; }
    if (fx) { const f = friends.find(x => x.uid === fx.dataset.fx); if (!confirm(`Видалити ${f ? f.nick : 'гравця'} з друзів?`)) return; fx.disabled = true; await fb.unfriend(user.uid, fx.dataset.fx); await loadFriends(); showFriends(); return; }
  } catch (x) { say('Не вдалося. Перевір інтернет і спробуй ще раз'); if (!view.hidden && tab === 'friends') showFriends(); return; }
  const b = e.target.closest('[data-acc]'); if (!b) return;
  const k = b.dataset.acc;
  if (k === 'close') closeCab();
  if (k === 'add') { e.preventDefault(); addFriend(); }
  if (k === 'nick') openNick(null);
  if (k === 'in') { closeCab(); signIn(); }
  if (k === 'out') { closeCab(); try { await fb.signOut(); } catch (x) {} ls.del(ON); say('Готово: вихід з акаунта виконано'); }
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!gate.hidden) finishGate(false); else if (!view.hidden) closeCab();
});

/* ---------- лобі: посилання і «Покликати» ---------- */
const sentInv = new Set();
const linkOf = code => location.origin + location.pathname + '?t=' + code;
window.dvLobby = code => {
  if (!/^[A-Z]{4}$/.test(code || '')) return '';
  const fr = user && prof ? friends.map(f => { const k = code + ':' + f.uid, s = sentInv.has(k); return `<button data-accl="inv" data-u="${esc(f.uid)}" data-c="${code}" ${s ? 'disabled' : ''}>${s ? 'Покликано' : 'Покликати'}: ${esc(f.nick)}</button>`; }).join('') : '';
  return `<div class="acclob" data-c="${code}"><div class="lk"><input readonly value="${esc(linkOf(code))}" aria-label="Посилання на стіл ${code}"><button data-accl="copy" data-c="${code}">Скопіювати посилання</button></div>
    ${fr ? `<div class="fr" aria-label="Покликати друзів">${fr}</div>` : user && prof ? '<p class="dim" style="margin:0;font-size:13px">Додай друзів у кабінеті, і тут з’являться кнопки, щоб їх покликати.</p>' : ''}</div>`;
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-accl]'); if (!b) return;
  const code = b.dataset.c;
  if (b.dataset.accl === 'copy') {
    const link = linkOf(code);
    try { await navigator.clipboard.writeText(link); say('Посилання скопійовано. Надішли його друзям'); }
    catch (x) { const i = b.parentNode.querySelector('input'); if (i) { i.focus(); i.select(); } say('Виділи посилання й скопіюй його'); }
  }
  if (b.dataset.accl === 'inv') {
    const u = b.dataset.u, f = friends.find(x => x.uid === u);
    b.disabled = true;
    try { await fb.invSend(u, user.uid, code, prof.nick); sentInv.add(code + ':' + u); b.textContent = 'Покликано: ' + (f ? f.nick : ''); say(`Запрошення надіслано${f ? ': ' + f.nick : ''}`); }
    catch (x) { b.disabled = false; say('Не вдалося надіслати запрошення. Спробуй ще раз'); }
  }
});

/* ---------- вхідні запрошення ---------- */
let invTimer = 0, invShown = null;
const onHome = () => { const h = document.getElementById('home'); return !h || !h.hidden; };
async function pollInv() {
  clearTimeout(invTimer);
  if (!user || !prof || !fb) return;
  invTimer = setTimeout(pollInv, document.hidden ? 60000 : 20000);
  if (document.hidden) return;
  try {
    const list = (await fb.invsIn(user.uid)).filter(x => Date.now() - x.ts < 30 * 60e3).sort((a, b) => b.ts - a.ts);
    const seen = ls.get(SEEN) || {};
    const fresh = list.find(x => seen[x.uid] !== x.code + x.ts);
    loadFriends().then(() => { if (!view.hidden && tab === 'friends') showFriends(); });
    if (!fresh || !onHome() || !bar.hidden) return;
    invShown = fresh;
    bar.innerHTML = `<p>${esc(fresh.nick)} кличе тебе за стіл ${esc(fresh.code)}</p><button data-ib="no">Не зараз</button><button class="go" data-ib="go">Сісти за стіл</button>`;
    bar.hidden = false;
  } catch (e) {}
}
bar.addEventListener('click', async e => {
  const b = e.target.closest('[data-ib]'); if (!b || !invShown) return;
  const x = invShown; invShown = null; bar.hidden = true;
  const seen = ls.get(SEEN) || {}; seen[x.uid] = x.code + x.ts; ls.set(SEEN, seen);
  fb.invDel(user.uid, x.uid).catch(() => {});
  if (b.dataset.ib === 'go' && window.dvJoin) window.dvJoin(x.code);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollInv(); });

if (CFG) {
  const ed = document.querySelector('header.top #bEd');
  const hdr = ed ? ed.parentNode : document.body;
  hdr.insertBefore(topBtn, ed); hdr.insertBefore(btn, ed);
  document.body.append(view, gate, bar);
  const cr = document.getElementById('create');
  if (cr) cr.parentNode.insertBefore(note, cr);
  publish();
  // хто входив раніше, той одразу бачить свій кабінет; інші завантажують Firebase лише за потреби
  if (ls.get(ON) || (ls.get(Q) || []).length || ss.get(PEND) || /[?&]t=[A-Za-z]{4}/.test(location.search)) load().catch(() => {});
  else readyRes();
} else {
  delete window.dvOver;
  window.dvAccOff = true;
}
