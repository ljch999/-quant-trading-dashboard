const API='https://api.gateio.ws/api/v4',BACKEND='https://quant-trading-dashboard-ivx5.onrender.com',FUTURES='/futures/usdt',WS='wss://fx-ws.gateio.ws/v4/ws/usdt';
const $=s=>document.querySelector(s); let pairs=[],marketData={},contractCache={},marketWs=null,klineWs=null,quantWs=null,LIVE_STATUS=false,signals=[],equityCurve=[],klineData=[];
let balance=Number(localStorage.getItem('qt_balance'))||1000;
let paperPositions=JSON.parse(localStorage.getItem('qt_positions')||'[]');
let history=JSON.parse(localStorage.getItem('qt_history')||'[]');
let realized=Number(localStorage.getItem('qt_realized'))||0;
let dailyStart=Number(localStorage.getItem('qt_daily_start'))||balance;
let dailyPnl=Number(localStorage.getItem('qt_daily_pnl'))||0;
let dailyTrades=Number(localStorage.getItem('qt_daily_trades'))||0;
const today=new Date().toISOString().slice(0,10);
if(localStorage.getItem('qt_day')!==today){dailyStart=balance;dailyPnl=0;dailyTrades=0;localStorage.setItem('qt_day',today);}
const save=()=>{localStorage.setItem('qt_balance',balance);localStorage.setItem('qt_positions',JSON.stringify(paperPositions));localStorage.setItem('qt_history',JSON.stringify(history.slice(-300)));localStorage.setItem('qt_realized',realized);localStorage.setItem('qt_daily_start',dailyStart);localStorage.setItem('qt_daily_pnl',dailyPnl);localStorage.setItem('qt_daily_trades',dailyTrades);};
const gate=async path=>{const r=await fetch(BACKEND+'/api/gate'+path,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('Gate proxy '+r.status);return r.json()};
const backend=async path=>{const r=await fetch(BACKEND+path,{headers:{Accept:'application/json'}});if(!r.ok)throw Error('Backend '+r.status);return r.json()};
function ema(a,n){const k=2/(n+1),o=[a[0]];for(let i=1;i<a.length;i++)o.push(a[i]*k+o[i-1]*(1-k));return o}
function rsi(a,n=14){const o=Array(a.length).fill(50);let g=0,l=0;for(let i=1;i<a.length;i++){const d=a[i]-a[i-1],G=Math.max(d,0),L=Math.max(-d,0);if(i<=n){g+=G;l+=L;if(i===n){g/=n;l/=n}}else{g=(g*(n-1)+G)/n;l=(l*(n-1)+L)/n}o[i]=l?100-100/(1+g/l):100}return o}
function atr(cs,n=14){const tr=cs.map((x,i)=>i?Math.max(x.high-x.low,Math.abs(x.high-cs[i-1].close),Math.abs(x.low-cs[i-1].close)):x.high-x.low);return ema(tr,n)}
function macd(a){const f=ema(a,12),s=ema(a,26);return {line:f.map((x,i)=>x-s[i])}}
function scoreAt(cs,i){const c=cs.map(x=>x.close),ef=ema(c,12),es=ema(c,26),rs=rsi(c),mc=macd(c).line,ret=i>=24?(c[i]/c[i-24]-1)*100:0;let score=0;
score+=ef[i]>es[i]?2:-2;score+=rs[i]>52?1:rs[i]<48?-1:0;score+=mc[i]>0?1:-1;score+=i>0&&mc[i]>mc[i-1]?1:-1;score+=ret>0?1:-1;
const vol=atr(cs)[i]/c[i]*100;return {score,rsi:rs[i],momentum:ret,volatility:vol,ema:ef[i]>es[i]?'UP':'DOWN',macd:mc[i]}}
function signalFor(cs,i){const s=scoreAt(cs,i);return {...s,side:s.score>=4?'LONG':s.score<=-4?'SHORT':'WAIT'}}
async function discoverPairs(){try{const c=await gate('/contracts');const live=c.filter(x=>x.in_delisting===false&&x.name?.endsWith('_USDT')).sort((a,b)=>(+b.volume_24h_quote||0)-(+a.volume_24h_quote||0)).slice(0,60);pairs=live.map(x=>[x.name.replace('_','/'),x.name]);$('#symbol').innerHTML=pairs.map(x=>'<option>'+x[0]+'</option>').join('');$('#chartSymbol').innerHTML=pairs.map(x=>'<option value="'+x[1]+'">'+x[0]+'</option>').join('')}catch{pairs=[['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT'],['BNB/USDT','BNB_USDT'],['XRP/USDT','XRP_USDT'],['DOGE/USDT','DOGE_USDT']];$('#symbol').innerHTML=pairs.map(x=>'<option>'+x[0]+'</option>').join('');$('#chartSymbol').innerHTML=pairs.map(x=>'<option value="'+x[1]+'">'+x[0]+'</option>').join('')}}
function connectWS(){try{marketWs=new WebSocket(WS);marketWs.onopen=()=>marketWs.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(x=>x[1])}));marketWs.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.event!=='update'||!Array.isArray(m.result))return;m.result.forEach(t=>{const p=pairs.find(x=>x[1]===t.contract);if(p)marketData[p[0]]={name:p[0],symbol:p[1],last:+t.last||0,mark:+t.mark_price||0,change:+t.change_percentage||0,funding:+t.funding_rate||0}});renderMarkets();renderAccount()}catch{}};marketWs.onclose=()=>setTimeout(connectWS,2500);marketWs.onerror=()=>{try{marketWs.close()}catch{}}}catch{}}
async function loadMarkets(){try{const tickers=await gate('/tickers');const bySymbol=Object.fromEntries(tickers.map(t=>[t.contract,t]));const rows=pairs.map(p=>{const t=bySymbol[p[1]]||{};return {name:p[0],symbol:p[1],last:+t.last||0,mark:+t.mark_price||0,change:+t.change_percentage||0,funding:+t.funding_rate||0}}).filter(x=>x.last);marketData=Object.fromEntries(rows.map(x=>[x.name,x]));renderMarkets();$('#dataStatus').textContent='Gate 实时行情 · WebSocket';}catch(e){$('#dataStatus').textContent='Gate 行情连接失败';renderMarkets()}}
function renderMarkets(){const a=Object.values(marketData).filter(x=>x.last);$('#markets').innerHTML=a.map(x=>'<div class="market"><strong>'+x.name+'</strong><span class="'+(x.change>=0?'up':'down')+'">'+(x.change>=0?'▲':'▼')+' '+Math.abs(x.change).toFixed(2)+'%</span><div class="price">$ '+x.last.toLocaleString()+'</div><span class="muted">资金费 '+(x.funding*100).toFixed(4)+'% · 标记价 '+x.mark.toLocaleString()+'</span></div>').join('')}
async function loadKline(){
  const symbol=$('#chartSymbol')?.value||'BTC_USDT';
  const interval=$('#chartInterval')?.value||'1h';
  const box=$('#kline');
  const status=$('#marketLive');
  if(status) status.textContent='GATE K线加载中…';
  try{
    if(klineWs){try{klineWs.close()}catch{};klineWs=null}
    klineData=await fetchCandles(symbol,interval,120);
    drawKline(klineData);
    if(status) status.textContent='GATE K线 · '+symbol.replace('_','/')+' · '+interval;
    connectKlineWS(symbol,interval);
  }catch(e){
    klineData=[];
    drawKline([]);
    if(status) status.textContent='K线加载失败';
    const ctx=box?.getContext('2d');
    if(ctx){const r=box.getBoundingClientRect();ctx.clearRect(0,0,r.width,r.height);ctx.fillStyle='#9aa7bd';ctx.font='14px system-ui';ctx.fillText('Gate K线暂时无法加载，请稍后刷新',20,40)}
  }
}
function connectKlineWS(symbol,interval){
  try{
    if(klineWs){try{klineWs.close()}catch{}}
    klineWs=new WebSocket(WS);
    klineWs.onopen=()=>klineWs.send(JSON.stringify({
      time:Math.floor(Date.now()/1000),
      channel:'futures.candlesticks',
      event:'subscribe',
      payload:[interval,symbol]
    }));
    klineWs.onmessage=e=>{
      try{
        const m=JSON.parse(e.data);
        if(m.event!=='update'||m.channel!=='futures.candlesticks')return;
        const rows=Array.isArray(m.result)?m.result:[m.result];
        rows.forEach(row=>{
          if(!row)return;
          const item={
            t:+(row.t||row.time),
            open:+(row.o||row.open),
            high:+(row.h||row.high),
            low:+(row.l||row.low),
            close:+(row.c||row.close),
            volume:+(row.v||row.volume||0)
          };
          if(!item.t||!item.close)return;
          const i=klineData.findIndex(x=>x.t===item.t);
          if(i>=0) klineData[i]=item;
          else {klineData.push(item);klineData=klineData.slice(-120)}
          klineData.sort((a,b)=>a.t-b.t);
        });
        drawKline(klineData);
      }catch{}
    };
    klineWs.onclose=()=>{if($('#chartSymbol')?.value===symbol)setTimeout(()=>connectKlineWS(symbol,interval),2000)};
    klineWs.onerror=()=>{try{klineWs.close()}catch{}};
  }catch{}
}
async function analyzeCurrent(){
  const symbol=$('#chartSymbol')?.value||'BTC_USDT';
  try{
    const cs=klineData.length>40?klineData:await fetchCandles(symbol,$('#chartInterval')?.value||'1h',200);
    if(cs.length<40)throw Error('K线数据不足');
    const c=cs.map(x=>x.close), e20=ema(c,20),e50=ema(c,50),rs=rsi(c,14),m=macd(c).line,a=atr(cs,14);
    const i=cs.length-1, price=c[i], atrPct=a[i]/price*100;
    let score=0; score+=price>e20[i]?2:-2; score+=e20[i]>e50[i]?2:-2; score+=rs[i]>55?1:rs[i]<45?-1:0; score+=m[i]>0?1:-1; score+=i>5&&m[i]>m[i-5]?1:-1;
    const trend=score>=4?'强势多头':score<=-4?'强势空头':'震荡';
    const funding=marketData[(pairs.find(p=>p[1]===symbol)||[])[0]]?.funding||0;
    const stat=quantStats[symbol]||{};
    $('#qScore').textContent=(score>0?'+':'')+score.toFixed(0);
    $('#qTrend').textContent=trend;
    $('#qTrend').className=score>0?'up':score<0?'down':'';
    $('#qRsi').textContent=rs[i].toFixed(1);
    $('#qMacd').textContent=m[i].toFixed(4);
    $('#qAtr').textContent=atrPct.toFixed(2)+'%';
    $('#qFunding').textContent=(funding*100).toFixed(4)+'%';
    $('#qOi').textContent=stat.open_interest_usd?('{if(strat==='EMA 趋势'){const c=cs.map(x=>x.close),f=ema(c,12),s=ema(c,26);return f[i]>s[i]?1:-1}
if(strat==='RSI 反转'){const r=rsi(cs.map(x=>x.close));return r[i]<30?1:r[i]>70?-1:0}
if(strat==='突破策略'){const c=cs.map(x=>x.close),h=Math.max(...c.slice(i-20,i)),l=Math.min(...c.slice(i-20,i));return c[i]>h?1:c[i]<l?-1:0}
if(strat==='MACD 趋势'){const m=macd(cs.map(x=>x.close)).line;return m[i]>0&&m[i]>m[i-1]?1:m[i]<0&&m[i]<m[i-1]?-1:0}
const s=signalFor(cs,i);return s.side==='LONG'?1:s.side==='SHORT'?-1:0}
function backtestEngine(cs,strat,lev,riskPct,stopATR,trailATR,fee,funding){let cash=Number($('#capital').value)||1000,peak=cash,maxDD=0,pos=0,entry=0,entryT=0,stop=0,trail=0,margin=0,wins=0,trades=0,gw=0,gl=0,fees=0,slip=0,fd=0;const curve=[cash],a=atr(cs);
const closePos=(price,t)=>{if(!pos)return;const notional=margin*lev,pnl=notional*pos*(price-entry)/entry,fc=notional*2*fee,sc=notional*0.0005,hrs=Math.max(0,(t-entryT)/3600),fund=notional*funding*(hrs/8);const net=pnl-fc-sc-(pos>0?fund:-fund);cash=Math.max(0,cash+net);fees+=fc;slip+=sc;fd+=pos>0?fund:-fund;trades++;if(net>0){wins++;gw+=net}else gl+=-net;pos=0;margin=0;entry=0};
for(let i=35;i<cs.length-1;i++){const c=cs[i].close,side=strategySide(cs,i,strat);if(pos){if(pos>0){stop=Math.max(stop,c-a[i]*stopATR);trail=Math.max(trail,c-a[i]*trailATR);if(cs[i+1].low<=stop||cs[i+1].low<=trail)closePos(Math.min(stop,trail),cs[i+1].t)}else{stop=Math.min(stop,c+a[i]*stopATR);trail=Math.min(trail,c+a[i]*trailATR);if(cs[i+1].high>=stop||cs[i+1].high>=trail)closePos(Math.max(stop,trail),cs[i+1].t)}}if(!pos&&side){const risk=Math.max(0.001,Math.min(.05,riskPct/100));margin=Math.min(cash*.10,(cash*risk)/(Math.max(a[i]*stopATR/c,0.005)*lev));entry=cs[i+1].open;entryT=cs[i+1].t;pos=side;stop=entry-pos*a[i]*stopATR;trail=stop}if(pos&&side&&side!==pos)closePos(cs[i].close,cs[i].t);peak=Math.max(peak,cash);maxDD=Math.max(maxDD,(peak-cash)/peak);curve.push(cash)}
if(pos)closePos(cs.at(-1).close,cs.at(-1).t);curve.push(cash);return{cash,curve,ret:(cash/(Number($('#capital').value)||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:gl?gw/gl:0,trades,fees,slip,fd}}
async function runBacktest(){try{const symbol=$('#symbol').value.replace('/','_'),iv=$('#interval').value;$('#dataStatus').textContent='加载历史数据…';const cs=await fetchCandles(symbol,iv,1000);let con=contractCache[symbol];if(!con){con=await gate('/contracts/'+symbol);contractCache[symbol]=con}const lev=Math.min(Math.max(1,+$('#leverage').value||1),+con.leverage_max||20),fee=+con.taker_fee_rate||.0006,funding=+(marketData[$('#symbol').value]?.funding||con.funding_rate||0),res=backtestEngine(cs,$('#strategy').value,lev,+$('#riskPct').value||1,+$('#atrStop').value||2,+$('#atrTrail').value||3,fee,funding);equityCurve=res.curve;$('#stats').innerHTML=[['收益',(res.ret>=0?'+':'')+res.ret.toFixed(2)+'%'],['胜率',res.win.toFixed(1)+'%'],['最大回撤','-'+res.dd.toFixed(2)+'%'],['Profit Factor',res.pf.toFixed(2)],['交易次数',res.trades],['手续费','-$'+res.fees.toFixed(2)],['滑点','-$'+res.slip.toFixed(2)],['资金费',(res.fd>=0?'-':'')+'$'+Math.abs(res.fd).toFixed(2)],['杠杆',lev+'x'],['风险/笔',(+$('#riskPct').value||1)+'%']].map((x,i)=>'<div class="stat"><small>'+x[0]+'</small><b class="'+(i===0?(res.ret>=0?'up':'down'):'')+'">'+x[1]+'</b></div>').join('');draw(res.curve);$('#dataStatus').textContent='回测完成 · '+cs.length+'根K线 · ATR动态止损/移动止盈';}catch(e){$('#dataStatus').textContent='回测失败：'+e.message}}
function draw(p){const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);const w=r.width,h=r.height,mi=Math.min(...p),ma=Math.max(...p);x.strokeStyle='#52627f';for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();p.forEach((v,i)=>{const xx=10+i*(w-20)/(p.length-1),yy=h-10-(v-mi)/(ma-mi||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke()}
async function scanQuant(){const cands=Object.values(marketData).filter(x=>x.last).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,12),out=[];for(const m of cands){try{const cs=await fetchCandles(m.symbol,'1h',160),s=signalFor(cs,cs.length-1);out.push({...m,...s})}catch{}}out.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));signals=out;$('#scanCount').textContent=out.length;$('#longCount').textContent=out.filter(x=>x.side==='LONG').length;$('#shortCount').textContent=out.filter(x=>x.side==='SHORT').length;$('#topScore').textContent=out[0]?.score.toFixed(1)||'--';$('#scanTime').textContent=new Date().toLocaleTimeString();$('#signals').innerHTML=out.map(x=>'<div class="signal '+(x.side==='LONG'?'long':x.side==='SHORT'?'short':'neutral')+'"><strong>'+x.name+'</strong><span class="score">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+' · '+x.score.toFixed(1)+'</span><small>RSI '+x.rsi.toFixed(1)+' · 动量 '+x.momentum.toFixed(2)+'%</small><small>波动 '+x.volatility.toFixed(2)+'%</small></div>').join('')||'<div class="muted">暂无信号</div>';return out}
function renderAccount(){const used=paperPositions.reduce((s,p)=>s+p.margin,0);let unreal=0;paperPositions.forEach(p=>{const m=marketData[p.symbol];if(m){const mv=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;unreal+=mv*p.margin*p.leverage}});$('#balance').textContent=balance.toFixed(2);$('#paperBalance').textContent='$'+balance.toFixed(2);$('#marginUsed').textContent='$'+used.toFixed(2);$('#unrealized').textContent=(unreal>=0?'+':'')+'$'+unreal.toFixed(2);$('#positionCount').textContent=paperPositions.length;$('#realizedPnl').textContent=(realized>=0?'+':'')+'$'+realized.toFixed(2);$('#dailyPnl').textContent=(dailyPnl>=0?'+':'')+'$'+dailyPnl.toFixed(2);$('#dailyTrades').textContent=dailyTrades;$('#engineStatus').textContent=$('#autoPaper').checked?'ON':'OFF';$('#riskState').textContent=dailyPnl<=-dailyStart*.03?'已触发日损保护':used>balance*.5?'高风险':'正常';$('#positions').innerHTML=paperPositions.length?paperPositions.map((p,i)=>'<div class="orderrow"><span>'+p.symbol+' · '+p.side+' · '+p.leverage+'x<small class="muted"> 入场 '+p.entry.toFixed(2)+' · 保证金 $'+p.margin.toFixed(2)+'</small></span><b>#'+(i+1)+'</b></div>').join(''):'<div class="muted">暂无模拟持仓</div>';renderHistory()}
function renderHistory(){$('#history').innerHTML=history.length?history.slice().reverse().slice(0,80).map(h=>'<div class="orderrow"><span>'+h.time+' · '+h.symbol+' · '+h.side+'<small class="muted"> '+h.reason+'</small></span><b class="'+(h.pnl>=0?'up':'down')+'">'+(h.pnl>=0?'+':'')+'$'+h.pnl.toFixed(2)+'</b></div>').join(''):'<div class="muted">暂无交易记录</div>'}
function closePaper(i,reason,price){const p=paperPositions[i],mv=p.side==='做多'?(price-p.entry)/p.entry:(p.entry-price)/p.entry,pnl=mv*p.margin*p.leverage;balance+=p.margin+pnl;realized+=pnl;dailyPnl+=pnl;dailyTrades++;history.push({time:new Date().toLocaleString(),symbol:p.symbol,side:p.side,pnl,reason});paperPositions.splice(i,1);save()}
function riskAllowed(){return dailyPnl>-dailyStart*.03&&paperPositions.length<5&&paperPositions.reduce((s,p)=>s+p.margin,0)<balance*.5}
function checkPaper(){for(let i=paperPositions.length-1;i>=0;i--){const p=paperPositions[i],m=marketData[p.symbol];if(!m)continue;const mv=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;if((p.stopLoss&&mv<=-p.stopLoss/100)||(p.takeProfit&&mv>=p.takeProfit/100))closePaper(i,mv>0?'止盈':'止损',m.mark)}renderAccount()}
function openPaper(sym,side,reason='手动'){if(!riskAllowed())return false;const m=marketData[sym];if(!m?.mark)return false;const margin=balance*.05,lev=Math.max(1,+$('#leverage').value||3);paperPositions.push({symbol:sym,side:side==='LONG'?'做多':'做空',qty:margin*lev,entry:m.mark,margin,leverage:lev,stopLoss:2,takeProfit:4,openedAt:Date.now()});balance-=margin;history.push({time:new Date().toLocaleString(),symbol:sym,side:side==='LONG'?'做多':'做空',pnl:0,reason:'开仓 · '+reason});save();renderAccount();return true}
function autoPaper(){if(!$('#autoPaper').checked)return;if(!riskAllowed())return;const best=signals.filter(x=>x.score>=4||x.score<=-4)[0];if(!best||paperPositions.some(p=>p.symbol===best.name))return;openPaper(best.name,best.side,'自动策略');}
async function optimize(){const box=$('#optimizer');box.innerHTML='<div class="muted">正在测试参数组合…</div>';try{const cs=await fetchCandles($('#symbol').value.replace('/','_'),$('#interval').value,1000),rows=[];for(const risk of [.5,1,1.5,2])for(const sl of [1.5,2,2.5,3])for(const trail of [2,3,4]){const r=backtestEngine(cs,$('#strategy').value,Math.min(+$('#leverage').value||3,20),risk,sl,trail,.0006,+(marketData[$('#symbol').value]?.funding||0));rows.push({risk,sl,trail,...r})}rows.sort((a,b)=>(b.ret-b.dd*.7)-(a.ret-a.dd*.7));box.innerHTML=rows.slice(0,8).map((r,i)=>'<div class="optrow"><b>#'+(i+1)+'</b><span>风险 '+r.risk+'% · SL '+r.sl+'ATR · Trail '+r.trail+'ATR</span><strong class="'+(r.ret>=0?'up':'down')+'">'+r.ret.toFixed(2)+'% / DD '+r.dd.toFixed(2)+'%</strong></div>').join('')}catch(e){box.textContent='优化失败：'+e.message}}
async function loadBackend(){try{const d=await backend('/api/health');LIVE_STATUS=!!d.liveTrading;$('#accountStatus').textContent=d.configured?'Gate 私有账户后端已配置 · 实盘 '+(LIVE_STATUS?'开启':'关闭'):'后端已连接 · 私有账户未配置 · 实盘关闭'}catch{$('#accountStatus').textContent='后端暂时不可用 · 模拟交易仍可使用'}}
$('#chartSymbol').onchange=()=>{loadKline();if(quantWs){try{quantWs.close()}catch{}}quantWs=connectQuantStats();}; $('#chartInterval').onchange=()=>{loadKline();setTimeout(analyzeCurrent,300)}; $('#analyze').onclick=analyzeCurrent; $('#run').onclick=runBacktest;$('#optimize').onclick=optimize;$('#autoPaper').onchange=()=>{renderAccount();if($('#autoPaper').checked)autoPaper()};$('#symbol').onchange=runBacktest;$('#order').onclick=()=>{const sym=$('#symbol').value,side=$('#side').value==='做多'?'LONG':'SHORT';if(!riskAllowed()){alert('风控已阻止下单');return}const m=marketData[sym];if(!m?.mark)return;const qty=+$('#qty').value||0,margin=Math.min(balance*.1,qty/(Math.max(1,+$('#leverage').value||3)));if(margin<=0||margin>balance){alert('保证金不足');return}const lev=Math.max(1,+$('#leverage').value||3);paperPositions.push({symbol:sym,side:side==='LONG'?'做多':'做空',qty,entry:m.mark,margin,leverage:lev,stopLoss:+$('#sl').value||2,takeProfit:+$('#tp').value||4,openedAt:Date.now()});balance-=margin;history.push({time:new Date().toLocaleString(),symbol:sym,side:side==='LONG'?'做多':'做空',pnl:0,reason:'手动开仓'});save();renderAccount()};
$('#reset').onclick=()=>{balance=1000;paperPositions=[];history=[];realized=0;dailyStart=1000;dailyPnl=0;dailyTrades=0;save();renderAccount()};
$('#clearHistory').onclick=()=>{history=[];save();renderHistory()};
(async()=>{await discoverPairs();await loadMarkets();connectWS();renderAccount();renderHistory();await loadKline();await runBacktest();quantWs=connectQuantStats();setTimeout(analyzeCurrent,500);loadBackend()})();
setInterval(autoPaper,15000);setInterval(checkPaper,2000);setInterval(loadBackend,30000);+Number(stat.open_interest_usd).toLocaleString()):'--';
    $('#qLs').textContent=stat.top_lsr_account?Number(stat.top_lsr_account).toFixed(2):'--';
    $('#quantDetail').innerHTML='<b>'+symbol.replace('_','/')+'</b> · 最新价 '+price.toLocaleString()+'。EMA20/50 '+(e20[i]>e50[i]?'多头排列':'空头排列')+'，RSI '+rs[i].toFixed(1)+'，MACD '+(m[i]>=0?'偏多':'偏空')+'，ATR '+atrPct.toFixed(2)+'%。综合评分仅用于研究，不代表未来收益。';
    return {score,trend,price,rsi:rs[i],macd:m[i],atrPct};
  }catch(e){$('#quantDetail').textContent='分析失败：'+e.message;return null}
}
let quantStats={};
function connectQuantStats(){
  const symbol=$('#chartSymbol')?.value||'BTC_USDT';
  const ws=new WebSocket(WS);
  ws.onopen=()=>ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.contract_stats',event:'subscribe',payload:[symbol,'10s']}));
  ws.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.channel!=='futures.contract_stats'||!Array.isArray(m.result))return;m.result.forEach(x=>quantStats[x.contract]=x);if($('#chartSymbol')?.value===symbol)analyzeCurrent()}catch{}};
  ws.onclose=()=>{if($('#chartSymbol')?.value===symbol)setTimeout(connectQuantStats,3000)};
  return ws;
}
function strategySide(cs,i,strat){if(strat==='EMA 趋势'){const c=cs.map(x=>x.close),f=ema(c,12),s=ema(c,26);return f[i]>s[i]?1:-1}
if(strat==='RSI 反转'){const r=rsi(cs.map(x=>x.close));return r[i]<30?1:r[i]>70?-1:0}
if(strat==='突破策略'){const c=cs.map(x=>x.close),h=Math.max(...c.slice(i-20,i)),l=Math.min(...c.slice(i-20,i));return c[i]>h?1:c[i]<l?-1:0}
if(strat==='MACD 趋势'){const m=macd(cs.map(x=>x.close)).line;return m[i]>0&&m[i]>m[i-1]?1:m[i]<0&&m[i]<m[i-1]?-1:0}
const s=signalFor(cs,i);return s.side==='LONG'?1:s.side==='SHORT'?-1:0}
function backtestEngine(cs,strat,lev,riskPct,stopATR,trailATR,fee,funding){let cash=Number($('#capital').value)||1000,peak=cash,maxDD=0,pos=0,entry=0,entryT=0,stop=0,trail=0,margin=0,wins=0,trades=0,gw=0,gl=0,fees=0,slip=0,fd=0;const curve=[cash],a=atr(cs);
const closePos=(price,t)=>{if(!pos)return;const notional=margin*lev,pnl=notional*pos*(price-entry)/entry,fc=notional*2*fee,sc=notional*0.0005,hrs=Math.max(0,(t-entryT)/3600),fund=notional*funding*(hrs/8);const net=pnl-fc-sc-(pos>0?fund:-fund);cash=Math.max(0,cash+net);fees+=fc;slip+=sc;fd+=pos>0?fund:-fund;trades++;if(net>0){wins++;gw+=net}else gl+=-net;pos=0;margin=0;entry=0};
for(let i=35;i<cs.length-1;i++){const c=cs[i].close,side=strategySide(cs,i,strat);if(pos){if(pos>0){stop=Math.max(stop,c-a[i]*stopATR);trail=Math.max(trail,c-a[i]*trailATR);if(cs[i+1].low<=stop||cs[i+1].low<=trail)closePos(Math.min(stop,trail),cs[i+1].t)}else{stop=Math.min(stop,c+a[i]*stopATR);trail=Math.min(trail,c+a[i]*trailATR);if(cs[i+1].high>=stop||cs[i+1].high>=trail)closePos(Math.max(stop,trail),cs[i+1].t)}}if(!pos&&side){const risk=Math.max(0.001,Math.min(.05,riskPct/100));margin=Math.min(cash*.10,(cash*risk)/(Math.max(a[i]*stopATR/c,0.005)*lev));entry=cs[i+1].open;entryT=cs[i+1].t;pos=side;stop=entry-pos*a[i]*stopATR;trail=stop}if(pos&&side&&side!==pos)closePos(cs[i].close,cs[i].t);peak=Math.max(peak,cash);maxDD=Math.max(maxDD,(peak-cash)/peak);curve.push(cash)}
if(pos)closePos(cs.at(-1).close,cs.at(-1).t);curve.push(cash);return{cash,curve,ret:(cash/(Number($('#capital').value)||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:gl?gw/gl:0,trades,fees,slip,fd}}
async function runBacktest(){try{const symbol=$('#symbol').value.replace('/','_'),iv=$('#interval').value;$('#dataStatus').textContent='加载历史数据…';const cs=await fetchCandles(symbol,iv,1000);let con=contractCache[symbol];if(!con){con=await gate('/contracts/'+symbol);contractCache[symbol]=con}const lev=Math.min(Math.max(1,+$('#leverage').value||1),+con.leverage_max||20),fee=+con.taker_fee_rate||.0006,funding=+(marketData[$('#symbol').value]?.funding||con.funding_rate||0),res=backtestEngine(cs,$('#strategy').value,lev,+$('#riskPct').value||1,+$('#atrStop').value||2,+$('#atrTrail').value||3,fee,funding);equityCurve=res.curve;$('#stats').innerHTML=[['收益',(res.ret>=0?'+':'')+res.ret.toFixed(2)+'%'],['胜率',res.win.toFixed(1)+'%'],['最大回撤','-'+res.dd.toFixed(2)+'%'],['Profit Factor',res.pf.toFixed(2)],['交易次数',res.trades],['手续费','-$'+res.fees.toFixed(2)],['滑点','-$'+res.slip.toFixed(2)],['资金费',(res.fd>=0?'-':'')+'$'+Math.abs(res.fd).toFixed(2)],['杠杆',lev+'x'],['风险/笔',(+$('#riskPct').value||1)+'%']].map((x,i)=>'<div class="stat"><small>'+x[0]+'</small><b class="'+(i===0?(res.ret>=0?'up':'down'):'')+'">'+x[1]+'</b></div>').join('');draw(res.curve);$('#dataStatus').textContent='回测完成 · '+cs.length+'根K线 · ATR动态止损/移动止盈';}catch(e){$('#dataStatus').textContent='回测失败：'+e.message}}
function draw(p){const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);const w=r.width,h=r.height,mi=Math.min(...p),ma=Math.max(...p);x.strokeStyle='#52627f';for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();p.forEach((v,i)=>{const xx=10+i*(w-20)/(p.length-1),yy=h-10-(v-mi)/(ma-mi||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke()}
async function scanQuant(){const cands=Object.values(marketData).filter(x=>x.last).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,12),out=[];for(const m of cands){try{const cs=await fetchCandles(m.symbol,'1h',160),s=signalFor(cs,cs.length-1);out.push({...m,...s})}catch{}}out.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));signals=out;$('#scanCount').textContent=out.length;$('#longCount').textContent=out.filter(x=>x.side==='LONG').length;$('#shortCount').textContent=out.filter(x=>x.side==='SHORT').length;$('#topScore').textContent=out[0]?.score.toFixed(1)||'--';$('#scanTime').textContent=new Date().toLocaleTimeString();$('#signals').innerHTML=out.map(x=>'<div class="signal '+(x.side==='LONG'?'long':x.side==='SHORT'?'short':'neutral')+'"><strong>'+x.name+'</strong><span class="score">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+' · '+x.score.toFixed(1)+'</span><small>RSI '+x.rsi.toFixed(1)+' · 动量 '+x.momentum.toFixed(2)+'%</small><small>波动 '+x.volatility.toFixed(2)+'%</small></div>').join('')||'<div class="muted">暂无信号</div>';return out}
function renderAccount(){const used=paperPositions.reduce((s,p)=>s+p.margin,0);let unreal=0;paperPositions.forEach(p=>{const m=marketData[p.symbol];if(m){const mv=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;unreal+=mv*p.margin*p.leverage}});$('#balance').textContent=balance.toFixed(2);$('#paperBalance').textContent='$'+balance.toFixed(2);$('#marginUsed').textContent='$'+used.toFixed(2);$('#unrealized').textContent=(unreal>=0?'+':'')+'$'+unreal.toFixed(2);$('#positionCount').textContent=paperPositions.length;$('#realizedPnl').textContent=(realized>=0?'+':'')+'$'+realized.toFixed(2);$('#dailyPnl').textContent=(dailyPnl>=0?'+':'')+'$'+dailyPnl.toFixed(2);$('#dailyTrades').textContent=dailyTrades;$('#engineStatus').textContent=$('#autoPaper').checked?'ON':'OFF';$('#riskState').textContent=dailyPnl<=-dailyStart*.03?'已触发日损保护':used>balance*.5?'高风险':'正常';$('#positions').innerHTML=paperPositions.length?paperPositions.map((p,i)=>'<div class="orderrow"><span>'+p.symbol+' · '+p.side+' · '+p.leverage+'x<small class="muted"> 入场 '+p.entry.toFixed(2)+' · 保证金 $'+p.margin.toFixed(2)+'</small></span><b>#'+(i+1)+'</b></div>').join(''):'<div class="muted">暂无模拟持仓</div>';renderHistory()}
function renderHistory(){$('#history').innerHTML=history.length?history.slice().reverse().slice(0,80).map(h=>'<div class="orderrow"><span>'+h.time+' · '+h.symbol+' · '+h.side+'<small class="muted"> '+h.reason+'</small></span><b class="'+(h.pnl>=0?'up':'down')+'">'+(h.pnl>=0?'+':'')+'$'+h.pnl.toFixed(2)+'</b></div>').join(''):'<div class="muted">暂无交易记录</div>'}
function closePaper(i,reason,price){const p=paperPositions[i],mv=p.side==='做多'?(price-p.entry)/p.entry:(p.entry-price)/p.entry,pnl=mv*p.margin*p.leverage;balance+=p.margin+pnl;realized+=pnl;dailyPnl+=pnl;dailyTrades++;history.push({time:new Date().toLocaleString(),symbol:p.symbol,side:p.side,pnl,reason});paperPositions.splice(i,1);save()}
function riskAllowed(){return dailyPnl>-dailyStart*.03&&paperPositions.length<5&&paperPositions.reduce((s,p)=>s+p.margin,0)<balance*.5}
function checkPaper(){for(let i=paperPositions.length-1;i>=0;i--){const p=paperPositions[i],m=marketData[p.symbol];if(!m)continue;const mv=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;if((p.stopLoss&&mv<=-p.stopLoss/100)||(p.takeProfit&&mv>=p.takeProfit/100))closePaper(i,mv>0?'止盈':'止损',m.mark)}renderAccount()}
function openPaper(sym,side,reason='手动'){if(!riskAllowed())return false;const m=marketData[sym];if(!m?.mark)return false;const margin=balance*.05,lev=Math.max(1,+$('#leverage').value||3);paperPositions.push({symbol:sym,side:side==='LONG'?'做多':'做空',qty:margin*lev,entry:m.mark,margin,leverage:lev,stopLoss:2,takeProfit:4,openedAt:Date.now()});balance-=margin;history.push({time:new Date().toLocaleString(),symbol:sym,side:side==='LONG'?'做多':'做空',pnl:0,reason:'开仓 · '+reason});save();renderAccount();return true}
function autoPaper(){if(!$('#autoPaper').checked)return;if(!riskAllowed())return;const best=signals.filter(x=>x.score>=4||x.score<=-4)[0];if(!best||paperPositions.some(p=>p.symbol===best.name))return;openPaper(best.name,best.side,'自动策略');}
async function optimize(){const box=$('#optimizer');box.innerHTML='<div class="muted">正在测试参数组合…</div>';try{const cs=await fetchCandles($('#symbol').value.replace('/','_'),$('#interval').value,1000),rows=[];for(const risk of [.5,1,1.5,2])for(const sl of [1.5,2,2.5,3])for(const trail of [2,3,4]){const r=backtestEngine(cs,$('#strategy').value,Math.min(+$('#leverage').value||3,20),risk,sl,trail,.0006,+(marketData[$('#symbol').value]?.funding||0));rows.push({risk,sl,trail,...r})}rows.sort((a,b)=>(b.ret-b.dd*.7)-(a.ret-a.dd*.7));box.innerHTML=rows.slice(0,8).map((r,i)=>'<div class="optrow"><b>#'+(i+1)+'</b><span>风险 '+r.risk+'% · SL '+r.sl+'ATR · Trail '+r.trail+'ATR</span><strong class="'+(r.ret>=0?'up':'down')+'">'+r.ret.toFixed(2)+'% / DD '+r.dd.toFixed(2)+'%</strong></div>').join('')}catch(e){box.textContent='优化失败：'+e.message}}
async function loadBackend(){try{const d=await backend('/api/health');LIVE_STATUS=!!d.liveTrading;$('#accountStatus').textContent=d.configured?'Gate 私有账户后端已配置 · 实盘 '+(LIVE_STATUS?'开启':'关闭'):'后端已连接 · 私有账户未配置 · 实盘关闭'}catch{$('#accountStatus').textContent='后端暂时不可用 · 模拟交易仍可使用'}}
$('#chartSymbol').onchange=loadKline; $('#chartInterval').onchange=loadKline; $('#run').onclick=runBacktest;$('#optimize').onclick=optimize;$('#autoPaper').onchange=()=>{renderAccount();if($('#autoPaper').checked)autoPaper()};$('#symbol').onchange=runBacktest;$('#order').onclick=()=>{const sym=$('#symbol').value,side=$('#side').value==='做多'?'LONG':'SHORT';if(!riskAllowed()){alert('风控已阻止下单');return}const m=marketData[sym];if(!m?.mark)return;const qty=+$('#qty').value||0,margin=Math.min(balance*.1,qty/(Math.max(1,+$('#leverage').value||3)));if(margin<=0||margin>balance){alert('保证金不足');return}const lev=Math.max(1,+$('#leverage').value||3);paperPositions.push({symbol:sym,side:side==='LONG'?'做多':'做空',qty,entry:m.mark,margin,leverage:lev,stopLoss:+$('#sl').value||2,takeProfit:+$('#tp').value||4,openedAt:Date.now()});balance-=margin;history.push({time:new Date().toLocaleString(),symbol:sym,side:side==='LONG'?'做多':'做空',pnl:0,reason:'手动开仓'});save();renderAccount()};
$('#reset').onclick=()=>{balance=1000;paperPositions=[];history=[];realized=0;dailyStart=1000;dailyPnl=0;dailyTrades=0;save();renderAccount()};
$('#clearHistory').onclick=()=>{history=[];save();renderHistory()};
(async()=>{await discoverPairs();await loadMarkets();connectWS();renderAccount();renderHistory();await loadKline();await runBacktest();loadBackend()})();
setInterval(autoPaper,15000);setInterval(checkPaper,2000);setInterval(loadBackend,30000);