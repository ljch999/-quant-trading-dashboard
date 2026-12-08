const API='https://api.gateio.ws/api/v4';
const FUTURES='/futures/usdt';
const pairs=[['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT']];
const $=s=>document.querySelector(s);
const status=$('#dataStatus');
let marketData={};
let contractCache={};
let balance=+localStorage.getItem('qt_balance')||1000;
let paperPositions=JSON.parse(localStorage.getItem('qt_positions')||'[]');
function renderAccount(){
  $('#paperBalance').textContent='$('#balance').textContent=balance.toFixed(2);

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async ([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,high:+t.high_24h||0,low:+t.low_24h||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>`<div class="market"><strong>${x.name}</strong><span class="${x.change>=0?'up':'down'}">${x.change>=0?'▲':'▼'} ${Math.abs(x.change).toFixed(2)}%</span><div class="price">$ ${x.last.toLocaleString()}</div><span class="muted">Gate USDT 永续 · 资金费率 ${(x.funding*100).toFixed(4)}% · 标记价 ${x.mark.toLocaleString()}</span></div>`).join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
    renderAccount();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
    console.error(e);
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50); let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else {gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close), eFast=ema(close,12), eSlow=ema(close,26), rs=rsi(close,14);
  let cash=+$('#capital').value||1000, pos=0, entry=0, wins=0,trades=0,grossWin=0,grossLoss=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势') sig=eFast[i]>eSlow[i]?1:-1;
    else if(strategy==='RSI 反转') sig=rs[i]<30?1:rs[i]>70?-1:0;
    else {
      const look=close.slice(Math.max(0,i-20),i), hi=Math.max(...look),lo=Math.min(...look);
      sig=close[i]>hi?1:close[i]<lo?-1:0;
    }
    if(sig && sig!==pos){
      if(pos){
        const pnl=pos*(close[i]-entry)/entry*lev;
        const feeCost=Math.abs((close[i]-entry)/entry)*fee*lev;
        const r=pnl-feeCost;
        cash*=1+r;
        trades++; if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
      }
      pos=sig; entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const last=close[close.length-1],r=pos*(last-entry)/entry*lev-fee*lev;
    cash*=1+r;trades++;if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
    curve.push(cash);
  }
  let peak=curve[0],maxDD=0;
  curve.forEach(v=>{peak=Math.max(peak,v);maxDD=Math.max(maxDD,(peak-v)/peak)});
  return {cash,curve,ret:(cash/(+$('#capital').value||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'), interval=$('#interval').value;
  const cap=+$('#capital').value||1000,lev=Math.max(1,+$('#leverage').value||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){ contract=await gate(FUTURES+'/contracts/'+symbol); contractCache[symbol]=contract; }
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev);
    const takerFee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    let fundingRate=+contract.funding_rate||0;
    try{
      const fr=await gate(FUTURES+'/funding_rate?contract='+symbol+'&limit=1000');
      if(Array.isArray(fr)&&fr.length) fundingRate=fr.reduce((s,x)=>s+(+x.r||+x.rate||+x.funding_rate||0),0)/fr.length;
    }catch(_){ /* 当前合约资金费率仍可用于参数展示 */ }
    const result=runStrategy(candles,$('#strategy').value,actualLev,takerFee);
    result.fees=cap*actualLev*takerFee*2*Math.max(1,result.trades);
    result.fundingRate=fundingRate;
    result.maintenance=maintenance;
    result.maxLev=maxLev;
    result.approxLiqLong=1/actualLev<=maintenance?0:Math.max(0,1-(1/actualLev-maintenance));
    result.approxLiqShort=1/actualLev<=maintenance?0:1+(1/actualLev-maintenance);
    const stats=$('#stats');
    stats.innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],
      ['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],
      ['交易次数',result.trades],
      ['Taker费率',(takerFee*100).toFixed(3)+'%'],
      ['资金费率',(fundingRate*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>`<div class="stat"><small>${s[0]}</small><b class="${i===0?(result.ret>=0?'up':'down'):''}">${s[1]}</b></div>`).join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x · 费率 '+(takerFee*100).toFixed(3)+'% · 资金费率均值 '+(fundingRate*100).toFixed(4)+'%';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke();
}
$('#run').onclick=backtest;
window.addEventListener('resize',()=>{if($('#stats').children.length) backtest()});
$('#order').onclick=()=>{
  const qty=+$('#qty').value||0;if(qty<=0)return;
  balance=Math.max(0,balance-qty*.01);localStorage.setItem('qt_balance',balance);$('#balance').textContent=balance.toFixed(2);
  const row=document.createElement('div');row.className='orderrow';
  const symbol=$('#symbol').value, side=$('#side').value, m=marketData[symbol], entry=m?.mark||m?.last||0;
  paperPositions.push({symbol,side,qty,entry,margin:qty*.01,openedAt:Date.now()});
  localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
  row.innerHTML=`<span>${symbol} · ${side}</span><span>${qty.toFixed(2)}</span>`;$('#orders').prepend(row); renderAccount();
};
$('#reset').onclick=()=>{balance=1000;paperPositions=[];localStorage.setItem('qt_balance',1000);localStorage.setItem('qt_positions','[]');$('#balance').textContent='1000.00';$('#orders').innerHTML='';renderAccount()};
loadMarkets();
setInterval(loadMarkets,10000);
setInterval(renderAccount,2000);
renderAccount();
backtest();+balance.toFixed(2);
  const used=paperPositions.reduce((s,p)=>s+p.margin,0);
  $('#marginUsed').textContent='$('#balance').textContent=balance.toFixed(2);

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async ([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,high:+t.high_24h||0,low:+t.low_24h||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>`<div class="market"><strong>${x.name}</strong><span class="${x.change>=0?'up':'down'}">${x.change>=0?'▲':'▼'} ${Math.abs(x.change).toFixed(2)}%</span><div class="price">$ ${x.last.toLocaleString()}</div><span class="muted">Gate USDT 永续 · 资金费率 ${(x.funding*100).toFixed(4)}% · 标记价 ${x.mark.toLocaleString()}</span></div>`).join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
    console.error(e);
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50); let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else {gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close), eFast=ema(close,12), eSlow=ema(close,26), rs=rsi(close,14);
  let cash=+$('#capital').value||1000, pos=0, entry=0, wins=0,trades=0,grossWin=0,grossLoss=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势') sig=eFast[i]>eSlow[i]?1:-1;
    else if(strategy==='RSI 反转') sig=rs[i]<30?1:rs[i]>70?-1:0;
    else {
      const look=close.slice(Math.max(0,i-20),i), hi=Math.max(...look),lo=Math.min(...look);
      sig=close[i]>hi?1:close[i]<lo?-1:0;
    }
    if(sig && sig!==pos){
      if(pos){
        const pnl=pos*(close[i]-entry)/entry*lev;
        const feeCost=Math.abs((close[i]-entry)/entry)*fee*lev;
        const r=pnl-feeCost;
        cash*=1+r;
        trades++; if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
      }
      pos=sig; entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const last=close[close.length-1],r=pos*(last-entry)/entry*lev-fee*lev;
    cash*=1+r;trades++;if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
    curve.push(cash);
  }
  let peak=curve[0],maxDD=0;
  curve.forEach(v=>{peak=Math.max(peak,v);maxDD=Math.max(maxDD,(peak-v)/peak)});
  return {cash,curve,ret:(cash/(+$('#capital').value||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'), interval=$('#interval').value;
  const cap=+$('#capital').value||1000,lev=Math.max(1,+$('#leverage').value||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){ contract=await gate(FUTURES+'/contracts/'+symbol); contractCache[symbol]=contract; }
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev);
    const takerFee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    let fundingRate=+contract.funding_rate||0;
    try{
      const fr=await gate(FUTURES+'/funding_rate?contract='+symbol+'&limit=1000');
      if(Array.isArray(fr)&&fr.length) fundingRate=fr.reduce((s,x)=>s+(+x.r||+x.rate||+x.funding_rate||0),0)/fr.length;
    }catch(_){ /* 当前合约资金费率仍可用于参数展示 */ }
    const result=runStrategy(candles,$('#strategy').value,actualLev,takerFee);
    result.fees=cap*actualLev*takerFee*2*Math.max(1,result.trades);
    result.fundingRate=fundingRate;
    result.maintenance=maintenance;
    result.maxLev=maxLev;
    result.approxLiqLong=1/actualLev<=maintenance?0:Math.max(0,1-(1/actualLev-maintenance));
    result.approxLiqShort=1/actualLev<=maintenance?0:1+(1/actualLev-maintenance);
    const stats=$('#stats');
    stats.innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],
      ['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],
      ['交易次数',result.trades],
      ['Taker费率',(takerFee*100).toFixed(3)+'%'],
      ['资金费率',(fundingRate*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>`<div class="stat"><small>${s[0]}</small><b class="${i===0?(result.ret>=0?'up':'down'):''}">${s[1]}</b></div>`).join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x · 费率 '+(takerFee*100).toFixed(3)+'% · 资金费率均值 '+(fundingRate*100).toFixed(4)+'%';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke();
}
$('#run').onclick=backtest;
window.addEventListener('resize',()=>{if($('#stats').children.length) backtest()});
$('#order').onclick=()=>{
  const qty=+$('#qty').value||0;if(qty<=0)return;
  balance=Math.max(0,balance-qty*.01);localStorage.setItem('qt_balance',balance);$('#balance').textContent=balance.toFixed(2);
  const row=document.createElement('div');row.className='orderrow';
  row.innerHTML=`<span>${$('#symbol').value} · ${$('#side').value}</span><span>$${qty.toFixed(2)}</span>`;$('#orders').prepend(row);
};
$('#reset').onclick=()=>{balance=1000;localStorage.setItem('qt_balance',1000);$('#balance').textContent='1000.00';$('#orders').innerHTML=''};
loadMarkets();
setInterval(loadMarkets,10000);
backtest();+used.toFixed(2);
  let unreal=0;
  paperPositions.forEach(p=>{
    const m=marketData[p.symbol];
    if(m) unreal += p.side==='做多'?(m.last-p.entry)*p.qty/p.entry*p.margin:(p.entry-m.last)*p.qty/p.entry*p.margin;
  });
  $('#unrealized').textContent=(unreal>=0?'+$('#balance').textContent=balance.toFixed(2);

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async ([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,high:+t.high_24h||0,low:+t.low_24h||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>`<div class="market"><strong>${x.name}</strong><span class="${x.change>=0?'up':'down'}">${x.change>=0?'▲':'▼'} ${Math.abs(x.change).toFixed(2)}%</span><div class="price">$ ${x.last.toLocaleString()}</div><span class="muted">Gate USDT 永续 · 资金费率 ${(x.funding*100).toFixed(4)}% · 标记价 ${x.mark.toLocaleString()}</span></div>`).join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
    console.error(e);
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50); let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else {gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close), eFast=ema(close,12), eSlow=ema(close,26), rs=rsi(close,14);
  let cash=+$('#capital').value||1000, pos=0, entry=0, wins=0,trades=0,grossWin=0,grossLoss=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势') sig=eFast[i]>eSlow[i]?1:-1;
    else if(strategy==='RSI 反转') sig=rs[i]<30?1:rs[i]>70?-1:0;
    else {
      const look=close.slice(Math.max(0,i-20),i), hi=Math.max(...look),lo=Math.min(...look);
      sig=close[i]>hi?1:close[i]<lo?-1:0;
    }
    if(sig && sig!==pos){
      if(pos){
        const pnl=pos*(close[i]-entry)/entry*lev;
        const feeCost=Math.abs((close[i]-entry)/entry)*fee*lev;
        const r=pnl-feeCost;
        cash*=1+r;
        trades++; if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
      }
      pos=sig; entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const last=close[close.length-1],r=pos*(last-entry)/entry*lev-fee*lev;
    cash*=1+r;trades++;if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
    curve.push(cash);
  }
  let peak=curve[0],maxDD=0;
  curve.forEach(v=>{peak=Math.max(peak,v);maxDD=Math.max(maxDD,(peak-v)/peak)});
  return {cash,curve,ret:(cash/(+$('#capital').value||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'), interval=$('#interval').value;
  const cap=+$('#capital').value||1000,lev=Math.max(1,+$('#leverage').value||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){ contract=await gate(FUTURES+'/contracts/'+symbol); contractCache[symbol]=contract; }
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev);
    const takerFee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    let fundingRate=+contract.funding_rate||0;
    try{
      const fr=await gate(FUTURES+'/funding_rate?contract='+symbol+'&limit=1000');
      if(Array.isArray(fr)&&fr.length) fundingRate=fr.reduce((s,x)=>s+(+x.r||+x.rate||+x.funding_rate||0),0)/fr.length;
    }catch(_){ /* 当前合约资金费率仍可用于参数展示 */ }
    const result=runStrategy(candles,$('#strategy').value,actualLev,takerFee);
    result.fees=cap*actualLev*takerFee*2*Math.max(1,result.trades);
    result.fundingRate=fundingRate;
    result.maintenance=maintenance;
    result.maxLev=maxLev;
    result.approxLiqLong=1/actualLev<=maintenance?0:Math.max(0,1-(1/actualLev-maintenance));
    result.approxLiqShort=1/actualLev<=maintenance?0:1+(1/actualLev-maintenance);
    const stats=$('#stats');
    stats.innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],
      ['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],
      ['交易次数',result.trades],
      ['Taker费率',(takerFee*100).toFixed(3)+'%'],
      ['资金费率',(fundingRate*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>`<div class="stat"><small>${s[0]}</small><b class="${i===0?(result.ret>=0?'up':'down'):''}">${s[1]}</b></div>`).join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x · 费率 '+(takerFee*100).toFixed(3)+'% · 资金费率均值 '+(fundingRate*100).toFixed(4)+'%';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke();
}
$('#run').onclick=backtest;
window.addEventListener('resize',()=>{if($('#stats').children.length) backtest()});
$('#order').onclick=()=>{
  const qty=+$('#qty').value||0;if(qty<=0)return;
  balance=Math.max(0,balance-qty*.01);localStorage.setItem('qt_balance',balance);$('#balance').textContent=balance.toFixed(2);
  const row=document.createElement('div');row.className='orderrow';
  row.innerHTML=`<span>${$('#symbol').value} · ${$('#side').value}</span><span>$${qty.toFixed(2)}</span>`;$('#orders').prepend(row);
};
$('#reset').onclick=()=>{balance=1000;localStorage.setItem('qt_balance',1000);$('#balance').textContent='1000.00';$('#orders').innerHTML=''};
loadMarkets();
setInterval(loadMarkets,10000);
backtest();:'-$('#balance').textContent=balance.toFixed(2);

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async ([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,high:+t.high_24h||0,low:+t.low_24h||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>`<div class="market"><strong>${x.name}</strong><span class="${x.change>=0?'up':'down'}">${x.change>=0?'▲':'▼'} ${Math.abs(x.change).toFixed(2)}%</span><div class="price">$ ${x.last.toLocaleString()}</div><span class="muted">Gate USDT 永续 · 资金费率 ${(x.funding*100).toFixed(4)}% · 标记价 ${x.mark.toLocaleString()}</span></div>`).join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
    console.error(e);
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50); let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else {gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close), eFast=ema(close,12), eSlow=ema(close,26), rs=rsi(close,14);
  let cash=+$('#capital').value||1000, pos=0, entry=0, wins=0,trades=0,grossWin=0,grossLoss=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势') sig=eFast[i]>eSlow[i]?1:-1;
    else if(strategy==='RSI 反转') sig=rs[i]<30?1:rs[i]>70?-1:0;
    else {
      const look=close.slice(Math.max(0,i-20),i), hi=Math.max(...look),lo=Math.min(...look);
      sig=close[i]>hi?1:close[i]<lo?-1:0;
    }
    if(sig && sig!==pos){
      if(pos){
        const pnl=pos*(close[i]-entry)/entry*lev;
        const feeCost=Math.abs((close[i]-entry)/entry)*fee*lev;
        const r=pnl-feeCost;
        cash*=1+r;
        trades++; if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
      }
      pos=sig; entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const last=close[close.length-1],r=pos*(last-entry)/entry*lev-fee*lev;
    cash*=1+r;trades++;if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
    curve.push(cash);
  }
  let peak=curve[0],maxDD=0;
  curve.forEach(v=>{peak=Math.max(peak,v);maxDD=Math.max(maxDD,(peak-v)/peak)});
  return {cash,curve,ret:(cash/(+$('#capital').value||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'), interval=$('#interval').value;
  const cap=+$('#capital').value||1000,lev=Math.max(1,+$('#leverage').value||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){ contract=await gate(FUTURES+'/contracts/'+symbol); contractCache[symbol]=contract; }
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev);
    const takerFee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    let fundingRate=+contract.funding_rate||0;
    try{
      const fr=await gate(FUTURES+'/funding_rate?contract='+symbol+'&limit=1000');
      if(Array.isArray(fr)&&fr.length) fundingRate=fr.reduce((s,x)=>s+(+x.r||+x.rate||+x.funding_rate||0),0)/fr.length;
    }catch(_){ /* 当前合约资金费率仍可用于参数展示 */ }
    const result=runStrategy(candles,$('#strategy').value,actualLev,takerFee);
    result.fees=cap*actualLev*takerFee*2*Math.max(1,result.trades);
    result.fundingRate=fundingRate;
    result.maintenance=maintenance;
    result.maxLev=maxLev;
    result.approxLiqLong=1/actualLev<=maintenance?0:Math.max(0,1-(1/actualLev-maintenance));
    result.approxLiqShort=1/actualLev<=maintenance?0:1+(1/actualLev-maintenance);
    const stats=$('#stats');
    stats.innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],
      ['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],
      ['交易次数',result.trades],
      ['Taker费率',(takerFee*100).toFixed(3)+'%'],
      ['资金费率',(fundingRate*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>`<div class="stat"><small>${s[0]}</small><b class="${i===0?(result.ret>=0?'up':'down'):''}">${s[1]}</b></div>`).join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x · 费率 '+(takerFee*100).toFixed(3)+'% · 资金费率均值 '+(fundingRate*100).toFixed(4)+'%';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke();
}
$('#run').onclick=backtest;
window.addEventListener('resize',()=>{if($('#stats').children.length) backtest()});
$('#order').onclick=()=>{
  const qty=+$('#qty').value||0;if(qty<=0)return;
  balance=Math.max(0,balance-qty*.01);localStorage.setItem('qt_balance',balance);$('#balance').textContent=balance.toFixed(2);
  const row=document.createElement('div');row.className='orderrow';
  row.innerHTML=`<span>${$('#symbol').value} · ${$('#side').value}</span><span>$${qty.toFixed(2)}</span>`;$('#orders').prepend(row);
};
$('#reset').onclick=()=>{balance=1000;localStorage.setItem('qt_balance',1000);$('#balance').textContent='1000.00';$('#orders').innerHTML=''};
loadMarkets();
setInterval(loadMarkets,10000);
backtest();)+Math.abs(unreal).toFixed(2);
  $('#positionCount').textContent=paperPositions.length;
  $('#positions').innerHTML=paperPositions.length?paperPositions.map((p,i)=>`<div class="orderrow"><span>${p.symbol} · ${p.side}<small class="muted"> 入场 ${p.entry.toFixed(2)} · 数量 ${p.qty}</small></span><b>${i+1}</b></div>`).join(''):'<div class="muted">暂无模拟持仓</div>';
}
$('#balance').textContent=balance.toFixed(2);

async function gate(path){
  const r=await fetch(API+path,{headers:{Accept:'application/json'}});
  if(!r.ok) throw new Error('Gate API '+r.status);
  return r.json();
}

async function loadMarkets(){
  try{
    const rows=await Promise.all(pairs.map(async ([name,symbol])=>{
      const d=await gate(FUTURES+'/tickers?contract='+symbol);
      const t=d[0]||{};
      return {name,symbol,last:+t.last||0,change:+t.change_percentage||0,high:+t.high_24h||0,low:+t.low_24h||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
    }));
    marketData=Object.fromEntries(rows.map(x=>[x.name,x]));
    $('#markets').innerHTML=rows.map(x=>`<div class="market"><strong>${x.name}</strong><span class="${x.change>=0?'up':'down'}">${x.change>=0?'▲':'▼'} ${Math.abs(x.change).toFixed(2)}%</span><div class="price">$ ${x.last.toLocaleString()}</div><span class="muted">Gate USDT 永续 · 资金费率 ${(x.funding*100).toFixed(4)}% · 标记价 ${x.mark.toLocaleString()}</span></div>`).join('');
    status.textContent='Gate 行情已连接 · '+new Date().toLocaleTimeString();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
    console.error(e);
  }
}

function ema(values,n){
  const k=2/(n+1),out=[values[0]];
  for(let i=1;i<values.length;i++) out.push(values[i]*k+out[i-1]*(1-k));
  return out;
}
function rsi(values,n=14){
  const out=Array(values.length).fill(50); let gain=0,loss=0;
  for(let i=1;i<values.length;i++){
    const d=values[i]-values[i-1],g=Math.max(d,0),l=Math.max(-d,0);
    if(i<=n){gain+=g;loss+=l;if(i===n){gain/=n;loss/=n;}}
    else {gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function runStrategy(candles,strategy,lev,fee){
  const close=candles.map(x=>x.close), eFast=ema(close,12), eSlow=ema(close,26), rs=rsi(close,14);
  let cash=+$('#capital').value||1000, pos=0, entry=0, wins=0,trades=0,grossWin=0,grossLoss=0;
  const curve=[cash];
  for(let i=30;i<close.length;i++){
    let sig=0;
    if(strategy==='EMA 趋势') sig=eFast[i]>eSlow[i]?1:-1;
    else if(strategy==='RSI 反转') sig=rs[i]<30?1:rs[i]>70?-1:0;
    else {
      const look=close.slice(Math.max(0,i-20),i), hi=Math.max(...look),lo=Math.min(...look);
      sig=close[i]>hi?1:close[i]<lo?-1:0;
    }
    if(sig && sig!==pos){
      if(pos){
        const pnl=pos*(close[i]-entry)/entry*lev;
        const feeCost=Math.abs((close[i]-entry)/entry)*fee*lev;
        const r=pnl-feeCost;
        cash*=1+r;
        trades++; if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
      }
      pos=sig; entry=close[i];
    }
    curve.push(cash);
  }
  if(pos){
    const last=close[close.length-1],r=pos*(last-entry)/entry*lev-fee*lev;
    cash*=1+r;trades++;if(r>0){wins++;grossWin+=r}else grossLoss+=Math.abs(r);
    curve.push(cash);
  }
  let peak=curve[0],maxDD=0;
  curve.forEach(v=>{peak=Math.max(peak,v);maxDD=Math.max(maxDD,(peak-v)/peak)});
  return {cash,curve,ret:(cash/(+$('#capital').value||1000)-1)*100,win:trades?wins/trades*100:0,dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades};
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'), interval=$('#interval').value;
  const cap=+$('#capital').value||1000,lev=Math.max(1,+$('#leverage').value||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){ contract=await gate(FUTURES+'/contracts/'+symbol); contractCache[symbol]=contract; }
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev);
    const takerFee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    let fundingRate=+contract.funding_rate||0;
    try{
      const fr=await gate(FUTURES+'/funding_rate?contract='+symbol+'&limit=1000');
      if(Array.isArray(fr)&&fr.length) fundingRate=fr.reduce((s,x)=>s+(+x.r||+x.rate||+x.funding_rate||0),0)/fr.length;
    }catch(_){ /* 当前合约资金费率仍可用于参数展示 */ }
    const result=runStrategy(candles,$('#strategy').value,actualLev,takerFee);
    result.fees=cap*actualLev*takerFee*2*Math.max(1,result.trades);
    result.fundingRate=fundingRate;
    result.maintenance=maintenance;
    result.maxLev=maxLev;
    result.approxLiqLong=1/actualLev<=maintenance?0:Math.max(0,1-(1/actualLev-maintenance));
    result.approxLiqShort=1/actualLev<=maintenance?0:1+(1/actualLev-maintenance);
    const stats=$('#stats');
    stats.innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],
      ['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],
      ['交易次数',result.trades],
      ['Taker费率',(takerFee*100).toFixed(3)+'%'],
      ['资金费率',(fundingRate*100).toFixed(4)+'%'],
      ['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>`<div class="stat"><small>${s[0]}</small><b class="${i===0?(result.ret>=0?'up':'down'):''}">${s[1]}</b></div>`).join('');
    draw(result.curve);
    status.textContent='Gate USDT 永续回测完成 · '+candles.length+' 根 · 杠杆 '+actualLev+'x / 上限 '+maxLev+'x · 费率 '+(takerFee*100).toFixed(3)+'% · 资金费率均值 '+(fundingRate*100).toFixed(4)+'%';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke()}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy)});x.stroke();
}
$('#run').onclick=backtest;
window.addEventListener('resize',()=>{if($('#stats').children.length) backtest()});
$('#order').onclick=()=>{
  const qty=+$('#qty').value||0;if(qty<=0)return;
  balance=Math.max(0,balance-qty*.01);localStorage.setItem('qt_balance',balance);$('#balance').textContent=balance.toFixed(2);
  const row=document.createElement('div');row.className='orderrow';
  row.innerHTML=`<span>${$('#symbol').value} · ${$('#side').value}</span><span>$${qty.toFixed(2)}</span>`;$('#orders').prepend(row);
};
$('#reset').onclick=()=>{balance=1000;localStorage.setItem('qt_balance',1000);$('#balance').textContent='1000.00';$('#orders').innerHTML=''};
loadMarkets();
setInterval(loadMarkets,10000);
backtest();