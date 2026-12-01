// Runtime smoke-test for divewatchsydney — executes the app script with a stub DOM + synthetic API data
const fs = require('fs');

function makeEl(id){
  const el = {
    id, textContent:'', style:{}, dataset:{}, children:[], _html:'',
    get innerHTML(){ return this._html; },
    set innerHTML(v){ this._html=v; if(v==='') this.children=[]; },
    classList:{ _s:new Set(), add(c){this._s.add(c)}, remove(c){this._s.delete(c)}, toggle(c){this._s.has(c)?this._s.delete(c):this._s.add(c)}, contains(c){return this._s.has(c)} },
    appendChild(c){ this.children.push(c); return c; },
    insertBefore(c){ this.children.push(c); return c; },
    querySelector(){ return null }, querySelectorAll(){ return [] },
    addEventListener(){}, setAttribute(){},
    previousElementSibling:null,
  };
  el.parentNode = { insertBefore(c){ return c; } };
  return el;
}
const els = {};
global.document = {
  getElementById(id){ if(!els[id]) els[id]=makeEl(id); return els[id]; },
  createElement(tag){ return makeEl('_'+tag+Math.random()); },
  querySelector(){ return null }, querySelectorAll(){ return [] },
  addEventListener(){},
  documentElement: { dataset:{} },
};
global.window = global;
const store = () => ({ _m:{}, getItem(k){return this._m[k]??null}, setItem(k,v){this._m[k]=v}, removeItem(k){delete this._m[k]} });
global.localStorage = store(); global.sessionStorage = store();

// ── synthetic Open-Meteo responses ──
function dateRange(s,e){ const out=[]; const d=new Date(s+'T00:00:00Z'); const end=new Date(e+'T00:00:00Z'); while(d<=end){ out.push(d.toISOString().slice(0,10)); d.setUTCDate(d.getUTCDate()+1);} return out; }
function q(url,k){ const m=url.match(new RegExp(k+'=([0-9-]+)')); return m?m[1]:null; }
global.fetch = async (url) => {
  const start=q(url,'start_date'), end=q(url,'end_date');
  const dates=dateRange(start,end);
  if(url.includes('marine-api')){
    const time=[],h=[],dir=[],per=[],sst=[];
    for(const dt of dates) for(let hr=0;hr<24;hr++){ time.push(dt+'T'+String(hr).padStart(2,'0')+':00'); h.push(0.6+0.2*Math.sin(hr/4)); dir.push(135); per.push(10); sst.push(17.2); }
    return { ok:true, json:async()=>({ hourly:{ time, swell_wave_height:h, swell_wave_direction:dir, swell_wave_period:per, sea_surface_temperature:sst } }) };
  }
  if(url.includes('daily=precipitation_sum')){
    return { ok:true, json:async()=>({ daily:{
      time:dates, precipitation_sum:dates.map(()=>2),
      sunrise:dates.map(dt=>dt+'T07:00'), sunset:dates.map(dt=>dt+'T17:01'),
    } }) };
  }
  const time=[],w=[],wd=[],g=[];
  for(const dt of dates) for(let hr=0;hr<24;hr++){ time.push(dt+'T'+String(hr).padStart(2,'0')+':00'); w.push(6+2*Math.cos(hr/3)); wd.push(270); g.push(9); }
  return { ok:true, json:async()=>({ hourly:{ time, wind_speed_10m:w, wind_direction_10m:wd, wind_gusts_10m:g } }) };
};

// ── run app script; expose a bridge into its scope ──
const src = fs.readFileSync('/tmp/blk1.js','utf8');
const bridge = `
;globalThis.__T = {
  get WX(){return WX}, get SITES(){return SITES}, get PREFS(){return PREFS},
  assess, dayBestVerdict, rankSitesForDay, bestDiveWindow, siteScoreChart,
  hourlySparkline, stationFor, iso, render,
  openSiteModal, closeSiteModal, buildSiteDetailHTML,
  toggleFilter, passesFilters, get FILTERS(){return FILTERS},
  get SUN(){return SUN}, shareSite, get TIDES(){return TIDES}, get BOM_TIDES(){return BOM_TIDES}, parseWindowHours, fetchZone, DAYS, CEIL, adjacent, deg2cp, shield, wetsuitRec, inferVizM, condColor, goCountForDay,
  setWin(v){ winOffset=v; }, setZone(k,v){ WX[k]=v; },
  weekTimeline, saveSnapshot, loadSnapshot, buildICS, renderCoastMap, toggleMapView, get mapView(){return mapView}, rankSitesForDay2:rankSitesForDay,
};`;
let errors = [];
try { (0,eval)(src + bridge); } catch(e){ errors.push('LOAD: '+e.stack); console.log('LOAD FAIL', e.message); process.exit(1); }

