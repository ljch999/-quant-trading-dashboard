const{createClient}=require("redis");const R=process.env.REDIS_URL,G="https://api.gateio.ws/api/v4/futures/usdt";const r=createClient({url:R});r.on("error",e=>console.error(e.message));
let s={enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,lossStreak:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"等待实时市场信号",analysis:[],lastEntry:0,lastExit:0,lastExitSide:"",lastResetAt:0};
const H={"User-Agent":"Jiacheng-AI-Master/4.0","Accept":"application/json"};
const j=async u=>{let x=await fetch(u,{headers:H});if(!x.ok)throw Error("Gate "+x.status);return x.json()};const safe=async u=>{const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),5000);try{const x=await fetch(u,{headers:H,signal:ctl.signal});if(!x.ok)throw Error("Gate "+x.status);return await x.json()}catch(e){console.error("Market data:",e.name==="AbortError"?"timeout":e.message);return[]}finally{clearTimeout(tm)}};
const P=x=>Array.isArray(x)&&x.length>=6?{t:+x[0],v:+x[1],c:+x[2],h:+x[3],l:+x[4],o:+x[5]}:x&&typeof x==="object"&&x.t!=null?{t:+x.t,v:+x.v||0,c:+x.c,h:+x.h,l:+x.l,o:+x.o}:null;
const E=(a,n)=>{if(!a.length)return 0;let e=a[0],k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e};
const RS=(a,n=14)=>{if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100};
const AT=(c,n=14)=>{if(c.length<n+1)return 0;let z=0;for(let i=c.length-n;i<c.length;i++)z+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));return z/n};
const add=(text,pnl=0)=>{s.orders.push({time:new Date().toLocaleTimeString("zh-CN"),text,pnl});s.orders=s.orders.slice(-50)};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function decide(frames,p){
 const info={}, candidates=[], weights={"5m":1,"15m":1.15,"30m":1.25,"1h":1.4,"4h":1.7,"1d":2};
 const groups={short:["5m","15m","30m"],mid:["30m","1h","4h"],long:["4h","1d"]};
 for(const tf of Object.keys(frames)){
  const x=frames[tf],C=x.map(z=>z.c),close=C.at(-1),prev=C.at(-2);
  if(!close||!prev||C.length<30)continue;
  const e20=E(C,20),e50=E(C,50),rsi=RS(C),atr=AT(x),avgV=x.slice(-20).reduce((v,z)=>v+(+z.v||0),0)/20,volNow=+x.at(-1).v||0;
  const high=Math.max(...x.slice(-20,-1).map(z=>z.h)),low=Math.min(...x.slice(-20,-1).map(z=>z.l));
  const trend=clamp(Math.abs(e20-e50)/Math.max(atr,1)*12,0,30), mom=clamp(Math.abs(rsi-50)*1.15,0,25);
  const vol=volNow>=avgV*1.05?10:volNow>=avgV*.85?5:0, up=p>high?18:0, dn=p<low?18:0;
  info[tf]={e20,e50,rsi,atr,bull:e20>e50,bear:e20<e50,above:p>e20,below:p<e20,volume:volNow>=avgV*1.02,breakUp:p>high,breakDn:p<low,trend,mom,vol};
  const z=info[tf];
  const trendLong=z.bull&&z.above?55+trend+mom+vol:0,trendShort=z.bear&&z.below?55+trend+mom+vol:0;
  const breakoutLong=z.bull&&z.breakUp&&z.volume&&close>high?72+trend+mom+vol:0,breakoutShort=z.bear&&z.breakDn&&z.volume&&close<low?72+trend+mom+vol:0;
  const momentumLong=z.rsi>55&&z.rsi<72&&close>prev?48+mom+vol:0,momentumShort=z.rsi<45&&z.rsi>28&&close<prev?48+mom+vol:0;
  const meanLong=z.rsi<32&&close>prev?45+(32-z.rsi)*1.2:0,meanShort=z.rsi>68&&close<prev?45+(z.rsi-68)*1.2:0;
  for(const q of [["LONG","趋势跟随",trendLong],["SHORT","趋势跟随",trendShort],["LONG","突破",breakoutLong],["SHORT","突破",breakoutShort],["LONG","动量",momentumLong],["SHORT","动量",momentumShort],["LONG","均值回归",meanLong],["SHORT","均值回归",meanShort]])if(q[2]>0)candidates.push({side:q[0],strategy:q[1],base:clamp(q[2],0,99),tf,atr,high,low,rsi,trend,mom,vol,ema20:e20,ema50:e50,volumeRatio:avgV?volNow/avgV:1});
 }
 const scoreMode=(mode,side)=>{
  let total=0,w=0,agree=0,quality=0,stretch=0;
  for(const tf of groups[mode]){
   const z=info[tf];if(!z)continue;const ww=weights[tf];w+=ww;
   const aligned=(side==="LONG"&&z.bull)||(side==="SHORT"&&z.bear);
   const direction=aligned?(z.trend+z.mom+z.vol+20):0;
   total+=direction*ww;if(aligned)agree+=ww;
   // 大周期不能只因为 EMA 同向就长期满分：加入趋势质量与位置惩罚。
   const rsiStretch=side==="LONG"?Math.max(0,z.rsi-62):Math.max(0,38-z.rsi);
   const extreme=clamp(rsiStretch*1.15,0,18);
   const priceStretch=side==="LONG"?Math.max(0,(z.above?z.trend:0)-18):Math.max(0,(z.below?z.trend:0)-18);
   stretch+=Math.min(18,extreme+priceStretch*.35)*ww;
   quality+=clamp(z.trend*.8+z.mom*.55+z.vol*.35,0,32)*ww;
  }
  if(!w)return 0;
  const agreement=agree/w;
  const base=total/w;
  const qualityAvg=quality/w;
  const stretchPenalty=stretch/w;
  // 只有多周期真正一致且质量足够高才进入 90+；99 仅保留给极端强一致行情。
  const raw=base*.48+agreement*24+qualityAvg*.48-stretchPenalty;
  const micro=info["5m"];
  // 实时评分：即使5分钟K线尚未收盘，也用当前最新价相对5m EMA20的即时偏移参与评分。
  const microAtr=Math.max(micro?.atr||0,Math.max(p,1)*0.0005);
  const liveDelta=micro?((p-(micro.e20||p))/Math.max(microAtr,p*0.00025)):0;
  const tickBias=micro?clamp(liveDelta*10,-16,16):0;
  const lastMove=micro?((p-(micro?.e20||p))/Math.max(p,1))*10000:0;
  const tickDirection=side==="LONG"?tickBias:-tickBias;
  const confidence=clamp((agreement-.5)*28,0,14);
  return clamp(raw+confidence+tickDirection,0,99);
 };
 const modes=[];
 for(const mode of ["short","mid","long"])for(const side of ["LONG","SHORT"]){
  const market=scoreMode(mode,side), best=candidates.filter(q=>q.side===side&&(mode==="short"?groups.short.includes(q.tf):mode==="mid"?groups.mid.includes(q.tf):groups.long.includes(q.tf))).sort((a,b)=>b.base-a.base)[0];
  const styleBonus=best?best.base*.35:0;
  modes.push({mode,side,score:clamp(market*.65+styleBonus,0,99),best});
 }
 modes.sort((a,b)=>b.score-a.score);
 const best=modes[0];
 const longScore=Math.max(0,...modes.filter(x=>x.side==="LONG").map(x=>x.score));
 const shortScore=Math.max(0,...modes.filter(x=>x.side==="SHORT").map(x=>x.score));
 const analysis=[...modes.slice(0,6).map(x=>({type:"style",name:(x.mode==="short"?"短线":x.mode==="mid"?"中线":"长线")+" "+x.side,score:Number(x.score.toFixed(1))})),{type:"compare",name:"实时多空评分",score:null,detail:"LONG "+longScore.toFixed(1)+"分 · SHORT "+shortScore.toFixed(1)+"分 · 差值 "+Math.abs(longScore-shortScore).toFixed(1)},...Object.entries(info).map(([tf,z])=>({type:"tf",name:tf,score:Number((z.trend+z.mom+z.vol).toFixed(1)),detail:(z.bull?"偏多":"偏空")+" · RSI "+z.rsi.toFixed(0)+(z.breakUp?" · 突破上沿":z.breakDn?" · 跌破下沿":"")}))].slice(0,12);
 if(!best||best.score<52||!best.best)return{side:"WAIT",score:Number((best?.score||0).toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),at:info["5m"]?.atr||info["15m"]?.atr||0,text:"自适应扫描：短线/中线/长线优势不足，继续寻找机会",analysis};
 const runner=modes[1],gap=best.score-runner.score;
 if(gap<2.5&&best.score<66)return{side:"WAIT",score:Number(best.score.toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),at:best.best.atr,text:"自适应扫描：多种周期优势接近，等待更明确机会",analysis};
 const q=best.best;
 const regime=best.mode==="short"?"短线":best.mode==="mid"?"中线":"长线";
 return{side:q.side,score:Number(best.score.toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),at:q.atr,text:"动态择优："+regime+" · "+q.tf+" · "+q.strategy+" · "+q.side+" · 市场状态/趋势/动量/波动/突破综合评分",analysis,evidence:q,regime:best.mode};
}
function resetState(){return{enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,lossStreak:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"已重置，等待实时市场信号",analysis:[],lastEntry:0,lastResetAt:Date.now()}};
async function save(){await r.set("jc:state",JSON.stringify({...s,updatedAt:Date.now()}))}
const FEE=.0005,SLIP=.00015;
function close(p,price,reason){let d=p.side==="LONG"?1:-1,fill=price*(1-d*SLIP),u=(fill-p.entry)*p.qty*d,fee=Math.abs(fill*p.qty)*FEE;s.realized+=u-fee;s.balance+=p.margin+u-fee;s.equity=s.balance+s.allocated;s.wins+=u>=0?1:0;s.losses+=u<0?1:0;s.lossStreak=u<0?s.lossStreak+1:0;add(reason+" "+p.side+(fee>0?" · 手续费 "+fee.toFixed(2):""),u-fee);s.positions=s.positions.filter(x=>x.id!==p.id);s.lastExit=Date.now();s.lastExitSide=p.side;s.decision=p.side==="LONG"?"LONG":"SHORT";s.decisionText="AI决策：已平仓 · "+(p.side==="LONG"?"做多":"做空")+" · "+reason+" · 本次盈亏 "+(u-fee>=0?"+":"")+(u-fee).toFixed(2)+"U";}
async function tick(){
 let ctl=JSON.parse(await r.get("jc:control")||'{"enabled":false,"amount":0}');
 if(ctl.resetAt&&ctl.resetAt>(s.lastResetAt||0)){s=resetState();s.lastResetAt=ctl.resetAt;await save();return}
 if(ctl.enabled&&!s.enabled){let a=Math.min(Math.max(0,+ctl.amount||0),s.balance);s.allocated=a;s.balance-=a;s.equity=s.balance+s.allocated;s.realized=0;s.positions=[];s.orders=[];add("自动化启动 · 多策略自适应")}
 if(!ctl.enabled&&s.enabled){let price=s.lastPrice||0;for(const p of s.positions.slice())if(price)close(p,price,"自动化关闭平仓");s.enabled=false;s.balance+=s.allocated;s.allocated=0;s.equity=s.balance}
 s.enabled=!!ctl.enabled;
 let[t,c5,c15,c30,h1,h4,d1]=await Promise.all([safe(G+"/tickers?contract=BTC_USDT"),safe(G+"/candlesticks?contract=BTC_USDT&interval=5m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=15m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=30m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=1h&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=4h&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=1d&limit=120")]),price=+(t[0]?.last||0);s.lastPrice=price;if(!price){s.analysis=[{name:"实时行情",score:null,detail:"等待 Gate 行情数据"}];await save();return;}
 let c=c5.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),b=c15.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),m=c30.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),a=h1.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),h4c=h4.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),d1c=d1.map(P).filter(Boolean).sort((a,b)=>a.t-b.t);if(a.length<60||b.length<40||c.length<35||h4c.length<30||d1c.length<30){s.analysis=[{name:"实时行情",score:null,detail:"正在等待足够的多周期K线数据"},{name:"数据进度",score:null,detail:"5m "+c.length+" · 15m "+b.length+" · 30m "+m.length+" · 1h "+a.length+" · 4h "+h4c.length+" · 1D "+d1c.length},{name:"连接状态",score:null,detail:"单周期请求超时不会再卡死，系统会继续重试"}];s.decision="WAIT";s.decisionText="正在收集多周期行情数据";await save();return}
 let q=decide({"5m":c,"15m":b,"30m":m,"1h":a,"4h":h4c,"1d":d1c},price);// 已取消账户级风险保护暂停。保留每个仓位自己的止损、止盈、保本和移动止损。
