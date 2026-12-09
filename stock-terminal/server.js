const http=require('http');
const {URL}=require('url');
const WebSocket=require('ws');
const crypto=require('crypto');

const PORT=process.env.PORT||10000;
const FEE=0.001;
const SLIPPAGE=0.0006;
const OPEN_NET=0;
const MAX_MARKETS=Infinity;
const DISPLAY_MARKETS=100;
const FUNDING_PRIORITY_WINDOW_SEC=900;

const state={
  totalCapital:100,
  arbitrageCapital:100,
  realizedPnl:0,
  position:null,
  positions:[],
  reservedCapital:0,
  trades:[],
  market:[],
  updatedAt:0,
  scanCount:0,
  scannedMarkets:0,
  prioritySymbol:'',
  priorityFundingSeconds:0,
  error:null,
  wsConnected:false,
  wsLastUpdate:0,
  account:{connected:false,mode:'未配置',spotUSDT:0,futuresUSDT:0,totalUSDT:0,updatedAt:0,error:null},
  liveTrading:false,
  liveBusy:false,
  liveError:null,
  liveOrder:null
};

const spot=new Map();
const futures=new Map();
const futuresContracts=new Map();
let spotWS=null,futuresWS=null,reconnectTimer=null,wsGeneration=0;
let refreshTimer=null;
let marketPublishTimer=null;
const marketCache=new Map();
let liveTradeLock=false;
const liveSymbolLocks=new Set();
const MAX_LIVE_CONCURRENCY=5;
let liveActiveCount=0;
function scheduleRefresh(){
  if(refreshTimer)return;
  refreshTimer=setTimeout(()=>{refreshTimer=null;rebuild();trade();state.wsLastUpdate=Date.now();state.error=null},0);
}

