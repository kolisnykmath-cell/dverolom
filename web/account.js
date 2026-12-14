/* Дверолом: вхід через Google і «Мій кабінет» з історією ігор.
   Працює лише на сайті. Налаштування проєкту Firebase лежать у web/firebase-config.js;
   поки там null, кнопки входу немає і сторінка поводиться як раніше.
   Гра викликає window.dvOver(підсумок) один раз, коли партія закінчилася. */
// налаштування беремо з тією ж версією, що й цей файл, щоб браузер не тримав старі з кешу
const CFG = (await import('./firebase-config.js?v=' + (new URL(import.meta.url).searchParams.get('v') || '')).catch(() => ({ default: null }))).default;

const ON = 'dv_acc_on', Q = 'dv_acc_q', LATE = 'dv_acc_late';
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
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

let fb = null, loading = null, user = null;

async function load() {
  if (fb) return fb;
  if (!loading) loading = (async () => {
    if (window.__fbMock) return window.__fbMock;
    const [{ initializeApp }, A, F] = await Promise.all([import('./fb/app.js'), import('./fb/auth.js'), import('./fb/firestore-lite.js')]);
    const app = initializeApp(CFG), auth = A.getAuth(app), db = F.getFirestore(app);
    auth.languageCode = 'uk';
    A.getRedirectResult(auth).catch(() => {});
    const col = uid => F.collection(db, 'users', uid, 'games');
    return {
      onUser: cb => A.onAuthStateChanged(auth, u => cb(u && { uid: u.uid, name: u.displayName || (u.email || '').split('@')[0] || 'Гравець', photo: u.photoURL || '' })),
      async signIn() {
        const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
        try { await A.signInWithPopup(auth, p); }
        catch (e) {
          const c = e && e.code;
          if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment') return A.signInWithRedirect(auth, p);
          throw e;
        }
      },
      signOut: () => A.signOut(auth),
      save: (uid, id, r) => F.setDoc(F.doc(col(uid), id), r),
      async list(uid) {
        const s = await F.getDocs(F.query(col(uid), F.orderBy('ts', 'desc'), F.limit(100)));
        return s.docs.map(d => Object.assign({ id: d.id }, d.data()));
      },
    };
  })();
  fb = await loading.catch(e => { loading = null; throw e; });
  fb.onUser(setUser);
  return fb;
}

/* ---------- збереження результатів ---------- */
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
  if (saved) { say(saved === 1 ? 'Гру збережено в кабінеті' : `Ігор збережено в кабінеті: ${saved}`); if (!view.hidden) openCab(); }
}
function queue(r) {
  const q = ls.get(Q) || [];
  if (q.some(x => x.uid === user.uid && x.id === r.id)) return;
  q.push({ uid: user.uid, id: r.id, r: clean(r) });
  ls.set(Q, q.slice(-30));
}
window.dvOver = r => {
  if (!r || !r.id) return;
  if (user) { queue(r); flush(); return; }
  ls.set(LATE, r);
  if (ls.get(ON) && !fb) { load().catch(() => {}); return; }
  say('Увійди через Google на головній, і цю гру буде збережено в кабінеті');
};
addEventListener('online', () => flush());

/* ---------- кнопка і кабінет ---------- */
const css = document.createElement('style');
css.textContent = `
#bAcc{display:inline-flex;align-items:center;gap:8px}
#bAcc img,#bAcc .ini{width:26px;height:26px;border-radius:50%;object-fit:cover;flex:none}
#bAcc .ini{display:grid;place-items:center;background:var(--fire);color:#1b120c;font-weight:800;font-size:14px}
#bAcc .g{width:18px;height:18px;flex:none}
body:has(#home[hidden]) #bAcc{display:none}
#accv{position:fixed;inset:0;z-index:60;background:#0b0705cc;display:flex;justify-content:center;align-items:flex-start;padding:4vh 12px;overflow:auto}
#accv[hidden]{display:none}
#accv .box{width:min(760px,100%);background:var(--s1);border:1px solid var(--line);border-radius:20px;padding:20px;display:flex;flex-direction:column;gap:16px;box-shadow:0 30px 60px -20px #000}
#accv .hd{display:flex;align-items:center;gap:14px}
#accv .hd img,#accv .hd .ini{width:56px;height:56px;border-radius:50%;object-fit:cover}
#accv .hd .ini{display:grid;place-items:center;background:var(--fire);color:#1b120c;font-weight:800;font-size:26px}
#accv h2{margin:0;font-family:'Ruslan Display',serif;font-weight:400;color:var(--gold);font-size:26px}
#accv .who{flex:1;min-width:0}
#accv .who p{margin:2px 0 0;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#accv .x{min-width:44px;padding:0}
#accv .stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
#accv .st{background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
#accv .st b{display:block;font-size:28px;color:var(--parch);line-height:1.1}
#accv .st span{color:var(--dim);font-size:13px}
#accv ol{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
#accv li{display:grid;grid-template-columns:54px minmax(0,1fr);gap:4px 12px;align-items:center;background:var(--s2);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
#accv li.won{border-color:#b8892e;background:linear-gradient(90deg,#3b2a12,var(--s2) 60%)}
#accv .pl{grid-row:1/3;text-align:center;font-weight:800;font-size:26px;line-height:1;color:var(--parch)}
#accv .pl small{display:block;font-size:11px;font-weight:600;color:var(--dim);margin-top:3px}
#accv .l1{font-weight:700;color:var(--ink)}
#accv .l1 .d{color:var(--dim);font-weight:500}
#accv .l2{font-size:13px;color:var(--dim);line-height:1.45}
#accv .l2 .me{color:var(--gold);font-weight:700}
#accv .empty{color:var(--dim);text-align:center;padding:24px 8px;line-height:1.5}
#accv .ft{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;color:var(--dim);font-size:13px}
@media(max-width:560px){#accv .stats b{font-size:22px}#accv h2{font-size:21px}}
`;
document.head.appendChild(css);

