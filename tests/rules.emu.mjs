// Перевірка firestore.rules разом із web/fbapi.js на емуляторі Firestore.
// Запуск (потрібні Java і пакети firebase та firebase-tools):
//   npx firebase emulators:exec --only firestore --project demo-dv "node tests/rules.emu.mjs"
import { initializeApp } from 'firebase/app';
import * as F from 'firebase/firestore/lite';
import { makeApi } from '../web/fbapi.js';
import fs from 'fs';

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const denied = async (p, m) => { try { await p; ok(false, m + ' (дозволено, а мало бути заборонено)'); } catch (e) { ok(/permission/i.test(e.code || e.message), m + ': ' + (e.code || e.message)); } };
const allowed = async (p, m) => { try { return await p; } catch (e) { ok(false, m + ': ' + (e.code || e.message)); } };
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
const who = uid => {
  const app = initializeApp({ projectId: 'demo-dv', apiKey: 'x' }, uid || 'anon');
  const db = F.getFirestore(app);
  F.connectFirestoreEmulator(db, host, +port, uid ? { mockUserToken: { sub: uid, user_id: uid } } : undefined);
  return { db, api: makeApi({}, F, null, db) };
};
const RULES = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
const loadRules = content => fetch(`http://${host}:${port}/emulator/v1/projects/demo-dv:securityRules`, { method: 'PUT', body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }) });
await loadRules(RULES);
const A = who('alice'), B = who('bob'), C = who('carol'), X = who(null);
await fetch(`http://${host}:${port}/emulator/v1/projects/demo-dv/databases/(default)/documents`, { method: 'DELETE' });

// профіль і нік
await allowed(A.api.createProfile('alice', 'Богдан'), 'alice створює профіль з ніком');
await denied(B.api.createProfile('bob', 'богдан'), 'bob не може взяти зайнятий нік іншими літерами');
await denied(B.api.createProfile('alice', 'Бобик'), 'bob не може створити профіль за alice');
await denied(F.setDoc(F.doc(B.db, 'players', 'bob'), { nick: 'Боб', xp: 500, wins: 5, last: F.serverTimestamp(), lastMid: '' }), 'новий профіль не може мати досвід');
await allowed(B.api.createProfile('bob', 'Боб'), 'bob створює профіль');
await allowed(C.api.createProfile('carol', 'Каро'), 'carol створює профіль');
ok((await X.api.profile('alice')).nick === 'Богдан', 'профіль видно без входу (таблиця лідерів)');
ok(await X.api.nickOwner('БОГДАН') === 'alice', 'нік шукається без різниці великих літер');
await allowed(A.api.setNick('alice', 'Богдан', 'Дверолом'), 'alice змінює нік');
ok(await X.api.nickOwner('богдан') === null && await X.api.nickOwner('дверолом') === 'alice', 'старий нік звільнено, новий зайнято');
await allowed(A.api.setNick('alice', 'Дверолом', 'ДВЕРОЛОМ'), 'зміна лише великих літер');
await denied(B.api.setNick('bob', 'Боб', 'дверолом'), 'bob не може взяти нік alice');
await denied(F.updateDoc(F.doc(A.db, 'players', 'alice'), { xp: 1000 }), 'досвід не можна просто дописати');
await denied(F.deleteDoc(F.doc(B.db, 'nicks', 'дверолом')), 'чужий нік не звільнити');

// друзі
await allowed(A.api.reqSend('bob', 'alice', 'ДВЕРОЛОМ'), 'alice надсилає запит bob');
await denied(A.api.reqSend('carol', 'alice', 'Хтось'), 'запит з чужим ніком заборонено');
await denied(C.api.reqsIn('bob'), 'carol не бачить запити bob');
ok((await B.api.reqsIn('bob')).length === 1, 'bob бачить запит');
await denied(F.setDoc(F.doc(C.db, 'players', 'carol', 'friends', 'alice'), { ts: F.serverTimestamp() }), 'без запиту в друзі не додати');
await denied(F.setDoc(F.doc(C.db, 'players', 'alice', 'friends', 'carol'), { ts: F.serverTimestamp() }), 'себе в чужі друзі не дописати');
await allowed(B.api.reqAccept('bob', 'alice'), 'bob приймає запит');
ok((await A.api.friends('alice')).includes('bob') && (await B.api.friends('bob')).includes('alice'), 'друзі в обох');
ok((await B.api.reqsIn('bob')).length === 0, 'запит зник');
await denied(C.api.friends('alice'), 'чужий список друзів закритий');

