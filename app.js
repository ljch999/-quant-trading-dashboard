const API='https://quant-trading-dashboard-ivx5.onrender.com',WS='wss://fx-ws.gateio.ws/v4/ws/usdt';
const $=s=>document.querySelector(s);let pairs=[],mkt={},bars={},selected='',side='long',ticker,cs=[];
let sim=JSON.parse(localStorage.getItem('quantSimV2')||'null')||{balance:1000,positions:[],orders:[]};
const fmt=(x,d=2)=>Number(x||0).toLocaleString(undefined,{maximumFractionDigits:d}),pct=x=>(x>=0?'+':'')+fmt(x,2)+'%';
const api=async p=>{let r=await fetch(API+'/api/gate'+p);if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
const save=()=>localStorage.setItem('quantSimV2',JSON.stringify(sim));
async function getBars(s){let tf=$('#tf').value;let gateTf=tf==='10s'?'10s':tf;let d=await api('/candlesticks?contract='+s+'&interval='+encodeURIComponent(gateTf)+'&limit=120');if(!Array.isArray(d))return [];return d.map(x=>{if(Array.isArray(x))return {t:+x[0],o:+x[5],h:+x[3],l:+x[4],c:+x[2]};return {t:+x.t,o:+x.o,h:+x.h,l:+x.l,c:+x.c}}).filter(x=>x.t&&x.c).sort((a,b)=>a.t-b.t)}
function draw(cv,a){if(!cv||!a.length)return;let r=cv.getBoundingClientRect(),d=devicePixelRatio||1;cv.width=r.width*d;cv.height=r.height*d;let g=cv.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,r.width,r.height);let hi=Math.max(...a.map(x=>x.h)),lo=Math.min(...a.map(x=>x.l)),w=r.width/a.length,y=v=>r.height-6-(v-lo)/(hi-lo||1)*(r.height-12);g.strokeStyle='#243243';for(let i=0;i<4;i++){let yy=8+i*(r.height-16)/3;g.beginPath();g.moveTo(0,yy);g.lineTo(r.width,yy);g.stroke()}a.forEach((v,i)=>{let xx=i*w+w/2;g.strokeStyle=v.c>=v.o?'#18c98f':'#e54855';g.fillStyle=g.strokeStyle;g.beginPath();g.moveTo(xx,y(v.h));g.lineTo(xx,y(v.l));g.stroke();let top=y(Math.max(v.o,v.c)),bh=Math.max(1,Math.abs(y(v.o)-y(v.c)));g.fillRect(xx-w*.3,top,Math.max(1,w*.6),bh)})}
function card(p,i){let s=p[1],m=mkt[s]||{},a=s===selected;return '<article class="coin '+(a?'selected':'')+'" onclick="window.selectMarket(\''+s+'\')"><div class="coinhead"><div><b>'+p[0]+'</b><small>USDT PERP · 24H</small></div><div class="right"><b>$'+fmt(m.last,6)+'</b><em class="'+(m.change>=0?'up':'down')+'">'+pct(m.change||0)+'</em></div></div><div class="market-mini"><span>VOL <b>'+fmt((m.vol||0)/1e6)+'M</b></span><span>HIGH <b>'+fmt(m.high,5)+'</b></span><span>LOW <b>'+fmt(m.low,5)+'</b></span></div>'+(a?'<canvas id="cv'+i+'"></canvas>':'')+'</article>'}
function render(){let box=$('#markets');if(!box)return;box.innerHTML=pairs.map(card).join('');pairs.forEach((p,i)=>p[1]===selected&&draw($('#cv'+i),bars[p[1]]||[]));let a=pairs.map(p=>mkt[p[1]]).filter(Boolean),up=a.filter(x=>x.change>=0).length,avg=a.reduce((n,x)=>n+x.change,0)/(a.length||1);if($('#overview'))$('#overview').innerHTML=[['TOP10',pairs.length,'LIVE'],['上涨',up,up+'/'+a.length],['平均',pct(avg),'24H'],['余额',fmt(sim.balance)+' USDT','SIM']].map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+'</b><span>'+x[2]+'</span></div>').join('');let m=mkt[selected]||{};if($('#heroPrice'))$('#heroPrice').textContent='$'+fmt(m.last,6);if($('#heroChange')){$('#heroChange').textContent=pct(m.change||0);$('#heroChange').className=m.change>=0?'up':'down'}fillSymbols();renderSim();updateSignal()}
window.selectMarket=s=>{if(!pairs.some(p=>p[1]===s))return;selected=s;let m=pairs.find(p=>p[1]===s);if($('#selectedMarketLabel'))$('#selectedMarketLabel').textContent=m[0];render()};
function fillSymbols(){let h=pairs.map(p=>'<option value="'+p[1]+'">'+p[0]+'</option>').join('');let t=$('#tradeSymbol');if(t){let old=t.value;t.innerHTML=h;t.value=pairs.some(p=>p[1]===old)?old:selected}let ms=$('#marketSelect');if(ms){ms.innerHTML=h;ms.value=selected}}
async function load(){
  try{
    $('#status').textContent='● CONNECTING';
    // 首屏使用上次缓存/默认热门合约，先把实时行情画出来；Gate REST 后台再刷新排名
    const cached=JSON.parse(localStorage.getItem('jcMarketCache')||'null');
    if(!pairs.length){
      pairs=cached?.pairs?.length?cached.pairs:[
        ['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT'],
        ['XRP/USDT','XRP_USDT'],['DOGE/USDT','DOGE_USDT'],['BNB/USDT','BNB_USDT'],
        ['SUI/USDT','SUI_USDT'],['ADA/USDT','ADA_USDT'],['LINK/USDT','LINK_USDT'],['AVAX/USDT','AVAX_USDT']
      ];
      if(cached?.mkt)Object.assign(mkt,cached.mkt);
      selected=selected||pairs[0][1];
      render();
      connect();
    }
    const tk=await api('/tickers');
    if(!Array.isArray(tk))throw Error('Gate tickers格式错误');
    const valid=tk.filter(x=>x&&typeof x.contract==='string'&&x.contract.endsWith('_USDT'));
    pairs=valid.sort((a,b)=>(+b.volume_24h_quote||0)-(+a.volume_24h_quote||0)).slice(0,10).map(x=>[x.contract.replace('_','/'),x.contract]);
    if(!pairs.length)throw Error('Gate没有USDT合约行情');
    if(!pairs.some(p=>p[1]===selected))selected=pairs[0][1];
    tk.forEach(x=>{
      if(pairs.some(p=>p[1]===x.contract))mkt[x.contract]={
        last:+x.last||0,change:+x.change_percentage||0,vol:+x.volume_24h_quote||0,
        high:+x.high_24h||0,low:+x.low_24h||0
      };
    });
    localStorage.setItem('jcMarketCache',JSON.stringify({pairs,mkt}));
    render();
    // 先显示行情，再后台加载K线，避免打开页面被10个K线请求拖慢
    render();
    connect();
    $('#status').textContent='● GATE LIVE';
    // 当前选中币种优先加载，用户打开页面马上就能看到完整K线
    try{bars[selected]=await getBars(selected);render()}catch(e){console.warn('selected candle',e)}
    // 其余K线放到后台加载，不阻塞首屏
    Promise.allSettled(pairs.filter(p=>p[1]!==selected).map(async p=>[p[1],await getBars(p[1])]))
      .then(results=>{results.forEach(r=>{if(r.status==='fulfilled')bars[r.value[0]]=r.value[1]});if(selected)render()});
  }catch(e){
    console.error(e);
    $('#status').textContent='● CONNECTION ERROR';
    if($('#markets'))$('#markets').innerHTML='<div class="empty">Gate实时行情连接失败 · 点击刷新</div>';
  }
}
function connect(){
  try{ticker?.close()}catch{}
  cs.forEach(s=>{try{s.close()}catch{}});
  cs=[];
  ticker=new WebSocket(WS);
  ticker.onopen=()=>ticker.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(p=>p[1])}));
  ticker.onmessage=e=>{
    try{
      let z=JSON.parse(e.data);
      if(z.channel!=='futures.tickers')return;
      for(let x of (Array.isArray(z.result)?z.result:[z.result]).filter(Boolean)){
        if(mkt[x.contract])Object.assign(mkt[x.contract],{
          last:+x.last||0,change:+x.change_percentage||0,vol:+x.volume_24h_quote||0,
          high:+x.high_24h||0,low:+x.low_24h||0
        });
      }
      // Gate 每次推送都立即更新价格，避免整页重绘造成延迟
      const mm=mkt[selected]||{};
      if($('#heroPrice'))$('#heroPrice').textContent='
    }catch(err){console.warn('ticker',err)}
  };
  ticker.onerror=()=>$('#status').textContent='● LIVE RECONNECTING';
  pairs.forEach(p=>{
    let s=new WebSocket(WS);
    s.onopen=()=>{let tf=$('#tf').value;s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[tf,p[1]]}));};
    s.onmessage=e=>{
      try{
        let z=JSON.parse(e.data),r=z.result;
        if(z.channel!=='futures.candlesticks'||!r)return;
        r=Array.isArray(r)?r[0]:r;
        if(!r)return;
        let v=Array.isArray(r)?{t:+r[0],o:+r[5],h:+r[3],l:+r[4],c:+r[2]}:{t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c};
        if(!v.t||!v.c)return;
        let a=bars[p[1]]||[],i=a.findIndex(q=>q.t===v.t);
        if(i>=0)a[i]=v;else a.push(v);
        bars[p[1]]=a.filter(q=>q.t).slice(-120);
        if(p[1]===selected)render();
      }catch(err){console.warn('candle',err)}
    };
    cs.push(s);
  });
}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100}
function sig(a){if(a.length<25)return['WAIT','K线不足'];let c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),r=rsi(c);return e9>e21&&r<70?['LONG','EMA9 > EMA21 · RSI '+r.toFixed(1)]:e9<e21&&r>30?['SHORT','EMA9 < EMA21 · RSI '+r.toFixed(1)]:['WAIT','等待趋势确认']}
function updateSignal(){let a=bars[$('#tradeSymbol')?.value||selected]||[],q=sig(a);if($('#signal')){$('#signal').textContent=q[0]==='LONG'?'做多':q[0]==='SHORT'?'做空':'观望';$('#signalReason').textContent=q[1]}}
function price(s){return mkt[s]?.last||0}function avail(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}function pp(x){let p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function msg(s){if($('#tradeMsg'))$('#tradeMsg').textContent=s}
function openTrade(){let s=$('#tradeSymbol').value,p=price(s),maxPos=+$('#maxPos')?.value||3,maxLev=+$('#riskLeverage')?.value||100,maxN=+$('#riskNotional')?.value||100,n=Math.min(++$('#notional').value||100,maxN),raw=$('#leverage').value,l=raw==='auto'?Math.min(5,maxLev):Math.min(+raw,maxLev),tp=++$('#tp').value||2,sl=+$('#sl').value||1;if(!p)return msg('没有实时价格');if(sim.positions.length>=maxPos)return msg('达到最大持仓');if(sim.positions.some(x=>x.symbol===s))return msg('该币种已有持仓');if(n/l>avail())return msg('可用保证金不足');sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p});save();msg('模拟开仓成功');renderSim()}
function closeTrade(id){let i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;let x=sim.positions[i],g=pp(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE',symbol:x.symbol,price:price(x.symbol),pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{let p=price(x.symbol),r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if(p&&((x.tp&&r>=x.tp)||(x.sl&&r<=-x.sl)))closeTrade(x.id)})}
function renderSim(){let u=sim.positions.reduce((n,x)=>n+pp(x),0),eq=sim.balance+u;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(avail()+u);$('#pnl').textContent=(u>=0?'+$':'-$')+fmt(Math.abs(u));$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="position"><div><b>'+x.symbol+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' '+x.leverage+'x</span></div><div>'+fmt(price(x.symbol),6)+'<br>'+fmt(pp(x),2)+' USDT</div><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));$('#orders').innerHTML=sim.orders.slice(0,10).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!=null?' · '+fmt(x.pnl,2):'')+'</div>').join('')||'<div class="empty">暂无订单</div>'}
function backtest(){let a=bars[$('#tradeSymbol').value]||[];if(a.length<30)return msg('K线不足');let cash=1000,pos=null,tr=0,w=0,tp=++$('#qtp').value||2,sl=++$('#qsl').value||1;for(let i=25;i<a.length;i++){let q=sig(a.slice(0,i+1)),p=a[i].c;if(!pos&&q[0]!=='WAIT'){pos={s:q[0],p};tr++}if(pos){let r=pos.s==='LONG'?(p-pos.p)/pos.p*100:(pos.p-p)/pos.p*100;if(r>=tp||r<=-sl||i===a.length-1){cash+=r/100*1000;if(r>0)w++;pos=null}}}$('#btReturn').textContent=pct((cash/1000-1)*100);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent='--';$('#strategyLog').textContent='回测完成 · '+$('#tradeSymbol').value}
function scan(){let out=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return[p[0],q[0]]});$('#scanList').innerHTML=out.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x[0]+'</b><em class="'+(x[1]==='LONG'?'up':x[1]==='SHORT'?'down':'')+'">'+x[1]+'</em><strong>LIVE</strong></div>').join('')}
async function aiTick(){if($('#aiToggle')?.dataset.on!=='1')return;try{let market=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return{symbol:p[1],price:price(p[1]),change24h:mkt[p[1]]?.change||0,signal:q[0],rsi:rsi((bars[p[1]]||[]).map(x=>x.c))}});let r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,positions:sim.positions,mode:$('#aiMode').value,risk:+$('#aiRisk').value||1,daily:+$('#aiDaily').value||3})}),j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI失败');let d=j.decision||{};$('#aiDecision').textContent=d.action||'WAIT';$('#aiReason').textContent=d.reason||'分析完成';$('#aiSymbol').textContent=d.symbol||'--';$('#aiScore').textContent='置信度 '+(d.confidence||0)+'% · '+(d.leverage||1)+'x';$('#aiExec').textContent='LLM · SIM ONLY · RUNNING'}catch(e){$('#aiReason').textContent='AI连接失败：'+e.message}}
function setup(){let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});on('openTrade',openTrade);on('refresh',load);on('runBacktest',backtest);on('scanNow',scan);if($('#tf'))$('#tf').onchange=async e=>{bars={};$('#status').textContent='● LOADING '+e.target.value;await load();};if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active')});on('aiToggle',()=>{let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';if(!on)aiTick()});setInterval(checkStops,1000);setInterval(aiTick,5000);load()}
let vipMode=localStorage.getItem('jiachengPlan')==='vip';
const VIP_FEATURES=['backtest','risk','scanner','ai'];
function updatePlanUI(){
 const badge=$('#planBadge'),title=$('#planTitle'),desc=$('#planDesc'),toggle=$('#planToggle'),up=$('#upgradeBtn');
 if(!badge)return;
 badge.textContent=vipMode?'VIP版':'免费版';
 badge.className='plan-badge '+(vipMode?'vip':'free');
 title.textContent=vipMode?'VIP版':'免费版';
 desc.textContent=vipMode?'AI全自动 · 高级策略 · 回测 · 风控 · 扫描':'基础行情 · K线 · 模拟交易 · 基础信号';
 toggle.textContent=vipMode?'切换免费版':'开通VIP';
 up.textContent=vipMode?'当前已是VIP':'开通VIP';
 document.body.classList.toggle('vip-mode',vipMode);
 document.querySelectorAll('.qtab[data-vip]').forEach(b=>{
   b.classList.toggle('vip-locked',!vipMode);
   b.title=vipMode?'':'VIP专属功能';
   b.innerHTML=b.dataset.vip==='1'&&!vipMode?'🔒 '+b.dataset.label:b.dataset.label;
 });
 if(!vipMode){
   $('#aiToggle')?.setAttribute('disabled','disabled');
   if($('#aiReason'))$('#aiReason').textContent='VIP专属：开通VIP后使用';
 }
}
function requireVIP(feature){
 if(vipMode)return true;
 const p=prompt('该功能为VIP专属，请输入VIP解锁密码');
 if(p==='88888'){setPlan(true);return true}
 if(p!==null)alert('VIP密码错误');
 return false;
}
function setPlan(v){
 if(v&&!vipMode){
   const p=prompt('请输入VIP解锁密码');
   if(p!=='88888'){if(p!==null)alert('VIP密码错误');return}
 }
 vipMode=v;
 localStorage.setItem('jiachengPlan',v?'vip':'free');
 updatePlanUI();
 if(v) document.querySelector('.qtab[data-tab="signals"]')?.click();
}
function setup(){
 let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};
 on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});
 on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});
 on('openTrade',openTrade);on('refresh',load);on('runBacktest',()=>{if(requireVIP('backtest'))backtest()});on('scanNow',()=>{if(requireVIP('scanner'))scan()});
 if($('#tf'))$('#tf').onchange=load;
 if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);
 document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{
   if(b.dataset.vip==='1'&&!requireVIP(b.dataset.tab))return;
   document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));
   document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));
   b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active');
 });
 on('aiToggle',()=>{
   if(!requireVIP('ai'))return;
   let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';
   if(!on)aiTick();
 });
 on('planToggle',()=>setPlan(!vipMode));
 on('upgradeBtn',()=>setPlan(true));
 on('rechargeBtn',()=>$('#rechargeModal')?.removeAttribute('hidden'));
 on('closeRecharge',()=>$('#rechargeModal')?.setAttribute('hidden','hidden'));
 document.querySelectorAll('.recharge-options button').forEach(b=>b.onclick=()=>alert('已选择VIP '+(b.dataset.plan==='monthly'?'包月':'包年')+'，价格 '+b.dataset.amount+' USDT。支付通道接入后即可完成支付。'));
 setInterval(checkStops,1000);setInterval(aiTick,5000);
 updatePlanUI();
 load();
}
setup();
+fmt(mm.last,6);
      if($('#heroChange')){$('#heroChange').textContent=pct(mm.change||0);$('#heroChange').className=mm.change>=0?'up':'down'}
      pairs.forEach((p,i)=>{
        const el=document.querySelector('#markets .coin:nth-child('+(i+1)+') .right b');
        const ch=document.querySelector('#markets .coin:nth-child('+(i+1)+') .right em');
        const q=mkt[p[1]]||{};
        if(el)el.textContent='
    }catch(err){console.warn('ticker',err)}
  };
  ticker.onerror=()=>$('#status').textContent='● LIVE RECONNECTING';
  pairs.forEach(p=>{
    let s=new WebSocket(WS);
    s.onopen=()=>{let tf=$('#tf').value;s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[tf,p[1]]}));};
    s.onmessage=e=>{
      try{
        let z=JSON.parse(e.data),r=z.result;
        if(z.channel!=='futures.candlesticks'||!r)return;
        r=Array.isArray(r)?r[0]:r;
        if(!r)return;
        let v=Array.isArray(r)?{t:+r[0],o:+r[5],h:+r[3],l:+r[4],c:+r[2]}:{t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c};
        if(!v.t||!v.c)return;
        let a=bars[p[1]]||[],i=a.findIndex(q=>q.t===v.t);
        if(i>=0)a[i]=v;else a.push(v);
        bars[p[1]]=a.filter(q=>q.t).slice(-120);
        if(p[1]===selected)render();
      }catch(err){console.warn('candle',err)}
    };
    cs.push(s);
  });
}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100}
function sig(a){if(a.length<25)return['WAIT','K线不足'];let c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),r=rsi(c);return e9>e21&&r<70?['LONG','EMA9 > EMA21 · RSI '+r.toFixed(1)]:e9<e21&&r>30?['SHORT','EMA9 < EMA21 · RSI '+r.toFixed(1)]:['WAIT','等待趋势确认']}
function updateSignal(){let a=bars[$('#tradeSymbol')?.value||selected]||[],q=sig(a);if($('#signal')){$('#signal').textContent=q[0]==='LONG'?'做多':q[0]==='SHORT'?'做空':'观望';$('#signalReason').textContent=q[1]}}
function price(s){return mkt[s]?.last||0}function avail(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}function pp(x){let p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function msg(s){if($('#tradeMsg'))$('#tradeMsg').textContent=s}
function openTrade(){let s=$('#tradeSymbol').value,p=price(s),maxPos=+$('#maxPos')?.value||3,maxLev=+$('#riskLeverage')?.value||100,maxN=+$('#riskNotional')?.value||100,n=Math.min(++$('#notional').value||100,maxN),raw=$('#leverage').value,l=raw==='auto'?Math.min(5,maxLev):Math.min(+raw,maxLev),tp=++$('#tp').value||2,sl=+$('#sl').value||1;if(!p)return msg('没有实时价格');if(sim.positions.length>=maxPos)return msg('达到最大持仓');if(sim.positions.some(x=>x.symbol===s))return msg('该币种已有持仓');if(n/l>avail())return msg('可用保证金不足');sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p});save();msg('模拟开仓成功');renderSim()}
function closeTrade(id){let i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;let x=sim.positions[i],g=pp(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE',symbol:x.symbol,price:price(x.symbol),pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{let p=price(x.symbol),r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if(p&&((x.tp&&r>=x.tp)||(x.sl&&r<=-x.sl)))closeTrade(x.id)})}
function renderSim(){let u=sim.positions.reduce((n,x)=>n+pp(x),0),eq=sim.balance+u;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(avail()+u);$('#pnl').textContent=(u>=0?'+$':'-$')+fmt(Math.abs(u));$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="position"><div><b>'+x.symbol+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' '+x.leverage+'x</span></div><div>'+fmt(price(x.symbol),6)+'<br>'+fmt(pp(x),2)+' USDT</div><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));$('#orders').innerHTML=sim.orders.slice(0,10).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!=null?' · '+fmt(x.pnl,2):'')+'</div>').join('')||'<div class="empty">暂无订单</div>'}
function backtest(){let a=bars[$('#tradeSymbol').value]||[];if(a.length<30)return msg('K线不足');let cash=1000,pos=null,tr=0,w=0,tp=++$('#qtp').value||2,sl=++$('#qsl').value||1;for(let i=25;i<a.length;i++){let q=sig(a.slice(0,i+1)),p=a[i].c;if(!pos&&q[0]!=='WAIT'){pos={s:q[0],p};tr++}if(pos){let r=pos.s==='LONG'?(p-pos.p)/pos.p*100:(pos.p-p)/pos.p*100;if(r>=tp||r<=-sl||i===a.length-1){cash+=r/100*1000;if(r>0)w++;pos=null}}}$('#btReturn').textContent=pct((cash/1000-1)*100);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent='--';$('#strategyLog').textContent='回测完成 · '+$('#tradeSymbol').value}
function scan(){let out=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return[p[0],q[0]]});$('#scanList').innerHTML=out.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x[0]+'</b><em class="'+(x[1]==='LONG'?'up':x[1]==='SHORT'?'down':'')+'">'+x[1]+'</em><strong>LIVE</strong></div>').join('')}
async function aiTick(){if($('#aiToggle')?.dataset.on!=='1')return;try{let market=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return{symbol:p[1],price:price(p[1]),change24h:mkt[p[1]]?.change||0,signal:q[0],rsi:rsi((bars[p[1]]||[]).map(x=>x.c))}});let r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,positions:sim.positions,mode:$('#aiMode').value,risk:+$('#aiRisk').value||1,daily:+$('#aiDaily').value||3})}),j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI失败');let d=j.decision||{};$('#aiDecision').textContent=d.action||'WAIT';$('#aiReason').textContent=d.reason||'分析完成';$('#aiSymbol').textContent=d.symbol||'--';$('#aiScore').textContent='置信度 '+(d.confidence||0)+'% · '+(d.leverage||1)+'x';$('#aiExec').textContent='LLM · SIM ONLY · RUNNING'}catch(e){$('#aiReason').textContent='AI连接失败：'+e.message}}
function setup(){let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});on('openTrade',openTrade);on('refresh',load);on('runBacktest',backtest);on('scanNow',scan);if($('#tf'))$('#tf').onchange=async e=>{bars={};$('#status').textContent='● LOADING '+e.target.value;await load();};if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active')});on('aiToggle',()=>{let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';if(!on)aiTick()});setInterval(checkStops,1000);setInterval(aiTick,5000);load()}
let vipMode=localStorage.getItem('jiachengPlan')==='vip';
const VIP_FEATURES=['backtest','risk','scanner','ai'];
function updatePlanUI(){
 const badge=$('#planBadge'),title=$('#planTitle'),desc=$('#planDesc'),toggle=$('#planToggle'),up=$('#upgradeBtn');
 if(!badge)return;
 badge.textContent=vipMode?'VIP版':'免费版';
 badge.className='plan-badge '+(vipMode?'vip':'free');
 title.textContent=vipMode?'VIP版':'免费版';
 desc.textContent=vipMode?'AI全自动 · 高级策略 · 回测 · 风控 · 扫描':'基础行情 · K线 · 模拟交易 · 基础信号';
 toggle.textContent=vipMode?'切换免费版':'开通VIP';
 up.textContent=vipMode?'当前已是VIP':'开通VIP';
 document.body.classList.toggle('vip-mode',vipMode);
 document.querySelectorAll('.qtab[data-vip]').forEach(b=>{
   b.classList.toggle('vip-locked',!vipMode);
   b.title=vipMode?'':'VIP专属功能';
   b.innerHTML=b.dataset.vip==='1'&&!vipMode?'🔒 '+b.dataset.label:b.dataset.label;
 });
 if(!vipMode){
   $('#aiToggle')?.setAttribute('disabled','disabled');
   if($('#aiReason'))$('#aiReason').textContent='VIP专属：开通VIP后使用';
 }
}
function requireVIP(feature){
 if(vipMode)return true;
 const p=prompt('该功能为VIP专属，请输入VIP解锁密码');
 if(p==='88888'){setPlan(true);return true}
 if(p!==null)alert('VIP密码错误');
 return false;
}
function setPlan(v){
 if(v&&!vipMode){
   const p=prompt('请输入VIP解锁密码');
   if(p!=='88888'){if(p!==null)alert('VIP密码错误');return}
 }
 vipMode=v;
 localStorage.setItem('jiachengPlan',v?'vip':'free');
 updatePlanUI();
 if(v) document.querySelector('.qtab[data-tab="signals"]')?.click();
}
function setup(){
 let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};
 on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});
 on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});
 on('openTrade',openTrade);on('refresh',load);on('runBacktest',()=>{if(requireVIP('backtest'))backtest()});on('scanNow',()=>{if(requireVIP('scanner'))scan()});
 if($('#tf'))$('#tf').onchange=load;
 if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);
 document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{
   if(b.dataset.vip==='1'&&!requireVIP(b.dataset.tab))return;
   document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));
   document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));
   b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active');
 });
 on('aiToggle',()=>{
   if(!requireVIP('ai'))return;
   let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';
   if(!on)aiTick();
 });
 on('planToggle',()=>setPlan(!vipMode));
 on('upgradeBtn',()=>setPlan(true));
 on('rechargeBtn',()=>$('#rechargeModal')?.removeAttribute('hidden'));
 on('closeRecharge',()=>$('#rechargeModal')?.setAttribute('hidden','hidden'));
 document.querySelectorAll('.recharge-options button').forEach(b=>b.onclick=()=>alert('已选择VIP '+(b.dataset.plan==='monthly'?'包月':'包年')+'，价格 '+b.dataset.amount+' USDT。支付通道接入后即可完成支付。'));
 setInterval(checkStops,1000);setInterval(aiTick,5000);
 updatePlanUI();
 load();
}
setup();
+fmt(q.last,6);
        if(ch){ch.textContent=pct(q.change||0);ch.className=q.change>=0?'up':'down'}
      });
      localStorage.setItem('jcMarketCache',JSON.stringify({pairs,mkt}));
    }catch(err){console.warn('ticker',err)}
  };
  ticker.onerror=()=>$('#status').textContent='● LIVE RECONNECTING';
  pairs.forEach(p=>{
    let s=new WebSocket(WS);
    s.onopen=()=>{let tf=$('#tf').value;s.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.candlesticks',event:'subscribe',payload:[tf,p[1]]}));};
    s.onmessage=e=>{
      try{
        let z=JSON.parse(e.data),r=z.result;
        if(z.channel!=='futures.candlesticks'||!r)return;
        r=Array.isArray(r)?r[0]:r;
        if(!r)return;
        let v=Array.isArray(r)?{t:+r[0],o:+r[5],h:+r[3],l:+r[4],c:+r[2]}:{t:+r.t,o:+r.o,h:+r.h,l:+r.l,c:+r.c};
        if(!v.t||!v.c)return;
        let a=bars[p[1]]||[],i=a.findIndex(q=>q.t===v.t);
        if(i>=0)a[i]=v;else a.push(v);
        bars[p[1]]=a.filter(q=>q.t).slice(-120);
        if(p[1]===selected)render();
      }catch(err){console.warn('candle',err)}
    };
    cs.push(s);
  });
}
function ema(a,n){if(!a.length)return 0;let k=2/(n+1),v=a[0];for(let i=1;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100}
function sig(a){if(a.length<25)return['WAIT','K线不足'];let c=a.map(x=>x.c),e9=ema(c.slice(-40),9),e21=ema(c.slice(-40),21),r=rsi(c);return e9>e21&&r<70?['LONG','EMA9 > EMA21 · RSI '+r.toFixed(1)]:e9<e21&&r>30?['SHORT','EMA9 < EMA21 · RSI '+r.toFixed(1)]:['WAIT','等待趋势确认']}
function updateSignal(){let a=bars[$('#tradeSymbol')?.value||selected]||[],q=sig(a);if($('#signal')){$('#signal').textContent=q[0]==='LONG'?'做多':q[0]==='SHORT'?'做空':'观望';$('#signalReason').textContent=q[1]}}
function price(s){return mkt[s]?.last||0}function avail(){return sim.balance-sim.positions.reduce((n,x)=>n+x.margin,0)}function pp(x){let p=price(x.symbol)||x.entry;return(x.side==='long'?p-x.entry:x.entry-p)/x.entry*x.notional}
function msg(s){if($('#tradeMsg'))$('#tradeMsg').textContent=s}
function openTrade(){let s=$('#tradeSymbol').value,p=price(s),maxPos=+$('#maxPos')?.value||3,maxLev=+$('#riskLeverage')?.value||100,maxN=+$('#riskNotional')?.value||100,n=Math.min(++$('#notional').value||100,maxN),raw=$('#leverage').value,l=raw==='auto'?Math.min(5,maxLev):Math.min(+raw,maxLev),tp=++$('#tp').value||2,sl=+$('#sl').value||1;if(!p)return msg('没有实时价格');if(sim.positions.length>=maxPos)return msg('达到最大持仓');if(sim.positions.some(x=>x.symbol===s))return msg('该币种已有持仓');if(n/l>avail())return msg('可用保证金不足');sim.positions.push({id:Date.now(),symbol:s,side,entry:p,notional:n,leverage:l,tp,sl,margin:n/l});sim.orders.unshift({time:new Date().toLocaleString(),type:'OPEN '+side.toUpperCase(),symbol:s,price:p});save();msg('模拟开仓成功');renderSim()}
function closeTrade(id){let i=sim.positions.findIndex(x=>x.id===id);if(i<0)return;let x=sim.positions[i],g=pp(x);sim.balance+=g;sim.orders.unshift({time:new Date().toLocaleString(),type:'CLOSE',symbol:x.symbol,price:price(x.symbol),pnl:g});sim.positions.splice(i,1);save();renderSim()}
function checkStops(){sim.positions.slice().forEach(x=>{let p=price(x.symbol),r=x.side==='long'?(p-x.entry)/x.entry*100:(x.entry-p)/x.entry*100;if(p&&((x.tp&&r>=x.tp)||(x.sl&&r<=-x.sl)))closeTrade(x.id)})}
function renderSim(){let u=sim.positions.reduce((n,x)=>n+pp(x),0),eq=sim.balance+u;$('#balance').textContent='$'+fmt(sim.balance);$('#equity').textContent='$'+fmt(eq);$('#available').textContent='$'+fmt(avail()+u);$('#pnl').textContent=(u>=0?'+$':'-$')+fmt(Math.abs(u));$('#positions').innerHTML=sim.positions.length?sim.positions.map(x=>'<div class="position"><div><b>'+x.symbol+'</b><br><span class="'+(x.side==='long'?'up':'down')+'">'+x.side.toUpperCase()+' '+x.leverage+'x</span></div><div>'+fmt(price(x.symbol),6)+'<br>'+fmt(pp(x),2)+' USDT</div><button data-close="'+x.id+'">平仓</button></div>').join(''):'<div class="empty">暂无持仓</div>';document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>closeTrade(+b.dataset.close));$('#orders').innerHTML=sim.orders.slice(0,10).map(x=>'<div class="order">'+x.time+' · '+x.type+' · '+x.symbol+' · '+fmt(x.price,6)+(x.pnl!=null?' · '+fmt(x.pnl,2):'')+'</div>').join('')||'<div class="empty">暂无订单</div>'}
function backtest(){let a=bars[$('#tradeSymbol').value]||[];if(a.length<30)return msg('K线不足');let cash=1000,pos=null,tr=0,w=0,tp=++$('#qtp').value||2,sl=++$('#qsl').value||1;for(let i=25;i<a.length;i++){let q=sig(a.slice(0,i+1)),p=a[i].c;if(!pos&&q[0]!=='WAIT'){pos={s:q[0],p};tr++}if(pos){let r=pos.s==='LONG'?(p-pos.p)/pos.p*100:(pos.p-p)/pos.p*100;if(r>=tp||r<=-sl||i===a.length-1){cash+=r/100*1000;if(r>0)w++;pos=null}}}$('#btReturn').textContent=pct((cash/1000-1)*100);$('#btWin').textContent=(tr?w/tr*100:0).toFixed(1)+'%';$('#btTrades').textContent=tr;$('#btDD').textContent='--';$('#strategyLog').textContent='回测完成 · '+$('#tradeSymbol').value}
function scan(){let out=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return[p[0],q[0]]});$('#scanList').innerHTML=out.map((x,i)=>'<div class="scan-row"><span>#'+(i+1)+'</span><b>'+x[0]+'</b><em class="'+(x[1]==='LONG'?'up':x[1]==='SHORT'?'down':'')+'">'+x[1]+'</em><strong>LIVE</strong></div>').join('')}
async function aiTick(){if($('#aiToggle')?.dataset.on!=='1')return;try{let market=pairs.map(p=>{let q=sig(bars[p[1]]||[]);return{symbol:p[1],price:price(p[1]),change24h:mkt[p[1]]?.change||0,signal:q[0],rsi:rsi((bars[p[1]]||[]).map(x=>x.c))}});let r=await fetch(API+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({market,positions:sim.positions,mode:$('#aiMode').value,risk:+$('#aiRisk').value||1,daily:+$('#aiDaily').value||3})}),j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI失败');let d=j.decision||{};$('#aiDecision').textContent=d.action||'WAIT';$('#aiReason').textContent=d.reason||'分析完成';$('#aiSymbol').textContent=d.symbol||'--';$('#aiScore').textContent='置信度 '+(d.confidence||0)+'% · '+(d.leverage||1)+'x';$('#aiExec').textContent='LLM · SIM ONLY · RUNNING'}catch(e){$('#aiReason').textContent='AI连接失败：'+e.message}}
function setup(){let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});on('openTrade',openTrade);on('refresh',load);on('runBacktest',backtest);on('scanNow',scan);if($('#tf'))$('#tf').onchange=async e=>{bars={};$('#status').textContent='● LOADING '+e.target.value;await load();};if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active')});on('aiToggle',()=>{let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';if(!on)aiTick()});setInterval(checkStops,1000);setInterval(aiTick,5000);load()}
let vipMode=localStorage.getItem('jiachengPlan')==='vip';
const VIP_FEATURES=['backtest','risk','scanner','ai'];
function updatePlanUI(){
 const badge=$('#planBadge'),title=$('#planTitle'),desc=$('#planDesc'),toggle=$('#planToggle'),up=$('#upgradeBtn');
 if(!badge)return;
 badge.textContent=vipMode?'VIP版':'免费版';
 badge.className='plan-badge '+(vipMode?'vip':'free');
 title.textContent=vipMode?'VIP版':'免费版';
 desc.textContent=vipMode?'AI全自动 · 高级策略 · 回测 · 风控 · 扫描':'基础行情 · K线 · 模拟交易 · 基础信号';
 toggle.textContent=vipMode?'切换免费版':'开通VIP';
 up.textContent=vipMode?'当前已是VIP':'开通VIP';
 document.body.classList.toggle('vip-mode',vipMode);
 document.querySelectorAll('.qtab[data-vip]').forEach(b=>{
   b.classList.toggle('vip-locked',!vipMode);
   b.title=vipMode?'':'VIP专属功能';
   b.innerHTML=b.dataset.vip==='1'&&!vipMode?'🔒 '+b.dataset.label:b.dataset.label;
 });
 if(!vipMode){
   $('#aiToggle')?.setAttribute('disabled','disabled');
   if($('#aiReason'))$('#aiReason').textContent='VIP专属：开通VIP后使用';
 }
}
function requireVIP(feature){
 if(vipMode)return true;
 const p=prompt('该功能为VIP专属，请输入VIP解锁密码');
 if(p==='88888'){setPlan(true);return true}
 if(p!==null)alert('VIP密码错误');
 return false;
}
function setPlan(v){
 if(v&&!vipMode){
   const p=prompt('请输入VIP解锁密码');
   if(p!=='88888'){if(p!==null)alert('VIP密码错误');return}
 }
 vipMode=v;
 localStorage.setItem('jiachengPlan',v?'vip':'free');
 updatePlanUI();
 if(v) document.querySelector('.qtab[data-tab="signals"]')?.click();
}
function setup(){
 let on=(id,fn)=>{let e=$('#'+id);if(e)e.onclick=fn};
 on('longBtn',()=>{side='long';$('#longBtn').classList.add('active');$('#shortBtn').classList.remove('active')});
 on('shortBtn',()=>{side='short';$('#shortBtn').classList.add('active');$('#longBtn').classList.remove('active')});
 on('openTrade',openTrade);on('refresh',load);on('runBacktest',()=>{if(requireVIP('backtest'))backtest()});on('scanNow',()=>{if(requireVIP('scanner'))scan()});
 if($('#tf'))$('#tf').onchange=load;
 if($('#marketSelect'))$('#marketSelect').onchange=e=>window.selectMarket(e.target.value);
 document.querySelectorAll('.qtab').forEach(b=>b.onclick=()=>{
   if(b.dataset.vip==='1'&&!requireVIP(b.dataset.tab))return;
   document.querySelectorAll('.qtab').forEach(x=>x.classList.remove('active'));
   document.querySelectorAll('.qview').forEach(x=>x.classList.remove('active'));
   b.classList.add('active');$('#q-'+b.dataset.tab)?.classList.add('active');
 });
 on('aiToggle',()=>{
   if(!requireVIP('ai'))return;
   let b=$('#aiToggle'),on=b.dataset.on==='1';b.dataset.on=on?'0':'1';b.textContent=on?'OFF':'ON';b.className=on?'ai-off':'ai-on';
   if(!on)aiTick();
 });
 on('planToggle',()=>setPlan(!vipMode));
 on('upgradeBtn',()=>setPlan(true));
 on('rechargeBtn',()=>$('#rechargeModal')?.removeAttribute('hidden'));
 on('closeRecharge',()=>$('#rechargeModal')?.setAttribute('hidden','hidden'));
 document.querySelectorAll('.recharge-options button').forEach(b=>b.onclick=()=>alert('已选择VIP '+(b.dataset.plan==='monthly'?'包月':'包年')+'，价格 '+b.dataset.amount+' USDT。支付通道接入后即可完成支付。'));
 setInterval(checkStops,1000);setInterval(aiTick,5000);
 updatePlanUI();
 load();
}
setup();
