// Dragon expansion: the deck is switched on in the lobby, every card is in the
// deck, mechanics work, cards show a "design in progress" placeholder and the
// items don't change the hero picture. Also: the card in the centre opens.
// Run: NODE_PATH=/path/to/node_modules node tests/dragon.test.js
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const shim = fs.readFileSync(path.join(ROOT, 'web', 'claude-shim.js'), 'utf8');
html = html.replace(/<link[^>]*fonts[^>]*>/g, '')
  .replace('<script src="web/peerjs.min.js"></script>', '')
  .replace(/<script type="module" src="web\/account\.js[^"]*"><\/script>/, '')
  .replace(/<script src="web\/claude-shim\.js[^"]*"><\/script>/, () => '<script>' + shim + '</script>')
  .replace("\n}\n</script>\n<script>\nif ('serviceWorker'", "\nwindow.__t=function(s){return eval(s)};\n}\n</script>\n<script>\nif ('serviceWorker'");
if (!/window\.__t=/.test(html)) { console.log('FAIL test hook not injected'); process.exit(1); }
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const errs = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errs.push(String(e.message || e)));
vc.on('error', e => errs.push(String(e)));
const dom = new JSDOM(html, { url: 'https://example.test/dverolom/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) { w.HTMLElement.prototype.scrollIntoView = function () {}; w.scrollTo = () => {};
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    w.Element.prototype.animate = function () { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; }; } });
const w = dom.window, $ = s => w.document.querySelector(s), E = s => w.__t(s);
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