// 强反转确认：新方向评分足够高且来自趋势跟随/突破，普通回调不直接反手。
q.reverseConfirmed=q.side!=="WAIT"&&q.score>=74&&(q.text.includes("趋势跟随")||q.text.includes("突破"));
s.decision=q.side;
const active=s.positions[0];
const positionCount=s.positions.length;
const modeName=q.text.match(/短线|中线|长线/)?.[0]||"多周期";
const strategyName=q.text.match(/趋势跟随|突破|动量|均值回归/)?.[0]||"自适应多策略";
if(active){
 const same=q.side===active.side;
 const activeMode=active.holdLimit>=48*3600000?"长线":active.holdLimit>=24*3600000?"中线":"短线";
 const sideName=active.side==="LONG"?"做多":"做空";
 const floating=+active.unrealized||0;
 const pnlText=(floating>=0?"+":"")+floating.toFixed(2)+"U";
 if(q.side==="WAIT"){
  s.decisionText="AI决策：继续持有 · "+sideName+" · "+activeMode+" · "+active.score+"分 · 当前浮盈 "+pnlText+" · 等待更明确的新信号";
 }else if(same){
  const canAdd=q.score>=72;
  s.decisionText=canAdd
   ?"AI决策：继续持有并评估加仓 · "+sideName+" · "+activeMode+" · "+q.score+"分 · "+strategyName+" · 浮盈 "+pnlText
   :"AI决策：继续持有 · "+sideName+" · "+activeMode+" · "+q.score+"分 · "+strategyName+" · 持续监控止盈/止损";
 }else{
  s.decisionText="AI决策：准备平仓/反转 · 当前 "+sideName+" → 新信号 "+(q.side==="LONG"?"做多":"做空")+" · "+modeName+" · "+q.score+"分 · "+strategyName+" · 等待反转确认";
 }
}else{
 s.decisionText=q.side==="WAIT"
  ?"AI决策：等待 · "+q.text
  :"AI决策：准备"+(q.side==="LONG"?"做多":"做空")+" · "+modeName+" · "+q.text+" · "+q.score+"分";
}
const now=new Date().toLocaleTimeString("zh-CN",{hour12:false});
const liveDetails=[
 {type:"score",name:"实时多空评分",score:q.score,detail:"LONG "+q.longScore.toFixed(1)+"分 · SHORT "+q.shortScore.toFixed(1)+"分 · 分差 "+Math.abs(q.longScore-q.shortScore).toFixed(1)+"分"},
 {type:"stage",name:"["+now+"] 实时行情",score:null,detail:"BTC/USDT 最新价 "+price.toFixed(2)+" · 6周期同步更新"},
 {type:"stage",name:"["+now+"] 趋势判断",score:null,detail:"EMA20/EMA50 · 多周期方向一致性 · 趋势强度"},
 {type:"stage",name:"["+now+"] 动量判断",score:null,detail:"RSI14 · 当前动量方向 · 超买/超卖状态"},
 {type:"stage",name:"["+now+"] 波动判断",score:null,detail:"ATR14 · 波动率 · 动态止损/止盈距离"},
 {type:"stage",name:"["+now+"] 成交量判断",score:null,detail:"当前成交量与20周期均量比较 · 确认突破有效性"},
 {type:"stage",name:"["+now+"] 结构判断",score:null,detail:"前20周期高低点 · 突破/跌破 · 假突破过滤"},
 {type:"stage",name:"["+now+"] 策略竞争",score:null,detail:"趋势跟随 · 突破 · 动量 · 均值回归同时评估"},
 {type:"stage",name:"["+now+"] 周期选择",score:null,detail:"短线 / 中线 / 长线动态比较，不固定周期"},
 {type:"stage",name:"["+now+"] 多空比较",score:q.score,detail:"当前最优方向 "+(q.side==="LONG"?"做多":q.side==="SHORT"?"做空":"等待")+" · 综合评分 "+q.score},
 {type:"stage",name:"["+now+"] 当前决策",score:q.score,detail:s.decisionText},
 {type:"stage",name:"["+now+"] 动态风控",score:q.score,detail:s.positions.length
   ? s.positions.map(p=>(p.side==="LONG"?"多":"空")+"仓 · ATR/结构/趋势动态调整 · 止损只收紧 · "+(p.riskReason||"等待实时风控")).join(" | ")
   : "无持仓：下一笔交易将按当前波动率、结构位置、趋势强度与风险收益比重新计算"}
];
s.analysis=[...liveDetails,...(q.analysis||[])].slice(0,30);
 for(const p of s.positions.slice()){
  let d=p.side==="LONG"?1:-1;p.unrealized=(price-p.entry)*p.qty*d;
  const age=Date.now()-(p.openedAt||Date.now()), r=Math.max(p.atr||0,Math.abs(p.entry-p.sl)/1.2), move=(price-p.entry)*d;
  // 模拟盘动态风控：盈利后先保本，再随趋势移动止损；趋势衰减时提前退出。
  if(move>=r*.9){const be=p.entry+d*r*.05;if(p.side==="LONG")p.sl=Math.max(p.sl,be);else p.sl=Math.min(p.sl,be)}
  if(move>=r*1.4){const trail=price-d*r*.8;if(p.side==="LONG")p.sl=Math.max(p.sl,trail);else p.sl=Math.min(p.sl,trail)}
  const holdLimit=p.holdLimit||((p.score||q.score)>=85?48:(p.score||q.score)>=72?24:8)*3600000;
  // 自适应风险管理：所有距离都由当前 ATR%、趋势强度、结构位置、信号评分共同决定。
  // 目标：顺势时给利润空间，震荡时缩短目标；止损只收紧，不扩大亏损容忍度。
  const ev=q.evidence||{};
  const atrNow=Math.max(q.at||p.atr||price*.003,price*.0005);
  const atrPct=atrNow/Math.max(price,1);
  const trendStrength=clamp((ev.trend||0)/30,0,1);
  const momentumStrength=clamp((ev.mom||0)/25,0,1);
  const confidence=clamp((q.score-52)/47,0,1);
  const volatilityFactor=clamp(atrPct/.006,.65,1.65);
  const structureBuffer=atrNow*(0.12+0.18*(1-trendStrength));
  const structureSL=p.side==="LONG"
    ? (Number.isFinite(ev.low)?ev.low-structureBuffer:price-atrNow*1.25)
    : (Number.isFinite(ev.high)?ev.high+structureBuffer:price+atrNow*1.25);
  const atrRisk=atrNow*(1.05+0.65*(1-confidence)+0.25*volatilityFactor);
  const rawSL=p.side==="LONG"?Math.min(structureSL,price-atrRisk):Math.max(structureSL,price+atrRisk);
  const sideDir=p.side==="LONG"?1:-1;
  const currentRisk=Math.max(Math.abs(p.entry-(p.sl||p.entry-sideDir*atrRisk)),atrNow*.35);
  const structureTarget=p.side==="LONG"
    ? (Number.isFinite(ev.high)?ev.high:price+atrNow*2.2)
    : (Number.isFinite(ev.low)?ev.low:price-atrNow*2.2);
  const trendExtension=1.4+1.5*trendStrength+1.0*confidence;
  const atrTarget=price+sideDir*atrNow*trendExtension;
  const rawTP=p.side==="LONG"?Math.max(structureTarget,atrTarget):Math.min(structureTarget,atrTarget);
  const rrTarget=Math.max(1.5,1.35+confidence*.95+trendStrength*.65);
  const rrTP=p.entry+sideDir*Math.max(Math.abs(p.entry-rawSL)*rrTarget,atrNow*1.2);
  const candidateTP=p.side==="LONG"?Math.max(rawTP,rrTP):Math.min(rawTP,rrTP);

  if(p.side==="LONG"){
   p.tp=Math.max(p.tp||candidateTP,candidateTP);
   // 止损只能向上收紧；若结构止损已经在盈利区，则允许锁利。
   p.sl=Math.max(p.sl||rawSL,rawSL);
  }else{
   p.tp=Math.min(p.tp||candidateTP,candidateTP);
   p.sl=Math.min(p.sl||rawSL,rawSL);
  }

  const riskForManagement=Math.max(Math.abs(p.entry-p.sl),atrNow*.35);
  if(move>=riskForManagement*.85){
   const be=p.entry+sideDir*Math.max(riskForManagement*.05,atrNow*.08);
   if(p.side==="LONG")p.sl=Math.max(p.sl,be);else p.sl=Math.min(p.sl,be);
  }
  if(move>=riskForManagement*1.35){
   const trailDist=atrNow*(0.75+0.55*(1-trendStrength));
   const trail=price-sideDir*trailDist;
   if(p.side==="LONG")p.sl=Math.max(p.sl,trail);else p.sl=Math.min(p.sl,trail);
  }
  p.atr=atrNow;p.score=q.score;p.strategy=q.evidence?.strategy||p.strategy;p.regime=q.regime||p.regime;p.timeframe=q.evidence?.tf||p.timeframe;p.riskReason="ATR "+(atrPct*100).toFixed(2)+"% · 趋势 "+(trendStrength*100).toFixed(0)+"% · 结构 "+(ev.tf||"多周期")+" · RR≥"+rrTarget.toFixed(1);
  // 持仓不是“买入后不管”：每轮重新分析，行情状态变化就重新评估持仓。
  const opposite=q.side!==p.side&&q.side!=="WAIT";
  const scoreDrop=q.score<(p.score||99)-10;
  const severeScoreDrop=q.score<(p.score||99)-15;
  const prevRegime=p.regime;
  const prevStrategy=p.strategy;
  const regimeChanged=q.regime&&prevRegime&&q.regime!==prevRegime;
  const strategyChanged=q.evidence?.strategy&&prevStrategy&&q.evidence.strategy!==prevStrategy;
  const reversal=p.side!==q.side&&q.side!=="WAIT"&&q.reverseConfirmed;
  const trendWeak=p.side!==q.side&&q.side!=="WAIT"&&q.score<68;
  if(opposite&&q.score>=72){p.reversalWatch=true;p.reversalReason="新方向评分 "+q.score+" · "+(q.evidence?.strategy||"新策略")+" · "+(q.evidence?.tf||"多周期")}
  if(!opposite&&q.side===p.side){p.reversalWatch=false}
  if(scoreDrop||regimeChanged||strategyChanged){
   p.marketChangedAt=Date.now();
   p.marketChangedReason=scoreDrop?"原信号强度下降":regimeChanged?"周期/行情状态切换":"主导策略发生变化";
  }
  const adaptiveSwitch=severeScoreDrop||(regimeChanged&&q.score<68)||(strategyChanged&&q.score<66);

  const hit=(p.side==="LONG"&&(price<=p.sl||price>=p.tp))||(p.side==="SHORT"&&(price>=p.sl||price<=p.tp));
  const marketChangeExit=adaptiveSwitch&&!hit&&!reversal;
  if(hit||age>holdLimit||trendWeak||reversal||marketChangeExit)close(p,price,hit?"AI动态止盈/止损":age>holdLimit?"AI持仓状态切换":reversal?"AI强趋势反转平仓":marketChangeExit?"AI行情变化切换":"AI趋势信号减弱")
 }
 if(s.enabled&&q.side!=="WAIT"&&Date.now()-s.lastEntry>15000&&s.allocated>0){
  const same=s.positions.filter(p=>p.side===q.side), existing=same.length;
  const oppositePositions=s.positions.filter(p=>p.side!==q.side);
  const avg=same.length?same.reduce((z,p)=>z+p.entry*p.qty,0)/same.reduce((z,p)=>z+p.qty,0):price;
  const favorable=!same.length||(q.side==="LONG"?price>=avg*.999:price<=avg*1.001);
  const sameSideCooldown=false;
  const addAllowed=!!q.side&&q.side!=="WAIT"&&favorable;
  if(addAllowed&&!sameSideCooldown){
   const volatility=Math.max(q.at/Math.max(price,1),0.0001),lev=volatility>0.012?3:volatility>0.008?5:q.score>=92?10:q.score>=80?7:5;
   const risk=Math.max(q.at*(q.score>=85?1.35:1.15),price*(volatility>0.01?.0035:.0025)),drawdown=Math.max(0,(s.peak-s.equity)/Math.max(1,s.peak)),riskPct=(q.score>=90?.01:q.score>=78?.0075:.005);
   const totalRiskUsed=s.positions.reduce((z,p)=>z+Math.abs((p.entry-p.sl)*p.qty),0),cap=Math.max(50,s.equity)*riskPct;
   const riskBudget=Math.max(0,s.equity*.08-totalRiskUsed*.15);const potentialReward=q.at*(1.4+q.score/50),rr=potentialReward/Math.max(risk,1),qty=Math.max(.00001,Math.min(riskBudget/Math.max(risk,1),(s.equity*.35*lev)/price)),margin=qty*price/lev,entryFee=qty*price*FEE;
   if(rr>=1.2&&margin>0&&margin<=s.allocated*.5&&entryFee<=s.balance*.05){const fill= q.side==="LONG"?price*(1+SLIP):price*(1-SLIP); s.allocated-=margin;s.balance-=entryFee;const tpMult=q.score>=88?2.8:q.score>=76?2.4:1.9;let sl=q.side==="LONG"?fill-risk:fill+risk,tp=q.side==="LONG"?fill+q.at*tpMult:fill-q.at*tpMult;s.positions.push({id:Date.now()+Math.random(),side:q.side,entry:fill,qty,lev,margin,sl,tp,atr:q.at,score:q.score,openedAt:Date.now(),holdLimit:(q.score>=88?48:q.score>=76?24:8)*3600000,unrealized:0,build:existing+1,strategy:q.evidence?.strategy||"自适应多策略",regime:q.regime||"adaptive",timeframe:q.evidence?.tf||"multi"});add((existing?"AI顺势加仓":"AI自动建仓")+" "+(q.side==="LONG"?"多":"空")+" · 第"+(existing+1)+"层 · "+lev+"x · "+q.score+"分 · RR "+rr.toFixed(1)+" · 模拟成本 "+entryFee.toFixed(2));s.lastEntry=Date.now();s.decision=q.side;s.decisionText=(existing?"AI决策：顺势加仓":"AI决策：自动"+(q.side==="LONG"?"做多":"做空"))+" · "+modeName+" · "+strategyName+" · "+q.score+"分 · RR "+rr.toFixed(1)}
  }
 }
 s.equity=s.balance+s.allocated+s.positions.reduce((x,p)=>x+(p.margin||0)+(p.unrealized||0),0);s.peak=Math.max(s.peak,s.equity);s.maxdd=Math.max(s.maxdd,(s.peak-s.equity)/Math.max(1,s.peak)*100);await save()
}
async function main(){await r.connect();let x=JSON.parse(await r.get("jc:state")||"null");if(x)s={...s,...x};console.log("Jiacheng AI Master adaptive strategy worker started");for(;;){try{await tick()}catch(e){console.error(e.message)}await new Promise(z=>setTimeout(z,1200))}}
main().catch(e=>{console.error(e);process.exit(1)})