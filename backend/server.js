const http=require('http');
const crypto=require('crypto');
const {URL}=require('url');
const WebSocket=require('ws');

const PORT=process.env.PORT||10000;
const OPEN=0.0015;
const FEE=0.001;
const SLIPPAGE=0.0006;
const state={totalCapital:100,arbitrageCapital:100,spotCapital:50,futuresCapital:50,realizedPnl:0,position:null,trades:[],market:[],lastUpdate:0,error:null,scanCount:0,wsConnected:false,wsLastUpdate:0,autoArbitrage:false,accountConnected:false};

const spotBook=new Map();
const futuresBook=new Map();
let spotWS=null,futuresWS=null;
let wsKey='';
let reconnectTimer=null;
let gateCredentials=null;

function isTradableUSDT(symbol){
  return typeof symbol==='string' &&
    /^([A-Z0-9]+)_USDT$/.test(symbol) &&
    !/(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/.test(symbol.split('_')[0]);
}

function num(v){
  const n=Number(v);
  return Number.isFinite(n)?n:0;
}

function rebuildMarket(){
  // Gate现货/USDT合约统一按币种配对；即使某一侧暂时没有盘口，也先把币种显示出来，
  // 这样第二页不会因为单个字段缺失而整张表为空。真正套利只对两边都有价格的币种计算。
  const symbols=[...new Set([
    ...spotBook.keys(),
    ...futuresBook.keys()
  ])].filter(isTradableUSDT);

  state.market=symbols.map(symbol=>{
    const s=spotBook.get(symbol)||{}, f=futuresBook.get(symbol)||{};
    const sa=num(s.lowest_ask)||num(s.ask)||num(s.last);
    const sb=num(s.highest_bid)||num(s.bid)||num(s.last);
    const fa=num(f.lowest_ask)||num(f.ask)||num(f.last);
    const fb=num(f.highest_bid)||num(f.bid)||num(f.last);
    const spotPrice=num(s.last)||((sa+sb)/2);
    const futuresPrice=num(f.last)||((fa+fb)/2);

    let gross=0,net=0,direction='等待双边行情';
    if(sa&&sb&&fa&&fb){
      const x=(fb-sa)/sa;
      const y=(sb-fa)/fa;
      gross=Math.max(x,y);
      net=gross-2*FEE-SLIPPAGE;
      direction=x>=y?'现货买 + 合约空':'合约多 + 现货卖';
    }

    const volume=num(f.volume_24h_quote)||num(f.volume_24h)||num(s.quote_volume);
    const urgency=fundingNext?Math.max(0,1-Math.max(0,fundingNext*1000-Date.now())/(8*3600*1000)):0;
    const profitPriority=net>0?1:0;
    const valueScore=net>0?(net*Math.log10(1+Math.max(0,volume))*(1+urgency*0.75)):0;
    const priorityScore=profitPriority*100000+urgency*1000+valueScore*100000;
    const rawNext=num(f.funding_next_apply)||num(f.next_funding_time);
    const fundingNext=rawNext>100000000000?Math.floor(rawNext/1000):rawNext;

    let aiDecision='等待行情';
    if(net>=OPEN) aiDecision='高价值套利';
    else if(net>=0.001) aiDecision='关注机会';
    else if(sa&&fa) aiDecision='机会不足';

    return {
      symbol,
      spot:spotPrice,
      futures:futuresPrice,
      spread:gross,
      net,
      direction,
      funding:num(f.funding_rate)||num(f.fundingRate),
      fundingNext,
      valueScore,
      urgency,
      priorityScore,
      aiDecision,
      updatedAt:Date.now()
    };
  }).sort((a,b)=>b.priorityScore-a.priorityScore||b.valueScore-a.valueScore||b.net-a.net||a.symbol.localeCompare(b.symbol));

  state.lastUpdate=Date.now();
}

function considerTrade(){
  if(state.position){
    const r=state.market.find(x=>x.symbol===state.position.symbol);
    if(r){
      const pnl=state.position.notional*(state.position.entrySpread-r.spread);
      if(r.net<=0.0002||pnl>state.position.notional*0.0008){
        state.arbitrageCapital+=pnl;
        state.totalCapital+=pnl;
        state.realizedPnl+=pnl;
        state.trades.unshift({time:new Date().toISOString(),symbol:state.position.symbol,direction:state.position.direction,notional:state.position.notional,entryNet:state.position.entryNet,exitNet:r.net,pnl});
        state.trades=state.trades.slice(0,30);
        state.position=null;
      }
    }
  }
  if(!state.position&&state.market[0]&&state.market[0].net>=OPEN){
    const r=state.market[0];
    const n=Math.max(5,Math.min(state.spotCapital,state.futuresCapital));
    if(state.arbitrageCapital>=5){
      state.position={symbol:r.symbol,direction:r.direction,notional:n,entrySpread:r.spread,entryNet:r.net,openedAt:Date.now()};
    }
  }
}

function closeSockets(){
  if(spotWS)try{spotWS.close()}catch(e){}
  if(futuresWS)try{futuresWS.close()}catch(e){}
  spotWS=futuresWS=null;
  state.wsConnected=false;
}

function chunks(arr,size){
  const out=[];
  for(let i=0;i<arr.length;i+=size)out.push(arr.slice(i,i+size));
  return out;
}

function subscribe(ws,channel,symbols){
  if(!ws||ws.readyState!==WebSocket.OPEN||!symbols.length)return;
  for(const part of chunks(symbols,100)){
    ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel,event:'subscribe',payload:part}));
  }
}

