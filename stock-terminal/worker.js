const {createClient}=require('redis');
const REDIS_URL=process.env.REDIS_URL;
const GATE='https://api.gateio.ws/api/v4/futures/usdt';
const H={'User-Agent':'Jiacheng-BTC-Quant-Worker/1.0','Accept':'application/json'};
const r=createClient({url:REDIS_URL});r.on('error',e=>console.error('Redis',e.message));
let state={enabled:false,equity:10000,realized:0,positions:[],orders:[],wins:0,losses:0,peak:10000,maxdd:0,updatedAt:Date.now()};
const j=async u=>{let x=await fetch(u,{headers:H});if(!x.ok)throw Error('Gate '+x.status);return x.json()};
const parse=x=>{if(!Array.isArray(x)||x.length<6)return null;const z={t:+x[0],v:+x[1],c:+x[2],h:+x[3],l:+x[4],o:+x[5]};return [z.t,z.v,z.c,z.h,z.l,z.o].every(Number.isFinite)?z:null};
const ema=(a,n)=>{if(!a.length)return 0;let e=a[0],k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e};
const rsi=(a,n=14)=>{if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l?100-100/(1+g/l):100};
const atr=(c,n=14)=>{if(c.length<n+1)return 0;let s=0;for(let i=c.length-n;i<c.length;i++)s+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));return s/n};
const addOrder=(text,pnl)=>{state.orders.push({time:new Date().toLocaleTimeString('zh-CN'),text,pnl});state.orders=state.orders.slice(-50)};
function signal(a,b,c){
 const ah=a.map(x=>x.c),bm=b.map(x=>x.c),cm=c.map(x=>x.c),price=cm.at(-1),h20=ema(ah,20),h50=ema(ah,50),m9=ema(bm,9),m21=ema(bm,21),e21=ema(cm,21),e55=ema(cm,55),at=atr(c),mr=rsi(bm);
 const vol=c.slice(-20).reduce((s,x)=>s+(+x.v||0),0)/Math.min(20,c.length),v5=+c.at(-1).v||0,prev=c.at(-2),prevE=ema(cm.slice(0,-1),21),atrPct=at/price*100;if(!prev||!Number.isFinite(price)||!Number.isFinite(at))return {side:'WAIT',name:'数据不足',score:0,at:0,price,atrPct:0};
 const volOk=v5>=vol*1.03,trade=atrPct>=0.04,tl=h20>h50,ts=h20<h50,ml=m9>m21&&rsi(bm)>=50&&rsi(bm)<=72,ms=m9<m21&&mr>=28&&mr<=50,near=Math.abs(price-e21)/price<=.0035;
 const pullL=tl&&ml&&near&&price>e21&&prev.c<=prevE&&volOk&&trade,pullS=ts&&ms&&near&&price<e21&&prev.c>=prevE&&volOk&&trade;
 const brL=tl&&ml&&price>Math.max(...c.slice(-20,-1).map(x=>x.h))&&volOk&&trade,brS=ts&&ms&&price<Math.min(...c.slice(-20,-1).map(x=>x.l))&&volOk&&trade;
 const trL=tl&&ml&&price>e55&&trade,trS=ts&&ms&&price<e55&&trade;
 const cs=[['趋势回踩','LONG',pullL,90],['趋势回踩','SHORT',pullS,90],['趋势突破','LONG',brL,92],['趋势突破','SHORT',brS,92],['趋势跟随','LONG',trL,72],['趋势跟随','SHORT',trS,72]].filter(x=>x[2]).sort((x,y)=>y[3]-x[3]);
 return {side:cs[0]?.[1]||'WAIT',name:cs[0]?.[0]||'等待机会',score:cs[0]?.[3]||0,at,price,atrPct};
}
async function persist(){state.updatedAt=Date.now();await r.set('jc:state',JSON.stringify(state))}
async function closeAll(price,reason){for(const p of state.positions){let d=p.side==='LONG'?1:-1,pnl=(price-p.entry)*p.qty*d;state.realized+=pnl;state.equity+=pnl;if(pnl>=0)state.wins++;else state.losses++;addOrder(reason+' '+p.side,pnl)}state.positions=[];state.peak=Math.max(state.peak,state.equity);state.maxdd=Math.max(state.maxdd,(state.peak-state.equity)/state.peak*100)}
async function tick(){
 const ctl=JSON.parse(await r.get('jc:control')||'{"enabled":false}');state.enabled=!!ctl.enabled;
 const [t,c5,c15,h1]=await Promise.all([j(GATE+'/tickers?contract=BTC_USDT'),j(GATE+'/candlesticks?contract=BTC_USDT&interval=5m&limit=500'),j(GATE+'/candlesticks?contract=BTC_USDT&interval=15m&limit=500'),j(GATE+'/candlesticks?contract=BTC_USDT&interval=1h&limit=500')]);
 const price=+(t[0]?.last||0),c=c5.map(parse).filter(Boolean),b=c15.map(parse).filter(Boolean),a=h1.map(parse).filter(Boolean);if(a.length<60||b.length<40||c.length<35||!Number.isFinite(price)){await persist();return}const s=signal(a,b,c);
 const cmd=JSON.parse(await r.get('jc:command')||'null');if(cmd?.type==='close_all'){await closeAll(price,'后台自动化全部平仓');await r.del('jc:command')}
 for(const p of state.positions.slice()){let d=p.side==='LONG'?1:-1;if((p.side==='LONG'&&price<=p.sl)||(p.side==='SHORT'&&price>=p.sl)||(p.side==='LONG'&&price>=p.tp)||(p.side==='SHORT'&&price<=p.tp)){let pnl=(price-p.entry)*p.qty*d;state.realized+=pnl;state.equity+=pnl;if(pnl>=0)state.wins++;else state.losses++;addOrder('后台ATR止盈/保护止损 '+p.side,pnl);state.positions=state.positions.filter(x=>x.id!==p.id)}else if((p.side==='LONG'&&s.side==='SHORT')||(p.side==='SHORT'&&s.side==='LONG')){let pnl=(price-p.entry)*p.qty*d;state.realized+=pnl;state.equity+=pnl;if(pnl>=0)state.wins++;else state.losses++;addOrder('后台策略反转平仓 '+p.side,pnl);state.positions=state.positions.filter(x=>x.id!==p.id)}}
 if(state.enabled&&s.side!=='WAIT'&&Date.now()-(state.lastEntry||0)>15000){
   const lev=s.score>=92?20:s.score>=80?10:5, riskPct=s.score>=92?.01:s.score>=80?.0075:.005, risk=s.at*1.2, riskCapital=Math.max(100,state.equity)*riskPct, qtyByRisk=riskCapital/Math.max(risk,price*.0005), maxMargin=state.equity*.05/Math.max(1,1+state.positions.length*.15), qty=Math.max(.00001,Math.min(qtyByRisk,maxMargin*lev/price)), margin=qty*price/lev;
   const sl=s.side==='LONG'?price-risk:price+risk,tp=s.side==='LONG'?price+s.at*2.2:price-s.at*2.2;
   state.positions.push({id:Date.now()+Math.random(),side:s.side,entry:price,qty,lev,margin,sl,tp,risk,riskPct});addOrder('后台自动开'+(s.side==='LONG'?'多':'空')+' · 保证金 '+margin.toFixed(2)+' USDT · '+lev+'x · '+(riskPct*100).toFixed(2)+'%风险');state.lastEntry=Date.now();
 }
 state.peak=Math.max(state.peak,state.equity);state.maxdd=Math.max(state.maxdd,(state.peak-state.equity)/state.peak*100);await persist();
}
async function main(){await r.connect();const saved=JSON.parse(await r.get('jc:state')||'null');if(saved)state={...state,...saved};console.log('Jiacheng BTC automation worker started');let stop=false;process.on('SIGTERM',()=>{stop=true});while(!stop){try{await tick()}catch(e){console.error(e.message)}await new Promise(x=>setTimeout(x,2000))}await r.quit()}
main().catch(e=>{console.error(e);process.exit(1)});