(async ()=>{
  await new Promise(r=>setTimeout(r,400)); // let fetchAll settle
  const $=globalThis.__T;
  const T = async (name, fn) => { try { await fn(); console.log('PASS', name); } catch(e){ errors.push(name+': '+(e.stack||e)); console.log('FAIL', name, e.message); } };
  const assert = (c,m) => { if(!c) throw new Error(m); };

  await T('fetchAll populated all zones', ()=>{ assert(Object.keys($.WX).length===8,'zones='+Object.keys($.WX).length); assert($.WX['Kiama'].days.length>=7,'days='+$.WX['Kiama'].days.length); });
  await T('render produced verdict band', ()=>{ assert(document.getElementById('verdict-area').innerHTML.includes('verdict-band'),'no verdict band'); });
  await T('7 day tabs, star on best day', ()=>{
    $.render();
    const tabs=document.getElementById('day-tabs').children;
    assert(tabs.length===7,'tabs='+tabs.length);
    assert(tabs.some(t=>t.innerHTML.includes('★')),'no star');
  });
  await T('gust captured in day summary', ()=>{ assert($.WX['Kiama'].days[1].gust!=null,'gust missing'); });
  await T('harbour swell-ceiling exemption', ()=>{
    const clifton=$.SITES.find(s=>s.id==='clifton-gardens');
    const r=$.assess(clifton,{date:$.iso(0),swell:2.6,swellDir:135,period:10,wind:8,windDir:270,gust:10,temp:17},$.PREFS);
    assert(r.verdict!=='NO','harbour got NO: '+r.reason);
    assert(r.reason.includes('ocean is rough'),'missing rough-ocean note: '+r.reason);
  });
  await T('ocean site still hits hard ceiling', ()=>{
    const lr=$.SITES.find(s=>s.id==='long-reef');
    const r=$.assess(lr,{date:$.iso(0),swell:2.6,swellDir:135,period:10,wind:8,windDir:270,temp:17},$.PREFS);
    assert(r.verdict==='NO'&&r.reason.includes('Hard ceiling'),r.reason);
  });
  await T('wind hard ceiling still applies in harbour', ()=>{
    const clifton=$.SITES.find(s=>s.id==='clifton-gardens');
    const r=$.assess(clifton,{date:$.iso(0),swell:0.5,swellDir:135,period:10,wind:30,windDir:270,temp:17},$.PREFS);
    assert(r.verdict==='NO'&&r.reason.includes('Hard ceiling'),r.reason);
  });
  await T('gusty note appears', ()=>{
    const sb=$.SITES.find(s=>s.id==='shelly-beach-manly');
    const r=$.assess(sb,{date:$.iso(0),swell:0.3,swellDir:225,period:10,wind:8,windDir:270,gust:20,temp:17},$.PREFS);
    assert(r.reason.includes('gusty'),r.reason);
  });
  await T('dayBestVerdict survives a failed zone', ()=>{
    const saved=$.WX['Kiama']; $.setZone('Kiama',{days:[],failed:true});
    const v=$.dayBestVerdict($.iso(0));
    $.setZone('Kiama',saved);
    assert(v!=='loading','still loading');
  });
  await T('rankSitesForDay orders within verdict bucket', ()=>{
    const ranked=$.rankSitesForDay($.iso(0));
    const gos=ranked.filter(x=>x.r.verdict==='GO');
    const qv=e=>e.r.eff?.swell!=null?e.r.eff.swell/$.PREFS.maxSwell*0.6+e.r.eff.wind/$.PREFS.maxWind*0.4:99;
    for(let i=1;i<gos.length;i++) assert(qv(gos[i-1])<=qv(gos[i])+1e-9,'order broken at '+i);
    assert(gos.length>0,'no GO sites with easy synthetic data');
  });
  await T('render across all day offsets', ()=>{ for(let i=0;i<7;i++){ $.setWin(i); $.render(); } $.setWin(1); $.render(); });
  await T('bestDiveWindow + score chart for every site', ()=>{
    const d=$.iso(0);
    for(const site of $.SITES){
      const dd=$.WX[site.region].days.find(x=>x.date===d);
      const w=$.bestDiveWindow(d, $.stationFor(site), dd, site);
      assert(w.window,'no window for '+site.id);
      $.siteScoreChart(site, dd, d, w.window);
    }
  });
  await T('site modal opens with full detail for every site', ()=>{
    for(const site of $.SITES){
      $.openSiteModal(site.id);
      const html=document.getElementById('site-modal-content').innerHTML;
      assert(html.includes(site.name),'name missing for '+site.id);
      assert(html.includes('Best window'),'window missing for '+site.id);
      assert(document.getElementById('site-modal-overlay').style.display==='flex','overlay not shown');
    }
    $.closeSiteModal();
    assert(document.getElementById('site-modal-overlay').style.display==='none','overlay not hidden');
  });
  await T('modal content refreshes on render/day switch', ()=>{
    $.openSiteModal('bare-island');
    $.setWin(2); $.render();
    const html=document.getElementById('site-modal-content').innerHTML;
    assert(html.includes('Bare Island'),'stale modal');
    $.closeSiteModal(); $.setWin(1); $.render();
  });
  await T('Todays Picks: 3 ranked cards render', ()=>{
    $.render();
    const html=document.getElementById('site-list-area').innerHTML;
    assert(html.includes("Today's picks"),'no picks header');
    assert((html.match(/pick-card/g)||[]).length>=3,'fewer than 3 pick cards');
    assert(html.includes('pick-rank'),'no rank badges');
  });
  await T('verdict chips: GO / MAYBE / NO filtering', ()=>{
    const rest=document.getElementById('site-rest-area').innerHTML;
    assert(rest.includes('chips-row'),'no chips row');
    assert(rest.includes('v-go')&&rest.includes('v-maybe')&&rest.includes('v-no'),'missing verdict chips');
    $.toggleFilter('vGo');
    let ranked=$.rankSitesForDay($.iso(0)).filter($.passesFilters);
    assert(ranked.every(e=>e.r.verdict==='GO'),'non-GO passed GO filter');
    $.toggleFilter('vMaybe');
    ranked=$.rankSitesForDay($.iso(0)).filter($.passesFilters);
    assert(ranked.every(e=>e.r.verdict==='GO'||e.r.verdict==='MAYBE'),'NO passed GO+MAYBE filter');
    $.toggleFilter('vGo'); $.toggleFilter('vMaybe');
    assert(!$.FILTERS.vGo&&!$.FILTERS.vMaybe,'filters not cleared');
  });
  await T('only verdict chips remain (no region/shore/solo)', ()=>{
    $.render();
    const rest=document.getElementById('site-rest-area').innerHTML;
    assert(!rest.includes("toggleFilter('rNB')")&&!rest.includes("toggleFilter('rIL')")&&!rest.includes('chips-sep'),'region chips still present');
    assert(!rest.includes('Solo')&&!rest.includes('Shore'),'shore/solo chip still present');
    assert(rest.includes('v-go')&&rest.includes('v-maybe')&&rest.includes('v-no'),'verdict chips missing');
  });
  await T('region headers show GO counts', ()=>{
    $.render();
    const rest=document.getElementById('site-rest-area').innerHTML;
    assert(/title="\d+ GO · \d+ MAYBE · \d+ NO"/.test(rest),'no count title attr');
  });
  await T('sun times loaded; windows respect first light', ()=>{
    assert(Object.keys($.SUN).length>0,'SUN empty');
    const d=$.iso(0);
    assert($.SUN[d].riseH===7,'riseH wrong');
    // With 7am sunrise, no suggested window should start before 6:30am
    for(const site of $.SITES){
      const dd=$.WX[site.region].days.find(x=>x.date===d);
      const w=$.bestDiveWindow(d,$.stationFor(site),dd,site).window;
      if(w.includes('🌙')) continue; // explicit night dive
      const start=w.split('–')[0];
      const m=start.match(/^(\d+)(?::(\d+))?/);
      if(m){
        let h=+m[1]+(+(m[2]||0))/60;
        if(/pm/.test(start)&&h<12) h+=12;
        else if(!/am|pm/.test(start)&&/pm/.test(w)&&h<6) h+=12; // "2–4pm" style inherits pm
        assert(h>=6.5,'pre-dawn window '+w+' for '+site.id);
      }
    }
  });
  await T('popup has share button, week dots, first light', ()=>{
    $.openSiteModal('bare-island');
    const html=document.getElementById('site-modal-content').innerHTML;
    assert(html.includes('share-btn'),'no share button');
    assert(html.includes('week ahead'),'no week dots');
    assert(html.includes('first light'),'no first light line');
    $.closeSiteModal();
  });
  await T('sparkline renders with tide layer', ()=>{
    const d=$.iso(0);
    const hd=$.WX['Sydney Harbour'].days.find(x=>x.date===d);
    const html=$.hourlySparkline(hd,'7am–9am',{station:'fort-denison',dateKey:d});
    assert(html.includes('svg'),'no svg');
  });


  // ═══════════ DEEP AUDIT BATTERY ═══════════

  await T('deg2cp compass sectors incl. boundaries & wrap', ()=>{
    const cases=[[0,'N'],[10,'N'],[22,'N'],[23,'NE'],[45,'NE'],[67,'NE'],[68,'E'],[90,'E'],[135,'SE'],[180,'S'],[225,'SW'],[270,'W'],[315,'NW'],[337,'NW'],[338,'N'],[359,'N'],[360,'N'],[720,'N'],[-45,'NW'],[-90,'W']];
    for(const [deg,cp] of cases) assert($.deg2cp(deg)===cp,deg+'° → '+$.deg2cp(deg)+', expected '+cp);
    assert($.deg2cp(null)===null,'null should stay null');
  });

  await T('adjacent(): identity, neighbours, wrap-around, non-adjacent', ()=>{
    assert($.adjacent('N','N'),'identity');
    assert($.adjacent('N','NE')&&$.adjacent('N','NW'),'neighbours');
    assert($.adjacent('NW','N'),'wrap');
    assert(!$.adjacent('N','E')&&!$.adjacent('N','S')&&!$.adjacent('W','E'),'far sectors');
    assert(!$.adjacent(null,'N')&&!$.adjacent('N',undefined),'null-safe');
  });

  await T('shield(): exact factors + bounds over 200 random inputs', ()=>{
    const h=$.shield({shelterDir:'harbour'},1.0,10,90,90,10);
    assert(Math.abs(h.swell-0.03)<1e-9&&Math.abs(h.wind-5.2)<1e-9,'harbour 0.03/0.52');
    const n=$.shield({shelterDir:['N'],exposedDir:['S']},1.0,10,null,null,10);
    assert(n.swell===1.0&&n.wind===10,'missing dirs must be neutral');
    const sh=$.shield({shelterDir:['W'],exposedDir:[]},1.0,10,270,270,10);
    assert(Math.abs(sh.swell-0.32)<1e-9&&Math.abs(sh.wind-5.2)<1e-9,'sheltered 0.32/0.52');
    const lp=$.shield({shelterDir:['W'],exposedDir:[]},1.0,10,270,270,15);
    assert(Math.abs(lp.swell-0.82)<1e-9,'long-period diffraction 0.82');
    const ex=$.shield({shelterDir:['W'],exposedDir:['E']},1.0,10,90,90,10);
    assert(Math.abs(ex.swell-1.30)<1e-9&&Math.abs(ex.wind-12.5)<1e-9,'exposed 1.30/1.25');
    let rnd=42; const rand=()=>{rnd=(rnd*48271)%2147483647;return rnd/2147483647;};
    for(let i=0;i<200;i++){
      const s=rand()*3,w=rand()*30,wd=rand()*360,sd=rand()*360,p=5+rand()*15;
      const site=$.SITES[Math.floor(rand()*$.SITES.length)];
      const r=$.shield(site,s,w,wd,sd,p);
      assert(r.swell>=0&&r.wind>=0&&r.swell<=s*1.3+1e-9&&r.wind<=w*1.25+1e-9,'bounds violated for '+site.id);
    }
  });

  await T('period multiplier exact table on neutral site', ()=>{
    const neutral={id:'x',shelterDir:[],exposedDir:[],entry:'shore',depthMin:0,depthMax:15,notes:''};
    const base={date:$.iso(0),swellDir:90,windDir:90,wind:5,temp:17};
    const effAt=p=>$.assess(neutral,{...base,swell:0.5,period:p},$.PREFS).eff.swell;
    assert(Math.abs(effAt(5)-0.40)<1e-9,'<8s ×0.8: '+effAt(5));
    assert(Math.abs(effAt(10)-0.50)<1e-9,'8–12s ×1.0: '+effAt(10));
    assert(Math.abs(effAt(14)-0.60)<1e-9,'12–16s ×1.2: '+effAt(14));
    assert(Math.abs(effAt(20)-0.70)<1e-9,'≥16s ×1.4: '+effAt(20));
  });

  await T('surge depth = period²/4 reflected in notes', ()=>{
    const deep={id:'x',shelterDir:[],exposedDir:[],entry:'shore',depthMin:0,depthMax:30,notes:''};
    const r=$.assess(deep,{date:$.iso(0),swell:0.2,period:10,wind:4,windDir:90,swellDir:90,temp:17},$.PREFS);
    assert(r.reason.includes('surge above 25m'),'10s→25m: '+r.reason);
    const shallow={...deep,depthMax:20};
    const r2=$.assess(shallow,{date:$.iso(0),swell:0.2,period:10,wind:4,windDir:90,swellDir:90,temp:17},$.PREFS);
    assert(r2.reason.includes('surge throughout'),'25m ≥ 20m max: '+r2.reason);
  });

  await T('assess monotonicity: worse conditions never improve verdict (400 random)', ()=>{
    const rank={NO:0,MAYBE:1,GO:2};
    const neutral={id:'x',shelterDir:[],exposedDir:[],entry:'shore',depthMin:0,depthMax:15,notes:''};
    let rnd=1234; const rand=()=>{rnd=(rnd*48271)%2147483647;return rnd/2147483647;};
    for(let i=0;i<400;i++){
      const s=rand()*2.6,w=rand()*30,p=6+rand()*12;
      const dd={date:$.iso(0),swell:s,wind:w,period:p,windDir:90,swellDir:90,temp:17};
      const r1=rank[$.assess(neutral,dd,$.PREFS).verdict];
      const r2=rank[$.assess(neutral,{...dd,swell:s+0.3},$.PREFS).verdict];
      const r3=rank[$.assess(neutral,{...dd,wind:w+4},$.PREFS).verdict];
      assert(r2<=r1,'swell+0.3 improved verdict at s='+s.toFixed(2)+' w='+w.toFixed(1));
      assert(r3<=r1,'wind+4 improved verdict at s='+s.toFixed(2)+' w='+w.toFixed(1));
    }
  });

  await T('hard/compound ceiling exact boundaries', ()=>{
    const neutral={id:'x',shelterDir:[],exposedDir:[],entry:'shore',depthMin:0,depthMax:15,notes:''};
    const dd=o=>({date:$.iso(0),period:10,windDir:90,swellDir:90,temp:17,...o});
    assert($.assess(neutral,dd({swell:2.5,wind:5}),$.PREFS).reason.includes('Hard ceiling'),'swell 2.5 must hard-NO');
    assert(!$.assess(neutral,dd({swell:2.49,wind:5}),$.PREFS).reason.includes('Hard ceiling'),'swell 2.49 not hard ceiling');
    assert($.assess(neutral,dd({swell:0.1,wind:28}),$.PREFS).reason.includes('Hard ceiling'),'wind 28 must hard-NO');
    assert($.assess(neutral,dd({swell:0.1,wind:27.9}),$.PREFS).verdict!=='NO'||!$.assess(neutral,dd({swell:0.1,wind:27.9}),$.PREFS).reason.includes('Hard ceiling'),'wind 27.9 not hard ceiling');
    assert($.assess(neutral,dd({swell:2.0,wind:20}),$.PREFS).reason.includes('Compound'),'2.0m+20kt compound');
    assert(!$.assess(neutral,dd({swell:1.99,wind:20}),$.PREFS).reason.includes('Compound'),'1.99m+20kt not compound');
  });

  await T('wetsuit bands: <20°C ⇒ 7mm/drysuit; comfort never improves as temp drops', ()=>{
    assert($.wetsuitRec(22).suit==='3mm / shorty','22°');
    assert($.wetsuitRec(20).suit==='5mm','20°');
    assert($.wetsuitRec(19.9).suit.includes('7mm'),'19.9° must be 7mm+: '+$.wetsuitRec(19.9).suit);
    assert($.wetsuitRec(15).suit.includes('drysuit'),'15°');
    assert($.wetsuitRec(12.9).suit.includes('hood'),'12.9°');
    let prevGood=true;
    for(const t of [23,21,19,17,16.5,15,13,12,10]){
      const g=$.wetsuitRec(t).good;
      assert(!(g&&!prevGood),'good flag improved as temp dropped at '+t);
      prevGood=g;
    }
  });

  await T('inferVizM monotone: viz never improves with more swell/wind', ()=>{
    for(let s=0;s<=1.2;s+=0.05) for(let w=0;w<=25;w+=1){
      assert($.inferVizM(s+0.05,w)<=$.inferVizM(s,w),'swell viz jump at '+s+','+w);
      assert($.inferVizM(s,w+1)<=$.inferVizM(s,w),'wind viz jump at '+s+','+w);
    }
  });

  await T('condColor threshold boundaries', ()=>{
    assert($.condColor(0.60,1)==='var(--go)','0.60 go');
    assert($.condColor(0.601,1)==='var(--text)','0.601 text');
    assert($.condColor(0.85,1)==='var(--text)','0.85 text');
    assert($.condColor(0.851,1)==='var(--maybe)','0.851 maybe');
    assert($.condColor(1.0,1)==='var(--maybe)','1.0 maybe');
    assert($.condColor(1.001,1)==='var(--no)','1.001 no');
  });

  await T('BoM tide parse: round-trip times, sane heights, 4 stations', ()=>{
    const stations=Object.keys($.TIDES);
    assert(stations.length===4,'stations='+stations.length);
    let n=0;
    for(const st of stations) for(const [dk,exs] of Object.entries($.TIDES[st])) for(const e of exs){
      n++;
      assert(e.height>0&&e.height<2.6,'height '+e.height+' at '+st+' '+dk);
      assert(['High','Low'].includes(e.type),'bad type');
      const back=e.dt.toLocaleTimeString('en-AU',{timeZone:'Australia/Sydney',hour:'2-digit',minute:'2-digit',hour12:false});
      assert(back===e.timeStr,'TZ round-trip failed '+st+' '+dk+': '+e.timeStr+' ≠ '+back);
    }
    assert(n>80,'too few tide entries: '+n);
  });

  await T('tide coverage: real or synthesized for every 1-2 day source gap', ()=>{
    const rawGapBack=(st,dk)=>{ // days back to nearest raw entry (1..3+)
      for(let b=1;b<=3;b++){
        const d=new Date(dk+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()-b);
        if($.BOM_TIDES[st][d.toISOString().slice(0,10)]) return b;
      }
      return 99;
    };
    for(let i=-1;i<=6;i++){
      const dk=$.iso(i);
      for(const st of Object.keys($.TIDES)){
        const entries=$.TIDES[st][dk]||[];
        if($.BOM_TIDES[st][dk]){
          assert(entries.length>=3,st+' raw day too few entries '+dk);
          assert(!entries.some(e=>e.approx),'raw day marked approx '+dk);
        } else if(rawGapBack(st,dk)<=2){
          assert(entries.length>=2,st+' gap not synthesized '+dk);
          assert(entries.every(e=>e.approx),'synth not flagged approx '+dk);
          entries.forEach(e=>{
            const back=e.dt.toLocaleTimeString('en-AU',{timeZone:'Australia/Sydney',hour:'2-digit',minute:'2-digit',hour12:false});
            assert(back===e.timeStr,'synth TZ round-trip '+st+' '+dk);
            assert(e.height>0&&e.height<2.6,'synth height');
          });
        } // >2-day raw gap: legitimately absent, UI warns
      }
    }
  });

  await T('sydneyToUTC (extracted from source) survives both DST transitions', ()=>{
    const m=src.match(/function sydneyToUTC\(dateKey, timeStr\)\{[\s\S]*?\n  \}/);
    assert(m,'could not extract sydneyToUTC from source');
    const fn=(0,eval)('('+m[0].replace('function sydneyToUTC','function')+')');
    const rt=(dk,ts)=>fn(dk,ts).toLocaleTimeString('en-AU',{timeZone:'Australia/Sydney',hour:'2-digit',minute:'2-digit',hour12:false});
    const cases=[['2026-07-15','06:30'],['2026-10-03','23:45'],['2026-10-04','01:30'],['2026-10-04','03:30'],['2026-10-05','06:00'],['2026-12-25','12:00'],['2026-01-16','00:17'],['2027-04-04','01:00'],['2026-04-05','12:00']];
    for(const [dk,ts] of cases) assert(rt(dk,ts)===ts,dk+' '+ts+' → '+rt(dk,ts));
  });

  await T('parseWindowHours round-trips every fmtH output 6am–5:30pm', ()=>{
    const fmtH=h=>{const dt=new Date(2000,0,1,Math.floor(h),(h%1)*60|0);return dt.toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit',hour12:true}).replace(':00','').toLowerCase().replace(' ','');};
    for(let h=6;h<=15.5;h+=0.5){
      const win=fmtH(h)+'–'+fmtH(h+2);
      const p=$.parseWindowHours(win);
      assert(Math.abs(p.start-h)<0.02,'start of "'+win+'" → '+p.start);
      assert(Math.abs(p.end-(h+2))<0.02,'end of "'+win+'" → '+p.end);
    }
  });

  await T('bestDiveWindow invariants: daylight, ordered, bounded (29 sites × 7 days)', ()=>{
    for(let i=0;i<=6;i++){
      const dk=$.iso(i);
      for(const site of $.SITES){
        const dd=$.WX[site.region].days.find(x=>x.date===dk);
        const w=$.bestDiveWindow(dk,$.stationFor(site),dd,site);
        if(w.window.includes('🌙')) continue;
        const p=$.parseWindowHours(w.window);
        assert(p.start>=6.4&&p.start<=17,'start out of range: '+w.window+' ('+site.id+')');
        assert(p.end>p.start&&p.end<=19.5,'end out of range: '+w.window+' ('+site.id+')');
      }
    }
  });

  await T('dayBestVerdict & goCountForDay agree with full rankings all week', ()=>{
    for(let i=0;i<=6;i++){
      const dk=$.iso(i);
      const ranked=$.rankSitesForDay(dk).filter(e=>e.dd);
      const gos=ranked.filter(e=>e.r.verdict==='GO').length;
      const maybes=ranked.filter(e=>e.r.verdict==='MAYBE').length;
      const expect=gos>0?'GO':maybes>0?'MAYBE':'NO';
      assert($.dayBestVerdict(dk)===expect,'dayBestVerdict mismatch '+dk);
      assert($.goCountForDay(dk)===gos,'goCount mismatch '+dk+': '+$.goCountForDay(dk)+'≠'+gos);
    }
  });

  await T('wind aligns by timestamp when API grids differ', async ()=>{
    const realFetch=global.fetch;
    global.fetch=async(url)=>{
      const start=q(url,'start_date'), end=q(url,'end_date');
      const dates=dateRange(start,end);
      if(url.includes('marine-api')){
        const time=[],h=[],dir=[],per=[],sst=[];
        for(const dt of dates) for(let hr=0;hr<24;hr++){ time.push(dt+'T'+String(hr).padStart(2,'0')+':00'); h.push(0.5); dir.push(135); per.push(10); sst.push(17); }
        return {ok:true,json:async()=>({hourly:{time,swell_wave_height:h,swell_wave_direction:dir,swell_wave_period:per,sea_surface_temperature:sst}})};
      }
      // wind grid starts 3 hours late; wind value === hour number (sentinel)
      const time=[],w=[],wd=[],g=[];
      for(const dt of dates) for(let hr=3;hr<24;hr++){ time.push(dt+'T'+String(hr).padStart(2,'0')+':00'); w.push(hr); wd.push(270); g.push(hr+1); }
      return {ok:true,json:async()=>({hourly:{time,wind_speed_10m:w,wind_direction_10m:wd,wind_gusts_10m:g}})};
    };
    try{
      sessionStorage._m={};
      await $.fetchZone('ZZTEST',{lat:0,lng:0});
      const day=$.WX['ZZTEST'].days.find(x=>x.date===$.iso(0));
      const h9=day.hours.find(h=>h.hour===9);
      assert(h9.wind===9,'hour 9 wind should be 9 (timestamp-aligned), got '+h9.wind);
      const h2=day.hours.find(h=>h.hour===2);
      assert(h2.wind===0,'missing wind hour should default 0, got '+h2.wind);
      delete $.WX['ZZTEST'];
    } finally { global.fetch=realFetch; sessionStorage._m={}; }
  });


  await T('week timeline renders 7 tappable days', ()=>{
    const html=$.weekTimeline();
    assert(html.includes('svg'),'no svg');
    assert((html.match(/winOffset=\d+;render\(\)/g)||[]).length===7,'day tap zones != 7');
    assert(html.includes('Week trend'),'no title');
  });
  await T('snapshot save/load round-trip restores forecast', ()=>{
    $.saveSnapshot();
    const raw=localStorage.getItem('dws-snap');
    assert(raw&&raw.length>1000,'snapshot not saved');
    const zonesBefore=Object.keys($.WX).length;
    assert($.loadSnapshot()===true,'loadSnapshot failed');
    assert(Object.keys($.WX).length===zonesBefore,'zones lost in round-trip');
    assert($.WX['Kiama'].days.length>=7,'days lost');
  });
  await T('ICS event well-formed with Sydney TZ window', ()=>{
    const site=$.SITES.find(s=>s.id==='bare-island');
    const d=$.iso(0);
    const dd=$.WX[site.region].days.find(x=>x.date===d);
    const r=$.assess(site,dd,$.PREFS);
    const win=$.bestDiveWindow(d,$.stationFor(site),dd,site).window;
    const ics=$.buildICS(site,r,d,win);
    assert(ics.includes('BEGIN:VCALENDAR')&&ics.includes('END:VCALENDAR'),'wrapper');
    assert(ics.includes('DTSTART;TZID=Australia/Sydney:'+d.replace(/-/g,'')),'DTSTART date');
    assert(ics.includes('SUMMARY:')&&ics.includes(site.name),'summary');
    const mS=ics.match(/DTSTART;[^:]*:(\d{8}T\d{6})/), mE=ics.match(/DTEND;[^:]*:(\d{8}T\d{6})/);
    assert(mS&&mE&&mE[1]>mS[1],'end not after start');
  });
  await T('coast map: one dot per filtered site, all tappable', ()=>{
    const ranked=$.rankSitesForDay2($.iso(0));
    const html=$.renderCoastMap(ranked);
    assert((html.match(/openSiteModal\(/g)||[]).length===ranked.length,'dot count mismatch');
    assert(html.includes('TASMAN SEA')&&html.includes('map-land'),'no coastline');
    assert((html.match(/<polygon/g)||[]).length>=5,'missing land + 4 water bodies');
  });
  await T('map toggle switches list to map and back', ()=>{
    const was=$.mapView;
    if(was) $.toggleMapView();
    $.toggleMapView();
    assert($.mapView===true,'map not on');
    assert(document.getElementById('site-rest-area').innerHTML.includes('TASMAN SEA'),'map not rendered');
    $.toggleMapView();
    assert($.mapView===false,'map not off');
    assert(document.getElementById('site-rest-area').innerHTML.includes('ncs-'),'list not restored');
  });


  await T('Voodoo added with site-specific 0.5m swell cap', ()=>{
    const v=$.SITES.find(x=>x.id==='voodoo');
    assert(v,'voodoo missing');
    assert(v.maxSwell===0.5,'no site cap');
    assert(v.entry==='shore'&&v.solo===false,'entry/solo wrong');
    const dd=o=>({date:$.iso(0),period:10,windDir:270,swellDir:270,wind:5,temp:17,...o});
    // 0.7m offshore-sheltered would pass the 1.0m general bar but must fail Voodoo's 0.5m cap
    const eff=$.assess(v,dd({swell:2.2}),$.PREFS);
    assert(eff.eff.swell>0.5,'test setup: need eff swell over cap, got '+eff.eff.swell);
    assert(eff.verdict==='NO'&&eff.reason.includes('site limit'),'site cap not enforced: '+eff.reason);
    // a general-bar site with the same conditions should not be NO on swell
    const gb=$.SITES.find(x=>x.id==='shelly-beach-manly');
    const r2=$.assess(gb,dd({swell:2.2}),$.PREFS);
    assert(r2.eff.swell<=1.0,'comparison site setup');
  });
  await T('site cap never loosens the general bar', ()=>{
    const v=$.SITES.find(x=>x.id==='voodoo');
    const r=$.assess(v,{date:$.iso(0),swell:0.9,swellDir:270,period:10,wind:5,windDir:270,temp:17},$.PREFS);
    if(r.eff.swell>0.5) assert(r.verdict==='NO','cap should bind');
  });
  await T('every site with maxSwell has it at or under the GO bar', ()=>{
    for(const s2 of $.SITES) if(s2.maxSwell!=null)
      assert(s2.maxSwell>0 && s2.maxSwell<=$.PREFS.maxSwell, s2.id+' cap out of range');
  });


  await T('tide data integrity: 2-4 alternating tides, ascending, sane heights', ()=>{
    let n=0;
    for(const [st,days] of Object.entries($.BOM_TIDES)){
      for(const [d,v] of Object.entries(days)){
        n++;
        assert(v.length>=2&&v.length<=4, st+' '+d+' has '+v.length+' tides');
        const ts=v.map(e=>e.slice(1,5));
        assert(ts.join()===[...ts].sort().join(),'times not ascending '+st+' '+d);
        for(let i=1;i<v.length;i++) assert(v[i][0]!==v[i-1][0],'H/L not alternating '+st+' '+d);
        for(const e of v){ const h=+e.slice(5); assert(h>0&&h<270,'bad height '+st+' '+d); }
      }
    }
    assert(n>2500,'too few tide days: '+n);
  });
  await T('no tide gaps across the next 6 months', ()=>{
    const miss=[];
    for(let i=0;i<180;i++){
      const dk=$.iso(i);
      if(!$.BOM_TIDES['fort-denison'][dk]) miss.push(dk);
    }
    assert(miss.length===0,'missing tide days: '+miss.slice(0,5));
  });

  await T('dive windows are in Sydney time whatever the viewer\'s time zone', ()=>{
    const {execFileSync}=require('child_process');
    if(process.env.DWS_TZ_CHILD) return;
    for(const tz of ['UTC','Asia/Singapore','America/Los_Angeles']){
      const out=execFileSync(process.execPath,[__filename],{env:{...process.env,TZ:tz,DWS_TZ_CHILD:'1'},encoding:'utf8'});
      assert(/ALL CHECKS PASSED/.test(out),'harness fails under TZ='+tz);
    }
  });
  if(errors.length){ console.log('\n=== '+errors.length+' FAILURE(S) ==='); process.exit(1); }
  console.log('\nALL CHECKS PASSED');
  process.exit(0);
})();
