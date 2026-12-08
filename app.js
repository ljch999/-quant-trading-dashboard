const API='https://quant-trading-dashboard-ivx5.onrender.com',WS='wss://fx-ws.gateio.ws/v4/ws/usdt';const $=s=>document.querySelector(s);let pairs=[],mkt={},bars={},socket,cs=[],side='long',selectedMarket='BTC_USDT';
const FIXED_TOP10=['BTC_USDT','ETH_USDT','ZEC_USDT','SOL_USDT','XRP_USDT','XAU_USDT','DOGE_USDT','HYPE_USDT','XAG_USDT','SNDK_USDT'];let sim=JSON.parse(localStorage.getItem('quantSim')||'null')||{balance:1000,positions:[],orders:[]};
const api=async p=>{const r=await fetch(API+'/api/gate'+p);if(!r.ok)throw Error(r.status);return r.json()},fmt=(x,d=2)=>Number(x||0).toLocaleString(undefined,{maximumFractionDigits:d}),pct=x=>(x>=0?'+':'')+fmt(x,2)+'%';
function save(){localStorage.setItem('quantSim',JSON.stringify(sim))}
async function candles(s,t){let d=await api('/candlesticks?contract='+s+'&interval='+t+'&limit=120');return d.map(x=>({t:+x.t,o:+x.o,h:+x.h,l:+x.l,c:+x.c})).sort((a,b)=>a.t-b.t)}
function chart(cv,c){let r=cv.getBoundingClientRect(),d=devicePixelRatio||1;cv.width=r.width*d;cv.height=r.height*d;let x=cv.getContext('2d');x.setTransform(d,0,0,d,0,0);let hi=Math.max(...c.map(z=>z.h)),lo=Math.min(...c.map(z=>z.l)),w=r.width/c.length,y=v=>r.height-8-(v-lo)/(hi-lo||1)*(r.height-16);x.clearRect(0,0,r.width,r.height);x.strokeStyle='#253244';for(let i=0;i<4;i++){let yy=10+i*(r.height-20)/3;x.beginPath();x.moveTo(0,yy);x.lineTo(r.width,yy);x.stroke()}c.forEach((z,i)=>{let xx=i*w+w/2,u=z.c>=z.o;x.strokeStyle=u?'#16c784':'#ea3943';x.fillStyle=x.strokeStyle;x.beginPath();x.moveTo(xx,y(z.h));x.lineTo(xx,y(z.l));x.stroke();let top=y(Math.max(z.o,z.c)),bh=Math.max(1,Math.abs(y(z.o)-y(z.c)));x.fillRect(xx-w*.34,top,Math.max(1,w*.68),bh)})}
function card(p,i){let m=mkt[p[1]],c=bars[p[1]]||[],active=p[1]===selectedMarket;return '<article class="coin '+(active?'selected':'')+'" data-symbol="'+p[1]+'" onclick="selectMarket(\\''+p[1]+'\\')"><div class="coinhead"><div><b>'+p[0]+'</b><small>USDT · PERP · 24H成交额</small></div><div class="right"><b>$'+fmt(m?.last,6)+'</b><em class="'+((m?.change||0)>=0?'up':'down')+'">'+pct(m?.change||0)+'</em></div></div><div class="market-mini"><span>VOL <b>'+fmt((m?.vol||0)/1000000,2)+'M</b></span><span>HIGH <b>$'+fmt(m?.high,6)+'</b></span><span>LOW <b>$'+fmt(m?.low,6)+'</b></span></div>'+(active?'<canvas id="cv'+i+'"></canvas><div class="chart-hint">K线 · 点击其他币种切换</div>':'<div class="chart-collapsed"><strong>$'+fmt(m?.last,6)+'</strong><span class="'+((m?.change||0)>=0?'up':'down')+'">'+pct(m?.change||0)+'</span><small>实时价格 · 点击查看 K 线</small></div>')+'</article>'}
function selectMarket(s){selectedMarket=s;let t=$('#tradeSymbol');if(t)t.value=s;render();updateQuant()}
function render(){let el=$('#markets');el.innerHTML=pairs.map(card).join('');pairs.forEach((p,i)=>{if(p[1]===selectedMarket){let c=bars[p[1]];if(c?.length)chart($('#cv'+i),c)}});let v=pairs.map(p=>mkt[p[1]]).filter(Boolean),up=v.filter(x=>x.change>=0).length,avg=v.reduce((a,x)=>a+x.change,0)/(v.length||1);$('#overview').innerHTML=[['MARKETS',pairs.length,'TOP 10'],['UP',up,up+'/'+v.length],['AVG 24H',pct(avg),'LIVE'],['PAPER',fmt(sim.balance,2)+' USDT','SIM']].map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+'</b><span>'+x[2]+'</span></div>').join('');$('#time').textContent='Updated '+new Date().toLocaleTimeString();fillTradeSymbols();renderSim()}
async function load(){try{let c=await api('/contracts');let available=new Set(c.filter(x=>x.name?.endsWith('_USDT')&&!x.in_delisting).map(x=>x.name));pairs=FIXED_TOP10.filter(x=>available.has(x)).map(x=>[x.replace('_','/'),x]);if(!pairs.length)throw Error('TOP 10 合约暂不可用');if(!pairs.some(x=>x[1]===selectedMarket))selectedMarket=pairs[0][1];let t=await api('/tickers');t.forEach(x=>{if(pairs.some(p=>p[1]===x.contract))mkt[x.contract]={last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h}});await Promise.all(pairs.map(async p=>bars[p[1]]=await candles(p[1],$('#tf').value)));render();connect();$('#status').textContent='● GATE CONNECTED'}catch(e){console.error(e);$('#status').textContent='● CONNECTION ERROR'}}
function connect(){try{socket?.close()}catch{};cs.forEach(s=>{try{s.close()}catch{}});cs=[];socket=new WebSocket(WS);socket.onopen=()=>socket.send(JSON.stringify({time:Date.now()/1000|0,channel:'futures.tickers',event:'subscribe',payload:pairs.map(p=>p[1])}));socket.onmessage=e=>{try{let z=JSON.parse(e.data);if(z.channel==='futures.tickers'&&Array.isArray(z.result))z.result.forEach(x=>{if(mkt[x.contract])Object.assign(mkt[x.contract],{last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h})});render()}catch{}};pairs.forEach(p=>{let s=new WebSocket(WS);s.onopen=()=>s.send(JSON.stringify({time:Date.now()/1000|0,channel:'futures.candlesticks',event:'subscribe',payload:[$('#tf').value,p[1]]}));s.onmessage=e=>{try{let z=JSON.parse(e.data),r=Array.isArray(z.result)?z.result[0]:z.result;if(z.channel!=='futures.candlesticks'||!r)return;let x={t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c},a=bars[r.contract]||[],i=a.findIndex(v=>v.t===x.t);i>=0?a[i]=x:a.push(x);bars[r.contract]=a.slice(-120);render()}catch{}};cs.push(s)})}
function ema(a,n){let k=2/(n+1),v=a[0]||0;for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-(a[i-1]||a[i]);if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function sma(a,n){if(a.length<n)return a.at(-1)||0;return a.slice(-n).reduce((x,y)=>x+y,0)/n}
function macd(a){if(a.length<35)return{v:0,s:0,h:0};let c=a.map(x=>x.c),fast=ema(c.slice(-60),12),slow=ema(c.slice(-60),26),v=fast-slow;return{v,s:ema(c.slice(-9),9),h:v-ema(c.slice(-9),9)}}
function atr(a,n=14){if(a.length<n+1)return 0;let tr=[];for(let i=1;i<a.length;i++)tr.push(Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c)));return sma(tr,n)}
function boll(a,n=20){let c=a.map(x=>x.c),m=sma(c,n),v=c.slice(-n).reduce((q,x)=>q+(x-m)*(x-m),0)/n,s=Math.sqrt(v);return{m,up:m+2*s,lo:m-2*s}}
function quantScore(a){if(a.length<35)return{score:0,side:'WAIT'};let c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),rr=rsi(c,14),m=macd(a),bb=boll(a,20),score=0;if(e9>e21)score+=35;else score-=35;if(rr>50)score+=20;else score-=20;if(m.h>0)score+=25;else score-=25;if(c.at(-1)>bb.m)score+=20;else score-=20;return{score,side:score>=30?'LONG':score<=-30?'SHORT':'WAIT'}}
function quantSignal(a){if(a.length<25)return{side:'WAIT',reason:'K线不足'};let closes=a.map(x=>x.c),e9=ema(closes.slice(-40),9),e21=ema(closes.slice(-40),21),rr=rsi(closes,14),st=$('#strategy')?.value||'combo';let bull=e9>e21,bear=e9<e21;if(st==='ema')return bull?{side:'LONG',reason:'EMA9 > EMA21'}:{side:'SHORT',reason:'EMA9 < EMA21'};if(st==='rsi')return rr<30?{side:'LONG',reason:'RSI '+rr.toFixed(1)+' 超卖'}:rr>70?{side:'SHORT',reason:'RSI '+rr.toFixed(1)+' 超买'}:{side:'WAIT',reason:'RSI '+rr.toFixed(1)+'，等待极值'};return bull&&rr<70?{side:'LONG',reason:'EMA多头 + RSI '+rr.toFixed(1)}:bear&&rr>30?{side:'SHORT',reason:'EMA空头 + RSI '+rr.toFixed(1)}:{side:'WAIT',reason:'趋势/RSI 条件未同时满足'}}
function runBacktest(){let s=$('#tradeSymbol').value,a=bars[s]||[],n=+$('#btBars').value||120,tp=+$('#qtp').value||2,sl=+$('#qsl').value||1;if(a.length<30)return msg('K线不足，无法回测。');a=a.slice(-n);let cash=1000,pos=null,wins=0,trades=0,peak=1000,maxdd=0;for(let i=25;i<a.length;i++){let sub=a.slice(0,i+1),sig=quantSignal(sub),p=a[i].c;if(!pos&&sig.side!=='WAIT'){pos={side:sig.side,entry:p};trades++;}if(pos){let rr=pos.side==='LONG'?(p-pos.entry)/pos.entry*100:(pos.entry-p)/pos.entry*100;if((tp>0&&rr>=tp)||(sl>0&&rr<=-sl)||i===a.length-1){let g=rr/100*1000;cash+=g;if(g>0)wins++;pos=null}}peak=Math.max(peak,cash);maxdd=Math.max(maxdd,(peak-cash)/peak*100)}let ret=(cash/1000-1)*100;$('#btReturn').textContent=pct(ret);$('#btReturn').className=ret>=0?'up':'down';$('#btWin').textContent=(trades?fmt(wins/trades*100,1):'0')+'%';$('#btTrades').textContent=trades;$('#btDD').textContent=fmt(maxdd,2)+'%';let sig=quantSignal(a);$('#signal').textContent=sig.side==='LONG'?'做多':sig.side==='SHORT'?'做空':'观望';$('#signal').className=sig.side==='LONG'?'up':sig.side==='SHORT'?'down':'';$('#signalReason').textContent=sig.reason;$('#strategyLog').textContent='回测完成 · '+s+' · 初始 1000 USDT · '+n+' 根K线';}
function updateIndicators(){let s=$('#tradeSymbol')?.value,a=bars[s]||[];if(a.length<25)return;let n=+$('#indPeriod')?.value||14,m=macd(a),at=atr(a,n),bb=boll(a,20),p=a.at(-1).c;$('#indMacd').textContent=fmt(m.v,6);$('#indMacdState').textContent=m.h>=0?'动能偏多':'动能偏空';$('#indAtr').textContent=fmt(at,6);$('#indBb').textContent=fmt(bb.up,6)+' / '+fmt(bb.lo,6);$('#indBbState').textContent=p>bb.up?'突破上轨':p<bb.lo?'跌破下轨':'通道内'}
function scanTop(){let out=pairs.map(p=>{let q=quantScore(bars[p[1]]||[]);return{name:p[0],symbol:p[1],...q}}).sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));$('#scanList').innerHTML=out.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x.name+'</b><em class="'+(x.side==='LONG'?'up':x.side==='SHORT'?'down':'')+'">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+'</em><strong>'+x.score+'</strong></div>').join('')}
function updateQuant(){let s=$('#tradeSymbol')?.value,a=bars[s]||[];if(!a.length)return;let q=quantSignal(a),e=$('#signal');if(e){e.textContent=q.side==='LONG'?'做多':q.side==='SHORT'?'做空':'观望';e.className=q.side==='LONG'?'up':q.side==='SHORT'?'down':'';$('#signalReason').textContent=q.reason;updateIndicators();scanTop()}}
function fillTradeSymbols(){let s=$('#tradeSymbol'),old=s.value;s.innerHTML=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');if(pairs.some(p=>p[1]===old))s.value=old;else if(pairs[0])s.value=pairs[0][1];let ms=$('#marketSelect');if(ms){let mo=ms.value;ms.innerHTML=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');ms.value=pairs.some(p=>p[1]===mo)?mo:selectedMarket;selectedMarket=ms.value;$('#selectedMarketLabel').textContent=(pairs.find(p=>p[1]===selectedMarket)||pairs[0]||['--',''])[0];}updateQuant()}
function price(){return mkt[$('#tradeSymbol').value]?.last||0}
function autoLeverage(symbol,priceNow){let a=bars[symbol]||[],v=priceNow?atr(a,14)/priceNow*100:0;if(!v)return 5;let stop=Math.max(.35,Math.min(2.5,v*1.5));return Math.max(1,Math.min(100,Math.floor(8/stop)))}
function openTrade(){let s=$('#tradeSymbol').value,p=price(),n=+$('#notional').value,lv=$('#leverage').value,l=lv==='auto'?autoLeverage(s,p):+lv,tp=+$('#tp').value,sl=+$('#sl').value;if(!p||n<=0||l<1||l>100)return msg('杠杆必须在 1x～100x。');let margin=n/l;if(margin>available())return msg('可用保证金不足。');if(sim.positions.some(x=>x.symbol===s))return msg('同一币种已有模拟仓位。');sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin});sim.orders.unshift({time:new Date().toLocaleString(),type:side==='long'?'OPEN LONG':'OPEN SHORT',symbol:s,price:p,notional:n});save();msg('模拟开仓成功：'+(side==='long'?'多':'空')+' @ '+fmt(p,6));renderSim()}
function pnlPos(x){let p=mkt[x.symbol]?.last||x.entry;return (x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function available(){return sim.balance-sim.positions.reduce((a,x)=>a+x.margin,0)}
function closeTrade(id){let i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;let x=sim.positions[i],p=mkt[x.symbol]?.last||x.entry,g=pnlPos(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE '+x.side.toUpperCase(),symbol:x.symbol,price:p,pnl:g});sim.positions.splice(i,1);save();msg('模拟平仓：'+(g>=0?'+':'')+fmt(g,2)+' USDT');renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{let p=mkt[x.symbol]?.last;if(!p)return;let r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if((x.tp>0&&r>=x.tp)||(x.sl>0&&r<=-x.sl))closeTrade(x.id)})}
function renderSim(){let up=sim.positions.reduce((a,x)=>a+pnlPos(x),0),eq=sim.balance+up;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(available()+up);$('#pnl').textContent=(up>=0?'+$':'-$')+fmt(Math.abs(up));$('#pnl').className=up>=0?'up':'down';$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>{let g=pnlPos(x);return '<div class="position"><div><b>'+x.symbol.replace('_','/')+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+(x.side==='long'?'LONG':'SHORT')+' · '+x.leverage+'x</span></div><div>$'+fmt(mkt[x.symbol]?.last||x.entry,6)+'<br><span class="'+(g>=0?'up':'down')+'">'+(g>=0?'+':'')+fmt(g,2)+' USDT</span></div><button onclick="closeTrade('+x.id+')">平仓</button></div>'}).join(''):'<div class="empty">暂无持仓</div>';$('#orders').innerHTML=sim.orders.length?sim.orders.slice(0,8).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!==undefined?' · PNL '+fmt(x.pnl,2):'')+'</div>').join(''):'<div class="empty">暂无订单</div>'}
function msg(x){$('#tradeMsg').textContent=x}
$('#longBtn').onclick=()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')};$('#shortBtn').onclick=()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')};document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab).classList.add('active')});
$('#openTrade').onclick=openTrade;$('#runBacktest').onclick=runBacktest;$('#scanNow')?.addEventListener('click',scanTop);$('#indPeriod')?.addEventListener('change',updateIndicators);$('#tf').onchange=load;$('#refresh').onclick=load;$('#marketSelect')?.addEventListener('change',e=>selectMarket(e.target.value));setInterval(checkStops,1000);load();
// ===== AI AUTO PAPER AGENT =====
let aiTimer=null,aiOn=false,aiBusy=false,aiLastTrade=0,aiDayStart=sim.balance,aiDayKey=new Date().toLocaleDateString();
function aiConfig(){return{risk:+$('#aiRisk')?.value||1,daily:+$('#aiDaily')?.value||3,max:Math.max(1,Math.min(100,+$('#aiMaxPos')?.value||2)),maxLev:Math.max(1,Math.min(100,+$('#aiMaxLev')?.value||100)),notional:Math.max(1,+$('#aiNotional')?.value||100),tp:Math.max(0,+$('#aiTP')?.value||2),sl:Math.max(0,+$('#aiSL')?.value||1),mode:$('#aiMode')?.value||'auto'}}
function aiAutoLeverage(p){let v=p.price?((p.atr||0)/p.price*100):1;let stop=Math.max(.35,Math.min(2.5,v*1.5));return Math.max(1,Math.min(100,Math.floor(8/stop)))}
function aiResetDay(){let k=new Date().toLocaleDateString();if(k!==aiDayKey){aiDayKey=k;aiDayStart=sim.balance}}
function aiDailyLoss(){return Math.max(0,(aiDayStart-sim.balance)/Math.max(1,aiDayStart)*100)}
function aiPick(){
  let cfg=aiConfig(), ranked=pairs.map(p=>{let a=bars[p[1]]||[],q=quantScore(a),c=a.at(-1)?.c||0,rr=a.length?rsi(a.map(x=>x.c),14):50,m=macd(a),bb=boll(a,20),trend=a.length?(ema(a.map(x=>x.c).slice(-40),9)-ema(a.map(x=>x.c).slice(-40),21)):0;
    let score=q.score;
    if(cfg.mode==='trend')score=trend>0?Math.abs(q.score):-Math.abs(q.score);
    if(cfg.mode==='momentum')score=m.h>=0?Math.abs(q.score):-Math.abs(q.score);
    if(cfg.mode==='breakout')score=c>bb.up?Math.abs(q.score):(c<bb.lo?-Math.abs(q.score):0);
    if(cfg.mode==='mean')score=rr<35?Math.abs(q.score):rr>65?-Math.abs(q.score):0;
    return{symbol:p[1],name:p[0],score,raw:q,price:c,atr:atr(a,14)}
  }).filter(x=>x.price&&Math.abs(x.score)>=45).sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));
  return ranked[0]||null;
}
function aiDecision(){
  aiResetDay();
  let p=aiPick(),cfg=aiConfig();
  if(aiDailyLoss()>=cfg.daily){return{action:'STOP',reason:'达到 AI 日亏损保护 '+aiDailyLoss().toFixed(2)+'%'}}
  if(sim.positions.length>=cfg.max)return{action:'HOLD',reason:'达到最大持仓 '+cfg.max};
  if(!p)return{action:'WAIT',reason:'TOP 10 暂无足够强的信号'};
  let dir=p.score>0?'LONG':'SHORT';
  return{action:dir,p,leverage:aiAutoLeverage(p),reason:'综合评分 '+p.score+' · 自动杠杆 '+aiAutoLeverage(p)+'x · '+(p.raw.side==='LONG'?'趋势偏多':p.raw.side==='SHORT'?'趋势偏空':'信号混合')};
}
function aiOpen(d){
  if(!d.p||sim.positions.some(x=>x.symbol===d.p.symbol))return false;
  let cfg=aiConfig(),p=d.p.price,lev=aiAutoLeverage(d.p);
  let riskCash=Math.max(1,sim.balance*cfg.risk/100),stopPct=Math.max(.35,Math.min(2.5,(d.p.atr/p)*100*1.5));
  let notional=Math.max(10,Math.min(sim.balance*0.25,riskCash/(stopPct/100)));
  let margin=notional/lev;if(margin>available())return false;
  let takePct=Math.max(0.7,stopPct*1.8);
  let s=d.action==='LONG'?'long':'short';
  sim.positions.push({id:Date.now(),symbol:d.p.symbol,side:s,entry:p,notional,leverage:lev,tp:takePct,sl:stopPct,margin,ai:true});
  sim.orders.unshift({time:new Date().toLocaleString(),type:'AI OPEN '+s.toUpperCase(),symbol:d.p.symbol,price:p,notional});
  aiLastTrade=Date.now();save();renderSim();return true;
}
function aiRender(d){
  if(!$('#aiDecision'))return;
  $('#aiDecision').textContent=d.action==='LONG'?'自动做多':d.action==='SHORT'?'自动做空':d.action==='STOP'?'已停止':'等待';
  $('#aiDecision').className=d.action==='LONG'?'up':d.action==='SHORT'?'down':d.action==='STOP'?'down':'';
  $('#aiReason').textContent=d.reason||'';
  $('#aiSymbol').textContent=d.p?.name||'--';
  $('#aiScore').textContent=d.p?'评分 '+d.p.score+' · 杠杆 '+(d.leverage||aiAutoLeverage(d.p))+'x':'评分 -- · 杠杆 --';
  $('#aiExec').textContent=aiOn?'AI RUNNING · SIM ONLY':'SIM ONLY · OFF';
  let cd=Math.max(0,(+$('#cooldown')?.value||60)*1000-(Date.now()-aiLastTrade));
  $('#aiCooldown').textContent=cd>0?'冷却 '+Math.ceil(cd/1000)+'s':'可执行';
  let b=$('#aiToggle');if(b){b.textContent=aiOn?'ON':'OFF';b.className=aiOn?'ai-on':'ai-off'}
}
function aiMarketPayload(){
  return pairs.map(p=>{
    let a=bars[p[1]]||[],cl=a.map(x=>x.c),q=quantScore(a),at=atr(a,14),m=macd(a),bb=boll(a,20),price=mkt[p[1]]?.last||a.at(-1)?.c||0;
    return {symbol:p[1],name:p[0],price,change24h:mkt[p[1]]?.change||0,score:q.score,rsi:rsi(cl,14),atrPct:price?(at/price*100):0,macdHist:m.h,bbMid:bb.m,bbUp:bb.up,bbLow:bb.lo};
  });
}
async function aiModelTick(){
  if(!aiOn||aiBusy)return;
  aiBusy=true;
  try{
    aiResetDay();
    let cfg=aiConfig();
    if(aiDailyLoss()>=cfg.daily){aiRender({action:'STOP',reason:'达到 AI 日亏损保护 '+aiDailyLoss().toFixed(2)+'%'});return}
    if(sim.positions.length>=cfg.max){aiRender({action:'HOLD',reason:'达到最大持仓 '+cfg.max});return}
    let r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market:aiMarketPayload(),positions:sim.positions.map(x=>({symbol:x.symbol,side:x.side,entry:x.entry,leverage:x.leverage,pnl:pnlPos(x)})),risk:cfg.risk,daily:cfg.daily,mode:cfg.mode})});
    let j=await r.json();
    if(!r.ok||!j.ok)throw Error(j.error||'AI API error');
    let d=j.decision||{},p=pairs.map(x=>({name:x[0],symbol:x[1]})).find(x=>x.symbol===d.symbol);
    d.p=p?{...p,price:mkt[p.symbol]?.last||bars[p.symbol]?.at(-1)?.c||0,atr:atr(bars[p.symbol]||[],14),score:quantScore(bars[p.symbol]||[]).score}:null;
    d.leverage=Math.max(1,Math.min(cfg.maxLev,Number(d.leverage)||1));
    d.reason=(d.strategy?'['+d.strategy+'] ':'')+(d.reason||'大模型完成分析')+' · 置信度 '+(Number(d.confidence)||0)+'% · '+d.leverage+'x';
    aiRender(d);
    if((d.action==='LONG'||d.action==='SHORT')&&d.p&&(Date.now()-aiLastTrade)>=(+$('#cooldown')?.value||60)*1000)aiOpenModel(d);
  }catch(e){
    aiRender({action:'WAIT',reason:'大模型连接失败：'+e.message});
  }finally{aiBusy=false}
}
function aiOpenModel(d){
  if(!d.p||sim.positions.some(x=>x.symbol===d.p.symbol))return false;
  let cfg=aiConfig(),p=d.p.price,lev=Math.max(1,Math.min(cfg.maxLev,Number(d.leverage)||1));
  let riskPct=Math.max(.1,Math.min(cfg.risk,Number(d.riskPct)||cfg.risk));
  let stopPct=cfg.sl>0?Math.max(.2,Math.min(5,cfg.sl)):Math.max(.2,Math.min(5,Number(d.slPct)||1));
  let riskCash=Math.max(1,sim.balance*riskPct/100);
  let notional=Math.max(1,Math.min(cfg.notional,riskCash/(stopPct/100)));
  let margin=notional/lev;if(margin>available())return false;
  let takePct=cfg.tp>0?Math.min(10,cfg.tp):Math.max(.3,Math.min(10,Number(d.tpPct)||stopPct*1.8));
  let s=d.action==='LONG'?'long':'short';
  sim.positions.push({id:Date.now(),symbol:d.p.symbol,side:s,entry:p,notional,leverage:lev,tp:takePct,sl:stopPct,margin,ai:true,model:true});
  sim.orders.unshift({time:new Date().toLocaleString(),type:'AI MODEL OPEN '+s.toUpperCase(),symbol:d.p.symbol,price:p,notional,leverage:lev});
  aiLastTrade=Date.now();save();renderSim();return true;
}
function aiTick(){
  if(!aiOn)return;
  aiModelTick();
}
function setAi(on){
  aiOn=on;
  if(aiTimer)clearInterval(aiTimer);aiTimer=on?setInterval(aiTick,3000):null;
  aiRender({action:'WAIT',reason:on?'AI 已启动：每 3 秒扫描 Gate TOP 10':'AI 已关闭'});
  if(on)aiTick();
}
$('#aiToggle')?.addEventListener('click',()=>setAi(!aiOn));
$('#aiRisk')?.addEventListener('change',aiTick);$('#aiDaily')?.addEventListener('change',aiTick);$('#aiMaxPos')?.addEventListener('change',aiTick);$('#aiMaxLev')?.addEventListener('change',aiTick);$('#aiNotional')?.addEventListener('change',aiTick);$('#aiTP')?.addEventListener('change',aiTick);$('#aiSL')?.addEventListener('change',aiTick);$('#aiMode')?.addEventListener('change',aiTick);
setTimeout(()=>{if($('#aiToggle'))aiRender({action:'WAIT',reason:'点击 AI AUTO 后接入高级大模型，实时分析 TOP 10'})},800);
+fmt(m?.last,6)+'</strong><span class="'+((m?.change||0)>=0?'up':'down')+'">'+pct(m?.change||0)+'</span><small>实时价格 · 点击查看 K 线</small></div>')+'</article>'}
function selectMarket(s){selectedMarket=s;let t=$('#tradeSymbol');if(t)t.value=s;render();updateQuant()}
function render(){let el=$('#markets');el.innerHTML=pairs.map(card).join('');pairs.forEach((p,i)=>{if(p[1]===selectedMarket){let c=bars[p[1]];if(c?.length)chart($('#cv'+i),c)}});let v=pairs.map(p=>mkt[p[1]]).filter(Boolean),up=v.filter(x=>x.change>=0).length,avg=v.reduce((a,x)=>a+x.change,0)/(v.length||1);$('#overview').innerHTML=[['MARKETS',pairs.length,'TOP 10'],['UP',up,up+'/'+v.length],['AVG 24H',pct(avg),'LIVE'],['PAPER',fmt(sim.balance,2)+' USDT','SIM']].map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+'</b><span>'+x[2]+'</span></div>').join('');$('#time').textContent='Updated '+new Date().toLocaleTimeString();fillTradeSymbols();renderSim()}
async function load(){try{let c=await api('/contracts');let available=new Set(c.filter(x=>x.name?.endsWith('_USDT')&&!x.in_delisting).map(x=>x.name));pairs=FIXED_TOP10.filter(x=>available.has(x)).map(x=>[x.replace('_','/'),x]);if(!pairs.length)throw Error('TOP 10 合约暂不可用');if(!pairs.some(x=>x[1]===selectedMarket))selectedMarket=pairs[0][1];let t=await api('/tickers');t.forEach(x=>{if(pairs.some(p=>p[1]===x.contract))mkt[x.contract]={last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h}});await Promise.all(pairs.map(async p=>bars[p[1]]=await candles(p[1],$('#tf').value)));render();connect();$('#status').textContent='● GATE CONNECTED'}catch(e){console.error(e);$('#status').textContent='● CONNECTION ERROR'}}
function connect(){try{socket?.close()}catch{};cs.forEach(s=>{try{s.close()}catch{}});cs=[];socket=new WebSocket(WS);socket.onopen=()=>socket.send(JSON.stringify({time:Date.now()/1000|0,channel:'futures.tickers',event:'subscribe',payload:pairs.map(p=>p[1])}));socket.onmessage=e=>{try{let z=JSON.parse(e.data);if(z.channel==='futures.tickers'&&Array.isArray(z.result))z.result.forEach(x=>{if(mkt[x.contract])Object.assign(mkt[x.contract],{last:+x.last,change:+x.change_percentage,vol:+x.volume_24h_quote,high:+x.high_24h,low:+x.low_24h})});render()}catch{}};pairs.forEach(p=>{let s=new WebSocket(WS);s.onopen=()=>s.send(JSON.stringify({time:Date.now()/1000|0,channel:'futures.candlesticks',event:'subscribe',payload:[$('#tf').value,p[1]]}));s.onmessage=e=>{try{let z=JSON.parse(e.data),r=Array.isArray(z.result)?z.result[0]:z.result;if(z.channel!=='futures.candlesticks'||!r)return;let x={t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c},a=bars[r.contract]||[],i=a.findIndex(v=>v.t===x.t);i>=0?a[i]=x:a.push(x);bars[r.contract]=a.slice(-120);render()}catch{}};cs.push(s)})}
function ema(a,n){let k=2/(n+1),v=a[0]||0;for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-(a[i-1]||a[i]);if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function sma(a,n){if(a.length<n)return a.at(-1)||0;return a.slice(-n).reduce((x,y)=>x+y,0)/n}
function macd(a){if(a.length<35)return{v:0,s:0,h:0};let c=a.map(x=>x.c),fast=ema(c.slice(-60),12),slow=ema(c.slice(-60),26),v=fast-slow;return{v,s:ema(c.slice(-9),9),h:v-ema(c.slice(-9),9)}}
function atr(a,n=14){if(a.length<n+1)return 0;let tr=[];for(let i=1;i<a.length;i++)tr.push(Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c)));return sma(tr,n)}
function boll(a,n=20){let c=a.map(x=>x.c),m=sma(c,n),v=c.slice(-n).reduce((q,x)=>q+(x-m)*(x-m),0)/n,s=Math.sqrt(v);return{m,up:m+2*s,lo:m-2*s}}
function quantScore(a){if(a.length<35)return{score:0,side:'WAIT'};let c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),rr=rsi(c,14),m=macd(a),bb=boll(a,20),score=0;if(e9>e21)score+=35;else score-=35;if(rr>50)score+=20;else score-=20;if(m.h>0)score+=25;else score-=25;if(c.at(-1)>bb.m)score+=20;else score-=20;return{score,side:score>=30?'LONG':score<=-30?'SHORT':'WAIT'}}
function quantSignal(a){if(a.length<25)return{side:'WAIT',reason:'K线不足'};let closes=a.map(x=>x.c),e9=ema(closes.slice(-40),9),e21=ema(closes.slice(-40),21),rr=rsi(closes,14),st=$('#strategy')?.value||'combo';let bull=e9>e21,bear=e9<e21;if(st==='ema')return bull?{side:'LONG',reason:'EMA9 > EMA21'}:{side:'SHORT',reason:'EMA9 < EMA21'};if(st==='rsi')return rr<30?{side:'LONG',reason:'RSI '+rr.toFixed(1)+' 超卖'}:rr>70?{side:'SHORT',reason:'RSI '+rr.toFixed(1)+' 超买'}:{side:'WAIT',reason:'RSI '+rr.toFixed(1)+'，等待极值'};return bull&&rr<70?{side:'LONG',reason:'EMA多头 + RSI '+rr.toFixed(1)}:bear&&rr>30?{side:'SHORT',reason:'EMA空头 + RSI '+rr.toFixed(1)}:{side:'WAIT',reason:'趋势/RSI 条件未同时满足'}}
function runBacktest(){let s=$('#tradeSymbol').value,a=bars[s]||[],n=+$('#btBars').value||120,tp=+$('#qtp').value||2,sl=+$('#qsl').value||1;if(a.length<30)return msg('K线不足，无法回测。');a=a.slice(-n);let cash=1000,pos=null,wins=0,trades=0,peak=1000,maxdd=0;for(let i=25;i<a.length;i++){let sub=a.slice(0,i+1),sig=quantSignal(sub),p=a[i].c;if(!pos&&sig.side!=='WAIT'){pos={side:sig.side,entry:p};trades++;}if(pos){let rr=pos.side==='LONG'?(p-pos.entry)/pos.entry*100:(pos.entry-p)/pos.entry*100;if((tp>0&&rr>=tp)||(sl>0&&rr<=-sl)||i===a.length-1){let g=rr/100*1000;cash+=g;if(g>0)wins++;pos=null}}peak=Math.max(peak,cash);maxdd=Math.max(maxdd,(peak-cash)/peak*100)}let ret=(cash/1000-1)*100;$('#btReturn').textContent=pct(ret);$('#btReturn').className=ret>=0?'up':'down';$('#btWin').textContent=(trades?fmt(wins/trades*100,1):'0')+'%';$('#btTrades').textContent=trades;$('#btDD').textContent=fmt(maxdd,2)+'%';let sig=quantSignal(a);$('#signal').textContent=sig.side==='LONG'?'做多':sig.side==='SHORT'?'做空':'观望';$('#signal').className=sig.side==='LONG'?'up':sig.side==='SHORT'?'down':'';$('#signalReason').textContent=sig.reason;$('#strategyLog').textContent='回测完成 · '+s+' · 初始 1000 USDT · '+n+' 根K线';}
function updateIndicators(){let s=$('#tradeSymbol')?.value,a=bars[s]||[];if(a.length<25)return;let n=+$('#indPeriod')?.value||14,m=macd(a),at=atr(a,n),bb=boll(a,20),p=a.at(-1).c;$('#indMacd').textContent=fmt(m.v,6);$('#indMacdState').textContent=m.h>=0?'动能偏多':'动能偏空';$('#indAtr').textContent=fmt(at,6);$('#indBb').textContent=fmt(bb.up,6)+' / '+fmt(bb.lo,6);$('#indBbState').textContent=p>bb.up?'突破上轨':p<bb.lo?'跌破下轨':'通道内'}
function scanTop(){let out=pairs.map(p=>{let q=quantScore(bars[p[1]]||[]);return{name:p[0],symbol:p[1],...q}}).sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));$('#scanList').innerHTML=out.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x.name+'</b><em class="'+(x.side==='LONG'?'up':x.side==='SHORT'?'down':'')+'">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+'</em><strong>'+x.score+'</strong></div>').join('')}
function updateQuant(){let s=$('#tradeSymbol')?.value,a=bars[s]||[];if(!a.length)return;let q=quantSignal(a),e=$('#signal');if(e){e.textContent=q.side==='LONG'?'做多':q.side==='SHORT'?'做空':'观望';e.className=q.side==='LONG'?'up':q.side==='SHORT'?'down':'';$('#signalReason').textContent=q.reason;updateIndicators();scanTop()}}
function fillTradeSymbols(){let s=$('#tradeSymbol'),old=s.value;s.innerHTML=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');if(pairs.some(p=>p[1]===old))s.value=old;else if(pairs[0])s.value=pairs[0][1];let ms=$('#marketSelect');if(ms){let mo=ms.value;ms.innerHTML=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');ms.value=pairs.some(p=>p[1]===mo)?mo:selectedMarket;selectedMarket=ms.value;$('#selectedMarketLabel').textContent=(pairs.find(p=>p[1]===selectedMarket)||pairs[0]||['--',''])[0];}updateQuant()}
function price(){return mkt[$('#tradeSymbol').value]?.last||0}
function autoLeverage(symbol,priceNow){let a=bars[symbol]||[],v=priceNow?atr(a,14)/priceNow*100:0;if(!v)return 5;let stop=Math.max(.35,Math.min(2.5,v*1.5));return Math.max(1,Math.min(100,Math.floor(8/stop)))}
function openTrade(){let s=$('#tradeSymbol').value,p=price(),n=+$('#notional').value,lv=$('#leverage').value,l=lv==='auto'?autoLeverage(s,p):+lv,tp=+$('#tp').value,sl=+$('#sl').value;if(!p||n<=0||l<1||l>100)return msg('杠杆必须在 1x～100x。');let margin=n/l;if(margin>available())return msg('可用保证金不足。');if(sim.positions.some(x=>x.symbol===s))return msg('同一币种已有模拟仓位。');sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin});sim.orders.unshift({time:new Date().toLocaleString(),type:side==='long'?'OPEN LONG':'OPEN SHORT',symbol:s,price:p,notional:n});save();msg('模拟开仓成功：'+(side==='long'?'多':'空')+' @ '+fmt(p,6));renderSim()}
function pnlPos(x){let p=mkt[x.symbol]?.last||x.entry;return (x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function available(){return sim.balance-sim.positions.reduce((a,x)=>a+x.margin,0)}
function closeTrade(id){let i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;let x=sim.positions[i],p=mkt[x.symbol]?.last||x.entry,g=pnlPos(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE '+x.side.toUpperCase(),symbol:x.symbol,price:p,pnl:g});sim.positions.splice(i,1);save();msg('模拟平仓：'+(g>=0?'+':'')+fmt(g,2)+' USDT');renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{let p=mkt[x.symbol]?.last;if(!p)return;let r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if((x.tp>0&&r>=x.tp)||(x.sl>0&&r<=-x.sl))closeTrade(x.id)})}
function renderSim(){let up=sim.positions.reduce((a,x)=>a+pnlPos(x),0),eq=sim.balance+up;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(available()+up);$('#pnl').textContent=(up>=0?'+$':'-$')+fmt(Math.abs(up));$('#pnl').className=up>=0?'up':'down';$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>{let g=pnlPos(x);return '<div class="position"><div><b>'+x.symbol.replace('_','/')+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+(x.side==='long'?'LONG':'SHORT')+' · '+x.leverage+'x</span></div><div>$'+fmt(mkt[x.symbol]?.last||x.entry,6)+'<br><span class="'+(g>=0?'up':'down')+'">'+(g>=0?'+':'')+fmt(g,2)+' USDT</span></div><button onclick="closeTrade('+x.id+')">平仓</button></div>'}).join(''):'<div class="empty">暂无持仓</div>';$('#orders').innerHTML=sim.orders.length?sim.orders.slice(0,8).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!==undefined?' · PNL '+fmt(x.pnl,2):'')+'</div>').join(''):'<div class="empty">暂无订单</div>'}
function msg(x){$('#tradeMsg').textContent=x}
$('#longBtn').onclick=()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')};$('#shortBtn').onclick=()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')};document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab).classList.add('active')});
$('#openTrade').onclick=openTrade;$('#runBacktest').onclick=runBacktest;$('#scanNow')?.addEventListener('click',scanTop);$('#indPeriod')?.addEventListener('change',updateIndicators);$('#tf').onchange=load;$('#refresh').onclick=load;$('#marketSelect')?.addEventListener('change',e=>selectMarket(e.target.value));setInterval(checkStops,1000);load();
// ===== AI AUTO PAPER AGENT =====
let aiTimer=null,aiOn=false,aiBusy=false,aiLastTrade=0,aiDayStart=sim.balance,aiDayKey=new Date().toLocaleDateString();
function aiConfig(){return{risk:+$('#aiRisk')?.value||1,daily:+$('#aiDaily')?.value||3,max:Math.max(1,Math.min(100,+$('#aiMaxPos')?.value||2)),maxLev:Math.max(1,Math.min(100,+$('#aiMaxLev')?.value||100)),notional:Math.max(1,+$('#aiNotional')?.value||100),tp:Math.max(0,+$('#aiTP')?.value||2),sl:Math.max(0,+$('#aiSL')?.value||1),mode:$('#aiMode')?.value||'auto'}}
function aiAutoLeverage(p){let v=p.price?((p.atr||0)/p.price*100):1;let stop=Math.max(.35,Math.min(2.5,v*1.5));return Math.max(1,Math.min(100,Math.floor(8/stop)))}
function aiResetDay(){let k=new Date().toLocaleDateString();if(k!==aiDayKey){aiDayKey=k;aiDayStart=sim.balance}}
function aiDailyLoss(){return Math.max(0,(aiDayStart-sim.balance)/Math.max(1,aiDayStart)*100)}
function aiPick(){
  let cfg=aiConfig(), ranked=pairs.map(p=>{let a=bars[p[1]]||[],q=quantScore(a),c=a.at(-1)?.c||0,rr=a.length?rsi(a.map(x=>x.c),14):50,m=macd(a),bb=boll(a,20),trend=a.length?(ema(a.map(x=>x.c).slice(-40),9)-ema(a.map(x=>x.c).slice(-40),21)):0;
    let score=q.score;
    if(cfg.mode==='trend')score=trend>0?Math.abs(q.score):-Math.abs(q.score);
    if(cfg.mode==='momentum')score=m.h>=0?Math.abs(q.score):-Math.abs(q.score);
    if(cfg.mode==='breakout')score=c>bb.up?Math.abs(q.score):(c<bb.lo?-Math.abs(q.score):0);
    if(cfg.mode==='mean')score=rr<35?Math.abs(q.score):rr>65?-Math.abs(q.score):0;
    return{symbol:p[1],name:p[0],score,raw:q,price:c,atr:atr(a,14)}
  }).filter(x=>x.price&&Math.abs(x.score)>=45).sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));
  return ranked[0]||null;
}
function aiDecision(){
  aiResetDay();
  let p=aiPick(),cfg=aiConfig();
  if(aiDailyLoss()>=cfg.daily){return{action:'STOP',reason:'达到 AI 日亏损保护 '+aiDailyLoss().toFixed(2)+'%'}}
  if(sim.positions.length>=cfg.max)return{action:'HOLD',reason:'达到最大持仓 '+cfg.max};
  if(!p)return{action:'WAIT',reason:'TOP 10 暂无足够强的信号'};
  let dir=p.score>0?'LONG':'SHORT';
  return{action:dir,p,leverage:aiAutoLeverage(p),reason:'综合评分 '+p.score+' · 自动杠杆 '+aiAutoLeverage(p)+'x · '+(p.raw.side==='LONG'?'趋势偏多':p.raw.side==='SHORT'?'趋势偏空':'信号混合')};
}
function aiOpen(d){
  if(!d.p||sim.positions.some(x=>x.symbol===d.p.symbol))return false;
  let cfg=aiConfig(),p=d.p.price,lev=aiAutoLeverage(d.p);
  let riskCash=Math.max(1,sim.balance*cfg.risk/100),stopPct=Math.max(.35,Math.min(2.5,(d.p.atr/p)*100*1.5));
  let notional=Math.max(10,Math.min(sim.balance*0.25,riskCash/(stopPct/100)));
  let margin=notional/lev;if(margin>available())return false;
  let takePct=Math.max(0.7,stopPct*1.8);
  let s=d.action==='LONG'?'long':'short';
  sim.positions.push({id:Date.now(),symbol:d.p.symbol,side:s,entry:p,notional,leverage:lev,tp:takePct,sl:stopPct,margin,ai:true});
  sim.orders.unshift({time:new Date().toLocaleString(),type:'AI OPEN '+s.toUpperCase(),symbol:d.p.symbol,price:p,notional});
  aiLastTrade=Date.now();save();renderSim();return true;
}
function aiRender(d){
  if(!$('#aiDecision'))return;
  $('#aiDecision').textContent=d.action==='LONG'?'自动做多':d.action==='SHORT'?'自动做空':d.action==='STOP'?'已停止':'等待';
  $('#aiDecision').className=d.action==='LONG'?'up':d.action==='SHORT'?'down':d.action==='STOP'?'down':'';
  $('#aiReason').textContent=d.reason||'';
  $('#aiSymbol').textContent=d.p?.name||'--';
  $('#aiScore').textContent=d.p?'评分 '+d.p.score+' · 杠杆 '+(d.leverage||aiAutoLeverage(d.p))+'x':'评分 -- · 杠杆 --';
  $('#aiExec').textContent=aiOn?'AI RUNNING · SIM ONLY':'SIM ONLY · OFF';
  let cd=Math.max(0,(+$('#cooldown')?.value||60)*1000-(Date.now()-aiLastTrade));
  $('#aiCooldown').textContent=cd>0?'冷却 '+Math.ceil(cd/1000)+'s':'可执行';
  let b=$('#aiToggle');if(b){b.textContent=aiOn?'ON':'OFF';b.className=aiOn?'ai-on':'ai-off'}
}
function aiMarketPayload(){
  return pairs.map(p=>{
    let a=bars[p[1]]||[],cl=a.map(x=>x.c),q=quantScore(a),at=atr(a,14),m=macd(a),bb=boll(a,20),price=mkt[p[1]]?.last||a.at(-1)?.c||0;
    return {symbol:p[1],name:p[0],price,change24h:mkt[p[1]]?.change||0,score:q.score,rsi:rsi(cl,14),atrPct:price?(at/price*100):0,macdHist:m.h,bbMid:bb.m,bbUp:bb.up,bbLow:bb.lo};
  });
}
async function aiModelTick(){
  if(!aiOn||aiBusy)return;
  aiBusy=true;
  try{
    aiResetDay();
    let cfg=aiConfig();
    if(aiDailyLoss()>=cfg.daily){aiRender({action:'STOP',reason:'达到 AI 日亏损保护 '+aiDailyLoss().toFixed(2)+'%'});return}
    if(sim.positions.length>=cfg.max){aiRender({action:'HOLD',reason:'达到最大持仓 '+cfg.max});return}
    let r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market:aiMarketPayload(),positions:sim.positions.map(x=>({symbol:x.symbol,side:x.side,entry:x.entry,leverage:x.leverage,pnl:pnlPos(x)})),risk:cfg.risk,daily:cfg.daily,mode:cfg.mode})});
    let j=await r.json();
    if(!r.ok||!j.ok)throw Error(j.error||'AI API error');
    let d=j.decision||{},p=pairs.map(x=>({name:x[0],symbol:x[1]})).find(x=>x.symbol===d.symbol);
    d.p=p?{...p,price:mkt[p.symbol]?.last||bars[p.symbol]?.at(-1)?.c||0,atr:atr(bars[p.symbol]||[],14),score:quantScore(bars[p.symbol]||[]).score}:null;
    d.leverage=Math.max(1,Math.min(cfg.maxLev,Number(d.leverage)||1));
    d.reason=(d.strategy?'['+d.strategy+'] ':'')+(d.reason||'大模型完成分析')+' · 置信度 '+(Number(d.confidence)||0)+'% · '+d.leverage+'x';
    aiRender(d);
    if((d.action==='LONG'||d.action==='SHORT')&&d.p&&(Date.now()-aiLastTrade)>=(+$('#cooldown')?.value||60)*1000)aiOpenModel(d);
  }catch(e){
    aiRender({action:'WAIT',reason:'大模型连接失败：'+e.message});
  }finally{aiBusy=false}
}
function aiOpenModel(d){
  if(!d.p||sim.positions.some(x=>x.symbol===d.p.symbol))return false;
  let cfg=aiConfig(),p=d.p.price,lev=Math.max(1,Math.min(cfg.maxLev,Number(d.leverage)||1));
  let riskPct=Math.max(.1,Math.min(cfg.risk,Number(d.riskPct)||cfg.risk));
  let stopPct=cfg.sl>0?Math.max(.2,Math.min(5,cfg.sl)):Math.max(.2,Math.min(5,Number(d.slPct)||1));
  let riskCash=Math.max(1,sim.balance*riskPct/100);
  let notional=Math.max(1,Math.min(cfg.notional,riskCash/(stopPct/100)));
  let margin=notional/lev;if(margin>available())return false;
  let takePct=cfg.tp>0?Math.min(10,cfg.tp):Math.max(.3,Math.min(10,Number(d.tpPct)||stopPct*1.8));
  let s=d.action==='LONG'?'long':'short';
  sim.positions.push({id:Date.now(),symbol:d.p.symbol,side:s,entry:p,notional,leverage:lev,tp:takePct,sl:stopPct,margin,ai:true,model:true});
  sim.orders.unshift({time:new Date().toLocaleString(),type:'AI MODEL OPEN '+s.toUpperCase(),symbol:d.p.symbol,price:p,notional,leverage:lev});
  aiLastTrade=Date.now();save();renderSim();return true;
}
function aiTick(){
  if(!aiOn)return;
  aiModelTick();
}
function setAi(on){
  aiOn=on;
  if(aiTimer)clearInterval(aiTimer);aiTimer=on?setInterval(aiTick,3000):null;
  aiRender({action:'WAIT',reason:on?'AI 已启动：每 3 秒扫描 Gate TOP 10':'AI 已关闭'});
  if(on)aiTick();
}
$('#aiToggle')?.addEventListener('click',()=>setAi(!aiOn));
$('#aiRisk')?.addEventListener('change',aiTick);$('#aiDaily')?.addEventListener('change',aiTick);$('#aiMaxPos')?.addEventListener('change',aiTick);$('#aiMaxLev')?.addEventListener('change',aiTick);$('#aiNotional')?.addEventListener('change',aiTick);$('#aiTP')?.addEventListener('change',aiTick);$('#aiSL')?.addEventListener('change',aiTick);$('#aiMode')?.addEventListener('change',aiTick);
setTimeout(()=>{if($('#aiToggle'))aiRender({action:'WAIT',reason:'点击 AI AUTO 后接入高级大模型，实时分析 TOP 10'})},800);