// запрошення
await allowed(A.api.invSend('bob', 'alice', 'ABCD', 'ДВЕРОЛОМ'), 'alice кличе друга bob');
await allowed(A.api.invSend('bob', 'alice', 'EFGH', 'ДВЕРОЛОМ'), 'нове запрошення замінює старе');
await denied(C.api.invSend('bob', 'carol', 'ABCD', 'Каро'), 'не друг не може кликати');
const inv = await B.api.invsIn('bob');
ok(inv.length === 1 && inv[0].code === 'EFGH' && inv[0].nick === 'ДВЕРОЛОМ', 'bob бачить запрошення: ' + JSON.stringify(inv));
await allowed(B.api.invDel('bob', 'alice'), 'bob прибирає запрошення');
await allowed(B.api.unfriend('bob', 'alice'), 'bob видаляє з друзів');
ok(!(await A.api.friends('alice')).includes('bob'), 'дружба зникла в обох');

// досвід за перемогу
const mid = 'ABCD-k1';
await denied(C.api.matchCreate(mid, ['alice', 'bob'], 'alice', 'carol'), 'хто не грав, той не створить підсумок');
await allowed(A.api.matchCreate(mid, ['alice', 'bob'], 'alice', 'alice'), 'alice записує підсумок');
await denied(B.api.matchCreate(mid, ['alice', 'bob'], 'bob', 'bob'), 'підсумок не переписати');
await denied(A.api.claim('alice', mid, 'bob'), 'без підтвердження досвіду немає');
await denied(A.api.okWrite(mid, 'alice'), 'переможець сам себе не підтверджує');
await denied(C.api.okWrite(mid, 'carol'), 'чужий не підтверджує');
await allowed(B.api.okWrite(mid, 'bob'), 'bob підтверджує перемогу alice');
await denied(A.api.claim('alice', mid, 'bob'), 'одразу після створення профілю досвід не дається (не частіше ніж раз на 2 хв)');

// далі ті самі правила, але без двохвилинної паузи, щоб перевірити саму видачу досвіду
await loadRules(RULES.replace("duration.value(2, 'm')", "duration.value(0, 's')"));
await denied(A.api.claim('alice', mid, 'carol'), 'підтвердження від того, хто не підтверджував, не рахується');
await denied(B.api.claim('bob', mid, 'alice'), 'той, хто програв, досвіду не отримує');
const got = await allowed(A.api.claim('alice', mid, 'bob'), 'alice отримує досвід за підтверджену перемогу');
ok(got && got.xp === 100 && got.wins === 1, 'досвід 100, перемог 1: ' + JSON.stringify(got));
const pa = await X.api.profile('alice');
ok(pa.xp === 100 && pa.wins === 1 && pa.lastMid === mid, 'у профілі 100 досвіду');
await denied(A.api.claim('alice', mid, 'bob'), 'за ту саму гру вдруге не дається');
ok(await A.api.claimed('alice', mid), 'видно, що за гру вже отримано');
await denied(F.updateDoc(F.doc(A.db, 'players', 'alice'), { xp: 300, wins: 2, last: F.serverTimestamp(), lastMid: 'ZZZZ-1' }), 'більше ніж 100 за раз не можна');
ok((await X.api.top(10))[0].nick === 'ДВЕРОЛОМ', 'таблиця лідерів: перший alice');
await denied(X.api.match(mid), 'без входу підсумки ігор не видно');
console.log(`${n} перевірок, ${fails ? fails + ' FAILED' : 'усі пройшли'}`);
process.exitCode = fails ? 1 : 0;