const G_ICON = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const face = (u, cls) => u.photo ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer" class="${cls || ''}">` : `<span class="ini">${esc((u.name || '?').trim()[0] || '?').toUpperCase()}</span>`;

const btn = document.createElement('button');
btn.id = 'bAcc'; btn.type = 'button';
const view = document.createElement('div');
view.id = 'accv'; view.hidden = true;
view.setAttribute('role', 'dialog'); view.setAttribute('aria-modal', 'true'); view.setAttribute('aria-label', 'Мій кабінет');

function paintBtn() {
  btn.innerHTML = user ? `${face(user)}<span>Мій кабінет</span>` : `${G_ICON}<span>Увійти через Google</span>`;
  btn.setAttribute('aria-label', user ? 'Мій кабінет' : 'Увійти через Google');
}
function setUser(u) {
  user = u;
  if (u) {
    ls.set(ON, 1);
    const late = ls.get(LATE);
    if (late && Date.now() - (late.ts || 0) < 3 * 3600e3) queue(late);
    ls.del(LATE);
    flush();
  }
  paintBtn();
  if (!view.hidden) { if (u) openCab(); else closeCab(); }
}

async function signIn() {
  btn.disabled = true;
  try { await load(); await fb.signIn(); }
  catch (e) {
    const c = (e && e.code) || '';
    if (c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request') return;
    if (c === 'auth/unauthorized-domain') say('Вхід ще не дозволено для цього сайту: у Firebase треба додати адресу сайту в Authorized domains');
    else if (c === 'auth/network-request-failed' || !navigator.onLine) say('Немає зв’язку з Google. Перевір інтернет і спробуй ще раз');
    else say('Не вдалося увійти через Google. Спробуй ще раз');
  } finally { btn.disabled = false; }
}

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
function frame(inner) {
  view.innerHTML = `<div class="box"><div class="hd">${face(user)}<div class="who"><h2>Мій кабінет</h2><p>${esc(user.name)}</p></div><button class="x" data-acc="close" aria-label="Закрити кабінет">✕</button></div>${inner}
    <div class="ft"><span>Гра зберігається сама, коли партія закінчується.</span><button data-acc="out">Вийти з акаунта</button></div></div>`;
}
async function openCab() {
  if (!user) return;
  view.hidden = false;
  frame('<p class="empty">Завантажую твої ігри…</p>');
  let games;
  try { games = await fb.list(user.uid); }
  catch (e) { frame('<p class="empty">Не вдалося завантажити ігри. Перевір інтернет і відкрий кабінет ще раз.</p>'); return; }
  if (view.hidden) return;
  const n = games.length, w = games.filter(g => g.won).length, avg = n ? (games.reduce((s, g) => s + (g.place || 0), 0) / n) : 0;
  const stats = `<div class="stats"><div class="st"><b>${n}</b><span>${pl(n, ['гра', 'гри', 'ігор'])}</span></div><div class="st"><b>${w}</b><span>${pl(w, ['перемога', 'перемоги', 'перемог'])}</span></div><div class="st"><b>${n ? avg.toFixed(1).replace('.', ',') : '–'}</b><span>середнє місце</span></div></div>`;
  frame(stats + (n ? `<ol>${games.map(row).join('')}</ol>` : '<p class="empty">Тут з’являться твої ігри. Дограй партію до кінця, і результат збережеться сам.</p>'));
  view.querySelector('.x').focus();
}
function closeCab() { view.hidden = true; view.innerHTML = ''; }

btn.addEventListener('click', () => { user ? openCab() : signIn(); });
view.addEventListener('click', async e => {
  if (e.target === view) return closeCab();
  const b = e.target.closest('[data-acc]');
  if (!b) return;
  if (b.dataset.acc === 'close') closeCab();
  if (b.dataset.acc === 'out') { closeCab(); try { await fb.signOut(); } catch (x) {} ls.del(ON); say('Готово: вихід з акаунта виконано'); }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !view.hidden) closeCab(); });

if (CFG) {
  const ed = document.querySelector('header.top #bEd');
  (ed ? ed.parentNode : document.body).insertBefore(btn, ed);
  document.body.appendChild(view);
  paintBtn();
  // хто входив раніше, той одразу бачить свій кабінет; інші завантажують Firebase лише після натискання
  if (ls.get(ON) || (ls.get(Q) || []).length) load().catch(() => {});
} else {
  delete window.dvOver;
}
