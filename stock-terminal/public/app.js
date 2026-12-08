let candles=[],ticker={},book={},interval='1m',ws=null,paused=false,lastSignal='WAIT',lastAuto=0;
let paper=JSON.parse(localStorage.getItem('jc_btc_paper_v2')||'null')||{equity:10000,realized:0,pos:null,orders:[],wins:0,losses:0,peak:10000,maxdd:0};
const $=id=>document.getElementById(id),fmt=(n,d=2)=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const strategies={trend:'EMA趋势',macd:'MACD动量',rsi:'RSI反转',bb:'布林突破',breakout:'高低点突破',vol:'波动率过滤'};
async function get(u){const r=await fetch(u);if(!r.ok)throw Error(r.status);return r.json()}
function save(){localStorage.setItem('jc_btc_paper_v2',JSON.stringify(paper))}
function parse(x){
  if(Array.isArray(x)){
    // Gate REST/WS may return candle fields as arrays in different orders.
    if(x.length>=6){
      const t=+x[0], v=+x[1], c=+x[2], h=+x[3], l=+x[4], o=+x[5];
      return {t,o,h,l,c,v};
    }
    return null;
  }
  if(x&&typeof x==='object'){
    const t=+(x.t??x.time), o=+(x.o??x.open), h=+(x.h??x.high), l=+(x.l??x.low), c=+(x.c??x.close), v=+(x.v??x.volume);
    if([t,o,h,l,c].every(Number.isFinite)) return {t,o,h,l,c,v};
  }
  return null;
}
function normalizeCandles(a){
  return (Array.isArray(a)?a:[]).map(parse).filter(x=>x&&Number.isFinite(x.c)).sort((a,b)=>a.t-b.t).slice(-500);
}
function ema(a,n){let e=a[0]||0,k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e}
function rsi(a,n=14){if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100}
function atr(cs,n=14){if(cs.length<n+1)return 0;let s=0;for(let i=cs.length-n;i<cs.length;i++)s+=Math.max(cs[i].h-cs[i].l,Math.abs(cs[i].h-cs[i-1].c),Math.abs(cs[i].l-cs[i-1].c));return s/n}
function macd(a){return ema(a,12)-ema(a,26)}
function stats(){const a=candles.map(x=>x.c),p=a.at(-1),e9=ema(a,9),e21=ema(a,21),m=macd(a),r=rsi(a),at=atr(candles),slice=a.slice(-20),hi=Math.max(...slice),lo=Math.min(...slice),mid=ema(a,20),sd=Math.sqrt(slice.reduce((s,x)=>s+(x-mid)**2,0)/Math.max(1,slice.length)),upper=mid+2*sd,lower=mid-2*sd;let k=(p-lo)/(hi-lo||1)*100,d=(k+(a.length>2?(a.at(-2)-lo)/(hi-lo||1)*100:k))/2,j=3*k-2*d;return{p,e9,e21,m,r,at,mid,upper,lower,k,d,j,hi,lo}}
function analyze(){if(candles.length<30){draw();return;}try{const s=stats();let score=0,rows=[];
const on=k=>document.querySelector('[data-strategy="'+k+'"]').checked;
if(on('trend')){let v=s.e9>s.e21?20:-20;score+=v;rows.push(['EMA趋势',v>0?'LONG':'SHORT',v>0?'EMA9 > EMA21':'EMA9 < EMA21'])}
if(on('macd')){let v=s.m>0?18:-18;score+=v;rows.push(['MACD动量',v>0?'LONG':'SHORT',v>0?'MACD为正':'MACD为负'])}
if(on('rsi')){let v=s.r<30?18:s.r>70?-18:0;score+=v;rows.push(['RSI反转',v>0?'LONG':v<0?'SHORT':'WAIT',v? '极端区反转':'中性区'])}
if(on('bb')){let v=s.p>s.upper?18:s.p<s.lower?-18:0;score+=v;rows.push(['布林突破',v>0?'LONG':v<0?'SHORT':'WAIT',v?'突破':'区间内'])}
if(on('breakout')){let v=s.p>=s.h?16:s.p<=s.lo?-16:0;score+=v;rows.push(['高低点突破',v>0?'LONG':v<0?'SHORT':'WAIT',v?'突破':'未突破'])}
if(on('vol')){let vr=s.at/s.p*100;let v=vr>.02?-10:5;score+=v;rows.push(['波动过滤',v>0?'PASS':'RISK',vr.toFixed(3)+'%'])}
score=Math.max(-100,Math.min(100,score));let sig=score>=30?'LONG':score<=-30?'SHORT':'WAIT';if(paused)sig='PAUSED';lastSignal=sig;
$('signal').textContent=sig;$('signal').className=sig==='LONG'?'up':sig==='SHORT'?'down':'';$('score').textContent='多空评分 '+(score>=0?'+':'')+score+' / 100';$('reason').textContent='价格 '+fmt(s.p)+' · EMA9/21 '+fmt(s.e9,1)+' / '+fmt(s.e21,1)+' · RSI '+fmt(s.r,1)+' · MACD '+fmt(s.m,2);
$('ema9').textContent=fmt(s.e9);$('ema21').textContent=fmt(s.e21);$('macd').textContent=fmt(s.m,2);$('rsi').textContent=fmt(s.r,1);$('kdj').textContent=fmt(s.j,1);$('atr').textContent=fmt(s.at,1);$('bb').textContent=fmt(s.mid);$('vol').textContent=fmt(s.at/s.p*100,3)+'%';
$('strategyRows').innerHTML=rows.map(x=>'<div class="strategy-row"><b>'+x[0]+'</b><span class="'+(x[1]==='LONG'?'up':x[1]==='SHORT'?'down':'')+'">'+x[1]+'</span><span>'+x[2]+'</span></div>').join('');
if($('auto').checked&&!paused&&sig!=='WAIT'&&Date.now()-lastAuto>60000){lastAuto=Date.now();if(!paper.pos)openPaper(sig)}
renderPaper();draw()}catch(e){console.error('analyze error',e);draw()}}
function renderTicker(){const p=+ticker.last||0,ch=+ticker.change_percentage||0;$('price').textContent=fmt(p);$('change').textContent=(ch>=0?'+':'')+fmt(ch)+'%';$('change').className=ch>=0?'up':'down';$('high').textContent=fmt(ticker.high_24h);$('low').textContent=fmt(ticker.low_24h);$('mark').textContent=fmt(ticker.mark_price);$('funding').textContent=(+ticker.funding_rate*100).toFixed(4)+'%';$('volume').textContent='$'+fmt(+ticker.volume_24h/1e9,2)+'B'}
function renderBook(){const row=(x,c)=>'<div class="bookrow '+c+'"><span>'+fmt(x.p,1)+'</span><b>'+fmt(x.s,3)+'</b></div>';$('asks').innerHTML=(book.asks||[]).slice(-8).reverse().map(x=>row(x,'ask')).join('');$('bids').innerHTML=(book.bids||[]).slice(0,8).map(x=>row(x,'bid')).join('')}
function renderPaper(){const p=paper,price=+ticker.last||0;$('equity').textContent='$'+fmt(p.equity);$('pnl').textContent='$'+fmt(p.realized);let total=p.wins+p.losses;$('win').textContent=total?fmt(p.wins/total*100,1)+'%':'0%';$('dd').textContent=fmt(p.maxdd,2)+'%';if(!p.pos){$('position').innerHTML='<div class="empty">空仓 · 等待量化信号</div>'}else{let dir=p.pos.side==='LONG'?1:-1,pnl=(price-p.pos.entry)*p.pos.qty*dir;$('position').innerHTML='<b class="'+(p.pos.side==='LONG'?'up':'down')+'">'+p.pos.side+' '+fmt(p.pos.qty,5)+' BTC</b><br>开仓 '+fmt(p.pos.entry)+' · 当前 '+fmt(price)+'<br>浮盈亏 <span class="'+(pnl>=0?'up':'down')+'">$'+fmt(pnl)+'</span><br>止损 '+fmt(p.pos.sl)+' · 止盈 '+fmt(p.pos.tp)}$('count').textContent=p.orders.length;$('orders').innerHTML=p.orders.slice(-12).reverse().map(o=>'<div class="orderrow"><span>'+o.time+' · '+o.text+'</span><b class="'+(o.pnl>=0?'up':'down')+'">'+(o.pnl!=null?'$'+fmt(o.pnl):'')+'</b></div>').join('')}
function openPaper(side){if(paper.pos)return;let margin=Math.max(1,+$('margin').value),lev=Math.max(1,Math.min(100,+$('lev').value)),price=+ticker.last;if(!price)return;let qty=margin*lev/price,sl=+$('sl').value/100,tp=+$('tp').value/100;paper.pos={side,entry:price,qty,sl:side==='LONG'?price*(1-sl):price*(1+sl),tp:side==='LONG'?price*(1+tp):price*(1-tp),margin,lev};paper.orders.push({time:new Date().toLocaleTimeString(),text:'开'+side+' '+fmt(qty,5)+' BTC'});save();renderPaper()}
function closePaper(reason='手动平仓'){if(!paper.pos)return;let p=paper.pos,price=+ticker.last,dir=p.side==='LONG'?1:-1,pnl=(price-p.entry)*p.qty*dir;paper.realized+=pnl;paper.equity+=pnl;if(pnl>=0)paper.wins++;else paper.losses++;paper.peak=Math.max(paper.peak,paper.equity);paper.maxdd=Math.max(paper.maxdd,(paper.peak-paper.equity)/paper.peak*100);paper.orders.push({time:new Date().toLocaleTimeString(),text:reason,pnl});paper.pos=null;save();renderPaper()}
function check(){if(!paper.pos)return;let p=paper.pos,price=+ticker.last;if((p.side==='LONG'&&(price<=p.sl||price>=p.tp))||(p.side==='SHORT'&&(price>=p.sl||price<=p.tp)))closePaper(price===p.tp||price===p.sl?'自动止盈/止损':'自动平仓')}
function draw(){const c=$('chart'),ctx=c.getContext('2d'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;ctx.setTransform(d,0,0,d,0,0);let cs=candles.slice(-120),w=r.width,h=r.height;ctx.clearRect(0,0,w,h);if(!cs.length)return;let min=Math.min(...cs.map(x=>x.l)),max=Math.max(...cs.map(x=>x.h)),pad=25,ww=(w-pad*2)/cs.length;ctx.strokeStyle='#182733';for(let i=1;i<6;i++){ctx.beginPath();ctx.moveTo(0,i*h/6);ctx.lineTo(w,i*h/6);ctx.stroke()}cs.forEach((x,i)=>{let X=pad+i*ww+ww/2,y=v=>h-pad-(v-min)/(max-min||1)*(h-pad*2),up=x.c>=x.o;ctx.strokeStyle=up?'#20c58a':'#f05252';ctx.beginPath();ctx.moveTo(X,y(x.h));ctx.lineTo(X,y(x.l));ctx.stroke();ctx.fillStyle=up?'#20c58a':'#f05252';ctx.fillRect(X-Math.max(1,ww*.3),Math.min(y(x.o),y(x.c)),Math.max(2,ww*.6),Math.max(1,Math.abs(y(x.c)-y(x.o))))});$('chartInfo').textContent=interval+' · '+cs.length+' 根K线 · 实时')}
async function load(){try{ticker=(await get('/api/ticker'))[0]||{};book=await get('/api/book?limit=20');candles=normalizeCandles(await get('/api/candles?interval='+encodeURIComponent(interval)+'&limit=500'));renderTicker();renderBook();analyze();$('ws').textContent='Gate实时'}catch(e){$('ws').textContent='数据重试中'}} 
function connect(){try{if(ws){try{ws.close()}catch{}}ws=new WebSocket('wss://fx-ws.gateio.ws/v4/ws/usdt');ws.onopen=()=>{$('ws').textContent='WebSocket已连接';['futures.tickers','futures.order_book_update','futures.trades','futures.candlesticks'].forEach((ch,i)=>{let p=ch==='futures.candlesticks'?['1m','BTC_USDT']:ch==='futures.order_book_update'?['BTC_USDT','100ms','20']:['BTC_USDT'];ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:ch,event:'subscribe',payload:p}))})};ws.onclose=()=>{$('ws').textContent='重连中';setTimeout(connect,2000)};ws.onmessage=e=>{try{let m=JSON.parse(e.data);if(m.channel==='futures.tickers'&&m.result){ticker=Array.isArray(m.result)?m.result[0]:m.result;renderTicker();check();analyze()}if(m.channel==='futures.order_book_update'&&m.result){book=m.result;renderBook()}if(m.channel==='futures.candlesticks'&&m.result){let x=Array.isArray(m.result)?m.result[0]:m.result;if(x){let c=parse(x);if(c){let last=candles.at(-1);if(last&&last.t===c.t)candles[candles.length-1]=c;else if(!last||c.t>=last.t)candles.push(c);candles=candles.slice(-500);analyze()}}}}catch{}}}catch{}}
document.querySelectorAll('#intervals button').forEach(b=>b.onclick=async()=>{document.querySelectorAll('#intervals button').forEach(x=>x.classList.remove('on'));b.classList.add('on');interval=b.dataset.i;await load()});
document.querySelectorAll('[data-strategy]').forEach(x=>x.onchange=analyze);$('refresh').onclick=load;$('manualLong').onclick=()=>openPaper('LONG');$('manualShort').onclick=()=>openPaper('SHORT');$('close').onclick=()=>closePaper();$('pause').onclick=()=>{paused=!paused;$('pause').textContent=paused?'策略暂停':'策略运行';analyze()};$('reset').onclick=()=>{paper={equity:10000,realized:0,pos:null,orders:[],wins:0,losses:0,peak:10000,maxdd:0};save();renderPaper()};window.onresize=draw;
load();connect();setInterval(()=>load(),15000);setTimeout(draw,100);