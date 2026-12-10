import express from "express";

const app = express();
app.use(express.json({limit:"32kb"}));
app.use(express.static("public"));
const PORT = process.env.PORT || 10000;
const HOST = "https://api.gateio.ws/api/v4";
let cache = {data:null, at:0};

async function gate(path){
  const r = await fetch(HOST + path, {headers:{"Accept":"application/json"}});
  const t = await r.text();
  let d; try{d=JSON.parse(t)}catch{d=t}
  if(!r.ok) throw new Error("Gate "+r.status+": "+(d?.label||d?.message||t).slice?.(0,200));
  return d;
}
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:0};
function ema(values,p){
  if(!values.length)return 0;
  const k=2/(p+1); let e=values[0];
  for(let i=1;i<values.length;i++)e=values[i]*k+e*(1-k);
  return e;
}
function rsi(values,p=14){
  if(values.length<=p)return 50;
  let gain=0,loss=0;
  for(let i=1;i<=p;i++){const d=values[i]-values[i-1];if(d>=0)gain+=d;else loss-=d}
  gain/=p;loss/=p;
  for(let i=p+1;i<values.length;i++){const d=values[i]-values[i-1];const g=Math.max(0,d),l=Math.max(0,-d);gain=(gain*(p-1)+g)/p;loss=(loss*(p-1)+l)/p}
  return loss===0?100:100-100/(1+gain/loss);
}
function analysis({price,change,rsi,ema20,ema50,support,resistance,funding}){
  let score=0,tags=[];
  if(price>ema20){score+=20;tags.push("价格站上EMA20")}else{score-=20;tags.push("价格跌破EMA20")}
  if(ema20>ema50){score+=25;tags.push("EMA20高于EMA50")}else{score-=25;tags.push("EMA20低于EMA50")}
  if(rsi<30){score+=15;tags.push("RSI超卖")}else if(rsi>70){score-=15;tags.push("RSI超买")}else if(rsi>=50){score+=10;tags.push("RSI偏强")}else{score-=10;tags.push("RSI偏弱")}
  if(change>0){score+=10;tags.push("24h上涨")}else if(change<0){score-=10;tags.push("24h下跌")}
  if(funding>0.0003){score-=5;tags.push("资金费率偏高")}else if(funding<0){score+=5;tags.push("资金费率为负")}
  score=Math.max(-100,Math.min(100,Math.round(score)));
  const label=score>=45?"偏多":score<=-45?"偏空":"震荡/观望";
  let text=label+"。";
  if(price>resistance*0.995)text+="价格接近压力位，追涨风险较高；";
  else if(price<support*1.005)text+="价格接近支撑位，注意跌破风险；";
  else text+="当前位于支撑与压力之间；";
  text+=rsi>70?" RSI较高，短线注意回调。":rsi<30?" RSI较低，存在技术反弹可能。":" RSI处于常规区间。";
  return {score,label,text,tags};
}
async function getAnalysis(){
  const now=Date.now();
  if(cache.data&&now-cache.at<2500)return cache.data;
  const [ticker,ft,klines] = await Promise.all([
    gate("/spot/tickers?currency_pair=ETH_USDT"),
    gate("/futures/usdt/tickers?contract=ETH_USDT"),
    gate("/spot/candlesticks?currency_pair=ETH_USDT&interval=1m&limit=200")
  ]);
  const s=ticker?.[0]||{}, f=ft?.[0]||{};
  const rows=(Array.isArray(klines)?klines:[]).map(x=>({t:num(x[0]),v:num(x[1]),c:num(x[2]),h:num(x[3]),l:num(x[4]),o:num(x[5])})).filter(x=>x.c>0).sort((a,b)=>a.t-b.t);
  const closes=rows.map(x=>x.c);
  const price=num(s.last)||closes.at(-1), change=num(s.change_percentage), high=num(s.high_24h), low=num(s.low_24h), volume=num(s.base_volume);
  const e20=ema(closes,20),e50=ema(closes,50), rr=rsi(closes);
  const recent=closes.slice(-60), support=Math.min(...recent), resistance=Math.max(...recent);
  const funding=num(f.funding_rate), next=num(f.funding_next_apply), mark=num(f.mark_price);
  const signal=analysis({price,change,rsi:rr,ema20:e20,ema50:e50,support,resistance,funding});
  const data={price,change24h:change,high24h:high,low24h:low,volume24h:volume,ema20:e20,ema50:e50,rsi:rr,support,resistance,fundingRate:funding,nextFunding:next?next*1000:0,markPrice:mark,signal,analysis:signal.text,tags:signal.tags,updatedAt:now};
  cache={data,at:now};return data;
}
app.get("/api/eth-analysis",async(req,res)=>{try{res.json(await getAnalysis())}catch(e){res.status(502).json({error:e.message})}});
app.get("/health",(req,res)=>res.json({ok:true,time:Date.now(),service:"eth-analysis"}));
app.listen(PORT,()=>console.log("ETH analysis listening on "+PORT));
