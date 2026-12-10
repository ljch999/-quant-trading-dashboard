import express from "express";
import crypto from "node:crypto";
import WebSocket from "ws";

const app=express();
app.use(express.json({limit:"32kb"}));
app.use(express.static("public"));

const PORT=process.env.PORT||10000;
const HOST="https://api.gateio.ws";
const PREFIX="/api/v4";

let runtimeCreds={key:"",secret:""};
const contractCache=new Map();
const spotMarketCache=new Map();
const futuresMarketCache=new Map();
let wsStarted=false, fastScanTimer=null;
const openingPairs=new Set();
const LIVE_TRADING=String(process.env.LIVE_TRADING||"false").toLowerCase()==="true";
const FUTURES_LEVERAGE=1;

let state={
  enabled:false,
  scanning:false,
  lastScan:0,
  lastError:"",
  totalBalance:null,
  opportunities:[],
  scannedContracts:0,
  trades:[],
  config:{nearMinutes:30, maxConcurrent:3, minNetRate:0}
};

function creds(){
  return runtimeCreds.key&&runtimeCreds.secret
    ? runtimeCreds
    : {key:process.env.GATE_API_KEY||"",secret:process.env.GATE_API_SECRET||""};
}
function sign(method,path,query="",body=""){
  const {secret}=creds();
  const ts=Math.floor(Date.now()/1000).toString();
  const bodyHash=crypto.createHash("sha512").update(body).digest("hex");
  const msg=[method.toUpperCase(),PREFIX+path,query,bodyHash,ts].join("\n");
  return {Timestamp:ts,KEY:creds().key,SIGN:crypto.createHmac("sha512",secret).update(msg).digest("hex")};
}
async function gate(method,path,{query="",body=null,auth=false}={}){
  const qs=query||"";
  const url=HOST+PREFIX+path+(qs?"?"+qs:"");
  const raw=body==null?"":JSON.stringify(body);
  const headers={"Accept":"application/json","Content-Type":"application/json","X-Gate-Size-Decimal":"1"};
  if(auth) Object.assign(headers,sign(method,path,qs,raw));
  const r=await fetch(url,{method,headers,body:raw||undefined});
  const txt=await r.text();
  let data; try{data=JSON.parse(txt)}catch{data=txt}
  if(!r.ok) throw new Error("Gate "+r.status+": "+(data?.label||data?.message||txt).slice?.(0,300));
  return data;
}
function n(v){const x=Number(v);return Number.isFinite(x)?x:0}
function d01(v){return Math.round(n(v)*10)/10}
function pct(v){return (n(v)*100).toFixed(4)+"%"}
function now(){return Date.now()}
async function getBalance(){
  if(!creds().key||!creds().secret) return null;
  const [spot,fut]=await Promise.all([
    gate("GET","/spot/accounts",{auth:true}),
    gate("GET","/futures/usdt/accounts",{auth:true})
  ]);
  const usdt=spot.find(x=>x.currency==="USDT");
  const spotUsdt=n(usdt?.available)+n(usdt?.locked);
  const futuresTotal=n(fut?.total);
  const futuresAvailable=n(fut?.available);
  return {spotUsdt:d01(spotUsdt),futuresTotal:d01(futuresTotal),futuresAvailable:d01(futuresAvailable),total:d01(spotUsdt+futuresTotal),updatedAt:now()};
}
async function getAllContracts(){
  // Gate's current API accepts the contracts collection without pagination.
  // Avoid sending optional limit/offset parameters that can trigger INVALID_PARAM_VALUE.
  const batch=await gate("GET","/futures/usdt/contracts");
  return (Array.isArray(batch)?batch:[]).filter(x=>x.status==="trading"&&!x.in_delisting);
}
function wsSend(ws,channel,payload){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({time:Math.floor(Date.now()/1000),channel,event:"subscribe",payload}));}
function chunks(a,size=200){const out=[];for(let i=0;i<a.length;i+=size)out.push(a.slice(i,i+size));return out}
function scheduleFastScan(){if(fastScanTimer)return;fastScanTimer=setTimeout(()=>{fastScanTimer=null;fastScan()},5)}
async function refreshContractCache(){const cs=await getAllContracts();contractCache.clear();for(const c of cs)contractCache.set(c.name,c);state.scannedContracts=cs.length;return cs}
function fastScan(){
  if(!contractCache.size)return state.opportunities;
  const t=Date.now()/1000,rows=[];
  for(const [pair,c] of contractCache){
    const s=spotMarketCache.get(pair),f=futuresMarketCache.get(pair);if(!s||!f)continue;
    const next=n(c.funding_next_apply),rate=n(f.funding_rate??c.funding_rate);
    const spotAsk=n(s.a||s.lowest_ask||s.last),spotBid=n(s.b||s.highest_bid||s.last),futBid=n(f.b||f.bid||f.last||f.mark_price),futAsk=n(f.a||f.ask||f.last||f.mark_price);
    if(!(next>t&&rate>0&&spotAsk>0&&futBid>0))continue;
    const seconds=Math.max(0,next-t),minutes=seconds/60,spotFee=.001,futFee=n(c.taker_fee_rate)||.00075,multiplier=Math.abs(n(c.quanto_multiplier)||1);
    const minSize=n(c.order_size_min),maxSize=n(c.order_size_max),entrySpread=Math.max(0,(futBid-spotAsk)/spotAsk),netRate=rate-(2*spotFee+2*futFee)-entrySpread;
    // Keep the best 200 positive-funding candidates visible even when net edge is not yet positive.
    // The trading worker still requires estimatedNetRate > 0 before placing any order.
    rows.push({pair,rate,nextFundingAt:next*1000,secondsToFunding:Math.round(seconds),minutesToFunding:Number(minutes.toFixed(2)),spotAsk,spotBid,futBid,futAsk,basis:(futBid-spotAsk)/spotAsk,estimatedNetRate:netRate,quantoMultiplier:multiplier,orderSizeMin:minSize,orderSizeMax:maxSize,estimatedNetPct:Number((netRate*100).toFixed(4)),score:(minutes<=state.config.nearMinutes?100000:0)+netRate*1e6-(minutes*10)});
  }
  rows.sort((a,b)=>a.secondsToFunding-b.secondsToFunding || b.estimatedNetRate-a.estimatedNetRate);state.opportunities=rows.slice(0,200);state.lastScan=now();return state.opportunities;
}
function connectWs(url,onOpen,onMessage,label){
  let ws;const start=()=>{ws=new WebSocket(url,{headers:{"timeUnit":"microsecond"}});
    ws.on("open",()=>{try{onOpen(ws)}catch(e){state.lastError=label+" subscribe: "+e.message}});
    ws.on("message",raw=>{try{onMessage(JSON.parse(raw.toString()))}catch(e){state.lastError=label+" message: "+e.message}});
    ws.on("error",e=>{state.lastError=label+" websocket: "+e.message});ws.on("close",()=>setTimeout(start,1000));};start();
}
async function startMarketStreams(){
  if(wsStarted)return;wsStarted=true;
  try{
    const cs=await refreshContractCache(),pairs=cs.map(x=>x.name);
    connectWs("wss://fx-ws.gateio.ws/v4/ws/usdt?timeUnit=microsecond",ws=>{for(const part of chunks(pairs)){wsSend(ws,"futures.book_ticker",part);wsSend(ws,"futures.tickers",part)}},msg=>{
      if(msg.channel==="futures.book_ticker"&&msg.event==="update"&&msg.result){const r=msg.result,o=futuresMarketCache.get(r.s)||{};futuresMarketCache.set(r.s,{...o,b:r.b,a:r.a,updatedAt:msg.time_us||msg.time_ms||Date.now()});scheduleFastScan()}
      else if(msg.channel==="futures.tickers"&&msg.event==="update"&&Array.isArray(msg.result)){for(const r of msg.result){const o=futuresMarketCache.get(r.contract)||{};futuresMarketCache.set(r.contract,{...o,...r,updatedAt:msg.time_us||msg.time_ms||Date.now()})}scheduleFastScan()}
    },"Gate futures");
    connectWs("wss://api.gateio.ws/ws/v4/?timeUnit=microsecond",ws=>{for(const part of chunks(pairs))wsSend(ws,"spot.book_ticker",part)},msg=>{
      if(msg.channel==="spot.book_ticker"&&msg.event==="update"&&msg.result){const r=msg.result;spotMarketCache.set(r.s,{b:r.b,a:r.a,updatedAt:r.t_us||r.t||msg.time_us||msg.time_ms||Date.now()});scheduleFastScan()}
    },"Gate spot");
    setInterval(async()=>{try{await refreshContractCache()}catch(e){state.lastError="刷新合约: "+e.message}},30000);
  }catch(e){state.lastError="启动 WebSocket: "+e.message;wsStarted=false}
}

