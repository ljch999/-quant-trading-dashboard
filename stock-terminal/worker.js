const{createClient}=require("redis");const R=process.env.REDIS_URL,G="https://api.gateio.ws/api/v4/futures/usdt";const r=createClient({url:R});r.on("error",e=>console.error(e.message));
let s={enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"等待实时市场信号",lastEntry:0,lastResetAt:0};
const H={"User-Agent":"Jiacheng-AI-Master/4.0","Accept":"application/json"};
const j=async u=>{let x=await fetch(u,{headers:H});if(!x.ok)throw Error("Gate "+x.status);return x.json()};
const P=x=>Array.isArray(x)&&x.length>=6?{t:+x[0],v:+x[1],c:+x[2],h:+x[3],l:+x[4],o:+x[5]}:null;
const E=(a,n)=>{if(!a.length)return 0;let e=a[0],k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e};
const RS=(a,n=14)=>{if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100};
const AT=(c,n=14)=>{if(c.length<n+1)return 0;let z=0;for(let i=c.length-n;i<c.length;i++)z+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));return z/n};
const add=(text,pnl=0)=>{s.orders.push({time:new Date().toLocaleTimeString("zh-CN"),text,pnl});s.orders=s.orders.slice(-50)};
function decide(frames,p){
 const names=Object.keys(frames), info={}; let all=[];
 for(const tf of names){
  const x=frames[tf], C=x.map(z=>z.c), close=C.at(-1), prev=C.at(-2);
  if(!close||!prev||C.length<30) continue;
  const e20=E(C,20),e50=E(C,50),rsi=RS(C),atr=AT(x),avgV=x.slice(-20).reduce((v,z)=>v+(+z.v||0),0)/20,volNow=+x.at(-1).v||0;
  const high=Math.max(...x.slice(-20,-1).map(z=>z.h)),low=Math.min(...x.slice(-20,-1).map(z=>z.l));
  info[tf]={bull:e20>e50,bear:e20<e50,rsi,atr,vol:atr/p,volume:volNow>=avgV*1.02,breakUp:p>high,breakDn:p<low,above:p>e20,below:p<e20};
  const f=info[tf];
  const candidates=[
   ["LONG","趋势突破",f.bull&&f.breakUp&&f.volume,96],
   ["SHORT","趋势突破",f.bear&&f.breakDn&&f.volume,96],
   ["LONG","趋势跟随",f.bull&&f.above&&f.rsi>50&&f.rsi<72,82],
   ["SHORT","趋势跟随",f.bear&&f.below&&f.rsi<50&&f.rsi>28,82],
   ["LONG","动量",f.rsi>55&&f.rsi<70&&close>prev&&f.volume,78],
   ["SHORT","动量",f.rsi<45&&f.rsi>30&&close<prev&&f.volume,78],
   ["LONG","均值回归",f.rsi<30&&close>prev&&p<f.e20*1.003,70],
   ["SHORT","均值回归",f.rsi>70&&close<prev&&p>f.e20*.997,70]
  ];
  for(const q of candidates)if(q[2])all.push({side:q[0],strategy:q[1],score:q[3],tf,atr});
 }
 const weights={"5m":1,"15m":1.15,"30m":1.25,"1h":1.4,"4h":1.7,"1d":2};
 const vote={LONG:0,SHORT:0};
 for(const tf of names){const f=info[tf];if(f){if(f.bull)vote.LONG+=weights[tf]||1;if(f.bear)vote.SHORT+=weights[tf]||1}}
 const higher={LONG:0,SHORT:0},mid={LONG:0,SHORT:0};
 for(const tf of ["1d","4h"]){const f=info[tf];if(f){if(f.bull)higher.LONG+=weights[tf];if(f.bear)higher.SHORT+=weights[tf]}}
 for(const tf of ["1h","30m","15m"]){const f=info[tf];if(f){if(f.bull)mid.LONG+=weights[tf];if(f.bear)mid.SHORT+=weights[tf]}}
 all.sort((a,b)=>(b.score*(weights[b.tf]||1))-(a.score*(weights[a.tf]||1)));
 const q=all[0], overall=vote.LONG>vote.SHORT?"LONG":vote.SHORT>vote.LONG?"SHORT":"WAIT";
 const high= higher.LONG>higher.SHORT?"LONG":higher.SHORT>higher.LONG?"SHORT":"WAIT";
 const middle=mid.LONG>mid.SHORT?"LONG":mid.SHORT>mid.LONG?"SHORT":"WAIT";
 if(!q)return{side:"WAIT",score:0,at:info["5m"]?.atr||info["15m"]?.atr||0,text:"全周期扫描：暂未形成有效策略信号"};
 // 高周期只负责大方向过滤，中周期确认，短周期负责找进场；不再要求6个周期全部同向。
 const alignedHigh=high==="WAIT"||q.side===high;
 const alignedMid=middle==="WAIT"||q.side===middle;
 const shortTf=q.tf==="5m"||q.tf==="15m"||q.tf==="30m";
 const enough=(alignedHigh&&alignedMid)||(!shortTf&&q.score>=82);
 if(!enough)return{side:"WAIT",score:0,at:q.atr,text:"全周期扫描：大方向与进场信号暂未形成有效组合，等待确认"};
 const boost=alignedHigh?6:0;
 const finalScore=Math.min(99,q.score+boost);
 return{side:q.side,score:finalScore,at:q.atr,text:"全周期自动择优："+q.tf+" · "+q.strategy+" · "+q.side+" · 高周期方向/中周期确认/短周期进场综合"};
}
function resetState(){return{enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"已重置，等待实时市场信号",lastEntry:0,lastResetAt:Date.now()}};
async function save(){await r.set("jc:state",JSON.stringify({...s,updatedAt:Date.now()}))}
function close(p,price,reason){let d=p.side==="LONG"?1:-1,u=(price-p.entry)*p.qty*d;s.realized+=u;s.balance+=p.margin+u;s.equity=s.balance+s.allocated;s.wins+=u>=0?1:0;s.losses+=u<0?1:0;add(reason+" "+p.side,u);s.positions=s.positions.filter(x=>x.id!==p.id)}
async function tick(){
 let ctl=JSON.parse(await r.get("jc:control")||'{"enabled":false,"amount":0}');
 if(ctl.resetAt&&ctl.resetAt>(s.lastResetAt||0)){s=resetState();s.lastResetAt=ctl.resetAt;await save();return}
 if(ctl.enabled&&!s.enabled){let a=Math.min(Math.max(0,+ctl.amount||0),s.balance);s.allocated=a;s.balance-=a;s.equity=s.balance+s.allocated;s.realized=0;s.positions=[];s.orders=[];add("自动化启动 · 多策略自适应")}
 if(!ctl.enabled&&s.enabled){let price=s.lastPrice||0;for(const p of s.positions.slice())if(price)close(p,price,"自动化关闭平仓");s.enabled=false;s.balance+=s.allocated;s.allocated=0;s.equity=s.balance}
 s.enabled=!!ctl.enabled;
 let[t,c5,c15,c30,h1,h4,d1]=await Promise.all([j(G+"/tickers?contract=BTC_USDT"),j(G+"/candlesticks?contract=BTC_USDT&interval=5m&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=15m&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=30m&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=1h&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=4h&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=1d&limit=120")]),price=+(t[0]?.last||0);s.lastPrice=price;if(!price)return;
 let c=c5.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),b=c15.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),m=c30.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),a=h1.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),h4c=h4.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),d1c=d1.map(P).filter(Boolean).sort((a,b)=>a.t-b.t);if(a.length<60||b.length<40||c.length<35||h4c.length<30||d1c.length<30){await save();return}
 let q=decide({"5m":c,"15m":b,"30m":m,"1h":a,"4h":h4c,"1d":d1c},price);s.decision=q.side;s.decisionText=q.text;
 for(const p of s.positions.slice()){let d=p.side==="LONG"?1:-1;p.unrealized=(price-p.entry)*p.qty*d;if((p.side==="LONG"&&(price<=p.sl||price>=p.tp))||(p.side==="SHORT"&&(price>=p.sl||price<=p.tp))||((p.side==="LONG"&&q.side==="SHORT")||(p.side==="SHORT"&&q.side==="LONG")))close(p,price,q.side!==p.side&&q.side!=="WAIT"?"AI反转平仓":"AI止盈/止损")}
 if(s.enabled&&q.side!=="WAIT"&&Date.now()-s.lastEntry>15000&&s.allocated>0){
  let lev=q.score>=92?10:q.score>=80?7:5,risk=Math.max(q.at*1.2,price*.0025),riskPct=q.score>=92?.01:q.score>=80?.0075:.005,cap=Math.max(50,s.equity)*riskPct,qty=Math.max(.00001,Math.min(cap/risk,(s.equity*.2*lev)/price)),margin=qty*price/lev;
  if(margin<=s.allocated*.2){s.allocated-=margin;let sl=q.side==="LONG"?price-risk:price+risk,tp=q.side==="LONG"?price+q.at*2.2:price-q.at*2.2;s.positions.push({id:Date.now()+Math.random(),side:q.side,entry:price,qty,lev,margin,sl,tp,unrealized:0});add("AI自动开"+(q.side==="LONG"?"多":"空")+" · "+lev+"x · "+q.score+"分");s.lastEntry=Date.now()}
 }
 s.equity=s.balance+s.allocated+s.positions.reduce((x,p)=>x+(p.unrealized||0),0);s.peak=Math.max(s.peak,s.equity);s.maxdd=Math.max(s.maxdd,(s.peak-s.equity)/Math.max(1,s.peak)*100);await save()
}
async function main(){await r.connect();let x=JSON.parse(await r.get("jc:state")||"null");if(x)s={...s,...x};console.log("Jiacheng AI Master adaptive strategy worker started");for(;;){try{await tick()}catch(e){console.error(e.message)}await new Promise(z=>setTimeout(z,1200))}}
main().catch(e=>{console.error(e);process.exit(1)})