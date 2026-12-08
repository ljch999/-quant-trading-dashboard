const API='https://quant-trading-dashboard-ivx5.onrender.com';
const WS='wss://fx-ws.gateio.ws/v4/ws/usdt';
const $=s=>document.querySelector(s);
let pairs=[],mkt={},bars={},selected='BTC_USDT',tickerSocket=null,candleSockets=[],side='long';
let sim=JSON.parse(localStorage.getItem('quantSimV2')||'null')||{balance:1000,positions:[],orders:[]};
const api=async p=>{const r=await fetch(API+'/api/gate'+p);if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
const fmt=(x,d=2)=>Number(x||0).toLocaleString(undefined,{maximumFractionDigits:d});
const pct=x=>(x>=0?'+':'')+fmt(x,2)+'%';
const save=()=>localStorage.setItem('quantSimV2',JSON.stringify(sim));

async function getBars(s){
  const d=await api('/candlesticks?contract='+s+'&interval='+encodeURIComponent($('#tf').value)+'&limit=120');
  return d.map(x=>({t:+x.t,o:+x.o,h:+x.h,l:+x.l,c:+x.c})).sort((a,b)=>a.t-b.t);
}
function drawChart(cv,a){
  if(!cv||!a.length)return;
  const r=cv.getBoundingClientRect(),d=devicePixelRatio||1;
  cv.width=Math.max(1,r.width*d);cv.height=Math.max(1,r.height*d);
  const x=cv.getContext('2d');x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,r.width,r.height);
  const hi=Math.max(...a.map(v=>v.h)),lo=Math.min(...a.map(v=>v.l)),w=r.width/a.length;
  const y=v=>r.height-8-(v-lo)/(hi-lo||1)*(r.height-16);
  x.strokeStyle='#253244';
  for(let i=0;i<4;i++){const yy=10+i*(r.height-20)/3;x.beginPath();x.moveTo(0,yy);x.lineTo(r.width,yy);x.stroke()}
  a.forEach((v,i)=>{const xx=i*w+w/2,up=v.c>=v.o;x.strokeStyle=up?'#16c784':'#ea3943';x.fillStyle=x.strokeStyle;
    x.beginPath();x.moveTo(xx,y(v.h));x.lineTo(xx,y(v.l));x.stroke();
    const top=y(Math.max(v.o,v.c)),bh=Math.max(1,Math.abs(y(v.o)-y(v.c)));x.fillRect(xx-w*.32,top,Math.max(1,w*.64),bh);
  });
}
function card(p,i){
  const s=p[1],m=mkt[s]||{},active=s===selected;
  return '<article class="coin '+(active?'selected':'')+'" data-symbol="'+s+'" onclick="window.selectMarket(\''+s+'\')">'+
    '<div class="coinhead"><div><b>'+p[0]+'</b><small>USDT · PERP · 24H成交额</small></div>'+
    '<div class="right"><b>$'+fmt(m.last,6)+'</b><em class="'+((m.change||0)>=0?'up':'down')+'">'+pct(m.change||0)+'</em></div></div>'+
    '<div class="market-mini"><span>VOL <b>'+fmt((m.vol||0)/1000000,2)+'M</b></span><span>HIGH <b>$'+fmt(m.high,6)+'</b></span><span>LOW <b>$'+fmt(m.low,6)+'</b></span></div>'+
    (active?'<canvas id="cv'+i+'"></canvas><div class="chart-hint">K线实时 · 点击其他币种切换</div>':
      '<div class="chart-collapsed"><strong>$'+fmt(m.last,6)+'</strong><span class="'+((m.change||0)>=0?'up':'down')+'">'+pct(m.change||0)+'</span><small>实时价格 · 点击放大 K 线</small></div>')+
    '</article>';
}
function render(){
  const box=$('#markets');if(!box)return;
  box.innerHTML=pairs.map(card).join('');
  box.querySelectorAll('.coin').forEach(e=>e.style.pointerEvents='auto');
  pairs.forEach((p,i)=>{if(p[1]===selected)drawChart($('#cv'+i),bars[p[1]]||[])});
  const a=pairs.map(p=>mkt[p[1]]).filter(Boolean),up=a.filter(x=>x.change>=0).length;
  const avg=a.reduce((n,x)=>n+x.change,0)/(a.length||1);
  $('#overview').innerHTML=[['MARKETS',pairs.length,'TOP 10'],['UP',up,up+'/'+a.length],['AVG 24H',pct(avg),'LIVE'],['PAPER',fmt(sim.balance,2)+' USDT','SIM']]
    .map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+'</b><span>'+x[2]+'</span></div>').join('');
  if($('#time'))$('#time').textContent='Updated '+new Date().toLocaleTimeString();
  const hp=mkt[selected]||{}; if($('#heroPrice'))$('#heroPrice').textContent='
}
window.selectMarket=selectMarket;
function selectMarket(s){if(!pairs.some(p=>p[1]===s))return;selected=s;const ms=$('#marketSelect');if(ms)ms.value=s;const lab=pairs.find(p=>p[1]===s);if(lab)$('#selectedMarketLabel').textContent=lab[0];render()}
function fillSymbols(){
  const html=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');
  const t=$('#tradeSymbol'),old=t.value;t.innerHTML=html;t.value=pairs.some(p=>p[1]===old)?old:selected;
  const ms=$('#marketSelect');if(ms){ms.innerHTML=html;ms.value=selected}
}
async function load(){
  try{
    $('#status').textContent='● CONNECTING';
    const contracts=await api('/contracts');
    const available=new Set(contracts.filter(x=>x.name&&x.name.endsWith('_USDT')&&!x.in_delisting).map(x=>x.name));
    let tick=await api('/tickers');
    const turnover=new Map(tick.map(x=>[x.contract,+x.volume_24h_quote||0]));
    const list=[...available].sort((a,b)=>(turnover.get(b)||0)-(turnover.get(a)||0)).slice(0,10);
    pairs=list.map(s=>[s.replace('_','/'),s]);
    if(!pairs.length)throw Error('没有可用 USDT 永续合约');
    if(!pairs.some(p=>p[1]===selected))selected=pairs[0][1];
    tick.forEach(x=>{if(pairs.some(p=>p[1]===x.contract))mkt[x.contract]={last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h}});
    await Promise.all(pairs.map(async p=>{bars[p[1]]=await getBars(p[1])}));
    render();connect();
    $('#status').textContent='● GATE CONNECTED';
  }catch(e){console.error(e);$('#status').textContent='● CONNECTION ERROR';if(!pairs.length)$('#markets').innerHTML='<div class="empty">行情加载失败，请点击刷新</div>'}
}
function connect(){
  try{tickerSocket&&tickerSocket.close()}catch{}
  candleSockets.forEach(s=>{try{s.close()}catch{}});candleSockets=[];
  tickerSocket=new WebSocket(WS);
  tickerSocket.onopen=()=>tickerSocket.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(p=>p[1])}));
  tickerSocket.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.tickers')return;const rs=Array.isArray(z.result)?z.result:[z.result];
    rs.filter(Boolean).forEach(x=>{if(mkt[x.contract])Object.assign(mkt[x.contract],{last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h})});render();
  }catch{}};
  pairs.forEach(p=>{
    const s=new WebSocket(WS);
    s.onopen=()=>s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[$('#tf').value,p[1]]}));
    s.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.candlesticks'||!z.result)return;const r=Array.isArray(z.result)?z.result[0]:z.result;
      if(!r||!r.contract)return;const v={t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c},a=bars[r.contract]||[],i=a.findIndex(q=>q.t===v.t);if(i>=0)a[i]=v;else a.push(v);bars[r.contract]=a.slice(-120);render();
    }catch{}};
    candleSockets.push(s);
  });
}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){const d=a[i]-(a[i-1]||a[i]);if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function atr(a,n=14){if(a.length<n+1)return 0;const tr=[];for(let i=1;i<a.length;i++)tr.push(Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c)));return tr.slice(-n).reduce((x,y)=>x+y,0)/Math.min(n,tr.length)}
function signal(a){if(a.length<25)return{side:'WAIT',reason:'K线不足'};const c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),rr=rsi(c,14);if(e9>e21&&rr<70)return{side:'LONG',reason:'EMA9 > EMA21 · RSI '+rr.toFixed(1)};if(e9<e21&&rr>30)return{side:'SHORT',reason:'EMA9 < EMA21 · RSI '+rr.toFixed(1)};return{side:'WAIT',reason:'等待趋势确认'}}
function updateSignal(){const s=$('#tradeSymbol')?.value||selected,a=bars[s]||[],q=signal(a),el=$('#signal');if(el){el.textContent=q.side==='LONG'?'做多':q.side==='SHORT'?'做空':'观望';el.className=q.side==='LONG'?'up':q.side==='SHORT'?'down':'';$('#signalReason').textContent=q.reason}}
function price(s){return mkt[s]?.last||0}
function available(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}
function pnl(x){const p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function openTrade(){
  const s=$('#tradeSymbol').value,p=price(s),riskMax=Math.max(1,+$('#riskLeverage').value||100),maxPos=Math.max(1,+$('#maxPos').value||3),maxNotional=Math.max(1,+$('#riskNotional').value||100);
  const n=Math.min(Math.max(1,+$('#notional').value||100),maxNotional),raw=$('#leverage').value,l=raw==='auto'?Math.min(riskMax,5):Math.min(riskMax,+raw||1);
  const tp=Math.max(0,+$('#tp').value||+$('#riskTp').value||2),sl=Math.max(0,+$('#sl').value||+$('#riskSl').value||1);
  if(!p)return msg('当前没有实时价格');if(sim.positions.length>=maxPos)return msg('已达到最大持仓 '+maxPos);if(sim.positions.some(x=>x.symbol===s))return msg('同一币种已有持仓');if(n/l>available())return msg('可用保证金不足');
  sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p,notional:n});save();msg('模拟开仓成功 · '+(side==='long'?'多':'空')+' · '+fmt(p,6));renderSim();
}
function closeTrade(id){const i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;const x=sim.positions[i],g=pnl(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE '+x.side.toUpperCase(),symbol:x.symbol,price:price(x.symbol)||x.entry,pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{const p=price(x.symbol);if(!p)return;const r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if((x.tp>0&&r>=x.tp)||(x.sl>0&&r<=-x.sl))closeTrade(x.id)})}
function renderSim(){
  const up=sim.positions.reduce((n,x)=>n+pnl(x),0),eq=sim.balance+up;
  $('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(available()+up);$('#pnl').textContent=(up>=0?'+$':'-$')+fmt(Math.abs(up));$('#pnl').className=up>=0?'up':'down';
  $('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="position"><div><b>'+x.symbol+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' · '+x.leverage+'x</span></div><div>$'+fmt(price(x.symbol)||x.entry,6)+'<br><span class="'+(pnl(x)>=0?'up':'down')+'">'+(pnl(x)>=0?'+':'')+fmt(pnl(x),2)+' USDT</span></div><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';
  $('#positions').querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));
  $('#orders').innerHTML=sim.orders.length?sim.orders.slice(0,10).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!==undefined?' · PNL '+fmt(x.pnl,2):'')+'</div>').join(''):'<div class="empty">暂无订单</div>';
}
function msg(x){$('#tradeMsg').textContent=x}
function backtest(){const s=$('#tradeSymbol').value,a=(bars[s]||[]).slice(-Math.max(30,+$('#btBars').value||120));if(a.length<30)return msg('K线不足');let cash=1000,pos=null,w=0,tr=0,peak=1000,dd=0,tp=+$('#qtp').value||2,sl=+$('#qsl').value||1;for(let i=25;i<a.length;i++){const q=signal(a.slice(0,i+1)),p=a[i].c;if(!pos&&q.side!=='WAIT'){pos={side:q.side,entry:p};tr++}if(pos){const r=pos.side==='LONG'?(p-pos.entry)/pos.entry*100:(pos.entry-p)/pos.entry*100;if(r>=tp||r<=-sl||i===a.length-1){const g=r/100*1000;cash+=g;if(g>0)w++;pos=null}}peak=Math.max(peak,cash);dd=Math.max(dd,(peak-cash)/peak*100)}const ret=(cash/1000-1)*100;$('#btReturn').textContent=pct(ret);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent=dd.toFixed(2)+'%';$('#strategyLog').textContent='回测完成 · '+s}
function scan(){const rows=pairs.map(p=>{const a=bars[p[1]]||[],q=signal(a);return{name:p[0],side:q.side,reason:q.reason,score:q.side==='WAIT'?0:Math.round(Math.abs((ema(a.map(x=>x.c).slice(-40),9)-ema(a.map(x=>x.c).slice(-40),21))/(a.at(-1)?.c||1)*10000))}}).sort((a,b)=>b.score-a.score);$('#scanList').innerHTML=rows.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x.name+'</b><em class="'+(x.side==='LONG'?'up':x.side==='SHORT'?'down':'')+'">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+'</em><strong>'+x.score+'</strong></div>').join('')}
async function aiTick(){
  const on=$('#aiToggle')?.dataset.on==='1';if(!on)return;
  try{
    const market=pairs.map(p=>{const a=bars[p[1]]||[],c=a.map(x=>x.c),q=signal(a);return{symbol:p[1],name:p[0],price:price(p[1]),change24h:mkt[p[1]]?.change||0,signal:q.side,rsi:rsi(c,14),atrPct:price(p[1])?atr(a,14)/price(p[1])*100:0}});
    const cfg={risk:+$('#aiRisk').value||1,daily:+$('#aiDaily').value||3,mode:$('#aiMode').value};
    const r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,positions:sim.positions,risk:cfg.risk,daily:cfg.daily,mode:cfg.mode})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI失败');
    const d=j.decision||{};$('#aiDecision').textContent=d.action==='LONG'?'自动做多':d.action==='SHORT'?'自动做空':'等待';$('#aiDecision').className=d.action==='LONG'?'up':d.action==='SHORT'?'down':'';
    $('#aiReason').textContent=d.reason||'AI完成分析';$('#aiSymbol').textContent=d.symbol||'--';$('#aiScore').textContent='置信度 '+(d.confidence||0)+'% · '+(d.leverage||1)+'x';$('#aiExec').textContent='LLM · SIM ONLY · RUNNING';
    if((d.action==='LONG'||d.action==='SHORT')&&d.symbol&&!sim.positions.some(x=>x.symbol===d.symbol)&&sim.positions.length<Math.max(1,+$('#aiMaxPos').value||2)){
      const s=d.symbol,p=price(s),lev=Math.min(Math.max(1,+d.leverage||1),Math.max(1,+$('#aiMaxLev').value||100)),n=Math.min(Math.max(1,+$('#aiNotional').value||100),Math.max(1,+$('#riskNotional').value||100));
      if(p&&n/lev<=available()){const st=d.action==='LONG'?'long':'short';sim.positions.push({id:Date.now(),symbol:s,side:st,entry:p,notional:n,leverage:lev,tp:+$('#aiTP').value||2,sl:+$('#aiSL').value||1,margin:n/lev,ai:true});sim.orders.unshift({time:new Date().toLocaleString(),type:'AI OPEN '+st.toUpperCase(),symbol:s,price:p,notional:n});save();renderSim()}
  }catch(e){$('#aiReason').textContent='AI连接失败：'+e.message;$('#aiExec').textContent='LLM · ERROR'}
}
function setup(){
  $('#longBtn').onclick=()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')};
  $('#shortBtn').onclick=()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')};
  document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab).classList.add('active')});
  $('#openTrade').onclick=openTrade;$('#runBacktest').onclick=backtest;$('#scanNow').onclick=scan;$('#refresh').onclick=load;$('#tf').onchange=load;$('#marketSelect').onchange=e=>selectMarket(e.target.value);
  $('#aiToggle').onclick=()=>{const b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';$('#aiExec').textContent=on?'LLM · SIM ONLY':'LLM · SIM ONLY · RUNNING';if(!on)$('#aiReason').textContent='AI已关闭';else aiTick()};
  setInterval(checkStops,1000);setInterval(()=>{if($('#aiToggle')?.dataset.on==='1')aiTick()},5000);
  load();
}
setup();+fmt(hp.last,6); if($('#heroChange')){const hc=$('#heroChange');hc.textContent=pct(hp.change||0);hc.className=(hp.change||0)>=0?'up':'down';} fillSymbols();renderSim();updateSignal();
}
window.selectMarket=selectMarket;
function selectMarket(s){if(!pairs.some(p=>p[1]===s))return;selected=s;const ms=$('#marketSelect');if(ms)ms.value=s;const lab=pairs.find(p=>p[1]===s);if(lab)$('#selectedMarketLabel').textContent=lab[0];render()}
function fillSymbols(){
  const html=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');
  const t=$('#tradeSymbol'),old=t.value;t.innerHTML=html;t.value=pairs.some(p=>p[1]===old)?old:selected;
  const ms=$('#marketSelect');if(ms){ms.innerHTML=html;ms.value=selected}
}
async function load(){
  try{
    $('#status').textContent='● CONNECTING';
    const contracts=await api('/contracts');
    const available=new Set(contracts.filter(x=>x.name&&x.name.endsWith('_USDT')&&!x.in_delisting).map(x=>x.name));
    let tick=await api('/tickers');
    const turnover=new Map(tick.map(x=>[x.contract,+x.volume_24h_quote||0]));
    const list=[...available].sort((a,b)=>(turnover.get(b)||0)-(turnover.get(a)||0)).slice(0,10);
    pairs=list.map(s=>[s.replace('_','/'),s]);
    if(!pairs.length)throw Error('没有可用 USDT 永续合约');
    if(!pairs.some(p=>p[1]===selected))selected=pairs[0][1];
    tick.forEach(x=>{if(pairs.some(p=>p[1]===x.contract))mkt[x.contract]={last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h}});
    await Promise.all(pairs.map(async p=>{bars[p[1]]=await getBars(p[1])}));
    render();connect();
    $('#status').textContent='● GATE CONNECTED';
  }catch(e){console.error(e);$('#status').textContent='● CONNECTION ERROR';if(!pairs.length)$('#markets').innerHTML='<div class="empty">行情加载失败，请点击刷新</div>'}
}
function connect(){
  try{tickerSocket&&tickerSocket.close()}catch{}
  candleSockets.forEach(s=>{try{s.close()}catch{}});candleSockets=[];
  tickerSocket=new WebSocket(WS);
  tickerSocket.onopen=()=>tickerSocket.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(p=>p[1])}));
  tickerSocket.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.tickers')return;const rs=Array.isArray(z.result)?z.result:[z.result];
    rs.filter(Boolean).forEach(x=>{if(mkt[x.contract])Object.assign(mkt[x.contract],{last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h})});render();
  }catch{}};
  pairs.forEach(p=>{
    const s=new WebSocket(WS);
    s.onopen=()=>s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[$('#tf').value,p[1]]}));
    s.onmessage=e=>{try{const z=JSON.parse(e.data);if(z.channel!=='futures.candlesticks'||!z.result)return;const r=Array.isArray(z.result)?z.result[0]:z.result;
      if(!r||!r.contract)return;const v={t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c},a=bars[r.contract]||[],i=a.findIndex(q=>q.t===v.t);if(i>=0)a[i]=v;else a.push(v);bars[r.contract]=a.slice(-120);render();
    }catch{}};
    candleSockets.push(s);
  });
}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){const d=a[i]-(a[i-1]||a[i]);if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function atr(a,n=14){if(a.length<n+1)return 0;const tr=[];for(let i=1;i<a.length;i++)tr.push(Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c)));return tr.slice(-n).reduce((x,y)=>x+y,0)/Math.min(n,tr.length)}
function signal(a){if(a.length<25)return{side:'WAIT',reason:'K线不足'};const c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),rr=rsi(c,14);if(e9>e21&&rr<70)return{side:'LONG',reason:'EMA9 > EMA21 · RSI '+rr.toFixed(1)};if(e9<e21&&rr>30)return{side:'SHORT',reason:'EMA9 < EMA21 · RSI '+rr.toFixed(1)};return{side:'WAIT',reason:'等待趋势确认'}}
function updateSignal(){const s=$('#tradeSymbol')?.value||selected,a=bars[s]||[],q=signal(a),el=$('#signal');if(el){el.textContent=q.side==='LONG'?'做多':q.side==='SHORT'?'做空':'观望';el.className=q.side==='LONG'?'up':q.side==='SHORT'?'down':'';$('#signalReason').textContent=q.reason}}
function price(s){return mkt[s]?.last||0}
function available(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}
function pnl(x){const p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function openTrade(){
  const s=$('#tradeSymbol').value,p=price(s),riskMax=Math.max(1,+$('#riskLeverage').value||100),maxPos=Math.max(1,+$('#maxPos').value||3),maxNotional=Math.max(1,+$('#riskNotional').value||100);
  const n=Math.min(Math.max(1,+$('#notional').value||100),maxNotional),raw=$('#leverage').value,l=raw==='auto'?Math.min(riskMax,5):Math.min(riskMax,+raw||1);
  const tp=Math.max(0,+$('#tp').value||+$('#riskTp').value||2),sl=Math.max(0,+$('#sl').value||+$('#riskSl').value||1);
  if(!p)return msg('当前没有实时价格');if(sim.positions.length>=maxPos)return msg('已达到最大持仓 '+maxPos);if(sim.positions.some(x=>x.symbol===s))return msg('同一币种已有持仓');if(n/l>available())return msg('可用保证金不足');
  sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p,notional:n});save();msg('模拟开仓成功 · '+(side==='long'?'多':'空')+' · '+fmt(p,6));renderSim();
}
function closeTrade(id){const i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;const x=sim.positions[i],g=pnl(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE '+x.side.toUpperCase(),symbol:x.symbol,price:price(x.symbol)||x.entry,pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{const p=price(x.symbol);if(!p)return;const r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if((x.tp>0&&r>=x.tp)||(x.sl>0&&r<=-x.sl))closeTrade(x.id)})}
function renderSim(){
  const up=sim.positions.reduce((n,x)=>n+pnl(x),0),eq=sim.balance+up;
  $('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(available()+up);$('#pnl').textContent=(up>=0?'+$':'-$')+fmt(Math.abs(up));$('#pnl').className=up>=0?'up':'down';
  $('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="position"><div><b>'+x.symbol+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' · '+x.leverage+'x</span></div><div>$'+fmt(price(x.symbol)||x.entry,6)+'<br><span class="'+(pnl(x)>=0?'up':'down')+'">'+(pnl(x)>=0?'+':'')+fmt(pnl(x),2)+' USDT</span></div><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';
  $('#positions').querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));
  $('#orders').innerHTML=sim.orders.length?sim.orders.slice(0,10).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!==undefined?' · PNL '+fmt(x.pnl,2):'')+'</div>').join(''):'<div class="empty">暂无订单</div>';
}
function msg(x){$('#tradeMsg').textContent=x}
function backtest(){const s=$('#tradeSymbol').value,a=(bars[s]||[]).slice(-Math.max(30,+$('#btBars').value||120));if(a.length<30)return msg('K线不足');let cash=1000,pos=null,w=0,tr=0,peak=1000,dd=0,tp=+$('#qtp').value||2,sl=+$('#qsl').value||1;for(let i=25;i<a.length;i++){const q=signal(a.slice(0,i+1)),p=a[i].c;if(!pos&&q.side!=='WAIT'){pos={side:q.side,entry:p};tr++}if(pos){const r=pos.side==='LONG'?(p-pos.entry)/pos.entry*100:(pos.entry-p)/pos.entry*100;if(r>=tp||r<=-sl||i===a.length-1){const g=r/100*1000;cash+=g;if(g>0)w++;pos=null}}peak=Math.max(peak,cash);dd=Math.max(dd,(peak-cash)/peak*100)}const ret=(cash/1000-1)*100;$('#btReturn').textContent=pct(ret);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent=dd.toFixed(2)+'%';$('#strategyLog').textContent='回测完成 · '+s}
function scan(){const rows=pairs.map(p=>{const a=bars[p[1]]||[],q=signal(a);return{name:p[0],side:q.side,reason:q.reason,score:q.side==='WAIT'?0:Math.round(Math.abs((ema(a.map(x=>x.c).slice(-40),9)-ema(a.map(x=>x.c).slice(-40),21))/(a.at(-1)?.c||1)*10000))}}).sort((a,b)=>b.score-a.score);$('#scanList').innerHTML=rows.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x.name+'</b><em class="'+(x.side==='LONG'?'up':x.side==='SHORT'?'down':'')+'">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+'</em><strong>'+x.score+'</strong></div>').join('')}
async function aiTick(){
  const on=$('#aiToggle')?.dataset.on==='1';if(!on)return;
  try{
    const market=pairs.map(p=>{const a=bars[p[1]]||[],c=a.map(x=>x.c),q=signal(a);return{symbol:p[1],name:p[0],price:price(p[1]),change24h:mkt[p[1]]?.change||0,signal:q.side,rsi:rsi(c,14),atrPct:price(p[1])?atr(a,14)/price(p[1])*100:0}});
    const cfg={risk:+$('#aiRisk').value||1,daily:+$('#aiDaily').value||3,mode:$('#aiMode').value};
    const r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,positions:sim.positions,risk:cfg.risk,daily:cfg.daily,mode:cfg.mode})});const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI失败');
    const d=j.decision||{};$('#aiDecision').textContent=d.action==='LONG'?'自动做多':d.action==='SHORT'?'自动做空':'等待';$('#aiDecision').className=d.action==='LONG'?'up':d.action==='SHORT'?'down':'';
    $('#aiReason').textContent=d.reason||'AI完成分析';$('#aiSymbol').textContent=d.symbol||'--';$('#aiScore').textContent='置信度 '+(d.confidence||0)+'% · '+(d.leverage||1)+'x';$('#aiExec').textContent='LLM · SIM ONLY · RUNNING';
    if((d.action==='LONG'||d.action==='SHORT')&&d.symbol&&!sim.positions.some(x=>x.symbol===d.symbol)&&sim.positions.length<Math.max(1,+$('#aiMaxPos').value||2)){
      const s=d.symbol,p=price(s),lev=Math.min(Math.max(1,+d.leverage||1),Math.max(1,+$('#aiMaxLev').value||100)),n=Math.min(Math.max(1,+$('#aiNotional').value||100),Math.max(1,+$('#riskNotional').value||100));
      if(p&&n/lev<=available()){const st=d.action==='LONG'?'long':'short';sim.positions.push({id:Date.now(),symbol:s,side:st,entry:p,notional:n,leverage:lev,tp:+$('#aiTP').value||2,sl:+$('#aiSL').value||1,margin:n/lev,ai:true});sim.orders.unshift({time:new Date().toLocaleString(),type:'AI OPEN '+st.toUpperCase(),symbol:s,price:p,notional:n});save();renderSim()}
  }catch(e){$('#aiReason').textContent='AI连接失败：'+e.message;$('#aiExec').textContent='LLM · ERROR'}
}
function setup(){
  $('#longBtn').onclick=()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')};
  $('#shortBtn').onclick=()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')};
  document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab).classList.add('active')});
  $('#openTrade').onclick=openTrade;$('#runBacktest').onclick=backtest;$('#scanNow').onclick=scan;$('#refresh').onclick=load;$('#tf').onchange=load;$('#marketSelect').onchange=e=>selectMarket(e.target.value);
  $('#aiToggle').onclick=()=>{const b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';$('#aiExec').textContent=on?'LLM · SIM ONLY':'LLM · SIM ONLY · RUNNING';if(!on)$('#aiReason').textContent='AI已关闭';else aiTick()};
  setInterval(checkStops,1000);setInterval(()=>{if($('#aiToggle')?.dataset.on==='1')aiTick()},5000);
  load();
}
setup();