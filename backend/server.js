const http=require('http');
const {URL}=require('url');
const PORT=process.env.PORT||10000;
const OPEN=0.0015;
const FEE=0.001, SLIPPAGE=0.0006;
const state={capital:100,realizedPnl:0,position:null,trades:[],market:[],lastUpdate:0,error:null,scanCount:0};
async function gate(path){const r=await fetch('https://api.gateio.ws/api/v4'+path,{headers:{'User-Agent':'Gate-Arbitrage-Simulator/1.0'}});if(!r.ok)throw Error('Gate API '+r.status);return r.json();}
async function cycle(){
 try{
  state.scanCount++;
  const a=await gate('/spot/tickers'), b=await gate('/futures/usdt/tickers');
  const fm=new Map(b.filter(x=>/^([A-Z0-9]+)_USDT$/.test(x.contract)).map(x=>[x.contract,x]));
  const pairs=a.map(x=>x.currency_pair).filter(symbol=>/^([A-Z0-9]+)_USDT$/.test(symbol)&&fm.has(symbol)&&!/(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/.test(symbol.split('_')[0]));
  const sm=new Map(a.filter(x=>pairs.includes(x.currency_pair)).map(x=>[x.currency_pair,x]));
  state.market=pairs.map(symbol=>{
   const s=sm.get(symbol),f=fm.get(symbol);if(!s||!f)return null;
   const sa=+s.lowest_ask||+s.last,sb=+s.highest_bid||+s.last,fb=+f.highest_bid||+f.last,fa=+f.lowest_ask||+f.last;
   const x=(fb-sa)/sa,y=(sb-fa)/fa,g=Math.max(x,y),net=g-2*FEE-SLIPPAGE;
   return {symbol,spot:+s.last,futures:+f.last,spread:g,net,direction:x>=y?'现货买 + 合约空':'合约多 + 现货卖',funding:+(f.funding_rate||0)};
  }).filter(Boolean).sort((x,y)=>y.net-x.net);
  state.market.forEach(x=>{x.aiDecision=x.net>=OPEN?'AI自动套利':'AI等待';x.aiScore=Math.max(0,Math.min(100,50+x.net*10000));});
  state.lastUpdate=Date.now();state.error=null;
  if(state.position){
   const r=state.market.find(x=>x.symbol===state.position.symbol);
   if(r){
    const pnl=state.position.notional*(state.position.entrySpread-r.spread);
    if(r.net<=0.0002||pnl>state.position.notional*0.0008){
     state.capital+=pnl;state.realizedPnl+=pnl;
     state.trades.unshift({time:new Date().toISOString(),symbol:state.position.symbol,direction:state.position.direction,notional:state.position.notional,entryNet:state.position.entryNet,exitNet:r.net,pnl});
     state.trades=state.trades.slice(0,30);state.position=null;
    }
   }
  }
  if(!state.position&&state.market[0]&&state.market[0].net>=OPEN){
   const r=state.market[0],n=Math.max(5,state.capital*0.9);
   state.position={symbol:r.symbol,direction:r.direction,notional:n,entrySpread:r.spread,entryNet:r.net,openedAt:Date.now()};
  }
 }catch(e){state.error=e.message;}
}
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gate套利模拟器</title><style>*{box-sizing:border-box}body{margin:0;background:#07111f;color:#e8f0fa;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}header{padding:18px 22px;border-bottom:1px solid #1b2b40;display:flex;justify-content:space-between}main{max-width:1200px;margin:auto;padding:18px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.card,.panel{background:#0d1a2b;border:1px solid #1c3048;border-radius:14px}.card{padding:16px}.label{font-size:12px;color:#8da1b8}.value{font-size:24px;font-weight:700;margin-top:7px}.good{color:#6ff29a}.bad{color:#ff7d8a}.panel{margin-top:14px;overflow:hidden}.panel h2{font-size:15px;margin:0;padding:15px 16px;border-bottom:1px solid #1c3048;display:flex;justify-content:space-between;align-items:center}button{border:1px solid #2b4563;background:#12243a;color:#b9c9da;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer}#marketWrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:right;padding:11px 10px;border-bottom:1px solid #17273a}th:first-child,td:first-child{text-align:left}th{color:#8da1b8;font-weight:500}.pos{padding:15px}.tag{font-size:12px;padding:6px 10px;border-radius:99px;background:#12351f;color:#6ff29a}.notice{margin-top:12px;padding:10px 12px;background:#101f31;border-radius:10px;font-size:12px;color:#a9b9ca}@media(max-width:800px){.grid{grid-template-columns:repeat(2,1fr)}table{font-size:11px}}</style></head><body><header><b>Gate 套利模拟交易终端</b><span class="tag">AI自动套利 · 全币种 · 模拟100 USDT</span></header><main><div class="grid"><div class="card"><div class="label">模拟资金</div><div id="capital" class="value">100.00</div></div><div class="card"><div class="label">累计盈亏</div><div id="pnl" class="value">0.0000</div></div><div class="card"><div class="label">状态</div><div id="status" class="value">扫描中</div></div><div class="card"><div class="label">行情更新时间</div><div id="updated" class="value">--</div></div></div><div class="panel"><h2>Gate全币种实时套利 · AI自动决策 <button id="toggleMarkets" onclick="toggleMarkets()">折叠币种</button></h2><div id="marketWrap"><table><thead><tr><th>交易对</th><th>现货</th><th>合约</th><th>毛价差</th><th>扣费后</th><th>资金费率</th><th>AI评分</th><th>AI决策</th></tr></thead><tbody id="markets"></tbody></table></div></div><div class="panel"><h2>当前模拟仓位</h2><div id="position" class="pos">暂无持仓</div></div><div class="panel"><h2>最近模拟成交</h2><table><thead><tr><th>时间</th><th>交易对</th><th>方向</th><th>本金</th><th>入场净价差</th><th>退出净价差</th><th>盈亏</th></tr></thead><tbody id="trades"></tbody></table></div><div id="notice" class="notice">100 USDT模拟盘 · 扫描Gate全部可匹配现货/USDT合约币种 · AI策略自动开平仓 · 不会发送真实订单。</div></main><script>
var marketsOpen=true;function toggleMarkets(){marketsOpen=!marketsOpen;document.getElementById("marketWrap").style.display=marketsOpen?"block":"none";document.getElementById("toggleMarkets").textContent=marketsOpen?"折叠币种":"展开币种";}async function refresh(){try{var s=await (await fetch('/api/state?x='+Date.now())).json();document.getElementById('capital').textContent=s.capital.toFixed(2)+' USDT';var p=document.getElementById('pnl');p.textContent=(s.realizedPnl>=0?'+':'')+s.realizedPnl.toFixed(4)+' USDT';p.className='value '+(s.realizedPnl>=0?'good':'bad');document.getElementById('status').textContent=s.position?'套利持仓中':'实时扫描';document.getElementById('updated').textContent=s.lastUpdate?new Date(s.lastUpdate).toLocaleTimeString():'--';document.getElementById('markets').innerHTML=s.market.map(function(x){return '<tr><td><b>'+x.symbol+'</b></td><td>'+x.spot.toFixed(4)+'</td><td>'+x.futures.toFixed(4)+'</td><td>'+((x.spread)*100).toFixed(3)+'%</td><td class="'+(x.net>=0?'good':'bad')+'">'+(x.net*100).toFixed(3)+'%</td><td>'+(x.funding*100).toFixed(4)+'%</td><td>'+(x.net>=0.0015?'可套利':'等待')+'</td></tr>'}).join('');document.getElementById('position').innerHTML=s.position?'<b>'+s.position.symbol+'</b> · '+s.position.direction+' · 本金 '+s.position.notional.toFixed(2)+' USDT · 入场净价差 '+(s.position.entryNet*100).toFixed(3)+'%':'暂无持仓，正在寻找扣除手续费后的套利机会。';document.getElementById('trades').innerHTML=s.trades.map(function(t){return '<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+t.symbol+'</td><td>'+t.direction+'</td><td>'+t.notional.toFixed(2)+'</td><td>'+((t.entryNet)*100).toFixed(3)+'%</td><td>'+((t.exitNet)*100).toFixed(3)+'%</td><td class="'+(t.pnl>=0?'good':'bad')+'">'+(t.pnl>=0?'+':'')+t.pnl.toFixed(4)+'</td></tr>'}).join('')||'<tr><td colspan="7">暂无成交</td></tr>';document.getElementById('notice').textContent=s.error?'Gate行情暂时获取失败：'+s.error:'实时连接正常 · 100 USDT模拟盘 · 不会产生真实订单';}catch(e){}}refresh();setInterval(refresh,1000);</script></body></html>`;
http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/state'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});return res.end(JSON.stringify(state));}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html)}).listen(PORT,'0.0.0.0',()=>console.log('Gate arbitrage simulator on '+PORT));
cycle();setInterval(cycle,2000);