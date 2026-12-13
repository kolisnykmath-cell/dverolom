/* Дверолом — прототип «ляльки на кістках».
   Рушій навмисно маленький: Canvas 2D, кістки з поворотом навколо шарнірів,
   частини-картинки, порядок шарів і анімації з JSON (rig.json, anims.json). */
const VIEW=[-10,60,778,1010];               // що з шаблону 768×1024 показувати
const IMG=new Map();
const FREEZE=(q=>q&&[q.split('@')[0],+q.split('@')[1]||0])(new URLSearchParams(location.search).get('pose'));
function img(n){if(!n)return null;let i=IMG.get(n);if(!i){i=new Image();i.src='parts/'+n+'.webp';i.decode?.().catch(()=>{});IMG.set(n,i)}return i}
const ease=t=>t<.5?2*t*t:1-2*(1-t)*(1-t);
function track(keys,t){
  if(t<=keys[0][0])return keys[0][1];
  for(let i=1;i<keys.length;i++){const [t1,v1]=keys[i],[t0,v0]=keys[i-1];if(t<=t1)return v0+(v1-v0)*ease((t-t0)/(t1-t0))}
  return keys[keys.length-1][1]}
class Doll{
  constructor(cv,rig,anims,race,eq){this.cv=cv;this.R=rig;this.A=anims;this.race=race;this.eq=eq;this.mood='ok';this.anim=null;this.t0=performance.now()/1000;this.bones=false;this.off=document.createElement('canvas')}
  play(name){this.anim={name,t0:performance.now()/1000};const a=this.A[name];return a}
  pose(now){
    if(FREEZE){const [n,t]=FREEZE;this.anim={name:n,t0:now-t};this.t0=now}
    const p={'root.dx':0,'root.dy':0,'root.rot':0,'head.rot':0,'head.dy':0,'armL.rot':0,'armR.rot':0,flash:0};let mood=this.mood;
    const idle=this.A.idle,ti=(now-this.t0)%idle.dur;
    for(const [k,keys] of Object.entries(idle.tracks))p[k]+=track(keys,ti);
    if(this.anim){const a=this.A[this.anim.name],t=now-this.anim.t0;
      if(t>a.dur)this.anim=null;else{for(const [k,keys] of Object.entries(a.tracks))p[k]+=track(keys,t);if(a.mood)mood=a.mood}}
    return [p,mood]}
  draw(now){
    const cv=this.cv,dpr=Math.min(devicePixelRatio||1,2),w=cv.clientWidth,h=cv.clientHeight;
    if(cv.width!==Math.round(w*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr)}
    const off=this.off;if(off.width!==cv.width){off.width=cv.width;off.height=cv.height}
    const c=off.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,off.width,off.height);
    const R=this.R,P=R.parts,pv=R.pivots,rc=R.races[this.race],I=R.items,[p,mood]=this.pose(now);
    const vw=VIEW[2]-VIEW[0],vh=VIEW[3]-VIEW[1],s=Math.min(off.width/vw,off.height/vh);
    const base=new DOMMatrix().translate((off.width-vw*s)/2,(off.height-vh*s)/2).scale(s,s).translate(-VIEW[0],-VIEW[1]);
    const sc=R.raceScale[this.race];if(sc)base.translateSelf(384,1000).scaleSelf(sc[0],sc[1]).translateSelf(-384,-1000);
    const about=(m,[x,y],r,dx=0,dy=0)=>m.translate(x+dx,y+dy).rotate(r*180/Math.PI).translate(-x,-y);
    const root=about(base,pv.hip,p['root.rot'],p['root.dx'],p['root.dy']);
    const B={root,head:about(root,pv.neck,p['head.rot'],0,R.neckDrop+p['head.dy']),armL:about(root,pv.shL,p['armL.rot']),armR:about(root,pv.shR,p['armR.rot'])};
    const it=k=>this.eq[k]?I[this.eq[k]]:null,body=it('body'),wL=it('weapon'),wR=it('off');
    const L={back:[it('back')?.img,'root'],body:[rc.body,'root'],feet:[it('feet')?.img,'root'],chest:[body?.open?body['chest_'+this.race]:null,'root'],torso:[body?.torso,'root'],
      armR:[rc.armR,'armR'],handBR:[rc.handBR,'armR'],sleeveR:[body?.armR,'armR'],offR:[wR?.img,'armR'],handFR:[wR&&wR.kind!=='shield'?rc.handFR:null,'armR'],
      armL:[rc.armL,'armL'],handBL:[rc.handBL,'armL'],sleeveL:[body?.armL,'armL'],weapon:[wL?.img,'armL'],handFL:[wL?rc.handFL:null,'armL'],
      head:[rc.heads[mood]||rc.heads.ok,'head'],hat:[it('head')?.img,'head']};
    for(const slot of R.order){const [n,b]=L[slot]||[];const im=img(n);if(!im||!im.complete||!im.naturalWidth)continue;
      c.setTransform(B[b]);c.drawImage(im,P[n][0],P[n][1])}
    if(p.flash>0.01){c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='source-atop';c.fillStyle=`rgba(255,70,40,${p.flash})`;c.fillRect(0,0,off.width,off.height);c.globalCompositeOperation='source-over'}
    if(this.bones){c.lineWidth=4;c.strokeStyle='#7fe3ff';c.fillStyle='#7fe3ff';
      const pt=(m,[x,y])=>{const q=m.transformPoint(new DOMPoint(x,y));return[q.x,q.y]};c.setTransform(1,0,0,1,0,0);
      const segs=[[root,pv.hip,root,pv.neck],[root,pv.neck,B.head,[384,250]],[root,pv.neck,root,pv.shL],[root,pv.neck,root,pv.shR],[B.armL,pv.shL,B.armL,pv.gripL],[B.armR,pv.shR,B.armR,pv.gripR]];
      for(const [m1,a,m2,b] of segs){const [x1,y1]=pt(m1,a),[x2,y2]=pt(m2,b);c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();c.beginPath();c.arc(x1,y1,6,0,7);c.fill();c.beginPath();c.arc(x2,y2,6,0,7);c.fill()}}
    const g=cv.getContext('2d');g.clearRect(0,0,cv.width,cv.height);g.drawImage(off,0,0)}
}
(async()=>{
  const [rig,anims]=await Promise.all([fetch('rig.json?v=1797171800').then(r=>r.json()),fetch('anims.json?v=1797171800').then(r=>r.json())]);
  const SLOTS=[['body','Одяг'],['head','Голова'],['weapon','Права рука'],['off','Ліва рука'],['feet','Взуття'],['back','Спина']];
  const kindOf={body:['body'],head:['head'],weapon:['weapon'],off:['shield','held'],feet:['feet'],back:['back']};
  const start=[{race:'human',eq:{body:'leath',weapon:'sword',off:'lid',feet:'boots'}},{race:'gnome',eq:{body:'hawaii',weapon:'pan',off:'lantern',head:'pot'}}];
  const dolls=[];
  document.querySelectorAll('.st').forEach((el,i)=>{
    const d=new Doll(el.querySelector('canvas'),rig,anims,start[i].race,{...start[i].eq});dolls.push(d);
    const f=el.querySelector('.ctl');
    const mk=(label,opts,val,on)=>{const l=document.createElement('label');l.innerHTML=`<span>${label}</span>`;const s=document.createElement('select');
      for(const [v,t] of opts){const o=new Option(t,v);if(v===(val||''))o.selected=true;s.add(o)}s.onchange=()=>on(s.value);l.append(s);f.append(l)};
    mk('Раса',Object.entries(rig.races).map(([k])=>[k,rig.raceNames[k]]),d.race,v=>d.race=v);
    for(const [slot,label] of SLOTS)mk(label,[['','нічого'],...Object.entries(rig.items).filter(([,v])=>kindOf[slot].includes(v.kind)).map(([k,v])=>[k,v.name])],d.eq[slot],v=>{d.eq[slot]=v||undefined});
    el.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>d.play(b.dataset.a));
    el.querySelector('.bn input').onchange=e=>d.bones=e.target.checked;
  });
  document.getElementById('duel').onclick=()=>{const a=dolls[0].play('attack');setTimeout(()=>dolls[1].play('hit'),a.hitAt*1000)};
  const loop=()=>{const now=performance.now()/1000;for(const d of dolls)d.draw(now);requestAnimationFrame(loop)};loop();
})();