async function updateBalance(){
  try{
    if(creds().key&&creds().secret) state.totalBalance=await getBalance();
  }catch(e){
    state.lastError=e.message;
  }
}
async function scan(){
  if(state.scanning)return state.opportunities;
  state.scanning=true; state.lastError="";
  try{
    const [contracts,tickers,spotTickers]=await Promise.all([
      getAllContracts(),
      gate("GET","/futures/usdt/tickers"),
      gate("GET","/spot/tickers")
    ]);
    const spotMap=new Map((spotTickers||[]).map(x=>[x.currency_pair,x]));
    const futMap=new Map((tickers||[]).map(x=>[x.contract,x]));
    const t=Date.now()/1000;
    const rows=[];
    for(const c of contracts){
      const pair=c.name;
      const s=spotMap.get(pair), f=futMap.get(pair);
      if(!s||!f)continue;
      const next=n(f.funding_next_apply)||n(c.funding_next_apply);
      const rate=n(f.funding_rate_next ?? f.funding_rate ?? c.funding_rate);
      const spotAsk=n(s.lowest_ask||s.last);
      const spotBid=n(s.highest_bid||s.last);
      const futAsk=n(f.lowest_ask||f.last||f.mark_price);
      const futBid=n(f.highest_bid||f.last||f.mark_price);
      if(!(next>t&&rate>0&&spotAsk>0&&futBid>0))continue;
      const seconds=Math.max(0,next-t);
      const minutes=seconds/60;
      const spotFee=0.001;
      const futFee=n(c.taker_fee_rate)||0.00075;
      const multiplier=Math.abs(n(c.quanto_multiplier)||1);
      const minSize=n(c.order_size_min);
      const maxSize=n(c.order_size_max);
      const entrySpread=Math.max(0,(futBid-spotAsk)/spotAsk);
      const roundTripFees=2*spotFee+2*futFee;
      const netRate=rate-roundTripFees-entrySpread;
      // Keep candidates visible; auto-trading still requires estimatedNetRate > 0.
      rows.push({
        pair,rate,nextFundingAt:next*1000,secondsToFunding:Math.round(seconds),
        minutesToFunding:Number(minutes.toFixed(2)),
        spotAsk,spotBid,futBid,futAsk,
        basis:(futBid-spotAsk)/spotAsk,
        estimatedNetRate:netRate,
        quantoMultiplier:multiplier,
        orderSizeMin:minSize,
        orderSizeMax:maxSize,
        estimatedNetPct:Number((netRate*100).toFixed(4)),
        score: (minutes<=state.config.nearMinutes?100000:0)+netRate*1e6-(minutes*10)
      });
    }
    rows.sort((a,b)=>a.secondsToFunding-b.secondsToFunding || b.estimatedNetRate-a.estimatedNetRate);
    state.opportunities=rows.slice(0,200);
    state.scannedContracts=contracts.length;
    state.lastScan=now();
    return state.opportunities;
  }catch(e){
    state.lastError=e.message;
    return state.opportunities;
  }finally{state.scanning=false}
}
async function setFuturesLeverage(contract){
  if(FUTURES_LEVERAGE!==1) throw new Error("杠杆配置异常：必须为1x");
  const query="leverage=1";
  return gate("POST",`/futures/usdt/positions/${encodeURIComponent(contract)}/leverage`,{query,auth:true});
}
async function placeFundingArb(o){
  if(!state.enabled) throw new Error("自动套利已关闭");
  if(!LIVE_TRADING) throw new Error("真实交易未开启（LIVE_TRADING=false）");
  const c=creds(); if(!c.key||!c.secret)throw new Error("Gate API 未连接");
  if(openingPairs.has(o.pair)) throw new Error("该币种正在开仓处理中");
  openingPairs.add(o.pair);
  if(state.trades.filter(x=>x.status==="OPEN").length>=state.config.maxConcurrent)throw new Error("达到同时持仓上限");
  try {
  const bal=await getBalance();
  const spotAvailable=n(bal?.spotUsdt);
  const futuresAvailable=n(bal?.futuresAvailable);
  const total=n(bal?.total);
  if(total<=0)throw new Error("总资金不足");
  const spotBudget=d01(total*0.50);
  const futuresBudget=d01(total*0.50);
  const capitalPerSide=d01(Math.min(spotAvailable,spotBudget,futuresAvailable,futuresBudget));
  const notional=d01(capitalPerSide/Math.max(1,state.config.maxConcurrent));
  if(notional<=0)throw new Error("现货或合约可用资金不足");
  const contract=o.pair;
  // Force the futures position to 1x isolated leverage before opening the hedge.
  await setFuturesLeverage(contract);
  const multiplier=Math.abs(n(o.quantoMultiplier)||1);
  const rawSize=notional/(Math.max(1,n(o.futBid))*multiplier);
  const minSize=Math.max(0,n(o.orderSizeMin));
  const maxSize=Math.max(0,n(o.orderSizeMax));
  let size=Math.floor(rawSize);
  if(minSize>0) size=Math.max(size,Math.ceil(minSize));
  if(maxSize>0) size=Math.min(size,Math.floor(maxSize));
  if(!Number.isFinite(size)||size<=0)throw new Error("资金不足以满足该合约最小下单张数");
  const actualNotional=d01(size*multiplier*Math.max(1,n(o.futBid)));
  if(actualNotional>spotBudget*0.9||actualNotional>futuresBudget*0.9)throw new Error("下单规模超过50/50资金预算");
  // Positive funding: buy spot with quote USDT + short perpetual.
  // If the second leg fails, immediately unwind the first leg.
  const spot=await gate("POST","/spot/orders",{auth:true,body:{
    currency_pair:o.pair,type:"market",account:"spot",side:"buy",
    amount:actualNotional.toFixed(8),time_in_force:"ioc"
  }});
  try{
    const fut=await gate("POST","/futures/usdt/orders",{auth:true,body:{
      contract,size:-size,price:"0",tif:"ioc",text:"t-arb-"+Date.now()
    }});
    if(fut?.status==="cancelled"||fut?.finish_as==="cancelled"){
      throw new Error("合约腿未成交，已准备撤销现货腿");
    }
    const trade={id:Date.now().toString(),pair:o.pair,notional:d01(actualNotional),spotOrder:spot?.id||null,futuresOrder:fut?.id||null,fundingAt:o.nextFundingAt,status:"OPEN",createdAt:now()};
    state.trades.unshift(trade); state.trades=state.trades.slice(0,100);
    return trade;
  }catch(e){
    const filledBase=n(spot?.filled_amount)||n(spot?.amount)*n(spot?.fill_price);
    if(filledBase>0){
      try{await gate("POST","/spot/orders",{auth:true,body:{
        currency_pair:o.pair,type:"market",account:"spot",side:"sell",
        amount:filledBase.toFixed(12),time_in_force:"ioc"
      }})}catch(rollback){state.lastError="套利第二腿失败，现货回滚也失败："+rollback.message}
    }
    throw e;
  }
  } finally {
    openingPairs.delete(o.pair);
  }
}
async function closeTrade(trade){
  // Conservative close endpoint: caller must confirm positions exist; use market IOC on both legs.
  const pair=trade.pair;
  const futPos=await gate("GET",`/futures/usdt/positions/${encodeURIComponent(pair)}`,{auth:true});
  const size=n(futPos?.size);
  if(size!==0){
    await gate("POST","/futures/usdt/orders",{auth:true,body:{contract:pair,size:0,price:"0",tif:"ioc",close:true,text:"t-close-"+Date.now()}});
  }
  const base=pair.split("_")[0];
  const accounts=await gate("GET","/spot/accounts",{auth:true});
  const asset=accounts.find(x=>x.currency===base);
  const qty=n(asset?.available);
  if(qty>0){
    await gate("POST","/spot/orders",{auth:true,body:{currency_pair:pair,type:"market",account:"spot",side:"sell",amount:qty.toString(),time_in_force:"ioc"}});
  }
  trade.status="CLOSED"; trade.closedAt=now();
}
async function worker(){
  try{
    fastScan();
    if(!state.enabled)return;
    const t=now();
    for(const o of state.opportunities){
      if(o.minutesToFunding<=state.config.nearMinutes && o.estimatedNetRate>0){
        const existing=state.trades.find(x=>x.status==="OPEN"&&x.pair===o.pair);
        if(!existing && !openingPairs.has(o.pair)){
          try{await placeFundingArb(o)}catch(e){state.lastError=e.message}
        }
      }
    }
    for(const tr of state.trades.filter(x=>x.status==="OPEN")){
      if(tr.fundingAt && t>=tr.fundingAt+5000){
        try{await closeTrade(tr)}catch(e){state.lastError=e.message}
      }
    }
  }catch(e){state.lastError=e.message}
}
setInterval(worker,50);
startMarketStreams();
updateBalance();