function connectGateWS(){
  const symbols=state.market.map(x=>x.symbol);
  const key=symbols.join(',');
  if(!symbols.length)return;
  if(key===wsKey&&spotWS&&futuresWS)return;
  wsKey=key;
  closeSockets();

  const connect=(url,channel,kind)=>{
    const ws=new WebSocket(url,{headers:{timeUnit:'microsecond'}});
    ws.on('open',()=>{
      const list=symbols.slice();
      subscribe(ws,channel,list);
      state.wsConnected=!!(spotWS&&futuresWS&&spotWS.readyState===WebSocket.OPEN&&futuresWS.readyState===WebSocket.OPEN);
    });
    ws.on('message',raw=>{
      try{
        const m=JSON.parse(raw.toString());
        if(m.error){state.error='Gate WebSocket: '+(m.error.message||JSON.stringify(m.error));return;}
        if(m.event!=='update'||!m.result)return;
        const rows=Array.isArray(m.result)?m.result:[m.result];
        for(const r of rows){
          const symbol=r.currency_pair||r.contract||r.s;
          if(!symbol)return;
          if(kind==='spot'){
            const old=spotBook.get(symbol)||{};
            spotBook.set(symbol,{...old,lowest_ask:num(r.a)||old.lowest_ask,highest_bid:num(r.b)||old.highest_bid,last:old.last||((num(r.a)+num(r.b))/2),currency_pair:symbol,wsTime:r.t||m.time_ms});
          }else{
            const old=futuresBook.get(symbol)||{};
            futuresBook.set(symbol,{...old,lowest_ask:num(r.a)||old.lowest_ask,highest_bid:num(r.b)||old.highest_bid,last:old.last||((num(r.a)+num(r.b))/2),contract:symbol,wsTime:r.t||m.time_ms});
          }
        }
        rebuildMarket();
        considerTrade();
        state.wsLastUpdate=Date.now();
        state.error=null;
      }catch(e){state.error='Gate WebSocket解析失败: '+e.message;}
    });
    ws.on('close',()=>{
      if(ws===spotWS||ws===futuresWS){
        state.wsConnected=false;
        clearTimeout(reconnectTimer);
        reconnectTimer=setTimeout(()=>{wsKey='';connectGateWS()},1500);
      }
    });
    ws.on('error',err=>{
      state.wsConnected=false;
      state.error='Gate WebSocket连接失败: '+(err.message||'unknown');
    });
    return ws;
  };

  spotWS=connect('wss://api.gateio.ws/ws/v4/','spot.book_ticker','spot');
  futuresWS=connect('wss://fx-ws.gateio.ws/v4/ws/usdt','futures.book_ticker','futures');
}

