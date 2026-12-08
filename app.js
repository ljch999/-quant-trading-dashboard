const API='https://api.gateio.ws/api/v4';
const BACKEND='https://quant-trading-dashboard-ivx5.onrender.com';
const FUTURES='/futures/usdt';
const pairs=[['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT']];
const $=s=>document.querySelector(s);
const status=$('#dataStatus');
let marketData={};
let contractCache={};
let accountSnapshot=null;
let leverageSnapshot=3;
let balance=Number(localStorage.getItem('qt_balance'))||1000;
let paperPositions=JSON.parse(localStorage.getItem('qt_positions')||'[]');

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}
async function backend(path){
  const r=await fetch(BACKEND+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Backend '+r.status);
  return r.json();
}

function renderAccount(){
  $('#balance').textContent=balance.toFixed(2);
  $('#paperBalance').textContent='$'+balance.toFixed(2);
  const used=paperPositions.reduce((s,p)=>s+(Number(p.margin)||0),0);
  let unreal=0;
  paperPositions.forEach(p=>{
    const m=marketData[p.symbol];
    if(m&&p.entry>0){
      const move=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;
      unreal+=move*(Number(p.margin)||0)*(Number(p.leverage)||3);
    }
  });
  $('#marginUsed').textContent='$'+used.toFixed(2);
  $('#unrealized').textContent=(unreal>=0?'+':'')+'$'+unreal.toFixed(2);
  $('#positionCount').textContent=paperPositions.length;
  $('#positions').innerHTML=paperPositions.length
    ?paperPositions.map((p,i)=>'<div class="orderrow"><span>'+p.symbol+' · '+p.side+'<small class="muted"> 入场 '+Number(p.entry).toFixed(2)+' · 数量 '+p.qty+'</small></span><b>#'+(i+1)+'</b></div>').join('')
    :'<div class="muted">暂无模拟持仓</div>';
}

async function loadPrivateAccount(){
  try{
    const [account,positions,orders]=await Promise.all([
      backend('/api/gate/account'),
      backend('/api/gate/positions'),
      backend('/api/gate/orders')
    ]);
    if(!account.ok||!positions.ok) throw new Error('Gate 私有 API 返回错误');
    accountSnapshot={account:account.data,positions:positions.data,orders:orders.data};
    const available=Number(account.data.available)||Number(account.data.total)||0;
    const posCount=Array.isArray(positions.data)?positions.data.filter(p=>Number(p.size||0)!==0).length:0;
    $('#accountStatus').textContent='Gate 私有账户已连接 · 可用余额 '+available.toFixed(2)+' USDT · 实盘 '+(LIVE_STATUS?'开启':'关闭');
    $('#positionCount').textContent=posCount;
    if(available>0) $('#paperBalance').textContent='
  try{
    const d=await backend('/api/health');
     LIVE_STATUS=Boolean(d.liveTrading);
    $('#accountStatus').textContent=d.configured
      ?'Gate 私有账户后端已配置 · 真实交易 '+(d.liveTrading?'开启':'关闭')
      :'后端已连接 · Gate 私有账户尚未配置 · 真实交易关闭';
    if(d.configured) loadPrivateAccount();
  }catch(e){
    $('#accountStatus').textContent='后端暂时不可用 · 模拟交易仍可使用';
  }
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>'<div class="market"><strong>'+x.name+'</strong><span class="'+(x.change>=0?'up':'down')+'">'+(x.change>=0?'▲':'▼')+' '+Math.abs(x.change).toFixed(2)+'%</span><div class="price">$ '+x.last.toLocaleString()+'</div><span class="muted">Gate USDT 永续 · 资金费率 '+(x.funding*100).toFixed(4)+'% · 标记价 '+x.mark.toLocaleString()+'</span></div>').join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
    renderAccount();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50);let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else{gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
\nfunction checkPaperRisk(){
  let changed=false;
  paperPositions=paperPositions.filter(p=>{
    const m=marketData[p.symbol];
    if(!m)return true;
    const entry=Number(p.entry)||0;
    const move=p.side==='做多'?(m.mark-entry)/entry:(entry-m.mark)/entry;
    const sl=Number(p.stopLoss)||0,tp=Number(p.takeProfit)||0;
    const hitSL=sl>0 && move<=-sl/100;
    const hitTP=tp>0 && move>=tp/100;
    if(hitSL||hitTP){
      const pnl=move*(Number(p.margin)||0)*(Number(p.leverage)||3);
      balance+=Number(p.margin)||0;
      balance+=pnl;
      changed=true;
      const row=document.createElement('div'); row.className='orderrow';
      row.innerHTML='<span>'+p.symbol+' · '+(hitTP?'止盈':'止损')+'</span><b>'+(pnl>=0?'+':'')+'$'+pnl.toFixed(2)+'</b>';
      $('#orders').prepend(row);
      return false;
    }
    return true;
  });
  if(changed){
    localStorage.setItem('qt_balance',balance.toFixed(8));
    localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
    renderAccount();
  }
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close),ef=ema(close,12),es=ema(close,26),rs=rsi(close,14);
  let cash=Number($('#capital').value)||1000,pos=0,entry=0,wins=0,trades=0,gw=0,gl=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势')sig=ef[i]>es[i]?1:-1;
    else if(strategy==='RSI 反转')sig=rs[i]<30?1:rs[i]>70?-1:0;
    else{const look=close.slice(Math.max(0,i-20),i),hi=Math.max(...look),lo=Math.min(...look);sig=close[i]>hi?1:close[i]<lo?-1:0;}
    if(sig&&sig!==pos){
      if(pos){
        const raw=pos*(close[i]-entry)/entry*lev;
        const r=raw-Math.abs((close[i]-entry)/entry)*fee*lev;
        cash*=Math.max(0,1+r);trades++;if(r>0){wins++;gw+=r}else gl+=Math.abs(r);
      }
      pos=sig;entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const r=pos*(close.at(-1)-entry)/entry*lev-fee*lev;
    cash*=Math.max(0,1+r);trades++;if(r>0){wins++;gw+=r}else gl+=Math.abs(r);curve.push(cash);
  }
  let peak=curve[0],dd=0;
  curve.forEach(v=>{peak=Math.max(peak,v);dd=Math.max(dd,(peak-v)/peak);});
  const start=Number($('#capital').value)||1000;
  return {cash,curve,ret:(cash/start-1)*100,win:trades?wins/trades*100:0,dd:dd*100,pf:gl?gw/gl:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'),interval=$('#interval').value;
  const cap=Number($('#capital').value)||1000,lev=Math.max(1,Number($('#leverage').value)||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50)throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){contract=await gate(FUTURES+'/contracts/'+symbol);contractCache[symbol]=contract;}
    const maxLev=Math.max(1,+contract.leverage_max||20),actualLev=Math.min(lev,maxLev); leverageSnapshot=actualLev;
    const fee=+contract.taker_fee_rate||0.0006,maintenance=+contract.maintenance_rate||0.005;
    const result=runStrategy(candles,$('#strategy').value,actualLev,fee);
    let funding=+contract.funding_rate||0;
    result.fundingRate=funding;result.maintenance=maintenance;result.maxLev=maxLev;
    $('#stats').innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],['交易次数',result.trades],
      ['Taker费率',(fee*100).toFixed(3)+'%'],['资金费率',(funding*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>'<div class="stat"><small>'+s[0]+'</small><b class="'+(i===0?(result.ret>=0?'up':'down'):'')+'">'+s[1]+'</b></div>').join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;
  c.width=r.width*d;c.height=r.height*d;const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke();}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy);});x.stroke();
}
$('#run').onclick=backtest;
$('#order').onclick=()=>{
  const qty=Number($('#qty').value)||0;if(qty<=0)return;
  const symbol=$('#symbol').value,m=marketData[symbol],entry=m?.mark||m?.last||0,margin=qty*0.01;
  if(margin>balance)return;
  const position={symbol,side:$('#side').value,qty,entry,margin,leverage:leverageSnapshot,stopLoss:Number($('#sl').value)||0,takeProfit:Number($('#tp').value)||0,openedAt:Date.now()};
  paperPositions.push(position);balance-=margin;
  localStorage.setItem('qt_balance',balance);localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
  const row=document.createElement('div');row.className='orderrow';row.innerHTML='<span>'+symbol+' · '+position.side+'</span><span>$'+qty.toFixed(2)+'</span>';$('#orders').prepend(row);
  renderAccount();
};
$('#reset').onclick=()=>{
  balance=1000;paperPositions=[];localStorage.setItem('qt_balance','1000');localStorage.setItem('qt_positions','[]');
  $('#orders').innerHTML='';renderAccount();
};
window.addEventListener('resize',()=>{if($('#stats').children.length)backtest();});
loadMarkets();loadBackendStatus();backtest();
setInterval(loadMarkets,10000);setInterval(loadBackendStatus,30000);\nsetInterval(()=>{if(LIVE_STATUS)loadPrivateAccount();},15000);setInterval(()=>{renderAccount();checkPaperRisk();},2000);+available.toFixed(2);
  }catch(e){
    accountSnapshot=null;
  }
}
let LIVE_STATUS=false;