app.get("/api/state",async(req,res)=>{
  await updateBalance();
  res.json({...state,connected:!!(creds().key&&creds().secret),liveTrading:LIVE_TRADING});
});
app.get("/api/balance",async(req,res)=>{try{res.json(await getBalance())}catch(e){res.status(400).json({error:e.message})}});
app.get("/api/scan",async(req,res)=>{try{const opportunities=contractCache.size?fastScan():await scan();res.json({opportunities,scannedContracts:state.scannedContracts,lastScan:state.lastScan})}catch(e){res.status(400).json({error:e.message})}});
app.post("/api/toggle",(req,res)=>{state.enabled=!!req.body?.enabled;res.json({enabled:state.enabled})});
app.post("/api/connect",async(req,res)=>{
  const key=String(req.body?.key||"").trim(), secret=String(req.body?.secret||"").trim();
  if(!key||!secret)return res.status(400).json({error:"请输入 API Key 和 Secret"});
  const old=runtimeCreds; runtimeCreds={key,secret};
  try{
    await gate("GET","/spot/accounts",{auth:true});
    await gate("GET","/futures/usdt/accounts",{auth:true});
    state.totalBalance=await getBalance();
    res.json({connected:true,message:"Gate API 验证成功；真实余额已读取。长期使用请把 Key/Secret 配置到 Render 环境变量。"});
  }catch(e){runtimeCreds=old;res.status(401).json({connected:false,error:e.message})}
});
app.post("/api/trade",async(req,res)=>{try{res.json(await placeFundingArb(req.body))}catch(e){res.status(400).json({error:e.message})}});
app.post("/api/close/:id",async(req,res)=>{
  const tr=state.trades.find(x=>x.id===req.params.id);
  if(!tr)return res.status(404).json({error:"交易不存在"});
  try{await closeTrade(tr);res.json(tr)}catch(e){res.status(400).json({error:e.message})}
});
app.get("/health",(req,res)=>res.json({ok:true,time:now()}));
app.listen(PORT,()=>console.log("Gate arbitrage agent listening on",PORT));
