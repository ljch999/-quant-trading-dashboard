const API=location.origin,AUTOMATION_API='https://jiacheng-ai-stock-terminal-7a6w.onrender.com',WS='wss://fx-ws.gateio.ws/v4/ws/usdt';
const $=s=>document.querySelector(s), qsa=s=>[...document.querySelectorAll(s)];
let pairs=[],mkt={},bars={},selected='',side='long',ticker=null,candleSocket=null,currentTf='1h',aiOn=false,aiTimer=null;
let sim=JSON.parse(localStorage.getItem('jcPaperV3')||'null')||{balance:1000,positions:[],orders:[]};
let vip=localStorage.getItem('jiachengPlan')==='vip';
const fmt=(x,d=2)=>Number(x||0).toLocaleString(undefined,{maximumFractionDigits:d}), pct=x=>(x>=0?'+':'')+fmt(x,2)+'%';
const save=()=>localStorage.setItem('jcPaperV3',JSON.stringify(sim));
const api=async path=>{const r=await fetch(API+path);if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fallback=[['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT'],['XRP/USDT','XRP_USDT'],['DOGE/USDT','DOGE_USDT'],['BNB/USDT','BNB_USDT'],['SUI/USDT','SUI_USDT'],['ADA/USDT','ADA_USDT'],['LINK/USDT','LINK_USDT'],['AVAX/USDT','AVAX_USDT']];

function setStatus(t){$('#status').textContent=t}
function newsEsc(s){return String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}
function newsAge(iso){const t=Date.parse(iso||'');if(!Number.isFinite(t))return '';const sec=Math.max(0,Math.floor((Date.now()-t)/1000));if(sec<60)return '刚刚';if(sec<3600)return Math.floor(sec/60)+'分钟前';if(sec<86400)return Math.floor(sec/3600)+'小时前';return Math.floor(sec/86400)+'天前'}
function renderNews(items=[]){
  const list=$('#newsList'),status=$('#newsStatus');if(!list)return;
  if(!items.length){list.innerHTML='<div class="news-empty">暂时没有抓到新的全球重点消息</div>';if(status)status.textContent='等待新消息';return}
  list.innerHTML=items.slice(0,20).map(x=>{
    const impact=x.impact||'市场'; const cls=impact==='利多'?'up':impact==='利空'?'down':'hot';
    return '<article class="news-item"><div class="news-meta">'+newsEsc(newsAge(x.time))+'<span class="news-source">'+newsEsc(x.source||x.domain||'全球')+'</span></div><div class="news-title"><a href="'+newsEsc(x.url||'#')+'" target="_blank" rel="noopener noreferrer">'+newsEsc(x.title)+'</a></div><span class="news-tag '+cls+'">'+newsEsc(impact)+'</span></article>'
  }).join('');
  if(status)status.textContent='● 全球实时 · '+new Date().toLocaleTimeString();
}
function renderAiNews(d){
  const list=$('#newsList'),status=$('#newsStatus');if(!list)return;
  const action=d?.action==='LONG'?'做多':d?.action==='SHORT'?'做空':'观望';
  const cls=d?.action==='LONG'?'up':d?.action==='SHORT'?'down':'hot';
  list.innerHTML='<article class="news-item"><div class="news-meta">AI实时分析 <span class="news-source">'+newsEsc(d?.symbol||'TOP 10')+'</span></div><div class="news-title">'+newsEsc(d?.marketMessage||d?.reason||'AI正在等待有效市场信号')+'</div><span class="news-tag '+cls+'">'+action+' · '+newsEsc(String(d?.confidence??'--'))+'%</span></article>';
  if(status)status.textContent='● AI实时 · '+new Date().toLocaleTimeString();
}
function updatePlan(){
  $('#planBadge').textContent=vip?'VIP版':'免费版';$('#planBadge').className='badge '+(vip?'vip':'');
  $('#planTitle').textContent=vip?'VIP版':'免费版';$('#planDesc').textContent=vip?'全量化功能 · AI AUTO · 回测 · 风控 · 扫描':'实时行情 · K线 · 模拟交易';
  $('#planToggle').textContent=vip?'VIP已开启':'切换VIP';document.body.classList.toggle('vip-mode',vip);
  qsa('.qtab.vip').forEach(b=>{b.classList.toggle('locked',!vip);b.textContent=(b.dataset.tab==='ai'?'AI 全自动':({backtest:'回测',risk:'风控',scanner:'扫描'}[b.dataset.tab]||''))+(vip?'':' 🔒')});
}
function requireVip(fn){if(vip){fn();return}const p=prompt('请输入VIP密码');if(p==='88888'){vip=true;localStorage.setItem('jiachengPlan','vip');updatePlan();fn()}else if(p!==null)alert('密码错误')}
function connectTicker(){
  try{ticker?.close()}catch{};ticker=new WebSocket(WS);
  ticker.onopen=()=>ticker.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(x=>x[1])}));
  ticker.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.tickers')return;const arr=Array.isArray(z.result)?z.result:[z.result];arr.filter(Boolean).forEach(x=>{if(mkt[x.contract])Object.assign(mkt[x.contract],{last:+x.last||0,change:+x.change_percentage||0,vol:+x.volume_24h_quote||0,high:+x.high_24h||0,low:+x.low_24h||0})});updatePrices();checkStops();}catch{}};
  ticker.onerror=()=>setStatus('● 实时重连中');
  ticker.onclose=()=>{if(ticker&&ticker.readyState===WebSocket.CLOSED){setTimeout(()=>connectTicker(),1200)}};
}
function closeCandles(){try{candleSocket?.close()}catch{};candleSocket=null}
function connectCandles(){
  closeCandles(); if(!pairs.length)return;
  const s=new WebSocket(WS); candleSocket=s;
  s.onopen=()=>pairs.forEach(p=>s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[currentTf,p[1]]})));
  s.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.candlesticks'||!z.result)return;const rows=Array.isArray(z.result)?z.result:[z.result];rows.forEach(r=>{const name=Array.isArray(r)?String(r[6]||''):String(r.n||'');const symbol=name.includes('_')?name.split('_').slice(1).join('_'):selected;const rawT=Array.isArray(r)?+r[0]:+r.t;const v=Array.isArray(r)?{t:rawT<1e12?rawT*1000:rawT,o:+r[5],h:+r[3],l:+r[4],c:+r[2]}:{t:rawT<1e12?rawT*1000:rawT,o:+r.o,h:+r.h,l:+r.l,c:+r.c};if(!v.t||!v.c)return;let a=bars[symbol]||[],i=a.findIndex(q=>q.t===v.t);if(i>=0)a[i]=v;else a.push(v);bars[symbol]=a.sort((a,b)=>a.t-b.t).slice(-120);if(symbol===selected){drawChart();updateSignal()}})}catch{}};
  s.onerror=()=>setStatus('● K线重连中');
  s.onclose=()=>{if(s===candleSocket&&pairs.length){setTimeout(()=>{if(s===candleSocket)connectCandles()},1200)}};
}
async function getBars(s){
  const d=await api('/api/gate/candlesticks?contract='+encodeURIComponent(s)+'&interval='+encodeURIComponent(currentTf)+'&limit=120');
  if(!Array.isArray(d))return [];
  return d.map(x=>{const t=Array.isArray(x)?+x[0]:+x.t;return Array.isArray(x)?{t:t<1e12?t*1000:t,o:+x[5],h:+x[3],l:+x[4],c:+x[2]}:{t:t<1e12?t*1000:t,o:+x.o,h:+x.h,l:+x.l,c:+x.c}}).filter(x=>x.t&&x.c).sort((a,b)=>a.t-b.t);
}
function drawChart(){
  const cv=$('#chart'),a=bars[selected]||[];if(!cv)return;
  const r=cv.getBoundingClientRect(),d=devicePixelRatio||1,w=r.width,h=r.height;cv.width=w*d;cv.height=h*d;const g=cv.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  if(!a.length){g.fillStyle='#617286';g.font='12px sans-serif';g.fillText('K线加载中…',12,24);return}
  const hi=Math.max(...a.map(x=>x.h)),lo=Math.min(...a.map(x=>x.l)),span=hi-lo||1,step=w/a.length,y=v=>h-8-(v-lo)/span*(h-16);
  g.strokeStyle='#1d2a39';for(let i=1;i<5;i++){const yy=i*h/5;g.beginPath();g.moveTo(0,yy);g.lineTo(w,yy);g.stroke()}
  const labelCount=Math.min(6,a.length);g.fillStyle='#7f8da1';g.font='11px sans-serif';g.textAlign='center';
  for(let j=0;j<labelCount;j++){const idx=Math.round(j*(a.length-1)/(labelCount-1||1)),v=a[idx],x=idx*step+step/2,dte=new Date(v.t);const label=currentTf==='1d'||currentTf==='7d'?((dte.getMonth()+1)+'/'+dte.getDate()):((String(dte.getHours()).padStart(2,'0'))+':'+String(dte.getMinutes()).padStart(2,'0'));g.fillText(label,x,h-2)}
  a.forEach((v,i)=>{const x=i*step+step/2,up=v.c>=v.o;g.strokeStyle=up?'#32df9e':'#f05a68';g.fillStyle=g.strokeStyle;g.beginPath();g.moveTo(x,y(v.h));g.lineTo(x,y(v.l));g.stroke();const top=y(Math.max(v.o,v.c)),bh=Math.max(1,Math.abs(y(v.o)-y(v.c)));g.fillRect(x-Math.max(1,step*.32),top,Math.max(2,step*.64),bh)});
}
function renderCards(){
  $('#marketCards').innerHTML=pairs.map((p,i)=>{const m=mkt[p[1]]||{};return '<button class="card '+(p[1]===selected?'selected':'')+'" data-s="'+p[1]+'"><div><b>'+p[0]+'</b><small>24H VOL '+fmt((m.vol||0)/1e6)+'M</small></div><strong>$'+fmt(m.last,6)+'</strong><em class="'+(m.change>=0?'up':'down')+'">'+pct(m.change||0)+'</em></button>'}).join('');
  qsa('.card').forEach(b=>b.onclick=()=>selectMarket(b.dataset.s));
}
function updatePrices(){
  const m=mkt[selected]||{};$('#heroPrice').textContent='$'+fmt(m.last,6);$('#heroChange').textContent=pct(m.change||0);$('#heroChange').className=m.change>=0?'up':'down';
  qsa('#marketCards .card').forEach(b=>{const x=mkt[b.dataset.s]||{};const strong=b.querySelector('strong'),em=b.querySelector('em');if(strong)strong.textContent='$'+fmt(x.last,6);if(em){em.textContent=pct(x.change||0);em.className=x.change>=0?'up':'down'}});
  $('#lastUpdate').textContent=new Date().toLocaleTimeString();
}
function renderHot(){const a=pairs.map(p=>({p,m:mkt[p[1]]||{}}));$('#hotList').innerHTML=a.map((x,i)=>'<button data-s="'+x.p[1]+'" class="hot-item '+(x.p[1]===selected?'sel':'')+'"><span>#'+(i+1)+' '+x.p[0]+'</span><b>$'+fmt(x.m.last,6)+'</b><em class="'+(x.m.change>=0?'up':'down')+'">'+pct(x.m.change||0)+'</em></button>').join('');qsa('.hot-item').forEach(b=>b.onclick=()=>selectMarket(b.dataset.s))}
function fillSelects(){const html=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');['marketSelect','tradeSymbol','signalSymbol'].forEach(id=>{const el=$('#'+id);if(el){const old=el.value;el.innerHTML=html;el.value=pairs.some(p=>p[1]===old)?old:selected}});const p=pairs.find(x=>x[1]===selected);if(p)$('#symbolTitle').textContent=p[0]}
function renderAll(){renderHot();renderCards();fillSelects();updatePrices();drawChart();updateSignal();renderSim();updatePlan()}
function selectMarket(s){if(!pairs.some(p=>p[1]===s))return;selected=s;renderAll();if(!bars[s])getBars(s).then(a=>{bars[s]=a;drawChart();updateSignal()}).catch(()=>{})}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){const d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function signalFor(a){if(a.length<25)return['WAIT','K线不足'];const c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),r=rsi(c);if(e9>e21&&r<70)return['LONG','EMA9 > EMA21 · RSI '+r.toFixed(1)];if(e9<e21&&r>30)return['SHORT','EMA9 < EMA21 · RSI '+r.toFixed(1)];return['WAIT','等待趋势确认']}
function updateSignal(){
  const s=$('#signalSymbol')?.value||selected;
  const q=signalFor(bars[s]||[]);
  const m=mkt[s]||{};
  $('#signal').textContent=q[0]==='LONG'?'做多':q[0]==='SHORT'?'做空':'观望';
  $('#signalReason').textContent=q[1];
  if($('#signalPrice')) $('#signalPrice').textContent=m.last?'$'+fmt(m.last,6):'--';
}
function price(s){return mkt[s]?.last||0}
function available(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}
function posPnl(x){const p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function renderSim(){const up=sim.positions.reduce((n,x)=>n+posPnl(x),0),eq=sim.balance+up;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(available());$('#pnl').textContent=(up>=0?'+$':'-$')+fmt(Math.abs(up));$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="row"><span><b>'+x.symbol+'</b><small class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' · '+x.leverage+'x</small></span><span>'+fmt(price(x.symbol),6)+'<small>'+fmt(posPnl(x),2)+' USDT</small></span><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';qsa('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));$('#orders').innerHTML=sim.orders.slice(0,12).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!=null?' · '+fmt(x.pnl,2):'')+'</div>').join('')||'<div class="empty">暂无订单</div>'}
function openTrade(){const s=$('#tradeSymbol').value,p=price(s),maxPos=+$('#maxPos').value||3,maxLev=Math.min(100,+$('#riskLeverage').value||100),n=Number($('#notional').value)||100,raw=$('#leverage').value,l=raw==='auto'?Math.min(5,maxLev):Math.min(100,+raw),tp=Number($('#tp').value)||2,sl=Number($('#sl').value)||1;if(!p)return $('#tradeMsg').textContent='没有实时价格';if(sim.positions.length>=maxPos)return $('#tradeMsg').textContent='达到最大持仓';if(sim.positions.some(x=>x.symbol===s))return $('#tradeMsg').textContent='该币种已有持仓';if(n/l>available())return $('#tradeMsg').textContent='可用保证金不足';sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p});save();$('#tradeMsg').textContent='模拟开仓成功';renderSim()}
function closeTrade(id){const i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;const x=sim.positions[i],g=posPnl(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE',symbol:x.symbol,price:price(x.symbol),pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{const p=price(x.symbol),r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if(p&&((x.tp&&r>=x.tp)||(x.sl&&r<=-x.sl)))closeTrade(x.id)})}
function backtest(){const a=bars[$('#tradeSymbol').value]||[];if(a.length<30)return $('#strategyLog').textContent='K线不足，请先等待加载';let cash=1000,pos=null,tr=0,w=0,peak=1000,dd=0,tp=Number($('#qtp').value)||2,sl=Number($('#qsl').value)||1;for(let i=25;i<a.length;i++){const q=signalFor(a.slice(0,i+1)),p=a[i].c;if(!pos&&q[0]!=='WAIT'){pos={side:q[0],entry:p};tr++}if(pos){const r=pos.side==='LONG'?(p-pos.entry)/pos.entry*100:(pos.entry-p)/pos.entry*100;if(r>=tp||r<=-sl||i===a.length-1){cash+=r/100*1000;if(r>0)w++;pos=null;peak=Math.max(peak,cash);dd=Math.max(dd,(peak-cash)/peak*100)}}}$('#btReturn').textContent=pct((cash/1000-1)*100);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent=fmt(dd,2)+'%';$('#strategyLog').textContent='回测完成 · '+$('#tradeSymbol').value+' · '+currentTf}
function scan(){const rows=pairs.map((p,i)=>{const q=signalFor(bars[p[1]]||[]),score=q[0]==='WAIT'?50:(q[0]==='LONG'?75:72);return[p[0],q[0],score]});$('#scanList').innerHTML=rows.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x[0]+'</b><em class="'+(x[1]==='LONG'?'up':x[1]==='SHORT'?'down':'')+'">'+x[1]+'</em><strong>'+x[2]+'</strong></div>').join('')}
async function syncAutomation(){if(!vip)return;try{const r=await fetch(AUTOMATION_API+'/api/automation/state',{cache:'no-store'});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'后台状态读取失败');if(!j.available||!j.state){$('#aiDecision').textContent='后台未连接';$('#aiReason').textContent='等待 Render 自动化 Worker 启动';$('#aiSymbol').textContent='--';$('#aiScore').textContent='评分 --';$('#aiCooldown').textContent='后台状态暂无数据';return}const s=j.state;aiOn=Boolean(s.enabled);$('#aiToggle').textContent=aiOn?'ON':'OFF';$('#aiToggle').className=aiOn?'ai-on':'ai-off';const action=s.decision==='LONG'?'做多':s.decision==='SHORT'?'做空':'等待';const reason=String(s.decisionText||'等待实时市场信号').replace(/undefined|null/g,'').trim()||'等待实时市场信号';$('#aiDecision').textContent=action;$('#aiReason').textContent=reason;const active=s.positions?.at?.(-1)||s.positions?.[s.positions.length-1];$('#aiSymbol').textContent=active?.symbol||'BTC_USDT';const score=Number.isFinite(Number(s.score))?Number(s.score):null;$('#aiScore').textContent=score===null?'实时评分由后台持续更新':'评分 '+score.toFixed(1);$('#aiExec').textContent='后台 AI · 持续运行';$('#aiCooldown').textContent='后台更新 '+new Date(s.updatedAt||Date.now()).toLocaleTimeString();if(s.analysis?.length)renderAiNews({action:s.decision||'WAIT',symbol:active?.symbol||'TOP 10',confidence:score??0,marketMessage:reason,reason});}catch(e){$('#aiDecision').textContent='后台连接中';$('#aiReason').textContent=String(e?.message||'等待后台状态');$('#aiSymbol').textContent='--';$('#aiScore').textContent='评分 --';$('#aiCooldown').textContent='自动重试中'}}
async function setAutomationEnabled(enabled){try{const amount=Number($('#aiNotional').value)||100;const r=await fetch(AUTOMATION_API+'/api/automation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled,amount})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'后台自动化控制失败');aiOn=enabled;$('#aiToggle').textContent=enabled?'ON':'OFF';$('#aiToggle').className=enabled?'ai-on':'ai-off';if(enabled){syncAutomation();if(aiTimer)clearInterval(aiTimer);aiTimer=setInterval(syncAutomation,2000)}else{if(aiTimer)clearInterval(aiTimer);aiTimer=null;syncAutomation()}}catch(e){aiOn=false;$('#aiToggle').textContent='OFF';$('#aiToggle').className='ai-off';$('#aiDecision').textContent='未启动';$('#aiReason').textContent=String(e?.message||'后台自动化未连接');$('#aiCooldown').textContent='请检查 Render Worker'}}
function aiPaperExecute(d){const s=d.symbol;if(!pairs.some(p=>p[1]===s)||sim.positions.some(x=>x.symbol===s)||sim.positions.length>=(+$('#aiMaxPos').value||2))return;const p=price(s);if(!p)return;const maxLev=Math.min(100,+$('#aiMaxLev').value||100),lev=Math.min(d.leverage,maxLev),n=Number($('#aiNotional').value)||100;if(n/lev>available())return;sim.positions.push({id:Date.now(),symbol:s,side:d.action==='LONG'?'long':'short',entry:p,notional:n,leverage:lev,tp:Number($('#aiTP').value)||d.tpPct||2,sl:Number($('#aiSL').value)||d.slPct||1,margin:n/lev,ai:true});sim.orders.unshift({time:new Date().toLocaleString(),type:'AI '+d.action,symbol:s,price:p});save();renderSim()}
function setTf(tf){currentTf=tf;bars={};$('#status').textContent='● '+tf+' K线加载中';closeCandles();connectCandles();loadCandles().catch(()=>{})}
async function loadCandles(){const s=selected;if(!s)return;const key=s+'_'+currentTf;try{const cache=JSON.parse(localStorage.getItem('jcKlineCacheV1')||'{}');if(Array.isArray(cache[key])&&cache[key].length){bars[s]=cache[key];drawChart();updateSignal();$('#status').textContent='● '+currentTf+' K线实时';}}catch{};try{const first=await getBars(s);bars[s]=first;try{const cache=JSON.parse(localStorage.getItem('jcKlineCacheV1')||'{}');cache[key]=first.slice(-120);localStorage.setItem('jcKlineCacheV1',JSON.stringify(cache));}catch{};drawChart();updateSignal();$('#status').textContent='● '+currentTf+' K线实时';const rest=pairs.filter(p=>p[1]!==s);Promise.allSettled(rest.map(async p=>bars[p[1]]=await getBars(p[1]))).catch(()=>{});}catch{}}
async function load(){
  try{setStatus('● Gate连接中');const cached=JSON.parse(localStorage.getItem('jcMarketCacheV3')||'null');if(cached?.pairs?.length){pairs=cached.pairs;mkt=cached.mkt||{};selected=selected||pairs[0][1];renderAll();connectTicker();connectCandles();setStatus('● 实时行情');loadCandles().catch(()=>{});}const tk=await api('/api/gate/tickers');const valid=tk.filter(x=>x?.contract?.endsWith('_USDT')).sort((a,b)=>(+b.volume_24h_quote||0)-(+a.volume_24h_quote||0)).slice(0,10);if(!valid.length)throw Error('无USDT合约');pairs=valid.map(x=>[x.contract.replace('_','/'),x.contract]);selected=pairs[0][1];valid.forEach(x=>mkt[x.contract]={last:+x.last||0,change:+x.change_percentage||0,vol:+x.volume_24h_quote||0,high:+x.high_24h||0,low:+x.low_24h||0});localStorage.setItem('jcMarketCacheV3',JSON.stringify({pairs,mkt}));renderAll();connectTicker();connectCandles();setStatus('● GATE LIVE');loadCandles().catch(()=>{});}catch(e){setStatus('● 连接失败');$('#tradeMsg').textContent=e.message}}
function bind(){
  $('#longBtn').onclick=()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')};$('#shortBtn').onclick=()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')};
  $('#openTrade').onclick=openTrade;$('#marketSelect').onchange=e=>selectMarket(e.target.value);$('#signalSymbol').onchange=e=>{selected=e.target.value;updateSignal();selectMarket(e.target.value)};$('#tradeSymbol').onchange=e=>{selected=e.target.value;renderAll()};$('#tf').onchange=e=>setTf(e.target.value);$('#refresh').onclick=load;
  qsa('.qtab').forEach(b=>b.onclick=()=>{const go=()=>{qsa('.qtab').forEach(x=>x.classList.remove('active'));qsa('.view').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#view-'+b.dataset.tab).classList.add('active')};b.dataset.tab==='signal'?go():requireVip(go)});
  $('#runBacktest').onclick=()=>requireVip(backtest);$('#scanNow').onclick=()=>requireVip(scan);
  $('#aiToggle').onclick=()=>requireVip(()=>setAutomationEnabled(!aiOn));
  $('#planToggle').onclick=()=>requireVip(()=>{});$('#upgradeBtn').onclick=()=>requireVip(()=>{});$('#rechargeBtn').onclick=()=>$('#rechargeModal').hidden=false;$('#closeRecharge').onclick=()=>$('#rechargeModal').hidden=true;qsa('[data-plan]').forEach(b=>b.onclick=()=>alert('已选择'+(b.dataset.plan==='monthly'?'包月 20 USDT':'包年 200 USDT')+'。请配置微信收款二维码/支付链接。'));
  window.addEventListener('resize',drawChart);updatePlan();load();if(vip){syncAutomation();if(aiTimer)clearInterval(aiTimer);aiTimer=setInterval(syncAutomation,2000)}
}
document.addEventListener('DOMContentLoaded',bind);