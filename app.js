const API='https://api.gateio.ws/api/v4';
const BACKEND='https://quant-trading-dashboard-ivx5.onrender.com';
const FUTURES='/futures/usdt';
const WS='wss://fx-ws.gateio.ws/v4/ws/usdt';
let marketWs=null;
let pairs=[['BTC/USDT','BTC_USDT'],['ETH/USDT','ETH_USDT'],['SOL/USDT','SOL_USDT'],['BNB/USDT','BNB_USDT'],['XRP/USDT','XRP_USDT'],['DOGE/USDT','DOGE_USDT'],['ADA/USDT','ADA_USDT'],['AVAX/USDT','AVAX_USDT'],['LINK/USDT','LINK_USDT'],['DOT/USDT','DOT_USDT'],['TRX/USDT','TRX_USDT'],['LTC/USDT','LTC_USDT'],['SUI/USDT','SUI_USDT'],['APT/USDT','APT_USDT'],['PEPE/USDT','PEPE_USDT']];
const $=s=>document.querySelector(s);
const status=$('#dataStatus');
let marketData={};
let contractCache={};
let accountSnapshot=null;
let LIVE_STATUS=false;
let leverageSnapshot=3;
let balance=Number(localStorage.getItem('qt_balance'))||1000;
let paperPositions=JSON.parse(localStorage.getItem('qt_positions')||'[]');

async function discoverPairs(){
  try{
    const contracts=await gate(FUTURES+'/contracts');
    const live=contracts.filter(x=>x.in_delisting===false && x.name && x.name.endsWith('_USDT'));
    const ranked=live.sort((a,b)=>(Number(b.volume_24h_quote)||0)-(Number(a.volume_24h_quote)||0)).slice(0,60);
    if(ranked.length>=15){ pairs=ranked.map(x=>[x.name.replace('_','/'),x.name]); const sel=$('#symbol'); if(sel){ sel.innerHTML=pairs.slice(0,60).map(x=>'<option>'+x[0]+'</option>').join(''); } }
  }catch{}
}
function connectMarketWs(){
  try{
    marketWs=new WebSocket(WS);
    marketWs.onopen=()=>{
      marketWs.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel:'futures.tickers',event:'subscribe',payload:pairs.map(x=>x[1])}));
    };
    marketWs.onmessage=e=>{
      try{
        const m=JSON.parse(e.data); if(m.event!=='update'||!Array.isArray(m.result)) return;
        m.result.forEach(t=>{
          const pair=pairs.find(x=>x[1]===t.contract); if(!pair) return;
          marketData[pair[0]]={name:pair[0],symbol:pair[1],last:+t.last||0,change:+t.change_percentage||0,funding:+t.funding_rate||0,mark:+t.mark_price||0};
        });
        renderMarkets(); renderAccount();
        status.textContent='Gate 实时行情 · WebSocket · '+new Date().toLocaleTimeString();
      }catch{}
    };
    marketWs.onclose=()=>setTimeout(connectMarketWs,2000);
    marketWs.onerror=()=>{try{marketWs.close()}catch{}};
  }catch{setTimeout(connectMarketWs,2000)}
}
function renderMarkets(){
  const rows=Object.values(marketData).filter(x=>x.last);
  if(!rows.length) return;
  $('#markets').innerHTML=rows.map(x=>'<div class="market"><strong>'+x.name+'</strong><span class="'+(x.change>=0?'up':'down')+'">'+(x.change>=0?'▲':'▼')+' '+Math.abs(x.change).toFixed(2)+'%</span><div class="price">$ '+x.last.toLocaleString()+'</div><span class="muted">Gate USDT 永续 · 资金费率 '+(x.funding*100).toFixed(4)+'% · 标记价 '+x.mark.toLocaleString()+'</span></div>').join('');
}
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

function savePaper(){
  localStorage.setItem('qt_balance',String(balance));
  localStorage.setItem('qt_positions',JSON.stringify(paperPositions));
}
function renderAccount(){
  $('#balance').textContent=balance.toFixed(2);
  $('#paperBalance').textContent='$'+balance.toFixed(2);
  const used=paperPositions.reduce((s,p)=>s+(Number(p.margin)||0),0);
  let unreal=0;
  paperPositions.forEach(p=>{
    const m=marketData[p.symbol];
    if(!m||!p.entry) return;
    const move=p.side==='做多'?(m.mark-p.entry)/p.entry:(p.entry-m.mark)/p.entry;
    unreal+=move*(Number(p.margin)||0)*(Number(p.leverage)||3);
  });
  $('#marginUsed').textContent='$'+used.toFixed(2);
  $('#unrealized').textContent=(unreal>=0?'+':'')+'$'+unreal.toFixed(2);
  $('#positionCount').textContent=paperPositions.length;
  $('#positions').innerHTML=paperPositions.length
    ?paperPositions.map((p,i)=>'<div class="orderrow"><span>'+p.symbol+' · '+p.side+'<small class="muted"> 入场 '+Number(p.entry).toFixed(2)+' · 杠杆 '+p.leverage+'x</small></span><b>#'+(i+1)+'</b></div>').join('')
    :'<div class="muted">暂无模拟持仓</div>';
}