async function gatePrivate(path,method='GET',body=''){if(!gateCredentials)throw Error('请先连接Gate API');const timestamp=Math.floor(Date.now()/1000).toString();const query='';const bodyHash=crypto.createHash('sha512').update(body).digest('hex');const signPath='/api/v4'+path;const signText=method+'\\n'+signPath+'\\n'+query+'\\n'+bodyHash+'\\n'+timestamp;const sign=crypto.createHmac('sha512',gateCredentials.secret).update(signText).digest('hex');const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);try{const r=await fetch('https://api.gateio.ws/api/v4'+path,{method,headers:{'Accept':'application/json','Content-Type':'application/json','KEY':gateCredentials.key,'Timestamp':timestamp,'SIGN':sign},body:method==='GET'?undefined:body,signal:controller.signal});const txt=await r.text();if(!r.ok)throw Error('Gate '+r.status+' '+txt.slice(0,180));return JSON.parse(txt);}finally{clearTimeout(timer)}}

async function gate(path,retries=2){
  let lastErr=null;
  for(let attempt=0;attempt<=retries;attempt++){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),12000);
    try{
      const r=await fetch('https://api.gateio.ws/api/v4'+path,{
        headers:{'Accept':'application/json','User-Agent':'Mozilla/5.0 Gate-Arbitrage-Simulator/1.0'},
        signal:controller.signal
      });
      const body=await r.text();
      if(!r.ok)throw Error('Gate API '+r.status+' '+body.slice(0,180));
      const data=JSON.parse(body);
      return data;
    }catch(e){
      lastErr=e;
      if(attempt<retries)await new Promise(r=>setTimeout(r,500*(attempt+1)));
    }finally{clearTimeout(timer);}
  }
  throw lastErr||Error('Gate API请求失败');
}

async function cycle(){
  try{
    state.scanCount++;
    const [spot,futures]=await Promise.all([gate('/spot/tickers'),gate('/futures/usdt/tickers')]);
    if(!Array.isArray(spot)||!Array.isArray(futures))throw Error('Gate API数据格式异常');
    for(const x of spot){
      if(x.currency_pair&&isTradableUSDT(x.currency_pair))spotBook.set(x.currency_pair,x);
    }
    for(const x of futures){
      if(x.contract&&isTradableUSDT(x.contract))futuresBook.set(x.contract,x);
    }
    rebuildMarket();
    if(state.market.length)connectGateWS();
    considerTrade();
    state.error=null;
  }catch(e){
    state.error=(e&&e.name==='AbortError')?'Gate API请求超时':(e&&e.message)||'Gate行情请求失败';
    // REST短暂失败时保留上一次行情，不清空币种列表；WebSocket继续提供实时更新。
    if(state.market.length)connectGateWS();
  }
}

