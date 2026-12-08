const{createClient}=require("redis");const R=process.env.REDIS_URL,G="https://api.gateio.ws/api/v4/futures/usdt";const r=createClient({url:R});r.on("error",e=>console.error(e.message));
let s={enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"等待实时市场信号",lastEntry:0,lastResetAt:0};
const H={"User-Agent":"Jiacheng-AI-Master/4.0","Accept":"application/json"};
const j=async u=>{let x=await fetch(u,{headers:H});if(!x.ok)throw Error("Gate "+x.status);return x.json()};
const P=x=>Array.isArray(x)&&x.length>=6?{t:+x[0],v:+x[1],c:+x[2],h:+x[3],l:+x[4],o:+x[5]}:null;
const E=(a,n)=>{if(!a.length)return 0;let e=a[0],k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e};
const RS=(a,n=14)=>{if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100};
const AT=(c,n=14)=>{if(c.length<n+1)return 0;let z=0;for(let i=c.length-n;i<c.length;i++)z+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));return z/n};
const add=(text,pnl=0)=>{s.orders.push({time:new Date().toLocaleTimeString("zh-CN"),text,pnl});s.orders=s.orders.slice(-50)};
function decide(a,b,c,p){
 const A=a.map(x=>x.c),B=b.map(x=>x.c),C=c.map(x=>x.c),h20=E(A,20),h50=E(A,50),m9=E(B,9),m21=E(B,21),e21=E(C,21),at=AT(c),ri=RS(B),avgV=c.slice(-20).reduce((x,z)=>x+(+z.v||0),0)/20,lv=+c.at(-1).v||0,pr=C.at(-1),pv=C.at(-2);
 if(!pr||!pv)return{side:"WAIT",score:0,at:0,text:"数据不足"};
 const vol=at/p,tl=h20>h50,ts=h20<h50,ml=m9>m21&&ri>=48&&ri<=74,ms=m9<m21&&ri>=26&&ri<=52,vo=lv>=avgV*1.02,tr=vol>=.0008,near=Math.abs(p-e21)/p<=.004;
 const high=Math.max(...c.slice(-20,-1).map(x=>x.h)),low=Math.min(...c.slice(-20,-1).map(x=>x.l));
 const candidates=[
  ["LONG","趋势突破",tl&&ml&&p>high&&vo&&tr,94],
  ["SHORT","趋势突破",ts&&ms&&p<low&&vo&&tr,94],
  ["LONG","趋势回踩",tl&&ml&&near&&pr>e21&&pv<=e21&&vo&&tr,91],
  ["SHORT","趋势回踩",ts&&ms&&near&&pr<e21&&pv>=e21&&vo&&tr,91],
  ["LONG","趋势跟随",tl&&ml&&p>e21&&tr,78],
  ["SHORT","趋势跟随",ts&&ms&&p<e21&&tr,78],
  ["LONG","动量",m9>m21&&ri>55&&ri<70&&pr>pv&&vo,74],
  ["SHORT","动量",m9<m21&&ri<45&&ri>30&&pr<pv&&vo,74],
  ["LONG","均值回归",ri<30&&pr>pv&&p<e21*(1+.003),68],
  ["SHORT","均值回归",ri>70&&pr<pv&&p>e21*(1-.003),68]
 ].filter(x=>x[2]).sort((x,y)=>y[3]-x[3]);
 const q=candidates[0];
 return{side:q?.[0]||"WAIT",score:q?.[3]||0,at,text:q?"自动策略择优："+q[1]+" · "+q[0]+" · 趋势/动量/回踩/突破/均值回归/成交量/波动率综合评分":"自动策略总览：等待高质量机会"};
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
 let[t,c5,c15,h1]=await Promise.all([j(G+"/tickers?contract=BTC_USDT"),j(G+"/candlesticks?contract=BTC_USDT&interval=5m&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=15m&limit=120"),j(G+"/candlesticks?contract=BTC_USDT&interval=1h&limit=120")]),price=+(t[0]?.last||0);s.lastPrice=price;if(!price)return;
 let c=c5.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),b=c15.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),a=h1.map(P).filter(Boolean).sort((a,b)=>a.t-b.t);if(a.length<60||b.length<40||c.length<35){await save();return}
 let q=decide(a,b,c,price);s.decision=q.side;s.decisionText=q.text;
 for(const p of s.positions.slice()){let d=p.side==="LONG"?1:-1;p.unrealized=(price-p.entry)*p.qty*d;if((p.side==="LONG"&&(price<=p.sl||price>=p.tp))||(p.side==="SHORT"&&(price>=p.sl||price<=p.tp))||((p.side==="LONG"&&q.side==="SHORT")||(p.side==="SHORT"&&q.side==="LONG")))close(p,price,q.side!==p.side&&q.side!=="WAIT"?"AI反转平仓":"AI止盈/止损")}
 if(s.enabled&&q.side!=="WAIT"&&Date.now()-s.lastEntry>15000&&s.allocated>0){
  let lev=q.score>=92?10:q.score>=80?7:5,risk=Math.max(q.at*1.2,price*.0025),riskPct=q.score>=92?.01:q.score>=80?.0075:.005,cap=Math.max(50,s.equity)*riskPct,qty=Math.max(.00001,Math.min(cap/risk,(s.equity*.2*lev)/price)),margin=qty*price/lev;
  if(margin<=s.allocated*.2){s.allocated-=margin;let sl=q.side==="LONG"?price-risk:price+risk,tp=q.side==="LONG"?price+q.at*2.2:price-q.at*2.2;s.positions.push({id:Date.now()+Math.random(),side:q.side,entry:price,qty,lev,margin,sl,tp,unrealized:0});add("AI自动开"+(q.side==="LONG"?"多":"空")+" · "+lev+"x · "+q.score+"分");s.lastEntry=Date.now()}
 }
 s.equity=s.balance+s.allocated+s.positions.reduce((x,p)=>x+(p.unrealized||0),0);s.peak=Math.max(s.peak,s.equity);s.maxdd=Math.max(s.maxdd,(s.peak-s.equity)/Math.max(1,s.peak)*100);await save()
}
async function main(){await r.connect();let x=JSON.parse(await r.get("jc:state")||"null");if(x)s={...s,...x};console.log("Jiacheng AI Master adaptive strategy worker started");for(;;){try{await tick()}catch(e){console.error(e.message)}await new Promise(z=>setTimeout(z,1200))}}
main().catch(e=>{console.error(e);process.exit(1)})