function n(v){const x=Number(v);return Number.isFinite(x)?x:0}
let runtimeGate={key:'',secret:''};
function gateCredential(name){
  const runtime=name==='GATE_API_KEY'?runtimeGate.key:runtimeGate.secret;
  const raw=String(runtime || process.env[name] || '').replace(/^\uFEFF/,'').trim();
  if((raw.startsWith('"')&&raw.endsWith('"'))||(raw.startsWith("'")&&raw.endsWith("'"))) return raw.slice(1,-1).trim();
  return raw;
}
function gatePrivate(method,path,query='',body=''){
  const key=gateCredential('GATE_API_KEY'), secret=gateCredential('GATE_API_SECRET');
  if(!key||!secret) throw Error('Gate API未配置');
  const ts=Math.floor(Date.now()/1000).toString();
  const payload=String(body||'');
  const bodyHash=crypto.createHash('sha512').update(payload,'utf8').digest('hex');
  const requestPath='/api/v4'+path;
  const signString=[method.toUpperCase(),requestPath,query,bodyHash,ts].join('\n');
  const sign=crypto.createHmac('sha512',secret).update(signString,'utf8').digest('hex');
  return {KEY:key,Timestamp:ts,SIGN:sign};
}
async function gatePrivateGet(path,query=''){
  const headers=gatePrivate('GET',path,query,'');
  const c=new AbortController(),t=setTimeout(()=>c.abort(),10000);
  try{
    const url='https://api.gateio.ws/api/v4'+path+(query?'?'+query:'');
    const r=await fetch(url,{signal:c.signal,headers:{accept:'application/json',...headers}});
    const body=await r.text();
    if(!r.ok){let detail='HTTP '+r.status;try{const j=JSON.parse(body);if(j&&j.label)detail+=' '+String(j.label).slice(0,80);else if(j&&j.message)detail+=' '+String(j.message).slice(0,80)}catch{}throw Error(detail);}
    return JSON.parse(body);
  }finally{clearTimeout(t)}
}
async function persistGateToRender(){
  const token=String(process.env.RENDER_API_TOKEN||'').trim();
  if(!token) throw Error('网站还没有配置Render API Token');
  const serviceId=String(process.env.RENDER_SERVICE_ID||'srv-dccenck0916s73fh49v0').trim();
  const base='https://api.render.com/v1/services/'+encodeURIComponent(serviceId)+'/env-vars/';
  for(const [key,value] of [['GATE_API_KEY',runtimeGate.key],['GATE_API_SECRET',runtimeGate.secret]]){
    const r=await fetch(base+encodeURIComponent(key),{method:'PUT',headers:{accept:'application/json','content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({value})});
    if(!r.ok){const body=await r.text();throw Error('Render保存失败 HTTP '+r.status+(body?' '+body.slice(0,120):''));}
  }
  const d=await fetch('https://api.render.com/v1/services/'+encodeURIComponent(serviceId)+'/deploys',{method:'POST',headers:{accept:'application/json','content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({deployMode:'build_and_deploy'})});
  if(!d.ok){const body=await d.text();throw Error('Render部署失败 HTTP '+d.status+(body?' '+body.slice(0,120):''));}
  return true;
}

async function refreshAccount(){
  if(!gateCredential('GATE_API_KEY')||!gateCredential('GATE_API_SECRET')){state.account={...state.account,connected:false,mode:'未配置',error:'请在网站填写Gate API Key和Secret'};console.log('Gate account auth: NOT_CONFIGURED');return}
  try{
    const [spotAcc,futAcc]=await Promise.all([gatePrivateGet('/spot/accounts'),gatePrivateGet('/futures/usdt/accounts')]);
    const su=(spotAcc||[]).find(x=>String(x.currency).toUpperCase()==='USDT');
    const spotUSDT=n(su?.available);
    const futuresUSDT=n(futAcc?.available);
    state.account={connected:true,mode:'只读连接',spotUSDT,futuresUSDT,totalUSDT:spotUSDT+futuresUSDT,updatedAt:Date.now(),error:null};
    console.log('Gate account auth: OK');
    state.totalCapital=spotUSDT+futuresUSDT;
    state.arbitrageCapital=futuresUSDT>0?futuresUSDT:spotUSDT;
  }catch(e){const safe=String(e?.message||'unknown').slice(0,140);state.account={...state.account,connected:false,mode:'连接失败',error:safe,updatedAt:Date.now()};console.log('Gate account auth: FAILED '+safe+' keyLen='+gateCredential('GATE_API_KEY').length+' secretLen='+gateCredential('GATE_API_SECRET').length);}
}
function usdtPair(s){
  return typeof s==='string' && /^[A-Z0-9]+_USDT$/.test(s) &&
    !/(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/.test(s.split('_')[0]);
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function liveTradingAllowed(){
  return state.liveTrading && state.account.connected && liveActiveCount<MAX_LIVE_CONCURRENCY && gateCredential('GATE_API_KEY') && gateCredential('GATE_API_SECRET');
}
async function gatePrivateRequest(method,path,query='',bodyObj=null){
  const body=bodyObj?JSON.stringify(bodyObj):'';
  const headers=gatePrivate(method,path,query,body);
  const c=new AbortController(),t=setTimeout(()=>c.abort(),10000);
  try{
    const url='https://api.gateio.ws/api/v4'+path+(query?'?'+query:'');
    const r=await fetch(url,{method,signal:c.signal,headers:{accept:'application/json','content-type':'application/json',...headers},body:body||undefined});
    const raw=await r.text();
    let data={}; try{data=raw?JSON.parse(raw):{}}catch{}
    if(!r.ok) throw Error('Gate '+r.status+' '+String(data.label||data.message||raw).slice(0,100));
    return data;
  }finally{clearTimeout(t)}
}
async function gateSpotOrder(pair,side,amount,price){
  return gatePrivateRequest('POST','/spot/orders','',{
    currency_pair:pair,type:'limit',account:'spot',side,amount:String(amount),price:String(price),time_in_force:'fok',
    text:'t-jc-arb'
  });
}
async function gateFuturesOrder(contract,size,price,reduceOnly=false){
  return gatePrivateRequest('POST','/futures/usdt/orders','',{
    contract,size:Number(size),price:String(price),tif:'fok',reduce_only:!!reduceOnly,
    text:'t-jc-arb'
  });
}
async function gateFuturesClose(contract,size){
  return gatePrivateRequest('POST','/futures/usdt/orders','',{
    contract,size:0,price:'0',tif:'ioc',close:true,text:'t-jc-close'
  });
}
function orderFilled(o){
  return o && (o.status==='closed' || o.status==='finished' || Number(o.left||0)===0);
}
function spotFilledAmount(o,fallback=0){
  const v=n(o?.filled_amount);
  return v>0?v:fallback;
}
function futuresFilledQty(o){
  const size=Math.abs(n(o?.size)), left=Math.abs(n(o?.left));
  return Math.max(0,size-left);
}
async function reconcileLiveFlat(){
  const [positions,spotOrders,futOrders,spotAcc]=await Promise.all([
    gatePrivateGet('/futures/usdt/positions','settle=usdt'),
    gatePrivateGet('/spot/open_orders'),
    gatePrivateGet('/futures/usdt/orders','settle=usdt&status=open'),
    gatePrivateGet('/spot/accounts')
  ]);
  const openPos=(positions||[]).filter(x=>Math.abs(n(x.size))>0);
  const openSpotOrders=(spotOrders||[]).filter(x=>Array.isArray(x.orders)?x.orders.length>0:true);
  const openFutOrders=(futOrders||[]).filter(x=>x&&String(x.status||'open')==='open');
  const nonUsdt=(spotAcc||[]).filter(x=>String(x.currency||'').toUpperCase()!=='USDT'&&n(x.available)>0.000001);
  if(openPos.length||openSpotOrders.length||openFutOrders.length||nonUsdt.length){
    const parts=[];
    if(openPos.length)parts.push('合约持仓');
    if(openSpotOrders.length)parts.push('现货挂单');
    if(openFutOrders.length)parts.push('合约挂单');
    if(nonUsdt.length)parts.push('非USDT现货资产');
    throw Error('检测到未清理的账户暴露：'+parts.join('、')+'；为安全起见暂不启动实盘');
  }
  return true;
}
function contractQty(r,notional){
  const spec=futuresContracts.get(r.symbol)||{};
  const cs=n(spec.quanto_multiplier)||n(spec.contract_size)||1;
  const min=n(spec.order_size_min)||1;
  const raw=notional/(Math.max(r.futuresAsk||r.futures||0.00000001,0.00000001)*cs);
  const q=Math.floor(raw/min)*min;
  return Math.max(min,q);
}
async function executeLiveOpen(r,requestedNotional=0){
  if(!liveTradingAllowed()) return false;
  const available=Math.min(state.account.spotUSDT,state.account.futuresUSDT)-state.reservedCapital;
  const notional=Math.min(requestedNotional>0?requestedNotional:available,available);
  if(notional<5) return false;
  const spotAmount=notional/Math.max(r.spotAsk,0.00000001);
  const qty=contractQty(r,notional);
  if(!qty) return false;
  if(liveSymbolLocks.has(r.symbol)) return false;
  liveSymbolLocks.add(r.symbol); liveActiveCount++; state.liveBusy=true; state.liveError=null; state.reservedCapital+=notional;
  console.log('LIVE_ORDER_ATTEMPT '+r.symbol+' notional='+notional.toFixed(4)+' net='+r.net.toFixed(6));
  let spotOrder=null,futOrder=null;
  try{
    if(r.direction==='现货买 / 合约空'){
      spotOrder=await gateSpotOrder(r.symbol,'buy',spotAmount,r.spotAsk);
      if(!orderFilled(spotOrder)) throw Error('现货订单未完全成交，未继续开合约');
      futOrder=await gateFuturesOrder(r.symbol,-qty,r.futuresBid,false);
    }else{
      futOrder=await gateFuturesOrder(r.symbol,qty,r.futuresAsk,false);
      if(!orderFilled(futOrder)) throw Error('合约订单未完全成交，未继续开现货');
      spotOrder=await gateSpotOrder(r.symbol,'sell',spotAmount,r.spotBid);
    }
    if(!orderFilled(futOrder)||!orderFilled(spotOrder)) throw Error('双边没有完全成交，实盘自动停止');
    const actualSpotAmount=spotFilledAmount(spotOrder,spotAmount);
    const actualFuturesQty=futuresFilledQty(futOrder)||qty;
    const pos={symbol:r.symbol,direction:r.direction,notional,entrySpread:r.spread,entryNet:r.net,openedAt:Date.now(),live:true,spotOrderId:spotOrder.id,futuresOrderId:futOrder.id,contractQty:actualFuturesQty,spotAmount:actualSpotAmount};
    state.positions.push(pos); state.position=state.positions[0]||null;
    console.log('LIVE_ORDER_SUCCESS '+r.symbol+' notional='+notional.toFixed(4)+' spot='+spotOrder.id+' futures='+futOrder.id);
    state.liveOrder={type:'open',spotOrderId:spotOrder.id,futuresOrderId:futOrder.id};
    // Keep this notional reserved until the corresponding position is fully closed.
    return true;
  }catch(e){
    let rollbackError='';
    try{
      if(spotOrder && orderFilled(spotOrder)){
        const filled=spotFilledAmount(spotOrder,spotAmount);
        if(filled>0) await gateSpotOrder(r.symbol,'sell',filled,r.spotBid);
      }
      if(futOrder && orderFilled(futOrder)){
        await gateFuturesClose(r.symbol,futuresFilledQty(futOrder)||qty);
      }
    }catch(re){
      rollbackError=String(re?.message||re).slice(0,120);
    }
    state.reservedCapital=Math.max(0,state.reservedCapital-notional);
    state.liveError=(rollbackError?'开仓失败且自动回滚未完全确认：'+rollbackError:'开仓失败，已尝试自动回滚') ;
    console.log('LIVE_ORDER_FAILED '+r.symbol+' '+state.liveError);
    throw e;
  }finally{liveActiveCount=Math.max(0,liveActiveCount-1);state.liveBusy=liveActiveCount>0;liveSymbolLocks.delete(r.symbol)}
}
async function executeLiveClose(pos,r){
  if(!pos?.live || liveSymbolLocks.has(pos.symbol)) return;
  liveSymbolLocks.add(pos.symbol); liveActiveCount++; state.liveBusy=true;
  let closed=false;
  try{
    if(pos.direction==='现货买 / 合约空'){
      const closeFut=await gateFuturesClose(pos.symbol,pos.contractQty);
      if(!orderFilled(closeFut)) throw Error('合约平仓未确认');
      const sellAmount=n(pos.spotAmount)||pos.notional/Math.max(r.spotBid,0.00000001);
      const closeSpot=await gateSpotOrder(pos.symbol,'sell',sellAmount,r.spotBid);
      if(!orderFilled(closeSpot)) throw Error('现货平仓未确认');
    }else{
      const closeFut=await gateFuturesClose(pos.symbol,pos.contractQty);
      if(!orderFilled(closeFut)) throw Error('合约平仓未确认');
      const buyAmount=n(pos.spotAmount)||pos.notional/Math.max(r.spotAsk,0.00000001);
      const closeSpot=await gateSpotOrder(pos.symbol,'buy',buyAmount,r.spotAsk);
      if(!orderFilled(closeSpot)) throw Error('现货平仓未确认');
    }
    closed=true;
    state.reservedCapital=Math.max(0,state.reservedCapital-n(pos.notional));
  }finally{liveActiveCount=Math.max(0,liveActiveCount-1);state.liveBusy=liveActiveCount>0;liveSymbolLocks.delete(pos.symbol)}
}

async function gate(path){
  let last;
  for(let i=0;i<3;i++){
    const c=new AbortController(),t=setTimeout(()=>c.abort(),10000);
    try{
      const r=await fetch('https://api.gateio.ws/api/v4'+path,{signal:c.signal,headers:{accept:'application/json'}});
      const body=await r.text();
      if(!r.ok)throw Error('Gate '+r.status);
      return JSON.parse(body);
    }catch(e){last=e;if(i<2)await sleep(350*(i+1))}
    finally{clearTimeout(t)}
  }
  throw last||Error('Gate请求失败');
}

function buildMarket(symbol){
  const s=spot.get(symbol)||{},f=futures.get(symbol)||{};
  const sp=n(s.last),fp=n(f.last);
  const ask=n(s.lowest_ask)||sp,bid=n(s.highest_bid)||sp;
  const fAsk=n(f.lowest_ask)||fp,fBid=n(f.highest_bid)||fp;
  const spotReady=Boolean(ask&&bid);
  const futuresReady=Boolean(fAsk&&fBid);
  let gross=0,net=0,direction='等待双边行情';
  if(spotReady&&futuresReady){
    const a=(fBid-ask)/ask,b=(bid-fAsk)/fAsk;
    gross=Math.max(a,b); net=gross-2*FEE-SLIPPAGE;
    direction=a>=b?'现货买 / 合约空':'合约多 / 现货卖';
  }
  const volume=n(f.volume_24h_quote)||n(f.volume_24h)||n(s.quote_volume);
  const contract=futuresContracts.get(symbol)||{};
  const value=net>0?net*Math.log10(1+Math.max(0,volume)):0;
  const nextRaw=n(f.funding_next_apply)||n(f.next_funding_time);
  const fundingNext=nextRaw>100000000000?Math.floor(nextRaw/1000):nextRaw;
  const fundingSeconds=fundingNext>0?Math.max(0,fundingNext-Date.now()/1000):0;
  const fundingUrgency=fundingSeconds>0?Math.max(0,1-Math.min(fundingSeconds,900)/900):0;
  const fundingSoon=fundingSeconds>0&&fundingSeconds<=900;
  return {symbol,spot:sp,futures:fp,spotBid:bid,spotAsk:ask,futuresBid:fBid,futuresAsk:fAsk,
    spread:gross,net,direction,funding:n(f.funding_rate)||n(f.fundingRate),
    fundingNext,fundingSeconds,fundingUrgency,fundingSoon,volume24h:volume,
    spotVolume24h:n(s.quote_volume)||n(s.base_volume),futuresVolume24h:n(f.volume_24h_quote)||n(f.volume_24h),
    high24h:n(s.high_24h)||n(f.high_24h),low24h:n(s.low_24h)||n(f.low_24h),
    change24h:n(s.change_percentage)||n(f.change_percentage),markPrice:n(f.mark_price)||n(f.markPrice),
    indexPrice:n(f.index_price)||n(f.indexPrice),contractStatus:contract.status||'trading',
    contractSize:n(contract.quanto_multiplier)||n(contract.contract_size)||n(contract.order_size_min),
    valueScore:value*Math.max(0.1,Math.min(1,volume/1000000))*(1+3*fundingUrgency),
    decision:!spotReady&&!futuresReady?'等待双边行情':!spotReady?'等待现货行情':!futuresReady?'等待合约行情':(fundingSoon&&net>=OPEN_NET?'资金费率临近·高价值套利':net>=OPEN_NET?'高价值套利':fundingSoon&&net>=0.001?'资金费率临近·重点观察':'等待资金费率临近'),
    dataComplete:Boolean(spotReady&&futuresReady),spotReady,futuresReady,updatedAt:Date.now()};
}
function fundingPriority(a){
  const next=Number(a?.fundingNext||0);
  if(!next)return 0;
  const sec=Math.max(0,next-Date.now()/1000);
  if(sec<=30)return 1000000;
  if(sec<=120)return 900000;
  if(sec<=300)return 800000;
  if(sec<=FUNDING_PRIORITY_WINDOW_SEC)return 700000;
  return 0;
}
function analysisSort(a,b){
  const as=Number(a?.fundingSeconds);
  const bs=Number(b?.fundingSeconds);
  const aSoon=Number.isFinite(as)&&as>0&&as<=FUNDING_PRIORITY_WINDOW_SEC;
  const bSoon=Number.isFinite(bs)&&bs>0&&bs<=FUNDING_PRIORITY_WINDOW_SEC;
  // 先看资金费率倒计时快到的币；在同一窗口内，倒计时越短越优先。
  if(aSoon!==bSoon)return aSoon?-1:1;
  if(aSoon&&bSoon&&as!==bs)return as-bs;
  // 时间不构成优先级时，只要净盈利>0都可套利；重叠时机会价值高的优先。
  return Number(b?.valueScore||0)-Number(a?.valueScore||0)
    || Number(b?.net||0)-Number(a?.net||0);
}
function rankedMarkets(){
  return [...marketCache.values()].filter(x=>usdtPair(x.symbol)).sort(analysisSort);
}
function updatePriorityState(){
  const first=rankedMarkets()[0];
  state.scannedMarkets=marketCache.size;
  state.prioritySymbol=first?.symbol||'';
  state.priorityFundingSeconds=first?.fundingNext?Math.max(0,first.fundingNext-Date.now()/1000):0;
}
function publishMarketCache(immediate=false){
  if(immediate){
    state.market=rankedMarkets().slice(0,DISPLAY_MARKETS);
    state.updatedAt=Date.now();
    return;
  }
  if(marketPublishTimer)return;
  marketPublishTimer=setTimeout(()=>{
    marketPublishTimer=null;
    state.market=[...marketCache.values()].sort((a,b)=>fundingPriority(b)-fundingPriority(a)||b.valueScore-a.valueScore||b.net-a.net).slice(0,DISPLAY_MARKETS);
    state.updatedAt=Date.now();
  },250);
}
function rebuild(){
  marketCache.clear();
  for(const symbol of futuresContracts.keys())if(usdtPair(symbol)){
    const r=buildMarket(symbol); marketCache.set(symbol,r);
  }
  updatePriorityState();
  publishMarketCache(true);
}
function updateOneMarket(symbol){
  if(!usdtPair(symbol)||!futuresContracts.has(symbol))return null;
  const r=buildMarket(symbol);
  marketCache.set(symbol,r);
  updatePriorityState();
  publishMarketCache();
  return r;
}
async function tradeSymbol(r,requestedNotional=0){
  if(!r||!r.dataComplete)return;
  const pos=state.positions.find(x=>x.symbol===r.symbol);
  if(pos){
    const pnl=pos.notional*(pos.entrySpread-r.spread);
    if((r.net<=0.0002||pnl>=pos.notional*0.0008)&&pos.live){
      try{
        await executeLiveClose(pos,r);
        state.arbitrageCapital+=pnl; state.totalCapital+=pnl; state.realizedPnl+=pnl;
        state.trades.unshift({time:Date.now(),symbol:r.symbol,direction:pos.direction,notional:pos.notional,entryNet:pos.entryNet,exitNet:r.net,pnl});
        state.trades=state.trades.slice(0,30); state.positions=state.positions.filter(x=>x.symbol!==r.symbol); state.position=state.positions[0]||null;
      }catch(e){state.liveError=String(e?.message||e).slice(0,180)}
    }
    return;
  }
  if(state.liveTrading&&r.net>0&&!liveSymbolLocks.has(r.symbol)){
    try{await executeLiveOpen(r,requestedNotional)}catch(e){state.liveError=String(e?.message||e).slice(0,180)}
  }
}
async function trade(){
  if(!state.liveTrading)return;
  const ranked=rankedMarkets();
  // 先及时处理所有已有持仓的退出条件。
  for(const pos of [...state.positions]){const r=marketCache.get(pos.symbol);if(r)void tradeSymbol(r)}
  if(liveActiveCount>=MAX_LIVE_CONCURRENCY)return;
  const candidates=ranked.filter(r=>r.dataComplete&&r.net>0&&!state.positions.some(p=>p.symbol===r.symbol)&&!liveSymbolLocks.has(r.symbol));
  if(!candidates.length)return;
  const available=Math.min(state.account.spotUSDT,state.account.futuresUSDT)-state.reservedCapital;
  if(available<5)return;
  // 盈利即可做；资金费率快到的先处理。同一资金池发生重叠时，排名靠前且机会价值高的先获得资金。
  const slots=Math.max(1,MAX_LIVE_CONCURRENCY-liveActiveCount);
  const selected=candidates.slice(0,slots);
  let remaining=available;
  for(let i=0;i<selected.length;i++){
    const r=selected[i];
    const remainingSlots=selected.length-i;
    const share=remaining/remainingSlots;
    if(share<5)continue;
    remaining-=share;
    console.log('ARBITRAGE_PRIORITY '+r.symbol+' fundingSec='+Math.round(r.fundingSeconds||0)+' net='+r.net.toFixed(6)+' value='+Number(r.valueScore||0).toFixed(6));
    void tradeSymbol(r,share);
  }
}
function onMarketUpdate(symbol){
  const r=updateOneMarket(symbol); if(!r)return;
  state.wsLastUpdate=Date.now();
  // 所有币种都继续由WebSocket实时监控；单个行情更新后重新按资金费率倒计时全局排序。
  // 不再因为某个币先更新就绕过全局优先级。
  void trade();
}

function closeWS(){
  wsGeneration++;
  clearTimeout(reconnectTimer);
  reconnectTimer=null;
  for(const w of [spotWS,futuresWS])try{w&&w.close()}catch(e){}
  spotWS=futuresWS=null;state.wsConnected=false;
}

function subscribe(ws,channel,pairs){
  for(let i=0;i<pairs.length;i+=100)
    ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel,event:'subscribe',payload:pairs.slice(i,i+100)}));
}

let wsPairsKey='';
function connectWS(force=false){
  const pairs=[...futuresContracts.keys()].filter(usdtPair);
  if(!pairs.length)return;
  const key=pairs.join(',');
  if(!force && key===wsPairsKey && spotWS?.readyState===1 && futuresWS?.readyState===1) return;
  clearTimeout(reconnectTimer);
  wsGeneration++;
  const generation=wsGeneration;
  for(const w of [spotWS,futuresWS])try{w&&w.close()}catch(e){}
  spotWS=futuresWS=null;
  state.wsConnected=false;
  wsPairsKey=key;
  let spotOpen=false,futuresOpen=false;
  const sync=()=>{state.wsConnected=spotOpen&&futuresOpen;};
  function open(url,channel,kind){
    const ws=new WebSocket(url,{handshakeTimeout:8000});
    ws.on('open',()=>{ if(generation!==wsGeneration)return; if(kind==='spot')spotOpen=true;else futuresOpen=true; sync(); subscribe(ws,channel,pairs); });
    ws.on('message',raw=>{
      if(generation!==wsGeneration)return;
      try{
        const m=JSON.parse(raw.toString());
        if(m.event!=='update'||!m.result)return;
        const rows=Array.isArray(m.result)?m.result:[m.result];
        for(const r of rows){
          const symbol=r.currency_pair||r.s||r.contract;
          if(!symbol || !usdtPair(symbol))continue;
          const map=kind==='spot'?spot:futures;
          const old=map.get(symbol)||{};
          const ask=Number(r.a), bid=Number(r.b), last=Number(r.last);
          map.set(symbol,{...old,
            lowest_ask:Number.isFinite(ask)&&ask>0?ask:old.lowest_ask,
            highest_bid:Number.isFinite(bid)&&bid>0?bid:old.highest_bid,
            last:Number.isFinite(last)&&last>0?last:old.last,
            currency_pair:symbol,contract:symbol,
            wsUpdatedAt:Date.now()
          });
        }
        for(const r of rows){
          const symbol=r.currency_pair||r.s||r.contract;
          if(symbol && usdtPair(symbol)) onMarketUpdate(symbol);
        }
      }catch(e){ state.error='Gate实时数据解析异常'; }
    });
    ws.on('error',()=>{ if(generation===wsGeneration){ if(kind==='spot')spotOpen=false;else futuresOpen=false; sync(); }});
    ws.on('close',()=>{
      if(generation!==wsGeneration)return;
      if(kind==='spot')spotOpen=false;else futuresOpen=false;
      sync();
      clearTimeout(reconnectTimer);
      reconnectTimer=setTimeout(()=>connectWS(true),3000);
    });
    return ws;
  }
  spotWS=open('wss://api.gateio.ws/ws/v4/','spot.book_ticker','spot');
  futuresWS=open('wss://fx-ws.gateio.ws/v4/ws/usdt','futures.book_ticker','futures');
}

async function scan(){
  try{
    state.scanCount++;
    const [contracts,s,f]=await Promise.all([
      gate('/futures/usdt/contracts'),
      gate('/spot/tickers'),
      gate('/futures/usdt/tickers')
    ]);
    futuresContracts.clear();
    for(const x of contracts||[])if(x.name&&usdtPair(x.name)&&(!x.in_delisting||x.in_delisting===false)&&x.status!=='delisted')futuresContracts.set(x.name,x);
    for(const x of s||[])if(x.currency_pair&&usdtPair(x.currency_pair))spot.set(x.currency_pair,x);
    for(const x of f||[])if(x.contract&&usdtPair(x.contract))futures.set(x.contract,x);
    rebuild();connectWS();state.error=null; console.log('MARKET_SCAN_ALL markets='+marketCache.size+' priority='+state.prioritySymbol+' fundingSec='+Math.round(state.priorityFundingSeconds));
  }catch(e){
    state.error=e.name==='AbortError'?'Gate行情超时':e.message;
    if(state.market.length)connectWS();
  }
}

const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gate智能套利中心</title><style>
*{box-sizing:border-box}body{margin:0;background:#07101d;color:#edf5ff;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding-bottom:74px}
header{height:58px;padding:0 16px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #1c2d43;background:#081522;position:sticky;top:0;z-index:5}
main{max-width:1250px;margin:auto;padding:14px}.page{display:none}.page.on{display:block}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.box,.panel{background:#0c1928;border:1px solid #1b2e45;border-radius:13px}.box{padding:14px}.muted{color:#8296ad;font-size:12px}.big{font-size:22px;font-weight:700;margin-top:6px}
.panel{margin-top:12px;overflow:hidden}.title{padding:13px 15px;border-bottom:1px solid #1b2e45;font-weight:700;display:flex;justify-content:space-between}
.pad{padding:14px}.green{color:#67ef96}.red{color:#ff7e8c}button{background:#12263d;color:#d7e4f2;border:1px solid #29445f;border-radius:8px;padding:7px 11px}
input{background:#081522;color:#fff;border:1px solid #29445f;border-radius:8px;padding:8px}
table{width:100%;border-collapse:collapse;font-size:12px}th,td{padding:9px 8px;border-bottom:1px solid #16283b;text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{color:#8195aa;font-weight:500}
.scroll{overflow:auto}.nav{position:fixed;bottom:0;left:0;right:0;height:68px;display:grid;grid-template-columns:repeat(4,1fr);background:#091625f5;border-top:1px solid #1c3048;z-index:10}.nav button{border:0;border-radius:0;background:transparent;color:#8195aa}.nav button.on{color:#fff;background:#11263d}.empty{height:60vh;display:flex;align-items:center;justify-content:center;color:#70859b}
@media(max-width:800px){.grid{grid-template-columns:repeat(2,1fr)}table{font-size:11px}}
</style><body><header><b>Gate 智能套利中心</b><span id="mode" class="muted">Gate账户连接中 · 实盘下单关闭</span></header><main>
<section id="p1" class="page on"><div class="grid">
<div class="box"><div class="muted">Gate总余额</div><div id="total" class="big">-- USDT</div></div>
<div class="box"><div class="muted">合约可用</div><div id="arb" class="big">-- USDT</div></div>
<div class="box"><div class="muted">累计盈亏</div><div id="pnl" class="big">+0.0000 USDT</div></div>
<div class="box"><div class="muted">实时状态</div><div id="status" class="big">连接中</div></div></div>
<div class="panel"><div class="title">交易 <span id="tradeState" class="muted">扫描中</span></div><div class="pad"><button id="liveBtn" onclick="toggleLive()" style="font-size:16px;padding:11px 18px">开启实盘</button><span id="liveMsg" class="muted" style="margin-left:10px">默认关闭，不会自动使用真实资金。</span></div><div id="position" class="pad">正在寻找扣费后的高价值套利机会。</div></div>

<div class="panel"><div class="title">最近模拟成交</div><div class="scroll"><table><thead><tr><th>时间</th><th>交易对</th><th>方向</th><th>本金</th><th>入场</th><th>退出</th><th>盈亏</th></tr></thead><tbody id="trades"></tbody></table></div></div>
</section>
<section id="p2" class="page"><div class="panel"><div class="title">币种 <button onclick="toggle()">折叠/展开</button></div><div id="coins" class="scroll"><table><thead><tr><th>交易对</th><th>现货</th><th>合约</th><th>现货买一</th><th>现货卖一</th><th>合约买一</th><th>合约卖一</th><th>毛价差</th><th>扣费后</th><th>24H成交量</th><th>24H涨跌</th><th>资金费率</th><th>资金倒计时</th><th>状态</th><th>AI决策</th></tr></thead><tbody id="markets"></tbody></table></div></div><div class="panel"><div class="pad muted" id="scan">正在获取 Gate 全币种行情…</div></div></section>
<section id="p3" class="page">
<div class="panel"><div class="title">Gate 账户连接 <span id="savedBadge" class="muted">检查中…</span></div>
<div class="pad">
  <div id="savedAccount" style="display:none">
    <div style="font-size:18px;font-weight:700" class="green">Gate 已连接</div>
    <div class="muted" style="margin-top:6px">已保存的账户会在以后打开网站时自动使用，不再重复填写。</div>
    <div style="margin-top:12px">现货可用 <b id="spotBal">--</b> USDT　合约可用 <b id="futBal">--</b> USDT　总计 <b id="savedTotal">--</b> USDT</div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button onclick="showGateForm()">更换账户</button><button onclick="disconnectGate()">断开连接</button></div>
  </div>
  <div id="gateForm">
    <div class="muted" style="margin-bottom:8px">首次连接只需要填写一次。密钥不会显示在页面上。</div>
    <div style="display:grid;gap:8px;max-width:520px">
      <input id="gateKey" type="text" placeholder="Gate API Key" autocomplete="off">
      <input id="gateSecret" type="password" placeholder="Gate API Secret" autocomplete="off">
      <button onclick="connectGate()">连接并保存</button>
      <span id="gateConnectMsg" class="muted">连接后自动保存到服务器。</span>
    </div>
  </div>
</div></div>
<div class="panel"><div class="title">连接状态</div><div class="pad"><span id="acctMsg" class="muted">读取中…</span></div></div>
</section>
<section id="p4" class="page"><div class="panel empty">第四页暂时空着</div></section></main>
<nav class="nav"><button class="on" onclick="go(1,this)">⇄<br>交易</button><button onclick="go(2,this)">◈<br>币种</button><button onclick="go(3,this)">◉<br>Gate</button><button onclick="go(4,this)">＋<br>第四页</button></nav>
<script>
let open=true,lastMarketSignature='',lastMarketRender=0;
function go(n,b){document.querySelectorAll('.page').forEach(x=>x.classList.remove('on'));document.getElementById('p'+n).classList.add('on');document.querySelectorAll('.nav button').forEach(x=>x.classList.remove('on'));b.classList.add('on')}
function toggle(){open=!open;document.getElementById('coins').style.display=open?'block':'none'}
function showGateForm(){document.getElementById('savedAccount').style.display='none';document.getElementById('gateForm').style.display='block';document.getElementById('gateConnectMsg').textContent='重新填写后会覆盖当前连接。'}
async function connectGate(){const key=document.getElementById('gateKey').value.trim(),secret=document.getElementById('gateSecret').value.trim();if(!key||!secret){gateConnectMsg.textContent='请填写 Key 和 Secret';return}gateConnectMsg.textContent='正在验证并保存…';try{const r=await fetch('/api/gate/connect',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key,secret})});const j=await r.json();gateConnectMsg.textContent=j.ok?(j.persisted?'Gate 已连接并保存，部署完成后以后无需再次填写':'Gate 已连接，正在保存'):('连接失败：'+(j.error||'未知错误'));await refresh()}catch(e){gateConnectMsg.textContent='连接失败：'+e.message}}
async function disconnectGate(){if(!confirm('确定断开 Gate 账户连接吗？'))return;try{const r=await fetch('/api/gate/disconnect',{method:'POST'});const j=await r.json();if(j.ok){showGateForm();document.getElementById('gateKey').value='';document.getElementById('gateSecret').value='';document.getElementById('gateConnectMsg').textContent='已断开连接';}else document.getElementById('gateConnectMsg').textContent='断开失败：'+(j.error||'未知错误');await refresh()}catch(e){document.getElementById('gateConnectMsg').textContent='断开失败：'+e.message}}
async function toggleLive(){try{const r=await fetch('/api/live/toggle',{method:'POST'});const j=await r.json();liveMsg.textContent=j.message||j.error||'';await refresh()}catch(e){liveMsg.textContent=e.message}}
function resetAll(){refresh()}
async function setArb(){document.getElementById('msg').textContent='实盘余额由Gate账户实时读取';refresh()}
function countdown(n){if(!n)return'--';const d=Math.max(0,n*1000-Date.now()),s=Math.floor(d/1000),h=Math.floor(s/3600);let z=s%3600,m=Math.floor(z/60);z%=60;return(h?String(h).padStart(2,'0')+':':'')+String(m).padStart(2,'0')+':'+String(z).padStart(2,'0')}
async function refresh(){try{const s=await(await fetch('/api/state',{cache:'no-store'})).json();
total.textContent=(s.account.connected?s.account.totalUSDT:s.totalCapital).toFixed(2)+' USDT';arb.textContent=(s.account.connected?s.account.futuresUSDT:s.arbitrageCapital).toFixed(2)+' USDT';spotBal.textContent=s.account.connected?s.account.spotUSDT.toFixed(2):'--';futBal.textContent=s.account.connected?s.account.futuresUSDT.toFixed(2):'--';savedTotal.textContent=s.account.connected?s.account.totalUSDT.toFixed(2):'--';savedAccount.style.display=s.account.connected?'block':'none';gateForm.style.display=s.account.connected?'none':'block';savedBadge.textContent=s.account.connected?'已保存连接':'未连接';acctMsg.textContent=s.account.connected?'Gate API只读连接正常':(s.account.error||'Gate API未连接');mode.textContent=s.account.connected?(s.liveTrading?'Gate账户已连接 · 实盘运行中':'Gate账户已连接 · 实盘下单关闭'):'Gate账户未连接 · 实盘下单关闭';
liveBtn.textContent=s.liveTrading?'关闭实盘':'开启实盘';
liveMsg.textContent=s.liveError|| (s.liveTrading?'实盘已开启，满足条件才会下单':'默认关闭，不会自动使用真实资金');pnl.textContent=(s.realizedPnl>=0?'+':'')+s.realizedPnl.toFixed(4)+' USDT';pnl.className='big '+(s.realizedPnl>=0?'green':'red');status.textContent=(s.positions&&s.positions.length)?('套利持仓 '+s.positions.length+' 个'):(s.wsConnected?'实时连接':'连接中');tradeState.textContent=s.wsConnected?'Gate WebSocket实时':'等待行情';
position.innerHTML=(s.positions&&s.positions.length)?s.positions.map(p=>'<div><b>'+p.symbol+'</b> · '+p.direction+' · '+p.notional.toFixed(2)+' USDT · 入场净价差 '+(p.entryNet*100).toFixed(3)+'%</div>').join(''):'正在自动寻找盈利套利机会。';
const marketSignature=s.market.map(x=>x.symbol+':'+x.spot+':'+x.futures+':'+x.spotBid+':'+x.spotAsk+':'+x.futuresBid+':'+x.futuresAsk+':'+x.net+':'+x.funding+':'+x.volume24h+':'+x.change24h+':'+x.dataComplete).join('|');
if(marketSignature!==lastMarketSignature && (Date.now()-lastMarketRender>900 || !lastMarketSignature)){
  lastMarketSignature=marketSignature; lastMarketRender=Date.now();
  markets.innerHTML=s.market.map((x,i)=>'<tr><td><b>#'+(i+1)+' '+x.symbol+'</b></td><td>'+(x.spot?x.spot.toFixed(6):'--')+'</td><td>'+(x.futures?x.futures.toFixed(6):'--')+'</td><td>'+(x.spotBid?x.spotBid.toFixed(6):'--')+'</td><td>'+(x.spotAsk?x.spotAsk.toFixed(6):'--')+'</td><td>'+(x.futuresBid?x.futuresBid.toFixed(6):'--')+'</td><td>'+(x.futuresAsk?x.futuresAsk.toFixed(6):'--')+'</td><td>'+((x.spread||0)*100).toFixed(3)+'%</td><td class="'+(x.net>=0?'green':'red')+'">'+((x.net||0)*100).toFixed(3)+'%</td><td>'+((x.volume24h||0)/1000000).toFixed(2)+'M</td><td>'+((x.change24h||0)).toFixed(2)+'%</td><td>'+((x.funding||0)*100).toFixed(4)+'%</td><td>'+countdown(x.fundingNext)+'</td><td>'+(x.dataComplete?'完整':x.decision)+'</td><td>'+x.decision+'</td></tr>').join('')||'<tr><td colspan="15">暂无币种</td></tr>';
}
scan.textContent='已扫描全部 '+(s.scannedMarkets||s.market.length)+' 个币种 · 当前展示优先级前 '+s.market.length+' · '+(s.prioritySymbol?('优先分析 '+s.prioritySymbol+'（资金倒计时 '+Math.max(0,Math.floor(s.priorityFundingSeconds))+' 秒） · '):'')+(s.wsConnected?'WebSocket实时行情':'正在连接 Gate')+(s.error?' · '+s.error:'');
trades.innerHTML=s.trades.map(t=>'<tr><td>'+new Date(t.time).toLocaleTimeString()+'</td><td>'+t.symbol+'</td><td>'+t.direction+'</td><td>'+t.notional.toFixed(2)+'</td><td>'+(t.entryNet*100).toFixed(3)+'%</td><td>'+(t.exitNet*100).toFixed(3)+'%</td><td class="'+(t.pnl>=0?'green':'red')+'">'+(t.pnl>=0?'+':'')+t.pnl.toFixed(4)+'</td></tr>').join('')||'<tr><td colspan="7">暂无成交</td></tr>';
}catch(e){}}
refresh();setInterval(refresh,2000);
</script></body></html>`;

const server=http.createServer(async (req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname==='/healthz'){res.writeHead(200,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','connection':'close'});return res.end(JSON.stringify({ok:true,service:'gate-arbitrage',time:Date.now()}))}
 if(u.pathname==='/favicon.ico'){res.writeHead(204,{'cache-control':'no-store'});return res.end()}
 if(u.pathname==='/robots.txt'){res.writeHead(200,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'});return res.end('User-agent: *\nDisallow: /api/\n')}
 if(u.pathname==='/api/gate/connect'&&req.method==='POST'){
   let raw='';
   req.on('data',d=>{raw+=d});
   req.on('end',async()=>{
     try{
       const v=JSON.parse(raw||'{}');
       runtimeGate={key:String(v.key||'').trim(),secret:String(v.secret||'').trim()};
       await refreshAccount();
       if(!state.account.connected){
         res.writeHead(401,{'content-type':'application/json','cache-control':'no-store'});
         return res.end(JSON.stringify({ok:false,error:state.account.error||'Gate连接失败'}));
       }
       try{
         await persistGateToRender();
         res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
         res.end(JSON.stringify({ok:true,persisted:true,message:'Gate已连接并已保存到Render，正在部署'}));
       }catch(e){
         const safe=String(e?.message||e).slice(0,180);
         res.writeHead(503,{'content-type':'application/json','cache-control':'no-store'});
         res.end(JSON.stringify({ok:false,connected:true,persisted:false,error:safe}));
       }
     }catch(e){
       res.writeHead(400,{'content-type':'application/json'});
       res.end(JSON.stringify({ok:false,error:String(e.message||e)}));
     }
   });
   return;
 }
 if(u.pathname==='/api/gate/disconnect'&&req.method==='POST'){
   runtimeGate={key:'',secret:''};
   const token=String(process.env.RENDER_API_TOKEN||'').trim();
   const serviceId=String(process.env.RENDER_SERVICE_ID||'srv-dccenck0916s73fh49v0').trim();
   if(!token){res.writeHead(503,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'Render API Token未配置'}));}
   try{
     for(const key of ['GATE_API_KEY','GATE_API_SECRET']){
       const rr=await fetch('https://api.render.com/v1/services/'+encodeURIComponent(serviceId)+'/env-vars/'+encodeURIComponent(key),{method:'DELETE',headers:{accept:'application/json',authorization:'Bearer '+token}});
       if(!rr.ok && rr.status!==404) throw Error('Render删除 '+key+' 失败 HTTP '+rr.status);
     }
     state.account={connected:false,mode:'未配置',spotUSDT:0,futuresUSDT:0,totalUSDT:0,updatedAt:Date.now(),error:null};
     res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:true}));
   }catch(e){res.writeHead(503,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(e.message||e).slice(0,180)}));}
 }
 if(u.pathname==='/api/live/toggle'&&req.method==='POST'){
  if(state.liveTrading){state.liveTrading=false;return res.end(JSON.stringify({ok:true,message:'实盘已关闭，不再开新仓'}))}
  if(!state.account.connected){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'请先连接Gate账户'}))}
  if(state.liveBusy||state.positions.length){res.writeHead(409,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:'当前有未完成交易，暂不能切换'}))}
  try{await reconcileLiveFlat()}catch(e){res.writeHead(409,{'content-type':'application/json'});return res.end(JSON.stringify({ok:false,error:String(e?.message||e).slice(0,220)}))}
  const minCapital=5;
  const spotAvailable=n(state.account.spotUSDT), futuresAvailable=n(state.account.futuresUSDT);
  if(Math.min(spotAvailable,futuresAvailable)<minCapital){
    const missing=Math.min(spotAvailable,futuresAvailable);
    res.writeHead(409,{'content-type':'application/json'});
    return res.end(JSON.stringify({ok:false,error:'可用双边资金不足，至少需要5 USDT'}));
  }
  state.liveTrading=true;state.liveError=null;
  return res.end(JSON.stringify({ok:true,message:'实盘已开启；资金满足即可开始，安全清理检查放到下单与成交过程中处理。'}))
}
if(u.pathname==='/api/state'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify(state))}
 if(u.pathname==='/api/reset'&&req.method==='POST'){state.totalCapital=100;state.arbitrageCapital=100;state.realizedPnl=0;state.position=null;state.positions=[];state.reservedCapital=0;state.trades=[];return res.end(JSON.stringify({ok:true}))}
 if(u.pathname==='/api/arbitrage'&&req.method==='POST'){const v=n(u.searchParams.get('value'));if(v>0){state.arbitrageCapital=v;state.position=null;state.positions=[];state.reservedCapital=0;return res.end(JSON.stringify({ok:true}))}res.writeHead(400);return res.end(JSON.stringify({ok:false}))}
 res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-length':Buffer.byteLength(page)});res.end(page);
 });
server.keepAliveTimeout=65000;
server.headersTimeout=66000;
server.requestTimeout=15000;
server.on('clientError',(err,socket)=>{try{socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')}catch{}});
server.listen(PORT,'0.0.0.0',()=>console.log('Third Gate arbitrage site on '+PORT));
scan();refreshAccount();setInterval(scan,20000);setInterval(refreshAccount,30000);setInterval(()=>{ if(marketCache.size) publishMarketCache(true); },1000);