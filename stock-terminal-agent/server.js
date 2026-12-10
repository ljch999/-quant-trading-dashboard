import express from "express";

const app=express();
app.use(express.static("public"));
const PORT=process.env.PORT||10000;
const API="https://api.gateio.ws/api/v4";
const cache=new Map();

async function gate(path){
  const r=await fetch(API+path,{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(9000)});
  const text=await r.text(); let data; try{data=JSON.parse(text)}catch{data=text}
  if(!r.ok) throw new Error("Gate "+r.status);
  return data;
}
const n=v=>Number.isFinite(Number(v))?Number(v):0;
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const sma=(a,p)=>a.length>=p?avg(a.slice(-p)):avg(a);
function ema(a,p){if(!a.length)return 0;let e=a[0],k=2/(p+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e}
function std(a,p){const x=a.slice(-p),m=avg(x);return Math.sqrt(avg(x.map(v=>(v-m)**2)))}
function rsi(a,p=14){if(a.length<=p)return 50;let g=0,l=0;for(let i=1;i<=p;i++){let d=a[i]-a[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}g/=p;l/=p;for(let i=p+1;i<a.length;i++){let d=a[i]-a[i-1];g=(g*(p-1)+Math.max(d,0))/p;l=(l*(p-1)+Math.max(-d,0))/p}return l===0?100:100-100/(1+g/l)}
function macd(a){const line=a.length?ema(a,12)-ema(a,26):0;const histSeries=[];for(let i=Math.max(0,a.length-60);i<a.length;i++){const s=a.slice(0,i+1);histSeries.push(ema(s,12)-ema(s,26))}const signal=ema(histSeries,9);return {line,signal,hist:line-signal}}
function atr(c,p=14){if(c.length<2)return 0;const tr=[];for(let i=1;i<c.length;i++)tr.push(Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c)));return avg(tr.slice(-p))}
function adx(c,p=14){if(c.length<p+2)return {adx:0,plus:0,minus:0};let trs=[],pls=[],mis=[];for(let i=1;i<c.length;i++){const up=c[i].h-c[i-1].h,down=c[i-1].l-c[i].l;trs.push(Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c)));pls.push(up>down&&up>0?up:0);mis.push(down>up&&down>0?down:0)}const T=avg(trs.slice(-p))||1,P=avg(pls.slice(-p))/T*100,M=avg(mis.slice(-p))/T*100;return {adx:Math.abs(P-M)/(P+M||1)*100,plus:P,minus:M}}
function stochRsi(a,p=14){if(a.length<p*2)return 50;const rs=[];for(let i=p;i<a.length;i++)rs.push(rsi(a.slice(0,i+1),p));const x=rs.slice(-p),lo=Math.min(...x),hi=Math.max(...x);return hi===lo?50:(x[x.length-1]-lo)/(hi-lo)*100}
function cci(c,p=20){const tp=c.map(x=>(x.h+x.l+x.c)/3),x=tp.slice(-p),m=avg(x),dev=avg(x.map(v=>Math.abs(v-m)));return dev? (tp.at(-1)-m)/(0.015*dev):0}
function roc(a,p=12){return a.length>p?(a.at(-1)/a.at(-1-p)-1)*100:0}
function obv(c){let v=0;for(let i=1;i<c.length;i++)v+=c[i].c>c[i-1].c?c[i].v:c[i].c<c[i-1].c?-c[i].v:0;return v}
function vwap(c){let pv=0,v=0;for(const x of c){const tp=(x.h+x.l+x.c)/3;pv+=tp*x.v;v+=x.v}return v?pv/v:0}
function kdj(c,p=9){if(c.length<p)return {k:50,d:50,j:50};let k=50,d=50;for(let i=p-1;i<c.length;i++){const x=c.slice(i-p+1,i+1),hi=Math.max(...x.map(z=>z.h)),lo=Math.min(...x.map(z=>z.l));const r=hi===lo?50:(c[i].c-lo)/(hi-lo)*100;k=k*2/3+r/3;d=d*2/3+k/3}return {k,d,j:3*k-2*d}}
function candles(raw){return raw.map(x=>Array.isArray(x)?{t:n(x[0]),v:n(x[1]),c:n(x[2]),h:n(x[3]),l:n(x[4]),o:n(x[5])}:{t:n(x.t),v:n(x.v||x.sum),c:n(x.c),h:n(x.h),l:n(x.l),o:n(x.o)}).filter(x=>x.c)}
function indicators(c){
  const a=c.map(x=>x.c), last=a.at(-1), m=macd(a), bbm=sma(a,20), bbs=std(a,20), ad=adx(c), st=stochRsi(a);
  const bb={mid:bbm,upper:bbm+2*bbs,lower:bbm-2*bbs,width:bbm?(4*bbs/bbm*100):0};
  const at=atr(c), cc=cci(c), ro=roc(a), vw=vwap(c), ob=obv(c);
  const ema9=ema(a,9),ema20=ema(a,20),ema50=ema(a,50),ema200=ema(a,200);
  let score=0; const add=(v)=>score+=v;
  add(last>ema20?1:-1);add(last>ema50?1:-1);add(last>ema200?1:-1);add(m.hist>0?1:-1);add(rsi(a)>55?1:rsi(a)<45?-1:0);add(st>55?1:st<45?-1:0);add(cc>100?1:cc<-100?-1:0);add(ro>0?1:-1);add(ad.plus>ad.minus?1:-1);add(last>vw?1:-1);add(last>bb.upper?-1:last<bb.lower?1:0);
  return {price:last,sma20:sma(a,20),sma50:sma(a,50),sma200:sma(a,200),ema9,ema20,ema50,ema200,rsi:rsi(a),stochRsi:st,macd:m,adx:ad.adx,plusDI:ad.plus,minusDI:ad.minus,cci:cc,roc:ro,atr:at,bb,std:bbs,obv:ob,vwap:vw,kdj:kdj(c),score,maxScore:11};
}
function classify(x){
  const s=x.score/x.maxScore;
  return s>=.45?"强势看多":s>=.15?"偏多":s<=-.45?"强势看空":s<=-.15?"偏空":"震荡中性";
}
async function getData(){
  const now=Date.now(), hit=cache.get("all"); if(hit&&now-hit.at<5000)return hit.data;
  const intervals=["1m","5m","15m","30m","1h","4h","1d"];
  const paths=intervals.map(i=>"/spot/candlesticks?currency_pair=ETH_USDT&interval="+i+"&limit=300");
  const [spotTick,futTick,book,fbook,stats,contract,...raw]=await Promise.all([
    gate("/spot/tickers?currency_pair=ETH_USDT"),
    gate("/futures/usdt/tickers?contract=ETH_USDT"),
    gate("/spot/order_book?currency_pair=ETH_USDT&limit=30"),
    gate("/futures/usdt/order_book?contract=ETH_USDT&limit=30"),
    gate("/futures/usdt/contract_stats?contract=ETH_USDT&limit=2"),
    gate("/futures/usdt/contracts/ETH_USDT"),
    ...paths.map(gate)
  ]);
  const frames={}; intervals.forEach((i,j)=>{const c=candles(raw[j]);frames[i]={candles:c,ind:indicators(c)}})
  const s=spotTick?.[0]||{}, f=futTick?.[0]||{}, st=stats?.[0]||{};
  const levels=x=>Array.isArray(x)?[n(x[0]),n(x[1])]:[n(x?.p),n(x?.s)];
  const bids=(book.bids||[]).map(levels).filter(x=>x[0]>0&&x[1]>=0),asks=(book.asks||[]).map(levels).filter(x=>x[0]>0&&x[1]>=0);
  const fbids=(fbook.bids||[]).map(levels).filter(x=>x[0]>0&&x[1]>=0),fasks=(fbook.asks||[]).map(levels).filter(x=>x[0]>0&&x[1]>=0);
  const bidVol=bids.reduce((a,x)=>a+x[1],0),askVol=asks.reduce((a,x)=>a+x[1],0);
  const fb=fbids.reduce((a,x)=>a+x[1],0),fa=fasks.reduce((a,x)=>a+x[1],0);
  const price=n(s.last||f.last), scores=["5m","15m","1h","4h","1d"].map(i=>frames[i].ind.score/frames[i].ind.maxScore);
  const composite=avg(scores);
  const support=Math.min(...frames["1h"].candles.slice(-50).map(x=>x.l)),resistance=Math.max(...frames["1h"].candles.slice(-50).map(x=>x.h));
  const data={ts:now,source:"Gate.io",symbol:"ETH/USDT",price,spot:{change24:n(s.change_percentage),high24:n(s.high_24h),low24:n(s.low_24h),volume24:n(s.base_volume||s.volume_24h)},futures:{last:n(f.last),mark:n(f.mark_price),index:n(f.index_price),funding:n(f.funding_rate),nextFunding:n(f.funding_next_apply||contract.funding_next_apply),change24:n(f.change_percentage)},contract:{minOrder:n(contract.order_size_min)||0.1,leverageMax:n(contract.leverage_max)},frames,composite:{score:composite*100,label:composite>=.45?"强势看多":composite>=.15?"偏多":composite<=-.45?"强势看空":composite<=-.15?"偏空":"震荡中性"},levels:{support,resistance},book:{spotBid:bidVol,spotAsk:askVol,spotImbalance:(bidVol+askVol)?(bidVol-askVol)/(bidVol+askVol)*100:0,futImbalance:(fb+fa)?(fb-fa)/(fb+fa)*100:0,bids:bids.slice(0,10),asks:asks.slice(0,10)},stats:{openInterest:n(st.open_interest),openInterestUsd:n(st.open_interest_usd),topLsrAccount:n(st.top_lsr_account),topLsrSize:n(st.top_lsr_size),longUsers:n(st.long_users),shortUsers:n(st.short_users),longTaker:n(st.long_taker_size),shortTaker:n(st.short_taker_size)},server:{cacheMs:5000}};
  cache.set("all",{at:now,data});return data;
}
app.get("/health",(req,res)=>res.json({ok:true,service:"gate-eth-analysis"}));
app.get("/api/eth-analysis",async(req,res)=>{try{res.json(await getData())}catch(e){res.status(502).json({error:e.message})}});
app.listen(PORT,()=>console.log("Gate ETH analysis listening on "+PORT));