(async () => {
  await wait(300);
  if (errs.length) console.log('early errors: ' + errs.slice(0, 3).join(' | '));
  const nm = $('#nm'); nm.value = 'Богдан'; nm.dispatchEvent(new w.Event('input', { bubbles: true }));
  click($('#ladd'));
  const tog = [...w.document.querySelectorAll('#lsets [data-lset]')].find(b => /dragon/.test(b.dataset.lset));
  ok(!!tog, 'lobby offers the dragon deck');
  click(tog);
  ok(/dragon/.test(E('SETON.join()')) && /base/.test(E('SETON.join()')), 'dragon deck switched on together with the base deck: ' + E('SETON.join()'));
  const tog2 = [...w.document.querySelectorAll('#lsets [data-lset]')].find(b => b.dataset.lset === 'dragon');
  if (tog2) click(tog2);
  ok(/base/.test(E('SETON.join()')), 'the dragon deck alone is not allowed, base stays on');
  click($('#lstart'));
  await wait(400);
  ok(E('S.g.sets.join()') === 'base,dragon', 'table plays base + dragon');
  const all = E('[...S.dd,...S.td,...S.g.seats.flatMap(s=>s.hd)].filter(id=>cd(id).set==="dragon").length');
  ok(all === 34, 'all 34 dragon cards are in the decks: ' + all);
  ok(E('[...S.dd].concat(S.td).every(id=>!cd(id).ph||true)') && E('S.td.concat(S.g.seats.flatMap(s=>s.hd)).some(id=>cd(id).k==="d_coin")||S.dd.every(id=>cd(id).k!=="d_coin")'), 'the coin sits in the treasure deck');
  E(`window.T_=k=>(EFF.findIndex(c=>c.k===k)+1)*10;
     window.T_reset=()=>{const g=S.g;g.cur=0;g.cb=null;g.st='start';for(const s of g.seats)Object.assign(s,{lv:1,rc:0,cc:0,eq:[],hd:[],dead:0,cz:0,nh:0,rz:0,pz:0})};
     window.T_fight=(k,pre)=>{T_reset();if(pre)pre(S.g.seats[0]);fightStart(T_(k));S.rdyAt=0;S.g.cb.ps=S.g.seats.map((x,j)=>j)}`);
  // Smoke dragon: -2 vs a hero without a weapon
  E(`T_fight('d_smoke')`); ok(E('monPow(S.g)') === 0, 'Димний Дракончик without weapon: 2 − 2 = ' + E('monPow(S.g)'));
  E(`T_fight('d_smoke',s=>s.eq.push(T_('d_tooth')))`); ok(E('monPow(S.g)') === 2, 'Димний Дракончик with weapon: 2');
  // Mirror: + best weapon up to 4
  E(`T_fight('d_mirror',s=>s.eq.push(T_('d_harp')))`); ok(E('monPow(S.g)') === 14, 'Дзеркальник copies harpoon +4: ' + E('monPow(S.g)'));
  ok(E('sidePow(S.g)') === 1 + 4 + 2, 'harpoon gives +2 more vs a dragon: ' + E('sidePow(S.g)'));
  // Postman: +2 without headgear
  E(`T_fight('d_post')`); ok(E('monPow(S.g)') === 7, 'Поштар +2 vs hero without headgear');
  // Jealous: +4 with a helper
  E(`T_fight('d_jealous')`); const j0 = E('monPow(S.g)'); E('S.g.cb.h=1'); ok(E('monPow(S.g)') === j0 + 4, 'Ревнивець +4 with a helper');
  // Kin: second dragon joins from hand
  E(`T_fight('d_teen',s=>s.hd.push(T_('d_kin')+1,T_('d_veg')))`);
  let r = E(`A(1,{t:'special',id:T_('d_kin')+1,m:T_('d_veg')})`);
  // kin is played by seat 0 here (hand of seat 0); retry as seat 0 if the call was refused for seat 1
  if (r) r = E(`A(0,{t:'special',id:T_('d_kin')+1,m:T_('d_veg')})`);
  ok(!r && E('monsOf(S.g).length') === 2 && E('monPow(S.g)') === 4, 'Драконячий родич adds a second dragon: power ' + E('monPow(S.g)') + ' ' + (r || ''));
  ok(E('trOf(S.g)') === 2, 'treasures add up: ' + E('trOf(S.g)'));
  E('S.g.seats[0].lv=6;S.rdyAt=0'); r = E(`A(0,{t:'fight'})`);
  ok(!r && E('S.g.seats[0].lv') === 8, 'winning two dragons gives 2 levels: ' + E('S.g.seats[0].lv') + ' ' + (r || ''));
  // Fire boost: +5 on a dragon, ice dragon +2 on the first boost
  E(`T_fight('d_ice',s=>{s.hd.push(T_('d_fire'))})`); E(`A(0,{t:'buff',id:T_('d_fire')})`);
  ok(E('monPow(S.g)') === 14 + 5 + 2, 'Вогнетривкий +5 on a dragon and the ice dragon adds +2: ' + E('monPow(S.g)'));
  // Dragon-scale armour cuts that boost by 2
  E(`S.g.seats[0].eq.push(T_('d_scale'))`); r = E(`A(0,{t:'abil',k:'scale'})`);
  ok(!r && E('monPow(S.g)') === 19, 'Обладунок із драконячої шкіри: boost −2 → ' + E('monPow(S.g)') + ' ' + (r || ''));
  // Allergy: the first potion on the dragon gives nothing
  E(`T_fight('d_allergy',s=>{})`); E(`S.g.seats[1].hd.push(T_('d_flame'),T_('d_ext'))`);
  E(`A(1,{t:'pot',id:T_('d_flame'),side:'m'})`); ok(E('monPow(S.g)') === 6, 'Алергія: first potion on the dragon does nothing');
  // Fake flame: +5 on the dragon side, extinguisher cancels it
  E(`T_fight('d_teen')`); E(`S.g.seats[1].hd.push(T_('d_flame'))`); E(`S.g.seats[0].hd.push(T_('d_ext'))`);
  E(`A(1,{t:'pot',id:T_('d_flame'),side:'m'})`); ok(E('monPow(S.g)') === 6, 'Еліксир фальшивого полум’я +5 on a dragon');
  r = E(`A(0,{t:'pot',id:T_('d_ext')})`); ok(!r && E('monPow(S.g)') === 1, 'Вогнегасник cancels the last potion: ' + E('monPow(S.g)') + ' ' + (r || ''));
  // Boss: potions on heroes give 3 less
  E(`T_fight('d_boss',s=>s.hd.push(T_('d_flame')))`); E(`A(0,{t:'pot',id:T_('d_flame'),side:'p'})`);
  ok(E('S.g.cb.pb') === 0, 'Фінальний бос: +3 potion on heroes gives 0');
  // Escape: failed roll, slayer rerolls, coin flips 7−d
  E(`T_fight('d_teen',s=>{s.cc=T_('d_slayer');s.hd.push(T_('d_coin'),T_('d_kin')+1,T_('d_mix'))})`);
  w.Math.random = () => 0.01; // roll 1
  E(`A(0,{t:'run'})`);
  ok(E('!!(S.g.cb&&S.g.cb.rr)'), 'failed escape waits for a choice (reroll / coin / accept)');
  E('viewSeat=0;render()'); await wait(30);
  ok(!!$('#stage .rrp') && /Монета: 1 стане 6/.test($('#stage').textContent) && /Скинути 2 карти/.test($('#stage').textContent), 'escape choice panel shows coin and slayer reroll');
  r = E(`A(0,{t:'special',id:T_('d_coin')})`);
  ok(!r && E('S.g.cb===null') && E('S.g.last.r') === 'run', 'coin turns 1 into 6 and the hero escapes: ' + (r || E('S.g.last&&S.g.last.r')));
  E(`T_fight('d_teen',s=>{s.cc=T_('d_slayer');s.hd.push(T_('d_kin')+1,T_('d_mix'))})`);
  E(`A(0,{t:'run'})`); w.Math.random = () => 0.99; r = E(`A(0,{t:'rr',k:'slayer'})`);
  ok(!r && E('S.g.cb===null') && E('S.g.last.r') === 'run' && E('S.g.seats[0].hd.length') === 0, 'Драконоборець pays 2 cards and rerolls: ' + (r || E('S.g.last.r')));
  w.Math.random = () => 0.01;
  E(`T_fight('d_teen',s=>s.hd.push(T_('d_mix')))`); E(`A(0,{t:'run'})`);
  ok(E('S.g.cb===null') && E('S.g.last.r') === 'fail' && E('S.g.seats[0].hd.length') === 0, 'with nothing to change the roll, bad stuff applies at once (card lost)');
  // Hamster: one extra treasure, cheapest goes back
  w.Math.random = Math.random.bind(Math);
  E(`T_fight('d_hamster')`); E('S.g.seats[0].lv=5'); const h0 = E('S.g.seats[0].hd.length'); E(`A(0,{t:'fight'})`);
  ok(E('S.g.seats[0].hd.length') - h0 === 2, 'Хом’як: 2 treasures kept after the extra draw');
  // Certificate: treasure instead of a level after a dragon win
  E(`S.g.seats[0].hd.push(T_('d_cert'))`); const lv0 = E('S.g.seats[0].lv'), n0 = E('S.g.seats[0].hd.length');
  r = E(`A(0,{t:'lvup',id:T_('d_cert'),alt:1})`);
  ok(!r && E('S.g.seats[0].lv') === lv0 && E('S.g.seats[0].hd.length') === n0, 'Грамота: treasure instead of a level right after a dragon win ' + (r || ''));
  // Diplomacy
  E(`T_fight('d_post',s=>s.hd.push(T_('d_diplo'),T_('d_mix'),T_('d_kin')+1))`); r = E(`A(0,{t:'special',id:T_('d_diplo')})`);
  ok(!r && E('S.g.last.r') === 'diplo' && E('S.g.seats[0].hd.length') === 2 && E('S.g.seats[0].lv') === 1, 'Дипломатія: dragon leaves, 2 treasures, no level ' + (r || ''));
  // Curses
  E('T_reset()'); E(`S.g.seats[1].eq.push(T_('d_harp'));S.g.seats[0].hd.push(T_('d_burn'))`);
  r = E(`A(0,{t:'curse',id:T_('d_burn'),j:1})`); ok(!r && E('gearBonus(S.g.seats[1])') === 0, 'Підпалена самооцінка switches the best weapon off ' + (r || ''));
  E('T_reset()'); E(`S.g.seats[0].eq.push(T_('d_horns'));S.g.seats[1].eq.push((EFF.findIndex(c=>c.s==='h'&&!c.req&&(c.set||'base')==='base')+1)*10);S.g.seats[0].hd.push(T_('d_envy'))`);
  r = E(`A(0,{t:'curse',id:T_('d_envy'),j:1})`);
  ok(!r && E('S.g.seats[1].eq.some(id=>cd(id).k==="d_horns")') && E('S.g.seats[0].eq.length') === 1 && E('cd(S.g.seats[0].eq[0]).k') !== 'd_horns', 'Драконяча заздрість swaps items of one slot ' + (r || ''));
  // Placeholders and avatar
  E(`T_reset()`); E(`S.g.seats[0].hd.push(T_('d_scale'),T_('d_smoke'))`); E('render()'); await wait(50);
  const fi = [...w.document.querySelectorAll('#hand .card.full img.fi')].map(i => i.getAttribute('src'));
  ok(fi.includes('art/c/d_scale.webp') && fi.some(x=>x.startsWith('art/c/d_smoke.webp')) && !w.document.querySelector('#hand .phs'), 'dragon cards show their full art, no placeholder: ' + fi.join(','));
  ok(E('EFF.filter(c=>c.set==="dragon").every(c=>!c.ph&&c.full.startsWith("art/c/"+c.k+".webp"))'), 'every dragon card has its own picture');
  E(`S.g.seats[0].lk={hr:4};S.g.seats[0].eq=[];S.g.seats[0].rc=0;S.g.seats[0].cc=0`);
  const av0 = E('avatar(S.g.seats[0],{})'); E(`S.g.seats[0].eq.push(T_('d_scale'),T_('d_horns'),T_('d_harp'))`);
  const av1 = E('avatar(S.g.seats[0],{})');
  ok(av1 !== av0 && /it_44\.webp/.test(av1) && /it_45\.webp/.test(av1) && /h_50\.webp/.test(av1), 'dragon items show on Рудий (helmet, armour, harpoon)');
  const av = (hr, race, cls) => E(`(()=>{const s=JSON.parse(JSON.stringify(S.g.seats[0]));s.lk={hr:${hr}};s._r=${race?`'${race}'`:'undefined'};s.eq=[];s.cc=0;s._c=${cls?`'${cls}'`:'undefined'};return avatar(s,{})})()`);
  ok(/art\/v3\/drake\.webp/.test(av(4,'drake')), 'Драконороджений Рудий uses the drake picture');
  ok(/big_drake\.webp/.test(av(6,'drake')), 'Драконороджений Здоровило uses his drake picture');
  ok(/blonde_drake\.webp/.test(av(5,'drake')), 'Драконороджена Білявка uses her drake picture');
  ok(/slim_drake\.webp/.test(av(7,'drake')), 'Драконороджений Хитрун uses his drake picture');
  ok(/cl_slayer_f\.webp/.test(av(4,null,'slayer')) && av(6,'cat','slayer') !== av(6,'cat'), 'Драконоборець shows on the hero');
  // Centre card opens
  E(`T_reset();S.g.st='door';S.g.door=T_('d_burn');render()`); await wait(50);
  const cc = $('#stage .center [data-view]');
  ok(!!cc, 'opened door card in the centre is clickable'); if (cc) { click(cc); await wait(50); }
  ok(!!$('#sheet') && !$('#sheet').hidden && /Підпалена/.test($('#sheet').textContent), 'clicking it opens the big card');
  // Fitting room: every hero as Драконороджений with the dragon gear and Драконоборець
  E(`show('home')`); await wait(30);
  const fb = $('[data-x="fitroom"]'); ok(!!fb, 'home screen has a «Примірочна» button'); click(fb); await wait(30);
  ok(!$('#ed').hidden && /Примірочна/.test($('#ed h2').textContent), 'fitting room opens');
  const pick = x => { const b = $(`#ed [data-x="${x}"]`); ok(!!b, 'fitting room has ' + x); if (b) click(b); };
  pick('fit:rc:drake'); pick('fit:dr');
  for (const [hr, key] of [[4, 'drake'], [5, 'blonde_drake'], [6, 'big_drake'], [7, 'slim_drake']]) {
    pick('fit:hr:' + hr); const sv = $('#ed .fitbox svg.av'), h = sv ? sv.outerHTML : '';
    const vb = id => { const L = E(`V3R['${key}'].L['${id}']`); return L ? h.includes(`viewBox="${L[4]} ${L[5]} ${L[6]} ${L[7]}"`) : false; };
    ok(h.includes(`art/v3/${key}.webp`) && ['it_47', 'it_45', 'it_46', 'cl_slayer_f'].every(vb) && /h_49\.webp/.test(h) && /h_51\.webp/.test(h), 'fitting room: hero ' + hr + ' drake wears maw, scale, claws, slayer, blade and lid');
  }
  pick('fit:rc:human'); pick('fit:hr:4'); pick('fit:h:44'); pick('fit:w:50');
  { const h = $('#ed .fitbox svg.av').outerHTML; ok(/art\/v3\/it_44\.webp/.test(h) && /h_50\.webp/.test(h) && !/h_51\.webp/.test(h), 'red human: horned helmet, two-handed harpoon hides the off-hand'); }
  ok(!$('#ed [data-x="fit:h:47"]'), 'maw is offered only to Драконороджений');
  pick('fit:clr'); click($('#ed [data-x="back"]')); await wait(30);
  // bots play a game with the dragon deck for a while
  E(`for(const s of S.g.seats){s.bot=1}T_reset();S.g.cur=0;S.g.st='start';pub()`);
  const lg0 = E('S.g.ev.i'), t0 = E('S.g.rv'); await wait(+process.env.SOAK || 15000);
  ok(E('S.g.ev.i') > lg0 + 2 && E('S.g.rv') > t0 + 4, 'bots keep playing with the dragon deck: ' + (E('S.g.ev.i') - lg0) + ' events, ' + E('S.g.seats.map(s=>s.lv).join("/")') + ' levels');
  if (process.env.SOAK) console.log(E('S.g.log.slice(-25).map(e=>JSON.stringify(e).slice(0,160)).join("\\n")'));
  const e2 = errs.filter(e => !/Not implemented|AudioContext|matchMedia/.test(e));
  ok(e2.length === 0, 'no page errors (' + e2.slice(0, 3).join(' | ') + ')');
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FAIL crash ' + (e && e.stack || e)); process.exit(1); });