async function loadPrivateAccount(){
  try{
    const [account,positions,orders]=await Promise.all([
      backend('/api/gate/account'),backend('/api/gate/positions'),backend('/api/gate/orders')
    ]);
    if(!account.ok||!positions.ok) throw new Error('Gate 私有 API 返回错误');
    accountSnapshot={account:account.data,positions:positions.data,orders:orders.data};
    const available=Number(account.data.available)||Number(account.data.total)||0;
    const posCount=Array.isArray(positions.data)?positions.data.filter(p=>Number(p.size||0)!==0).length:0;
    $('#accountStatus').textContent='Gate 私有账户已连接 · 可用 '+available.toFixed(2)+' USDT · 实盘 '+(LIVE_STATUS?'开启':'关闭');
    $('#positionCount').textContent=posCount;
  }catch(e){
    accountSnapshot=null;
    $('#accountStatus').textContent='Gate 私有账户读取失败 · 模拟交易仍可使用';
  }
}
async function loadBackendStatus(){
  try{
    const d=await backend('/api/health');
    LIVE_STATUS=Boolean(d.liveTrading);
    $('#accountStatus').textContent=d.configured
      ?'Gate 私有账户后端已配置 · 真实交易 '+(d.liveTrading?'开启':'关闭')
      :'后端已连接 · Gate 私有账户尚未配置 · 真实交易关闭';
    if(d.configured) loadPrivateAccount();
  }catch(e){
    LIVE_STATUS=false;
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
    renderMarkets();
    status.textContent='Gate 行情已连接 · WebSocket实时推送';
    renderAccount();
  }catch(e){
    status.textContent='Gate 行情连接失败，请检查网络/CORS';
  }
}
async function scanQuant(){
  const candidates=Object.values(marketData).filter(x=>x.last).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change)).slice(0,12);
  const results=[];
  for(const m of candidates){
    try{
      const data=await gate(FUTURES+'/candlesticks?contract='+m.symbol+'&interval=1h&limit=120');
      const cs=data.map(x=>({t:+x.t,close:+x.c})).sort((a,b)=>a.t-b.t);
      const closes=cs.map(x=>x.close); if(closes.length<60) continue;
      const fast=ema(closes,12),slow=ema(closes,26),rs=rsi(closes,14);
      const macd=fast.at(-1)-slow.at(-1), macdPrev=fast.at(-2)-slow.at(-2);
      const ret24=(closes.at(-1)/closes.at(-25)-1)*100;
      let score=0;
      score+=(fast.at(-1)>slow.at(-1)?2:-2);
      score+=(rs.at(-1)>50?1:rs.at(-1)<50?-1:0);
      score+=(macd>0?1:-1); score+=(macd>macdPrev?1:-1);
      score+=(ret24>0?1:-1);
      score+=(Number(m.funding)>0.0005?-0.5:Number(m.funding)<-0.0005?0.5:0);
      const side=score>=3?'LONG':score<=-3?'SHORT':'WAIT';
      results.push({...m,score,side,rsi:rs.at(-1),momentum:ret24,macd});
    }catch{}
  }
  results.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));
  const longs=results.filter(x=>x.side==='LONG').length, shorts=results.filter(x=>x.side==='SHORT').length;
  $('#scanCount').textContent=results.length;$('#longCount').textContent=longs;$('#shortCount').textContent=shorts;$('#scanTime').textContent=new Date().toLocaleTimeString();
  $('#signals').innerHTML=results.map(x=>'<div class="signal '+(x.side==='LONG'?'long':x.side==='SHORT'?'short':'neutral')+'"><strong>'+x.name+'</strong><span class="score">'+(x.side==='LONG'?'做多':x.side==='SHORT'?'做空':'观望')+' · '+x.score.toFixed(1)+'</span><small>RSI '+x.rsi.toFixed(1)+' · 动量 '+x.momentum.toFixed(2)+'%</small><small>资金费 '+(x.funding*100).toFixed(4)+'%</small></div>').join('')||'<div class="muted">暂无信号</div>';
  return results;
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
    else{gain=(gain*(n-1)+g)/n;loss=(loss*(n-1)+l)/n;}
    out[i]=loss===0?100:100-100/(1+gain/loss);
  }
  return out;
}
function strategySignal(i,close,ef,es,rs,strategy){
  if(strategy==='EMA 趋势') return ef[i]>es[i]?1:-1;
  if(strategy==='RSI 反转') return rs[i]<30?1:rs[i]>70?-1:0;
  const look=close.slice(Math.max(0,i-20),i);
  const hi=Math.max(...look),lo=Math.min(...look);
  return close[i]>hi?1:close[i]<lo?-1:0;
}
function runStrategy(candles,strategy,lev,fee,fundingRate){
  const close=candles.map(x=>x.close),ef=ema(close,12),es=ema(close,26),rs=rsi(close,14);
  const start=Number($('#capital').value)||1000;
  let equity=start,peak=equity,maxDD=0,pos=0,entry=0,entryTime=0,margin=0;
  let wins=0,trades=0,grossWin=0,grossLoss=0,totalFees=0,totalFunding=0,totalSlippage=0;
  const curve=[equity];
  const marginPct=0.10, slippage=0.0005;
  const settle=(exit,exitTime)=>{
    if(!pos) return;
    const notional=margin*lev;
    const priceReturn=pos*(exit-entry)/entry;
    const pnl=notional*priceReturn;
    const turnover=notional*2;
    const feeCost=turnover*fee;
    const slipCost=turnover*slippage;
    const hours=Math.max(0,(exitTime-entryTime)/3600);
    const fundingCost=notional*Math.abs(fundingRate)*(hours/8);
    const net=pnl-feeCost-slipCost-(pos>0?fundingCost:-fundingCost);
    equity=Math.max(0,equity+net);
    totalFees+=feeCost; totalSlippage+=slipCost; totalFunding+=pos>0?fundingCost:-fundingCost;
    trades++;
    if(net>0){wins++;grossWin+=net}else grossLoss+=Math.abs(net);
    pos=0;entry=0;margin=0;
  };
  for(let i=30;i<candles.length-1;i++){
    const sig=strategySignal(i,close,ef,es,rs,strategy);
    if(sig&&sig!==pos){
      if(pos) settle(candles[i+1].open,candles[i+1].t);
      if(equity<=0) break;
      pos=sig;entry=candles[i+1].open;entryTime=candles[i+1].t;
      margin=equity*marginPct;
    }
    peak=Math.max(peak,equity);maxDD=Math.max(maxDD,(peak-equity)/peak);
    curve.push(equity);
  }
  if(pos) settle(candles.at(-1).close,candles.at(-1).t);
  curve.push(equity);
  return {
    cash:equity,curve,ret:(equity/start-1)*100,win:trades?wins/trades*100:0,
    dd:maxDD*100,pf:grossLoss?grossWin/grossLoss:0,trades,
    totalFees,totalFunding,totalSlippage,marginPct,slippage
  };
}
async function backtest(){
  const symbol=$('#symbol').value.replace('/','_'),interval=$('#interval').value;
  const lev=Math.max(1,Number($('#leverage').value)||1);
  status.textContent='正在从 Gate 加载 '+$('#symbol').value+' '+interval+' 历史 K 线…';
  try{
    const data=await gate(FUTURES+'/candlesticks?contract='+symbol+'&interval='+interval+'&limit=1000');
    const candles=data.map(x=>({t:+x.t,volume:+x.v||0,close:+x.c,high:+x.h,low:+x.l,open:+x.o})).sort((a,b)=>a.t-b.t);
    if(candles.length<50) throw new Error('K线数量不足');
    let contract=contractCache[symbol];
    if(!contract){contract=await gate(FUTURES+'/contracts/'+symbol);contractCache[symbol]=contract;}
    const maxLev=Math.max(1,+contract.leverage_max||20);
    const actualLev=Math.min(lev,maxLev); leverageSnapshot=actualLev;
    const fee=+contract.taker_fee_rate||0.0006;
    const maintenance=+contract.maintenance_rate||0.005;
    const funding=Number(marketData[$('#symbol').value]?.funding)||Number(contract.funding_rate)||0;
    const result=runStrategy(candles,$('#strategy').value,actualLev,fee,funding);
    $('#stats').innerHTML=[
      ['总收益',(result.ret>=0?'+':'')+result.ret.toFixed(2)+'%'],
      ['胜率',result.win.toFixed(1)+'%'],['最大回撤','-'+result.dd.toFixed(2)+'%'],
      ['Profit Factor',result.pf.toFixed(2)],['交易次数',result.trades],
      ['手续费','-$'+result.totalFees.toFixed(2)],['滑点成本','-$'+result.totalSlippage.toFixed(2)],
      ['资金费估算',(result.totalFunding>=0?'-':'')+'$'+Math.abs(result.totalFunding).toFixed(2)],
      ['Taker费率',(fee*100).toFixed(3)+'%'],['维持保证金',(maintenance*100).toFixed(2)+'%']
    ].map((s,i)=>'<div class="stat"><small>'+s[0]+'</small><b class="'+(i===0?(result.ret>=0?'up':'down'):'')+'">'+s[1]+'</b></div>').join('');
    draw(result.curve);
    status.textContent='回测完成 · '+candles.length+' 根 · '+actualLev+'x · 每笔保证金 10% · 已计手续费/滑点/资金费估算';
  }catch(e){
    status.textContent='回测失败：'+e.message;
    $('#stats').innerHTML='<div class="stat"><small>数据状态</small><b class="down">无法读取 Gate K线</b></div>';
  }
}
function draw(p){
  const c=$('#chart'),r=c.getBoundingClientRect(),d=devicePixelRatio||1;
  c.width=r.width*d;c.height=r.height*d;
  const x=c.getContext('2d');x.setTransform(d,0,0,d,0,0);
  const w=r.width,h=r.height,min=Math.min(...p),max=Math.max(...p);
  x.strokeStyle='#52627f';x.lineWidth=1;
  for(let i=1;i<5;i++){x.beginPath();x.moveTo(0,i*h/5);x.lineTo(w,i*h/5);x.stroke();}
  x.strokeStyle='#68e0bd';x.lineWidth=2;x.beginPath();
  p.forEach((v,i)=>{const xx=i*(w-20)/(p.length-1)+10,yy=h-10-(v-min)/(max-min||1)*(h-30);i?x.lineTo(xx,yy):x.moveTo(xx,yy);});
  x.stroke();
}
function checkPaperRisk(){
  let changed=false;
  paperPositions=paperPositions.filter(p=>{
    const m=marketData[p.symbol]; if(!m) return true;
    const entry=Number(p.entry)||0;
    const move=p.side==='做多'?(m.mark-entry)/entry:(entry-m.mark)/entry;
    const sl=Number(p.stopLoss)||0,tp=Number(p.takeProfit)||0;
    const hitSL=sl>0&&move<=-sl/100,hitTP=tp>0&&move>=tp/100;
    if(hitSL||hitTP){
      const pnl=move*(Number(p.margin)||0)*(Number(p.leverage)||3);
      balance+=Number(p.margin)||0; balance+=pnl; changed=true;
      const row=document.createElement('div');row.className='orderrow';
      row.innerHTML='<span>'+p.symbol+' · '+(hitTP?'止盈':'止损')+'</span><b>'+(pnl>=0?'+':'')+'$'+pnl.toFixed(2)+'</b>';
      $('#orders').prepend(row);return false;
    }
    return true;
  });
  if(changed){savePaper();renderAccount();}
}
$('#run').onclick=backtest;
$('#symbol').onchange=()=>{if($('#symbol').value) backtest();};
$('#order').onclick=()=>{
  const qty=Number($('#qty').value)||0;if(qty<=0)return;
  const symbol=$('#symbol').value,m=marketData[symbol],entry=m?.mark||m?.last||0;
  if(!entry)return;
  const lev=Math.max(1,leverageSnapshot||1),margin=qty*0.01;
  if(margin>balance||margin>balance*0.10){alert('超过模拟风控：单笔保证金最多为账户余额的 10%');return;}
  const position={symbol,side:$('#side').value,qty,entry,margin,leverage:lev,stopLoss:Number($('#sl').value)||0,takeProfit:Number($('#tp').value)||0,openedAt:Date.now()};
  paperPositions.push(position);balance-=margin;savePaper();
  const row=document.createElement('div');row.className='orderrow';
  row.innerHTML='<span>'+symbol+' · '+position.side+' · '+lev+'x</span><span>$'+qty.toFixed(2)+'</span>';
  $('#orders').prepend(row);renderAccount();
};
$('#reset').onclick=()=>{
  balance=1000;paperPositions=[];savePaper();$('#orders').innerHTML='';renderAccount();
};
window.addEventListener('resize',()=>{if($('#stats').children.length)backtest();});
discoverPairs().then(()=>{loadMarkets();connectMarketWs();});loadBackendStatus();backtest();scanQuant();
setInterval(loadBackendStatus,30000);\nsetInterval(scanQuant,60000);\n$('#scan').onclick=scanQuant;
setInterval(()=>{if(LIVE_STATUS)loadPrivateAccount();},15000);
setInterval(()=>{renderAccount();checkPaperRisk();},2000);