const html="<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Gate套利模拟器</title><style>*{box-sizing:border-box}body{margin:0;background:#07111f;color:#e8f0fa;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;padding-bottom:78px}header{padding:16px 18px;border-bottom:1px solid #1b2b40;display:flex;justify-content:space-between;gap:12px;align-items:center;position:sticky;top:0;background:#07111fee;backdrop-filter:blur(12px);z-index:5}main{max-width:1200px;margin:auto;padding:16px}.page{display:none}.page.active{display:block}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.card,.panel{background:#0d1a2b;border:1px solid #1c3048;border-radius:14px}.card{padding:14px}.label{font-size:12px;color:#8da1b8}.value{font-size:22px;font-weight:700;margin-top:6px}.good{color:#6ff29a}.bad{color:#ff7d8a}.panel{margin-top:12px;overflow:hidden}.panel h2{font-size:15px;margin:0;padding:13px 15px;border-bottom:1px solid #1c3048;display:flex;justify-content:space-between;align-items:center}button{border:1px solid #2b4563;background:#12243a;color:#b9c9da;border-radius:8px;padding:7px 10px;font-size:12px;cursor:pointer}.pos{padding:14px}.tag{font-size:11px;padding:6px 9px;border-radius:99px;background:#12351f;color:#6ff29a;white-space:nowrap}#marketWrap{overflow:auto}.collapsed{display:none}table{width:100%;border-collapse:collapse;font-size:12px}th,td{text-align:right;padding:10px 8px;border-bottom:1px solid #17273a;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{color:#8da1b8;font-weight:500}.nav{position:fixed;bottom:0;left:0;right:0;height:68px;background:#0a1727f5;border-top:1px solid #20344d;backdrop-filter:blur(12px);display:grid;grid-template-columns:repeat(4,1fr);z-index:10}.nav button{border:0;border-radius:0;background:transparent;font-size:12px;color:#8094aa}.nav button.active{color:#fff;background:#11263d}.navIcon{display:block;font-size:18px;margin-bottom:2px}.empty{min-height:55vh;display:flex;align-items:center;justify-content:center;color:#6f8399;text-align:center}.sub{font-size:12px;color:#71859a;margin-top:5px}@media(max-width:800px){.grid{grid-template-columns:repeat(2,1fr)}header b{font-size:14px}table{font-size:11px}}</style></head><body><header><b>Gate 套利模拟交易终端</b><span class=\"tag\">AI自动套利 · 模拟盘</span></header><main><section id=\"page1\" class=\"page active\"><div class=\"grid\"><div class=\"card\"><div class=\"label\">Gate总资金</div><div id=\"totalCapital\" class=\"value\">未连接</div><div id=\"accountSub\" class=\"sub\">连接API后显示</div></div><div class=\"card\"><div class=\"label\">现货50%</div><div id=\"spotCapital\" class=\"value\">50.00</div></div><div class=\"card\"><div class=\"label\">合约50%</div><div id=\"futuresCapital\" class=\"value\">50.00</div></div><div class=\"card\"><div class=\"label\">自动套利</div><div id=\"status\" class=\"value\">已关闭</div></div></div><div class=\"panel\"><h2>自动套利 <button id=\"autoBtn\" onclick=\"toggleAuto()\">开启自动套利</button></h2><div id=\"position\" class=\"pos\">关闭状态：不执行新套利。开启后按扫描结果执行模拟套利。</div></div><div class=\"panel\"><h2>资金账户设置</h2><div class=\"pos\"><input id=\"capitalInput\" type=\"number\" min=\"0\" step=\"1\" value=\"100\" style=\"width:140px;padding:8px;border-radius:8px;border:1px solid #2b4563;background:#081525;color:#fff\"><button onclick=\"resetCapital()\">重置总账户100 USDT</button><button onclick=\"setArbCapital()\">设置套利账户</button><span id=\"capitalMsg\" class=\"sub\"></span></div></div><div class=\"panel\"><h2>最近模拟成交</h2><table><thead><tr><th>时间</th><th>交易对</th><th>方向</th><th>本金</th><th>入场净价差</th><th>退出净价差</th><th>盈亏</th></tr></thead><tbody id=\"trades\"></tbody></table></div><div id=\"notice\" class=\"panel\"><div class=\"pos sub\">100 USDT模拟盘 · 自动扫描Gate · 不会发送真实订单。</div></div></section><section id=\"page2\" class=\"page\"><div class=\"panel\"><h2>Gate API连接</h2><div class=\"pos\"><div class=\"sub\">APIv4 Key（不是旧版 APIv2 Key）</div><input id=\"gateKey\" type=\"password\" placeholder=\"Gate API Key\" autocomplete=\"off\" style=\"width:100%;margin-top:6px;padding:10px;border-radius:8px;border:1px solid #2b4563;background:#081525;color:#fff\"><div class=\"sub\" style=\"margin-top:10px\">API Secret</div><input id=\"gateSecret\" type=\"password\" placeholder=\"Gate API Secret\" autocomplete=\"off\" style=\"width:100%;margin-top:6px;padding:10px;border-radius:8px;border:1px solid #2b4563;background:#081525;color:#fff\"><button style=\"margin-top:12px\" onclick=\"connectGate()\">连接Gate账户</button><div id=\"apiMsg\" class=\"sub\" style=\"margin-top:8px\">请使用 Gate「APIv4 Keys」生成的 Key/Secret。只验证账户，不会自动下单。</div></div></div><div class=\"panel\"><h2>账户状态</h2><div class=\"pos sub\">Gate账户：<span id=\"apiStatus\">未连接</span><br>真实余额：当前版本不读取真实余额。<br>真实下单：关闭。</div></div></section><section id=\"page3\" class=\"page\"><div class=\"panel\"><h2>全币种套利扫描</h2><div class=\"pos sub\">扫描所有可匹配现货/USDT合约；盈利机会优先，临近资金费率时间提高优先级；重叠时按套利价值和机会大小排序。</div></div><div class=\"grid\"><div class=\"card\"><div class=\"label\">发现机会</div><div id=\"oppCount\" class=\"value\">0</div></div><div class=\"card\"><div class=\"label\">盈利机会</div><div id=\"profitCount\" class=\"value good\">0</div></div><div class=\"card\"><div class=\"label\">今日模拟收益</div><div id=\"monitorPnl\" class=\"value\">0.0000</div></div><div class=\"card\"><div class=\"label\">扫描次数</div><div id=\"monitorScans\" class=\"value\">0</div></div></div><div class=\"panel\"><h2>套利机会监控</h2><div id=\"opportunities\"></div></div><div class=\"panel\"><h2>执行记录</h2><table><thead><tr><th>时间</th><th>币种</th><th>方向</th><th>本金</th><th>净价差</th><th>盈亏</th></tr></thead><tbody id=\"monitorTrades\"></tbody></table></div></section><section id=\"page4\" class=\"page\"><div class=\"panel\"><h2>账户与系统</h2><div class=\"pos\"><b>Gate账户连接</b><div class=\"sub\">当前版本继续使用已有的后端行情连接；API密钥不写入前端页面。</div><div class=\"sub\" style=\"margin-top:10px\">行情：<span id=\"sysWs\">检查中</span>　·　服务：<span id=\"sysHealth\">运行中</span></div></div></div><div class=\"panel\"><h2>套利规则</h2><div class=\"pos sub\">全币种持续扫描；盈利机会优先；临近资金费率时间提高优先级；重叠机会按套利价值和机会大小排序；下单前必须重新检查价差、手续费、滑点与可成交量。</div></div><div class=\"panel\"><h2>安全状态</h2><div class=\"pos sub\">当前网站为模拟盘，不发送真实订单。以后接入实盘时，建议把真实下单作为独立开关，并默认关闭。</div></div></section></main><nav class=\"nav\"><button class=\"active\" onclick=\"showPage(1,this)\"><span class=\"navIcon\">⇄</span>交易</button><button onclick=\"showPage(2,this)\"><span class=\"navIcon\">⚿</span>Gate API</button><button onclick=\"showPage(3,this)\"><span class=\"navIcon\">◈</span>全币扫描</button><button onclick=\"showPage(4,this)\"><span class=\"navIcon\">＋</span>监控</button></nav><script>var marketsOpen=true;function showPage(n,el){document.querySelectorAll('.page').forEach(function(x){x.classList.remove('active')});document.getElementById('page'+n).classList.add('active');document.querySelectorAll('.nav button').forEach(function(x){x.classList.remove('active')});el.classList.add('active')}function toggleMarkets(){marketsOpen=!marketsOpen;document.getElementById('marketWrap').classList.toggle('collapsed',!marketsOpen);document.getElementById('toggleMarkets').textContent=marketsOpen?'折叠币种':'展开币种'}function toggleAuto(){fetch('/api/auto?enabled='+(document.getElementById('status').textContent==='已关闭'),{method:'POST'}).then(refresh)}async function connectGate(){var key=document.getElementById('gateKey').value.trim(),secret=document.getElementById('gateSecret').value.trim(),m=document.getElementById('apiMsg');if(!key||!secret){m.textContent='请先填写Key和Secret';return}m.textContent='正在验证Gate API…';try{var r=await fetch('/api/connect-gate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:key,secret:secret})});var d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'连接失败');m.textContent='连接成功，已读取USDT可用余额：'+Number(d.totalCapital).toFixed(2)+' USDT';document.getElementById('apiStatus').textContent='已连接';refresh()}catch(e){m.textContent='连接失败：'+e.message}}async function resetCapital(){await fetch('/api/reset',{method:'POST'});refresh()}async function setArbCapital(){var n=Number(document.getElementById('capitalInput').value);if(n>0){await fetch('/api/arbitrage-capital?value='+n,{method:'POST'});document.getElementById('capitalMsg').textContent='套利账户已设置为 '+n+' USDT';refresh()}}async function refresh(){try{var s=await (await fetch('/api/state?x='+Date.now())).json();document.getElementById('totalCapital').textContent=s.accountConnected?s.totalCapital.toFixed(2)+' USDT':'未连接';document.getElementById('accountSub').textContent=s.accountConnected?'Gate真实账户已连接':'Gate真实账户未连接';document.getElementById('spotCapital').textContent=s.spotCapital.toFixed(2)+' USDT';document.getElementById('futuresCapital').textContent=s.futuresCapital.toFixed(2)+' USDT';var p=document.getElementById('pnl');p.textContent=(s.realizedPnl>=0?'+':'')+s.realizedPnl.toFixed(4)+' USDT';p.className='value '+(s.realizedPnl>=0?'good':'bad');document.getElementById('status').textContent=s.autoArbitrage?(s.position?'套利执行中':'自动套利开启'):'已关闭';document.getElementById('autoBtn').textContent=s.autoArbitrage?'关闭自动套利':'开启自动套利';document.getElementById('markets').innerHTML=s.market.map(function(x,i){return '<tr><td><b>#'+(i+1)+' '+x.symbol+'</b></td><td>'+(x.spot?x.spot.toFixed(4):'--')+'</td><td>'+(x.futures?x.futures.toFixed(4):'--')+'</td><td>'+((x.spread)*100).toFixed(3)+'%</td><td class=\"'+(x.net>=0?'good':'bad')+'\">'+(x.net*100).toFixed(3)+'%</td><td>'+(x.funding*100).toFixed(4)+'%</td><td>'+'<span class=\"fundingCountdown\" data-next=\"'+(x.fundingNext||0)+'\">--</span>'+'</td><td>'+(x.aiDecision||'AI等待')+'</td></tr>'}).join('')||'<tr><td colspan=\"8\">暂无匹配币种</td></tr>';document.querySelectorAll('.fundingCountdown').forEach(function(el){var n=Number(el.getAttribute('data-next'));if(!n){el.textContent='--';return}var target=n>100000000000?Math.floor(n):n;var d=Math.max(0,target*1000-Date.now()),s=Math.floor(d/1000),h=Math.floor(s/3600);s%=3600;var m=Math.floor(s/60);s%=60;el.textContent=(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')});document.getElementById('scanInfo').textContent='已扫描 '+(s.scanCount||0)+' 次 · 当前 '+s.market.length+' 个可匹配币种 · 盈利优先 + 临近资金时间优先 · 页面每1秒同步';document.getElementById('position').innerHTML=s.position?'<b>'+s.position.symbol+'</b> · '+s.position.direction+' · 本金 '+s.position.notional.toFixed(2)+' USDT · 入场净价差 '+(s.position.entryNet*100).toFixed(3)+'%':'暂无持仓，AI正在自动寻找套利机会。';document.getElementById('trades').innerHTML=s.trades.map(function(t){return '<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+t.symbol+'</td><td>'+t.direction+'</td><td>'+t.notional.toFixed(2)+'</td><td>'+((t.entryNet)*100).toFixed(3)+'%</td><td>'+((t.exitNet)*100).toFixed(3)+'%</td><td class=\"'+(t.pnl>=0?'good':'bad')+'\">'+(t.pnl>=0?'+':'')+t.pnl.toFixed(4)+'</td></tr>'}).join('')||'<tr><td colspan=\"7\">暂无成交</td></tr>';document.getElementById('notice').innerHTML='<div class=\"pos sub\">'+(s.error?'Gate行情暂时获取失败：'+s.error:'实时连接：'+(s.wsConnected?'Gate WebSocket':'正在重连')+' · 模拟盘不会产生真实订单。')+'</div>';document.getElementById('oppCount').textContent=s.market.length;document.getElementById('profitCount').textContent=s.market.filter(function(x){return x.net>0}).length;document.getElementById('monitorPnl').textContent=(s.realizedPnl>=0?'+':'')+s.realizedPnl.toFixed(4);document.getElementById('monitorScans').textContent=s.scanCount||0;document.getElementById('opportunities').innerHTML=s.market.slice(0,12).map(function(x,i){return '<div class=\"pos\" style=\"border-bottom:1px solid #17273a\"><b>#'+(i+1)+' '+x.symbol+'</b> · '+x.direction+' · 净价差 <span class=\"'+(x.net>=0?'good':'bad')+'\">'+(x.net*100).toFixed(3)+'%</span> · '+x.aiDecision+'</div>'}).join('')||'<div class=\"pos sub\">暂无机会</div>';document.getElementById('monitorTrades').innerHTML=s.trades.map(function(t){return '<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+t.symbol+'</td><td>'+t.direction+'</td><td>'+t.notional.toFixed(2)+'</td><td>'+((t.exitNet)*100).toFixed(3)+'%</td><td class=\"'+(t.pnl>=0?'good':'bad')+'\">'+(t.pnl>=0?'+':'')+t.pnl.toFixed(4)+'</td></tr>'}).join('')||'<tr><td colspan=\"6\">暂无执行记录</td></tr>';document.getElementById('sysWs').textContent=s.wsConnected?'实时连接':'重连中';document.getElementById('sysHealth').textContent='运行中'}catch(e){}}refresh();setInterval(refresh,500);setInterval(function(){document.querySelectorAll('.fundingCountdown').forEach(function(el){var n=Number(el.getAttribute('data-next'));if(!n){el.textContent='--';return}var target=n>100000000000?Math.floor(n):n;var d=Math.max(0,target*1000-Date.now()),s=Math.floor(d/1000),h=Math.floor(s/3600);s%=3600;var m=Math.floor(s/60);s%=60;el.textContent=(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(s).padStart(2,'0')});},1000);</script></body></html>";
http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');if(u.pathname==='/healthz'){res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Connection':'close'});return res.end('ok');}if(u.pathname==='/api/reset'&&req.method==='POST'){state.totalCapital=100;state.arbitrageCapital=100;state.spotCapital=50;state.futuresCapital=50;state.realizedPnl=0;state.autoArbitrage=false;state.position=null;state.trades=[];res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true}));}if(u.pathname==='/api/arbitrage-capital'&&req.method==='POST'){const v=Number(u.searchParams.get('value'));if(v>0){state.arbitrageCapital=v;state.position=null;res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,arbitrageCapital:v}));}res.writeHead(400);return res.end(JSON.stringify({ok:false}));}if(u.pathname==='/api/connect-gate'&&req.method==='POST'){let raw='';req.on('data',d=>raw+=d);req.on('end',async()=>{try{const b=JSON.parse(raw||'{}');if(!b.key||!b.secret)throw Error('请输入API Key和Secret');const cleanCredential=v=>String(v??'').trim().replace(/^['\"`]+|['\"`]+$/g,'').trim();gateCredentials={key:cleanCredential(b.key),secret:cleanCredential(b.secret)};const accounts=await gatePrivate('/spot/accounts');const usdt=(Array.isArray(accounts)?accounts.find(x=>x.currency==='USDT'):null);state.accountConnected=true;state.totalCapital=Number(usdt&&usdt.available)||0;state.arbitrageCapital=state.totalCapital;state.spotCapital=state.totalCapital/2;state.futuresCapital=state.totalCapital/2;res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,totalCapital:state.totalCapital}));}catch(e){gateCredentials=null;state.accountConnected=false;res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:false,error:e.message||'Gate API连接失败'}));}});return;}if(u.pathname==='/api/disconnect-gate'&&req.method==='POST'){gateCredentials=null;state.accountConnected=false;res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true}));}if(u.pathname==='/api/auto'&&req.method==='POST'){state.autoArbitrage=u.searchParams.get('enabled')==='true';if(!state.autoArbitrage)state.position=null;res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,autoArbitrage:state.autoArbitrage}));}if(u.pathname==='/api/state'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});return res.end(JSON.stringify(state));}res.statusCode=200;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Length',Buffer.byteLength(html));res.end(html)}).listen(PORT,'0.0.0.0',()=>console.log('Gate arbitrage simulator on '+PORT));
setTimeout(()=>{cycle();setInterval(cycle,5000);connectGateWS();},0);