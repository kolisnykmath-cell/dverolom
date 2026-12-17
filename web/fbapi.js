/* Дверолом: усі звертання до Firebase (вхід, профіль, друзі, запрошення, досвід).
   A = модуль firebase/auth, F = модуль firebase/firestore-lite, auth і db уже створені.
   Окремим файлом, щоб ці самі функції перевіряти тестом на емуляторі з правилами firestore.rules. */
export const XP_WIN = 100;
export const nickKey = n => String(n || '').trim().toLowerCase();

export function makeApi(A, F, auth, db) {
  const d = (...p) => F.doc(db, ...p);
  const now = () => F.serverTimestamp();
  const games = uid => F.collection(db, 'users', uid, 'games');
  const data = s => (s.exists() ? s.data() : null);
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
    // історія ігор у кабінеті
    save: (uid, id, r) => F.setDoc(F.doc(games(uid), id), r),
    async list(uid) {
      const s = await F.getDocs(F.query(games(uid), F.orderBy('ts', 'desc'), F.limit(100)));
      return s.docs.map(x => Object.assign({ id: x.id }, x.data()));
    },
    // профіль і нік
    async profile(uid) { return data(await F.getDoc(d('players', uid))); },
    async nickOwner(nick) { const s = await F.getDoc(d('nicks', nickKey(nick))); return s.exists() ? s.data().uid : null; },
    async createProfile(uid, nick) {
      const b = F.writeBatch(db);
      b.set(d('nicks', nickKey(nick)), { uid });
      b.set(d('players', uid), { nick, nk: nickKey(nick), xp: 0, wins: 0, last: now(), lastMid: '' });
      await b.commit();
    },
    async setNick(uid, old, nick) {
      const b = F.writeBatch(db);
      if (nickKey(old) !== nickKey(nick)) { b.set(d('nicks', nickKey(nick)), { uid }); b.delete(d('nicks', nickKey(old))); }
      b.update(d('players', uid), { nick, nk: nickKey(nick) });
      await b.commit();
    },
    async top(n) {
      const s = await F.getDocs(F.query(F.collection(db, 'players'), F.orderBy('xp', 'desc'), F.limit(n || 50)));
      return s.docs.map(x => Object.assign({ uid: x.id }, x.data()));
    },
    // друзі
    reqSend: (to, me, myNick) => F.setDoc(d('players', to, 'reqs', me), { nick: myNick, ts: now() }),
    async reqsIn(uid) {
      const s = await F.getDocs(F.collection(db, 'players', uid, 'reqs'));
      return s.docs.map(x => Object.assign({ uid: x.id }, x.data()));
    },
    async reqOut(to, me) { return (await F.getDoc(d('players', to, 'reqs', me))).exists(); },
    async reqAccept(me, from) {
      const b = F.writeBatch(db);
      b.set(d('players', me, 'friends', from), { ts: now() });
      b.set(d('players', from, 'friends', me), { ts: now() });
      b.delete(d('players', me, 'reqs', from));
      await b.commit();
    },
    reqDecline: (me, from) => F.deleteDoc(d('players', me, 'reqs', from)),
    async friends(uid) {
      const s = await F.getDocs(F.collection(db, 'players', uid, 'friends'));
      return s.docs.map(x => x.id);
    },
    async unfriend(me, fid) {
      const b = F.writeBatch(db);
      b.delete(d('players', me, 'friends', fid));
      b.delete(d('players', fid, 'friends', me));
      await b.commit();
    },
    // запрошення до столу
    invSend: (to, me, code, myNick) => F.setDoc(d('players', to, 'inv', me), { code, nick: myNick, ts: now() }),
    async invsIn(uid) {
      const s = await F.getDocs(F.collection(db, 'players', uid, 'inv'));
      return s.docs.map(x => { const v = x.data(); return { uid: x.id, code: v.code, nick: v.nick, ts: v.ts && v.ts.toMillis ? v.ts.toMillis() : 0 }; });
    },
    invDel: (me, from) => F.deleteDoc(d('players', me, 'inv', from)),
    // досвід за перемогу в онлайн-грі
    matchCreate: (mid, players, winner, me) => F.setDoc(d('matches', mid), { players, winner, by: me, ts: now() }),
    async match(mid) { return data(await F.getDoc(d('matches', mid))); },
    okWrite: (mid, me) => F.setDoc(d('matches', mid, 'ok', me), { ts: now() }),
    async okHas(mid, uid) { return (await F.getDoc(d('matches', mid, 'ok', uid))).exists(); },
    async claimed(me, mid) { return (await F.getDoc(d('players', me, 'claims', mid))).exists(); },
    async claim(me, mid, by) {
      const p = await F.getDoc(d('players', me));
      const v = p.data();
      const b = F.writeBatch(db);
      b.set(d('players', me, 'claims', mid), { by, ts: now() });
      b.update(d('players', me), { xp: (v.xp || 0) + XP_WIN, wins: (v.wins || 0) + 1, last: now(), lastMid: mid });
      await b.commit();
      return { xp: (v.xp || 0) + XP_WIN, wins: (v.wins || 0) + 1 };
    },
  };
}
