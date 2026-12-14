/* NONO GAMES 標準の効果音モジュール（nono-sfx v1, 2026-12-07）
   - 録音素材: Kenney の CC0 パック（Impact Sounds / RPG Audio / Interface Sounds）を MP3 にしたもの。
     ゲームは使う分だけ assets/sfx/ に写し、SFX_FILES に「名前: [ファイル, ...]」で並べる（複数なら毎回ランダム）。
   - 合成音: 動物の声など素材にないものは Web Audio で作る（SFX_SYNTH）。
   - 音はゲームの AudioContext（AC）と主音量（master）に流す。BGM の ON/OFF がそのまま効く。
   使い方: sfxInit(AC, master, "assets/sfx/") を音の解錠後に1回、あとは sfx("名前", {vol, rate, pan})。 */
const SFX = { ac:null, out:null, base:"", buf:{}, loading:{}, last:{} };
const SFX_FILES = {};   // the game fills this: name -> [file, ...]
const SFX_SYNTH = {};   // name -> function(ac, out, t, opt)
function sfxInit(ac, master, base){
  if(SFX.ac || !ac) return;
  SFX.ac = ac; SFX.base = base || "assets/sfx/";
  SFX.out = ac.createGain(); SFX.out.gain.value = 0.8; SFX.out.connect(master || ac.destination);
  for(const k in SFX_FILES) for(const f of SFX_FILES[k]) sfxLoad(f);
}
function sfxLoad(f){
  if(SFX.buf[f] || SFX.loading[f] || !SFX.ac) return;
  SFX.loading[f] = true;
  fetch(SFX.base + f).then(r=>r.arrayBuffer()).then(a=>new Promise((ok,ng)=>SFX.ac.decodeAudioData(a, ok, ng)))
    .then(b=>{ SFX.buf[f]=b; }).catch(()=>{}).finally(()=>{ SFX.loading[f]=false; });
}
function sfx(name, opt){
  const ac=SFX.ac; if(!ac || ac.state!=="running") return;
  const o=opt||{}, t=ac.currentTime;
  // the same sound at most every 40 ms (footsteps and hits pile up otherwise)
  if(SFX.last[name] && t-SFX.last[name] < (o.gap||0.04)) return; SFX.last[name]=t;
  let node = SFX.out;
  if(o.pan && ac.createStereoPanner){ const p=ac.createStereoPanner(); p.pan.value=Math.max(-1,Math.min(1,o.pan)); p.connect(node); node=p; }
  if(SFX_SYNTH[name]){ SFX_SYNTH[name](ac, node, t, o); return; }
  const list=SFX_FILES[name]; if(!list) return;
  const f=list[(Math.random()*list.length)|0], b=SFX.buf[f]; if(!b){ sfxLoad(f); return; }
  const s=ac.createBufferSource(), g=ac.createGain();
  s.buffer=b; s.playbackRate.value=(o.rate||1)*(1+(Math.random()-0.5)*(o.vary===undefined?0.08:o.vary));
  g.gain.value=o.vol===undefined?1:o.vol; s.connect(g); g.connect(node); s.start(t);
}
/* ---- synth helpers ---- */
function sfxNoise(ac, sec){
  const n=Math.floor(ac.sampleRate*sec), b=ac.createBuffer(1,n,ac.sampleRate), d=b.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=Math.random()*2-1; return b;
}
function sfxEnv(g, t, a, peak, hold, rel){
  g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(peak,t+a);
  g.gain.setValueAtTime(peak,t+a+hold); g.gain.exponentialRampToValueAtTime(0.0001,t+a+hold+rel);
}
// a voiced animal cry: a buzzy tone through two formant filters, pitch following a contour [[time, Hz], ...]
function sfxVoice(ac, out, t, contour, o){
  const osc=ac.createOscillator(), vib=ac.createOscillator(), vg=ac.createGain(), f1=ac.createBiquadFilter(), f2=ac.createBiquadFilter(), g=ac.createGain(), mix=ac.createGain();
  osc.type="sawtooth"; f1.type="bandpass"; f1.frequency.value=o.f1||700; f1.Q.value=4; f2.type="bandpass"; f2.frequency.value=o.f2||1500; f2.Q.value=6;
  vib.frequency.value=o.vibHz||5; vg.gain.value=o.vib||6; vib.connect(vg); vg.connect(osc.frequency);
  osc.frequency.setValueAtTime(contour[0][1], t);
  for(const [dt,hz] of contour.slice(1)) osc.frequency.exponentialRampToValueAtTime(hz, t+dt);
  const end=contour[contour.length-1][0];
  osc.connect(f1); osc.connect(f2); f1.connect(mix); f2.connect(mix); mix.connect(g); g.connect(out);
  sfxEnv(g, t, o.att||0.05, o.vol||0.35, Math.max(0,end-(o.att||0.05)-(o.rel||0.3)), o.rel||0.3);
  if(o.breath){ const n=ac.createBufferSource(), nf=ac.createBiquadFilter(), ng=ac.createGain(); n.buffer=sfxNoise(ac,end+0.1);
    nf.type="bandpass"; nf.frequency.value=o.f1||700; nf.Q.value=1.5; n.connect(nf); nf.connect(ng); ng.connect(out); sfxEnv(ng,t,0.02,o.breath,Math.max(0,end-0.2),0.15); n.start(t); n.stop(t+end+0.1); }
  osc.start(t); vib.start(t); osc.stop(t+end+0.05); vib.stop(t+end+0.05);
}
function sfxPuff(ac, out, t, sec, hz, q, vol){
  const n=ac.createBufferSource(), f=ac.createBiquadFilter(), g=ac.createGain(); n.buffer=sfxNoise(ac,sec);
  f.type="bandpass"; f.frequency.value=hz; f.Q.value=q; n.connect(f); f.connect(g); g.connect(out); sfxEnv(g,t,0.01,vol,sec*0.3,sec*0.6); n.start(t); n.stop(t+sec);
}
/* ---- standard synth voices ---- */
SFX_SYNTH.howl   = (ac,out,t,o)=>sfxVoice(ac,out,t,[[0,380],[0.35,640],[1.3,600],[1.9,430]],{f1:800,f2:1600,vib:9,vibHz:5.5,att:0.25,rel:0.6,vol:0.3*(o.vol||1),breath:0.04});
SFX_SYNTH.bark   = (ac,out,t,o)=>{ for(let k=0;k<(o.times||2);k++) sfxVoice(ac,out,t+k*0.22,[[0,330],[0.05,420],[0.14,260]],{f1:650,f2:1400,vib:0,att:0.01,rel:0.08,vol:0.45*(o.vol||1),breath:0.12}); };
SFX_SYNTH.growl  = (ac,out,t,o)=>sfxVoice(ac,out,t,[[0,90],[0.4,110],[0.9,85]],{f1:350,f2:900,vib:20,vibHz:28,att:0.08,rel:0.25,vol:0.4*(o.vol||1),breath:0.1});
SFX_SYNTH.roar   = (ac,out,t,o)=>sfxVoice(ac,out,t,[[0,140],[0.25,220],[0.9,170],[1.3,110]],{f1:500,f2:1100,vib:25,vibHz:22,att:0.06,rel:0.4,vol:0.45*(o.vol||1),breath:0.2});
SFX_SYNTH.yelp   = (ac,out,t,o)=>sfxVoice(ac,out,t,[[0,700],[0.08,1000],[0.25,600]],{f1:900,f2:2000,vib:0,att:0.01,rel:0.12,vol:0.3*(o.vol||1)});
SFX_SYNTH.sniff  = (ac,out,t,o)=>{ for(let k=0;k<3;k++) sfxPuff(ac,out,t+k*0.13,0.09,2600,2,0.25*(o.vol||1)); };
SFX_SYNTH.breath = (ac,out,t,o)=>sfxPuff(ac,out,t,0.5,900,0.8,0.12*(o.vol||1));
SFX_SYNTH.whoosh = (ac,out,t,o)=>{ const n=ac.createBufferSource(), f=ac.createBiquadFilter(), g=ac.createGain(); n.buffer=sfxNoise(ac,0.3);
  f.type="bandpass"; f.Q.value=3; f.frequency.setValueAtTime(600,t); f.frequency.exponentialRampToValueAtTime(3000,t+0.22);
  n.connect(f); f.connect(g); g.connect(out); sfxEnv(g,t,0.04,0.3*(o.vol||1),0.06,0.18); n.start(t); n.stop(t+0.3); };
SFX_SYNTH.shimmer= (ac,out,t,o)=>{ [0,0.07,0.14,0.21].forEach((d,i)=>{ const s=ac.createOscillator(), g=ac.createGain(); s.type="triangle";
  s.frequency.value=[660,880,990,1320][i]*(o.low?0.5:1); s.connect(g); g.connect(out); sfxEnv(g,t+d,0.01,0.08*(o.vol||1),0.05,0.5); s.start(t+d); s.stop(t+d+0.7); }); };