async function loadBackendStatus(){
  try{
    const d=await backend('/api/health');
    $('#accountStatus').textContent=d.configured
      ?'Gate 私有账户后端已配置 · 真实交易 '+(d.liveTrading?'开启':'关闭')
      :'后端已连接 · Gate 私有账户尚未配置 · 真实交易关闭';
  }catch(e){
    $('#accountStatus').textContent='后端暂时不可用 · 模拟交易仍可使用';
  }
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>'<div class="market"><strong>'+x.name+'</strong><span class="'+(x.change>=0?'up':'down')+'">'+(x.change>=0?'▲':'▼')+' '+Math.abs(x.change).toFixed(2)+'%</span><div class="price">$ '+x.last.toLocaleString()+'</div><span class="muted">Gate USDT 永续 · 资金费率 '+(x.funding*100).toFixed(4)+'% · 标记价 '+x.mark.toLocaleString()+'</span></div>').join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
    renderAccount();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50);let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else{gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
\nfunction checkPaperRisk(){
  let changed=false;
  paperPositions=paperPositions.filter(p=>{
    const m=marketData[p.symbol];
    if(!m)return true;
    const entry=Number(p.entry)||0;
    const move=p.side==='做多'?(m.mark-entry)/entry:(entry-m.mark)/entry;
    const sl=Number(p.stopLoss)||0,tp=Number(p.takeProfit)||0;
    const hitSL=sl>0 && move<=-sl/100;
    const hitTP=tp>0 && move>=tp/100;
    if(hitSL||hitTP){
      const pnl=move*(Number(p.margin)||0)*(Number(p.leverage)||3);
      balance+=Number(p.margin)||0;
      balance+=pnl;
      changed=true;
      const row=document.createElement('div'); row.className='orderrow';
      row.innerHTML='<span>'+p.symbol+' · '+(hitTP?'止盈':'止损')+'</span><b>'+(pnl>=0?'+':'')+'$'+pnl.toFixed(2)+'</b>';
      $('#orders').prepend(row);
      return false;
    }
    return true;
  });
  if(changed){
    localStorage.setItem('qt_balance',balance.toFixed(8));
    localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
    renderAccount();
  }
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close),ef=ema(close,12),es=ema(close,26),rs=rsi(close,14);
  let cash=Number($('#capital').value)||1000,pos=0,entry=0,wins=0,trades=0,gw=0,gl=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势')sig=ef[i]>es[i]?1:-1;
    else if(strategy==='RSI 反转')sig=rs[i]<30?1:rs[i]>70?-1:0;
    else{const look=close.slice(Math.max(0,i-20),i),hi=Math.max(...look),lo=Math.min(...look);sig=close[i]>hi?1:close[i]<lo?-1:0;}
    if(sig&&sig!==pos){
      if(pos){
        const raw=pos*(close[i]-entry)/entry*lev;
        const r=raw-Math.abs((close[i]-entry)/entry)*fee*lev;
        cash*=Math.max(0,1+r);trades++;if(r>0){wins++;gw+=r}else gl+=Math.abs(r);
      }
      pos=sig;entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const r=pos*(close.at(-1)-entry)/entry*lev-fee*lev;
    cash*=Math.max(0,1+r);trades++;if(r>0){wins++;gw+=r}else gl+=Math.abs(r);curve.push(cash);
  }
  let peak=curve[0],dd=0;
  curve.forEach(v=>{peak=Math.max(peak,v);dd=Math.max(dd,(peak-v)/peak);});
  const start=Number($('#capital').value)||1000;
  return {cash,curve,ret:(cash/start-1)*100,win:trades?wins/trades*100:0,dd:dd*100,pf:gl?gw/gl:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'),interval=$('#interval').value;
  const cap=Number($('#capital').value)||1000,lev=Math.max(1,Number($('#leverage').value)||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50)throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){contract=await gate(FUTURES+'/contracts/'+symbol);contractCache[symbol]=contract;}
    const maxLev=Math.max(1,+contract.leverage_max||20),actualLev=Math.min(lev,maxLev); leverageSnapshot=actualLev;
    const fee=+contract.taker_fee_rate||0.0006,maintenance=+contract.maintenance_rate||0.005;
    const result=runStrategy(candles,$('#strategy').value,actualLev,fee);
    let funding=+contract.funding_rate||0;
    result.fundingRate=funding;result.maintenance=maintenance;result.maxLev=maxLev;
    $('#stats').innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],['交易次数',result.trades],
      ['Taker费率',(fee*100).toFixed(3)+'%'],['资金费率',(funding*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>'<div class="stat"><small>'+s[0]+'</small><b class="'+(i===0?(result.ret>=0?'up':'down'):'')+'">'+s[1]+'</b></div>').join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;
  c.width=r.width*d;c.height=r.height*d;const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke();}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy);});x.stroke();
}
$('#run').onclick=backtest;
$('#order').onclick=()=>{
  const qty=Number($('#qty').value)||0;if(qty<=0)return;
  const symbol=$('#symbol').value,m=marketData[symbol],entry=m?.mark||m?.last||0,margin=qty*0.01;
  if(margin>balance)return;
  const position={symbol,side:$('#side').value,qty,entry,margin,leverage:leverageSnapshot,stopLoss:Number($('#sl').value)||0,takeProfit:Number($('#tp').value)||0,openedAt:Date.now()};
  paperPositions.push(position);balance-=margin;
  localStorage.setItem('qt_balance',balance);localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
  const row=document.createElement('div');row.className='orderrow';row.innerHTML='<span>'+symbol+' · '+position.side+'</span><span>$'+qty.toFixed(2)+'</span>';$('#orders').prepend(row);
  renderAccount();
};
$('#reset').onclick=()=>{
  balance=1000;paperPositions=[];localStorage.setItem('qt_balance','1000');localStorage.setItem('qt_positions','[]');
  $('#orders').innerHTML='';renderAccount();
};
window.addEventListener('resize',()=>{if($('#stats').children.length)backtest();});
loadMarkets();loadBackendStatus();backtest();
setInterval(loadMarkets,10000);setInterval(loadBackendStatus,30000);setInterval(()=>{renderAccount();checkPaperRisk();},2000);