const{createClient}=require("redis");const R=process.env.REDIS_URL,G="https://api.gateio.ws/api/v4/futures/usdt";const r=createClient({url:R});r.on("error",e=>console.error(e.message));
let decisionLogAt=0;
let liveTicker={price:0,at:0};
let marketCache={c5:[],c15:[],c30:[],c1h:[],updatedAt:0};
let s={enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,lossStreak:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"等待实时市场信号",score:null,longScore:null,shortScore:null,aiProvider:process.env.OPENAI_API_KEY?"OpenAI":"本地AI",aiModel:process.env.OPENAI_MODEL||"gpt-6.2-sol",aiConfidence:null,aiAction:"WAIT",aiReason:"等待OpenAI二次判断",aiAt:0,analysis:[],lastEntry:0,lastExit:0,lastExitSide:"",lastResetAt:0,pendingSide:"WAIT",pendingCount:0,pendingLastAt:0,pendingBestScore:0,rangeLastEntry:0,rangeLastExit:0,rangeLastSide:"",rangeFailStreak:0,rangePausedUntil:0};
const H={"User-Agent":"Jiacheng-AI-Master/4.0","Accept":"application/json"};
const j=async u=>{let x=await fetch(u,{headers:H});if(!x.ok)throw Error("Gate "+x.status);return x.json()};const safe=async u=>{const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),5000);try{const x=await fetch(u,{headers:H,signal:ctl.signal});if(!x.ok)throw Error("Gate "+x.status);return await x.json()}catch(e){console.error("Market data:",e.name==="AbortError"?"timeout":e.message);return[]}finally{clearTimeout(tm)}};
const P=x=>Array.isArray(x)&&x.length>=6?{t:+x[0],v:+x[1],c:+x[2],h:+x[3],l:+x[4],o:+x[5]}:x&&typeof x==="object"&&x.t!=null?{t:+x.t,v:+x.v||0,c:+x.c,h:+x.h,l:+x.l,o:+x.o}:null;
const E=(a,n)=>{if(!a.length)return 0;let e=a[0],k=2/(n+1);for(let i=1;i<a.length;i++)e=a[i]*k+e*(1-k);return e};
const RS=(a,n=14)=>{if(a.length<n+1)return 50;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];d>0?g+=d:l-=d}return l?100-100/(1+g/l):100};
const AT=(c,n=14)=>{if(c.length<n+1)return 0;let z=0;for(let i=c.length-n;i<c.length;i++)z+=Math.max(c[i].h-c[i].l,Math.abs(c[i].h-c[i-1].c),Math.abs(c[i].l-c[i-1].c));return z/n};
const add=(text,pnl=0)=>{s.orders.push({time:new Date().toLocaleTimeString("zh-CN"),text,pnl});s.orders=s.orders.slice(-50)};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const OPENAI_API_KEY=process.env.OPENAI_API_KEY||"";
const OPENAI_MODEL=process.env.OPENAI_MODEL||"gpt-6.2-sol";
let openaiBusy=false,openaiLastRequest=0;
let openaiOverlay=null;
async function askOpenAI(q,price){
 if(!OPENAI_API_KEY||openaiBusy||Date.now()-openaiLastRequest<8000)return;
 openaiBusy=true;openaiLastRequest=Date.now();
 try{
  const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),8000);
  const payload={model:OPENAI_MODEL,input:[
   {role:"system",content:"你是佳成量化交易系统的高级决策层。你不能直接下真实订单，只能基于本地量化引擎已经计算好的数据做二次判断。目标是灵活捕捉机会，同时避免追涨杀跌和无意义震荡交易。必须返回JSON。action只能是 LONG、SHORT、WAIT、REDUCE、EXIT、REVERSE；side只能是 LONG、SHORT、WAIT；confidence为0到1。"},
   {role:"user",content:JSON.stringify({price,local:{side:q.side,score:q.score,longScore:q.longScore,shortScore:q.shortScore,regime:q.marketRegime,metaRegime:q.metaRegime,strategy:q.evidence?.strategy,timeframe:q.evidence?.tf,hBias:q.hBias,waitReason:q.waitReason},positions:s.positions.map(p=>({side:p.side,entry:p.entry,unrealized:p.unrealized,score:p.score,strategy:p.strategy})),risk:{equity:s.equity,balance:s.balance,allocated:s.allocated}})}
  ],text:{format:{type:"json_schema",name:"trade_decision",strict:true,schema:{type:"object",properties:{action:{type:"string",enum:["LONG","SHORT","WAIT","REDUCE","EXIT","REVERSE"]},side:{type:"string",enum:["LONG","SHORT","WAIT"]},confidence:{type:"number"},targetExposure:{type:"number"},reason:{type:"string"}},required:["action","side","confidence","targetExposure","reason"],additionalProperties:false}}}};
  const res=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+OPENAI_API_KEY},body:JSON.stringify(payload),signal:ctl.signal});
  clearTimeout(tm);if(!res.ok)throw Error("OpenAI "+res.status);
  const data=await res.json(),raw=data.output_text||data.output?.flatMap(x=>x.content||[]).find(x=>x.type==="output_text")?.text||"";
  const parsed=JSON.parse(raw);openaiOverlay={...parsed,at:Date.now(),model:OPENAI_MODEL};
  s.aiProvider="OpenAI";s.aiModel=OPENAI_MODEL;s.aiConfidence=Number(parsed.confidence)||0;s.aiAction=parsed.action;s.aiReason=parsed.reason;s.aiAt=Date.now();await save();
 }catch(e){s.aiProvider=OPENAI_API_KEY?"OpenAI连接失败·本地AI继续":"本地AI";s.aiError=e.name==="AbortError"?"timeout":e.message}
 finally{openaiBusy=false}
}
function decide(frames,p){
 const info={},candidates=[],weights={"5m":1,"15m":1.2,"30m":1.05},shortTfs=["5m","15m","30m"];
 let metaRegime="mixed",transitionMode=false,transitionConflict=false,volatilityExpansion=false,dir5=0,dir15=0;
 for(const tf of Object.keys(frames)){
  const x=frames[tf],C=x.map(z=>z.c),close=C.at(-1),prev=C.at(-2);if(!close||!prev||C.length<30)continue;
  const e20=E(C,20),e50=E(C,50),rsi=RS(C),atr=AT(x),avgV=x.slice(-20).reduce((v,z)=>v+(+z.v||0),0)/20,volNow=+x.at(-1).v||0;
  const high=Math.max(...x.slice(-20,-1).map(z=>z.h)),low=Math.min(...x.slice(-20,-1).map(z=>z.l)),trend=clamp(Math.abs(e20-e50)/Math.max(atr,1)*12,0,30),mom=clamp(Math.abs(rsi-50)*1.15,0,25),vol=volNow>=avgV*1.15?12:volNow>=avgV*1.03?7:volNow>=avgV*.85?3:0;
  const z={e20,e50,rsi,atr,bull:e20>e50,bear:e20<e50,above:p>e20,below:p<e20,volume:volNow>=avgV*1.03,breakUp:p>high,breakDn:p<low,trend,mom,vol,high,low,volumeRatio:avgV?volNow/avgV:1};info[tf]=z;
  if(tf==="1h")continue;
  const breakUpQuality=z.breakUp&&z.volume&&(close-high)>=Math.max(atr*.10,p*.00025),breakDnQuality=z.breakDn&&z.volume&&(low-close)>=Math.max(atr*.10,p*.00025);
  const tl=z.bull&&z.above?52+trend+mom+vol:0,ts=z.bear&&z.below?52+trend+mom+vol:0,bl=breakUpQuality&&close>high?70+trend+mom+vol:0,bs=breakDnQuality&&close<low?70+trend+mom+vol:0;
  const ml=z.rsi>54&&z.rsi<72&&close>prev?48+mom+vol:0,ms=z.rsi<46&&z.rsi>28&&close<prev?48+mom+vol:0,rl=z.bull&&p>high&&prev<=high&&z.volume?68+trend+mom+vol:0,rs=z.bear&&p<low&&prev>=low&&z.volume?68+trend+mom+vol:0;
  const meanL=z.rsi<30&&close>prev?42+(30-z.rsi)*1.1:0,meanS=z.rsi>70&&close<prev?42+(z.rsi-70)*1.1:0;
// 震荡专用：不要求极端 RSI，利用区间上下沿 + ATR 距离 + 反转K线寻找来回波动机会。
const rangeWidth=Math.max(z.high-z.low,atr*2);
const nearLow=(close-z.low)<=Math.max(atr*.45,p*.0012);
const nearHigh=(z.high-close)<=Math.max(atr*.45,p*.0012);
const rangeMid=(z.high+z.low)/2;
const rangePos=rangeWidth?clamp((close-rangeMid)/rangeWidth*2,-1,1):0;
const bullReversal=close>prev&&close>=z.l;
const bearReversal=close<prev&&close<=z.h;
const rangeL=nearLow&&bullReversal&&z.rsi<55?58+clamp((z.low-close+atr*.45)/Math.max(atr,.0000001)*8,0,10)+clamp((52-z.rsi)*.7,0,10)+(z.volume?3:0):0;
const rangeS=nearHigh&&bearReversal&&z.rsi>45?58+clamp((close-z.high+atr*.45)/Math.max(atr,.0000001)*8,0,10)+clamp((z.rsi-48)*.7,0,10)+(z.volume?3:0):0;

// 急拉/急跌专用：把“继续加速”和“冲高/砸盘后的反转”分开判断，避免看到一根大K就盲目反向。
// 快速行情要求 ATR + 成交量确认；反转还要出现连续推动后的反向收盘和重新跌回/收回关键位置。
const prev2=x.at(-3)?.c||prev;
const move1=(close-prev)/Math.max(p,1);
const move2=(prev-prev2)/Math.max(p,1);
const atrPctNow=atr/Math.max(p,1);
const fastUp=move1>=Math.max(.0035,atrPctNow*.75)&&z.volume;
const fastDn=move1<=-Math.max(.0035,atrPctNow*.75)&&z.volume;
const impulseUp=move2>0&&move1>0&&(close-prev2)/Math.max(p,1)>=Math.max(.0055,atrPctNow*1.15)&&z.volume;
const impulseDn=move2<0&&move1<0&&(prev2-close)/Math.max(p,1)>=Math.max(.0055,atrPctNow*1.15)&&z.volume;
const upperReject=close<prev&&((z.high-close)/Math.max(atr,.0000001))>=.18;
const lowerReject=close>prev&&((close-z.low)/Math.max(atr,.0000001))>=.18;
const reclaimLow=close>prev&&close>=z.low;
const reclaimHigh=close<prev&&close<=z.high;
const transitionLong=transitionMode&&dir5>0&&z.rsi>=51&&close>prev?66+clamp((z.rsi-50)*.7,0,12)+(z.volume?4:0)+(dir15<0?5:0):0;const transitionShort=transitionMode&&dir5<0&&z.rsi<=49&&close<prev?66+clamp((50-z.rsi)*.7,0,12)+(z.volume?4:0)+(dir15>0?5:0):0;const fastLong=fastUp&&z.rsi>=52?72+clamp((move1/Math.max(atrPctNow,.000001))*5,0,10)+clamp((z.rsi-52)*.45,0,8)+(z.volume?4:0):0;
const fastShort=fastDn&&z.rsi<=48?72+clamp((Math.abs(move1)/Math.max(atrPctNow,.000001))*5,0,10)+clamp((48-z.rsi)*.45,0,8)+(z.volume?4:0):0;
const spikeReverseLong=impulseDn&&reclaimLow&&lowerReject&&z.rsi<48?76+clamp((Math.abs(move1)/Math.max(atrPctNow,.000001))*4,0,9)+clamp((45-z.rsi)*.35,0,7)+(z.volume?4:0):0;
const spikeReverseShort=impulseUp&&reclaimHigh&&upperReject&&z.rsi>52?76+clamp((move1/Math.max(atrPctNow,.000001))*4,0,9)+clamp((z.rsi-55)*.35,0,7)+(z.volume?4:0):0;
  for(const q of [["LONG","趋势跟随",tl],["SHORT","趋势跟随",ts],["LONG","突破",bl],["SHORT","突破",bs],["LONG","回踩再启动",rl],["SHORT","回踩再启动",rs],["LONG","动量",ml],["SHORT","动量",ms],["LONG","均值回归",meanL],["SHORT","均值回归",meanS],["LONG","震荡区间",rangeL],["SHORT","震荡区间",rangeS],["LONG","快速拉升",fastLong],["SHORT","快速下杀",fastShort],["LONG","急跌反转",spikeReverseLong],["SHORT","急拉反转",spikeReverseShort],["LONG","趋势切换",transitionLong],["SHORT","趋势切换",transitionShort]])if(q[2]>0)candidates.push({side:q[0],strategy:q[1],base:clamp(q[2],0,99),tf,atr,high,low,rsi,trend,mom,vol,ema20:e20,ema50:e50,volumeRatio:z.volumeRatio});
 }
 const h=info["1h"];
 let hLive=null,hBias="FLAT",hLongScore=50,hShortScore=50;
 if(h){
  const hc=frames["1h"].map(z=>z.c);
  if(hc.length>=30){
   const liveC=[...hc.slice(0,-1),p],he20=E(liveC,20),he50=E(liveC,50),hrsi=RS(liveC);
   const hTrend=clamp(Math.abs(he20-he50)/Math.max(h.atr,1)*14,0,28);
   const hPriceBias=clamp(((p-he20)/Math.max(h.atr,p*.00025))*10,-18,18);
   const hRsiBias=clamp((hrsi-50)*.72,-18,18);
   const hCandleBias=clamp(((p-(hc.at(-2)||p))/Math.max(h.atr,p*.00025))*5,-10,10);
   hLongScore=clamp(50+(he20>he50?hTrend:-hTrend)+hPriceBias+hRsiBias+hCandleBias,1,99);
   hShortScore=clamp(50+(he50>he20?hTrend:-hTrend)-hPriceBias-hRsiBias-hCandleBias,1,99);
   hBias=Math.abs(hLongScore-hShortScore)<7?"FLAT":hLongScore>hShortScore?"LONG":"SHORT";
   Object.assign(h,{liveE20:he20,liveE50:he50,liveRsi:hrsi,liveLongScore:hLongScore,liveShortScore:hShortScore});
  }
 }
 const env=info["30m"],envAtrPct=env?env.atr/Math.max(p,1):0,envTrend=env?env.trend:0;
 const regime=env?(envAtrPct>=0.012&&envTrend<20?"volatile":envTrend>=16&&envAtrPct>=0.0025?"trend":envTrend<=8?"range":"mixed"):"mixed"; const micro5=info["5m"],micro15=info["15m"];dir5=micro5?(micro5.bull?1:-1):0;dir15=micro15?(micro15.bull?1:-1):0;transitionConflict=!!(dir5&&dir15&&dir5!==dir15);const atr5Pct=micro5?micro5.atr/Math.max(p,1):0,atr15Pct=micro15?micro15.atr/Math.max(p,1):0;volatilityExpansion=atr5Pct>Math.max(atr15Pct*1.18,.0025);transitionMode=!!(transitionConflict||volatilityExpansion||(micro5&&Math.abs(micro5.rsi-50)>=18&&micro15&&Math.abs(micro15.rsi-50)<10));metaRegime=transitionMode?"transition":regime;
 const rangeEnv=env;
 const rangeAtr=rangeEnv?.atr||0;
 const rangeWidthNow=rangeEnv?Math.max(rangeEnv.high-rangeEnv.low,rangeAtr*2):0;
 const rangePosNow=rangeWidthNow?clamp((p-(rangeEnv.high+rangeEnv.low)/2)/(rangeWidthNow/2),-1,1):0;
 const rangeEdge=Math.abs(rangePosNow);
 const rangeGrossPct=rangeEnv&&rangeWidthNow?(rangePosNow<0?(rangeEnv.high-p)/Math.max(p,1):(p-rangeEnv.low)/Math.max(p,1)):0;
 const rangeCostPct=.0013;
 const rangeMinEdge=rangeAtr/Math.max(p,1)>=.0025?.48:.42;const rangeMinGross=Math.max(.0018,rangeCostPct*1.55);const rangeValueOk=regime==="range"&&rangeEdge>=rangeMinEdge&&rangeGrossPct>=rangeMinGross&&rangeAtr/Math.max(p,1)>=.0009;
 const rangeChurnBlocked=Date.now()<(s.rangePausedUntil||0);
 const filteredCandidates=candidates.filter(x=>regime==="range"?(rangeValueOk&&!rangeChurnBlocked&&(x.strategy==="震荡区间"||x.strategy==="均值回归"||x.strategy==="动量"||x.strategy==="趋势切换")):regime==="trend"||regime==="volatile"?x.strategy!=="均值回归"&&x.strategy!=="震荡区间":true).map(x=>{let fit=1;if(metaRegime==="range")fit=x.strategy==="震荡区间"?1.16:x.strategy==="均值回归"?1.10:x.strategy==="动量"?1.04:.82;else if(metaRegime==="trend")fit=["趋势跟随","突破","回踩再启动","动量"].includes(x.strategy)?1.10:1;else if(metaRegime==="volatile")fit=["快速拉升","快速下杀","急拉反转","急跌反转","突破"].includes(x.strategy)?1.12:1;else if(metaRegime==="transition")fit=["趋势切换","急拉反转","急跌反转","回踩再启动","突破","动量"].includes(x.strategy)?1.12:["趋势跟随","均值回归","震荡区间"].includes(x.strategy)?.94:1;return {...x,base:clamp(x.base*fit,0,99)};});
 const scoreSide=side=>{let total=0,w=0,agree=0,quality=0,stretch=0;
  for(const tf of shortTfs){const z=info[tf];if(!z)continue;const ww=weights[tf];w+=ww;const aligned=(side==="LONG"&&z.bull)||(side==="SHORT"&&z.bear);
   if(aligned){agree+=ww;total+=(z.trend+z.mom+z.vol+24)*ww}else total+=Math.max(0,10-z.trend*.2)*ww;
   quality+=clamp(z.trend*.85+z.mom*.6+z.vol*.4,0,34)*ww;
   const rsx=side==="LONG"?Math.max(0,z.rsi-66):Math.max(0,34-z.rsi),ps=side==="LONG"?Math.max(0,(z.above?z.trend:0)-20):Math.max(0,(z.below?z.trend:0)-20);stretch+=Math.min(20,rsx*1.25+ps*.4)*ww;
  }
  if(!w)return 0;
  // 多空方向评分独立计算：连续反映真实市场力量，不再依赖“是否存在策略候选”。
  let score=(total/w)*.46+(agree/w)*27+(quality/w)*.46-stretch/w;
  if(hBias===side)score+=9;else if(hBias!=="FLAT")score-=9;
  const micro=info["5m"],microAtr=Math.max(micro?.atr||0,Math.max(p,1)*.0005),liveDelta=micro?((p-(micro.e20||p))/Math.max(microAtr,p*.00025)):0;
  score+=side==="LONG"?clamp(liveDelta*8,-12,12):clamp(-liveDelta*8,-12,12);
  // 把每个周期的方向证据压缩到统一的 0~100 区间；弱势方向仍会随行情变化。
  let evidence=0,eW=0;
  for(const tf of shortTfs){
    const z=info[tf];if(!z)continue;const ww=weights[tf];eW+=ww;
    const rsiBias=side==="LONG"?clamp((z.rsi-50)*1.05,-30,30):clamp((50-z.rsi)*1.05,-30,30);
    const emaBias=side==="LONG"?clamp(((p-(z.e20||p))/Math.max(z.atr,p*.00025))*9,-22,22):clamp((((z.e20||p)-p)/Math.max(z.atr,p*.00025))*9,-22,22);
    const trendBias=side==="LONG"?(z.bull?12:-12):(z.bear?12:-12);
    const volumeBias=z.volume?3:0;
    evidence+=(50+rsiBias*.55+emaBias*.55+trendBias*.5+volumeBias)*ww;
  }
  const liveEvidence=eW?evidence/eW:50;
  // 方向显示分使用连续证据与综合评分融合；策略候选只在后面的开仓逻辑中竞争。
  score=score*.58+liveEvidence*.42;
  return clamp(score,1,99);
 };
 const modes=["LONG","SHORT"].map(side=>{const market=scoreSide(side),best=filteredCandidates.filter(q=>q.side===side&&shortTfs.includes(q.tf)).sort((a,b)=>b.base-a.base)[0],styleBonus=best?best.base*.38:0;return{mode:"short",side,score:clamp(market*.66+styleBonus,0,99),best};}).sort((a,b)=>b.score-a.score);
 const best=modes[0],longScore=modes.find(x=>x.side==="LONG")?.score||0,shortScore=modes.find(x=>x.side==="SHORT")?.score||0;
 const analysis=[{type:"filter",name:"1h方向过滤",score:h?Number((hBias==="LONG"?hLongScore:hBias==="SHORT"?hShortScore:Math.max(hLongScore,hShortScore)).toFixed(1)):null,detail:h?("1h "+(hBias==="LONG"?"偏多":hBias==="SHORT"?"偏空":"震荡")+" · 实时多 "+hLongScore.toFixed(1)+" / 空 "+hShortScore.toFixed(1)+" · 仅作方向过滤，不直接开仓"):"等待1h数据"},...modes.map(x=>({type:"style",name:"短线 "+x.side,score:Number(x.score.toFixed(1))})),...shortTfs.filter(tf=>info[tf]).map(tf=>{const z=info[tf];return{type:"tf",name:tf,score:Number((z.trend+z.mom+z.vol).toFixed(1)),detail:(z.bull?"偏多":"偏空")+" · RSI "+z.rsi.toFixed(0)+(z.breakUp?" · 突破上沿":z.breakDn?" · 跌破下沿":"")}})].slice(0,12);
 if(!best||best.score<54||!best.best)return{side:"WAIT",score:Number((best?.score||0).toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),at:info["5m"]?.atr||info["15m"]?.atr||0,waitReason:regime==="range"?(!rangeValueOk?"震荡交易价值不足：价格未到区间边缘、区间太窄或预期空间不足":"震荡策略冷却中，避免连续来回吃手续费"):(best?"当前"+regime+"环境下没有达到开仓门槛的策略候选":"当前"+regime+"环境暂无有效策略候选"),analysis};
 const gap=best.score-modes[1].score;const entryFloor=regime==="trend"?63:regime==="volatile"?68:regime==="range"?64:65;const volPct=(best.best.atr||p*.003)/Math.max(p,1);const volAdj=volPct>.012?3:volPct>.008?2:volPct<.003?-1:0;const dynamicFloor=clamp(entryFloor+volAdj,60,71);const dynamicGap=best.score>=88?1.5:best.score>=80?2:2.5;const softFloor=clamp(dynamicFloor-2.5,57,68),softGap=dynamicGap*.8;const softConfirmed=best.score>=softFloor&&gap>=softGap&&((s.pendingSide===best.side&&s.pendingCount>=1)||best.score>=dynamicFloor);if((best.score<dynamicFloor||gap<dynamicGap)&&!softConfirmed){const reason=best.score<dynamicFloor?best.side+"评分 "+best.score.toFixed(1)+" < "+dynamicFloor.toFixed(1)+" 动态开仓线":"多空分差 "+gap.toFixed(1)+" < "+dynamicGap.toFixed(1)+" 动态确认线";return{side:"WAIT",score:Number(best.score.toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),at:best.best.atr,waitReason:reason,analysis};}
 const q=best.best;return{side:q.side,score:Number(best.score.toFixed(1)),longScore:Number(longScore.toFixed(1)),shortScore:Number(shortScore.toFixed(1)),hLongScore:Number(hLongScore.toFixed(1)),hShortScore:Number(hShortScore.toFixed(1)),hBias,at:q.atr,text:"短线快进快出："+q.tf+" · "+q.strategy+" · "+q.side+" · "+(regime==="range"?"震荡区间来回策略 · 支撑/压力/ATR反转确认":regime==="trend"?"趋势策略":"波动/突破策略")+" · 1h方向过滤 + 30m环境 + 15m确认 + 5m执行",analysis,evidence:q,regime:"short",marketRegime:regime,metaRegime,transitionMode,transitionConflict,volatilityExpansion};
}
function resetState(){return{enabled:false,balance:1000,allocated:0,equity:1000,realized:0,positions:[],orders:[],wins:0,losses:0,lossStreak:0,peak:1000,maxdd:0,decision:"WAIT",decisionText:"已重置，等待实时市场信号",score:null,longScore:null,shortScore:null,analysis:[],lastEntry:0,lastExit:0,lastExitSide:"",lastResetAt:Date.now(),pendingSide:"WAIT",pendingCount:0,pendingLastAt:0,pendingBestScore:0,rangeLastEntry:0,rangeLastExit:0,rangeLastSide:"",rangeFailStreak:0,rangePausedUntil:0}};
async function save(){await r.set("jc:state",JSON.stringify({...s,updatedAt:Date.now()}))}
const FEE=.0005,SLIP=.00015;
function close(p,price,reason){let d=p.side==="LONG"?1:-1,fill=price*(1-d*SLIP),u=(fill-p.entry)*p.qty*d,fee=Math.abs(fill*p.qty)*FEE;const releasedMargin=p.margin||0;s.realized+=u-fee;s.balance+=releasedMargin+u-fee;s.allocated+=releasedMargin;s.equity=s.balance+s.allocated;s.wins+=u>=0?1:0;s.losses+=u<0?1:0;s.lossStreak=u<0?s.lossStreak+1:0;add(reason+" "+p.side+(fee>0?" · 手续费 "+fee.toFixed(2):""),u-fee);s.positions=s.positions.filter(x=>x.id!==p.id);s.lastExit=Date.now();s.lastExitSide=p.side;s.decision=p.side==="LONG"?"LONG":"SHORT";s.decisionText="AI决策：已平仓 · "+(p.side==="LONG"?"做多":"做空")+" · "+reason+" · 本次盈亏 "+(u-fee>=0?"+":"")+(u-fee).toFixed(2)+"U";} 
function partialClose(p,price,ratio,reason){
 ratio=clamp(+ratio||0,0.1,0.9);
 const qty=Math.min(p.qty,p.qty*ratio),d=p.side==="LONG"?1:-1,fill=price*(1-d*SLIP),u=(fill-p.entry)*qty*d,fee=Math.abs(fill*qty)*FEE;
 const marginPart=(p.margin||0)*(qty/Math.max(p.qty,1e-9));
 s.realized+=u-fee;s.balance+=marginPart+u-fee;s.allocated+=marginPart;
 p.qty-=qty;p.margin=Math.max(0,(p.margin||0)-marginPart);p.partialCount=(p.partialCount||0)+1;
 add(reason+" "+p.side+" · 减仓 "+(ratio*100).toFixed(0)+"%",u-fee);
 if(p.qty<=1e-8){s.positions=s.positions.filter(x=>x.id!==p.id);s.lastExit=Date.now();s.lastExitSide=p.side;}
}
async function tick(){
 let ctl=JSON.parse(await r.get("jc:control")||'{"enabled":false,"amount":0}');
 if(ctl.resetAt&&ctl.resetAt>(s.lastResetAt||0)){s=resetState();s.lastResetAt=ctl.resetAt;await save();return}
 if(ctl.enabled&&!s.enabled){let a=Math.min(Math.max(0,+ctl.amount||0),s.balance);s.allocated=a;s.balance-=a;s.equity=s.balance+s.allocated;s.realized=0;s.positions=[];s.orders=[];add("自动化启动 · 多策略自适应")}
 if(!ctl.enabled&&s.enabled){let price=s.lastPrice||0;for(const p of s.positions.slice())if(price)close(p,price,"自动化关闭平仓");s.enabled=false;s.balance+=s.allocated;s.allocated=0;s.equity=s.balance}
 s.enabled=!!ctl.enabled;
 const nowMs=Date.now();let t=liveTicker.price?[{last:String(liveTicker.price)}]:await safe(G+"/tickers?contract=BTC_USDT");if(nowMs-(marketCache.updatedAt||0)>=1200||!marketCache.c5.length){const raw=await Promise.all([safe(G+"/candlesticks?contract=BTC_USDT&interval=5m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=15m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=30m&limit=120"),safe(G+"/candlesticks?contract=BTC_USDT&interval=1h&limit=120")]);marketCache={c5:raw[0],c15:raw[1],c30:raw[2],c1h:raw[3],updatedAt:nowMs};}let c5=marketCache.c5,c15=marketCache.c15,c30=marketCache.c30,c1h=marketCache.c1h,price=+(t[0]?.last||0);s.lastPrice=price;if(!price){s.analysis=[{name:"实时行情",score:null,detail:"等待 Gate 行情数据"}];await save();return;}
 let c=c5.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),b=c15.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),m=c30.map(P).filter(Boolean).sort((a,b)=>a.t-b.t),h=c1h.map(P).filter(Boolean).sort((a,b)=>a.t-b.t);if(b.length<40||c.length<35||m.length<30||h.length<30){s.analysis=[{name:"实时行情",score:null,detail:"正在等待足够的短线K线数据"},{name:"数据进度",score:null,detail:"1h "+h.length+" · 5m "+c.length+" · 15m "+b.length+" · 30m "+m.length},{name:"连接状态",score:null,detail:"单周期请求超时不会再卡死，系统会继续重试"}];s.decision="WAIT";s.decisionText="正在收集多周期行情数据";await save();return}
 let q=decide({"1h":h,"5m":c,"15m":b,"30m":m},price);
 if(OPENAI_API_KEY&&!openaiBusy&&Date.now()-openaiLastRequest>=8000)askOpenAI(q,price).catch(()=>{});
 const ai=openaiOverlay&&Date.now()-openaiOverlay.at<15000?openaiOverlay:null;
 if(ai){
  q.aiAction=ai.action;q.aiConfidence=ai.confidence;q.aiReason=ai.reason;q.aiTargetExposure=ai.targetExposure;q.aiModel=ai.model;
  if(ai.action==="WAIT"&&ai.confidence>=.65){q.side="WAIT";q.waitReason="OpenAI二次判断：等待更高质量机会 · "+ai.reason}
  else if((ai.action==="LONG"||ai.action==="SHORT")&&ai.confidence>=.82){
   if(q.side===ai.action)q.score=Number(clamp(q.score+3*ai.confidence,0,99).toFixed(1));
   else if(q.side==="WAIT"&&ai.confidence>=.9){q.side=ai.action;q.score=Number(clamp(62+12*ai.confidence,0,99).toFixed(1));}
  }
 }
 // 已取消账户级风险保护暂停。保留每个仓位自己的止损、止盈、保本和移动止损。
// 强反转确认：新方向评分足够高且来自趋势跟随/突破，普通回调不直接反手。
q.reverseConfirmed=q.side!=="WAIT"&&q.score>=72&&((q.text||"").includes("趋势跟随")||(q.text||"").includes("突破")||(q.text||"").includes("急拉反转")||(q.text||"").includes("急跌反转")||(q.text||"").includes("趋势切换"));
s.decision=q.side;s.score=Number.isFinite(Number(q.score))?Number(q.score):null;s.longScore=Number.isFinite(Number(q.longScore))?Number(q.longScore):null;s.shortScore=Number.isFinite(Number(q.shortScore))?Number(q.shortScore):null;
if(Date.now()-decisionLogAt>=5000){
  const confirmLog=s.pendingSide===q.side?(s.pendingCount||0):0;
  const logBase=q.marketRegime==="trend"?63:q.marketRegime==="volatile"?68:q.marketRegime==="range"?64:65;const logVol=(q.at||0)/Math.max(s.lastPrice||1,1);const logAdj=logVol>.012?3:logVol>.008?2:logVol<.003?-1:0;const logDynamicFloor=clamp(logBase+logAdj,60,71);const logFloor=clamp(logDynamicFloor-(confirmLog>=10?6:confirmLog>=6?4.5:confirmLog>=3?2.5:0)-(q.hBias===q.side?1.5:0),56,logDynamicFloor);
  const reason=q.side==="WAIT"?(q.waitReason||"未形成有效开仓信号"):(q.score>=logFloor&&confirmLog>=3?"连续确认充分，动态放宽入场门槛":q.score>=92?"强信号可直接执行":q.score<logDynamicFloor?"评分低于开仓线":"等待确认");
  console.log("AI决策",q.side,"score",q.score,"多",q.longScore,"空",q.shortScore,"原因",reason,"确认",s.pendingSide,s.pendingCount,"enabled",s.enabled,"allocated",s.allocated.toFixed(2),"1h",q.hBias||"—");
  decisionLogAt=Date.now();
}
const active=s.positions.at(-1);
if(q.side==="WAIT"&&s.pendingSide!=="WAIT"&&s.pendingCount>0){q.waitReason=(q.waitReason||"信号暂未完全确认")+" · "+(s.pendingSide==="SHORT"?"做空":"做多")+"确认中 "+s.pendingCount+"/2"}
const positionCount=s.positions.length;
const modeName="短线";
const strategyName=(q.text||"").match(/趋势跟随|突破|回踩再启动|动量|均值回归|震荡区间|快速拉升|快速下杀|急拉反转|急跌反转/)?.[0]||q.evidence?.strategy||"自适应多策略";
if(active){
 const same=q.side===active.side;
 const activeMode="短线";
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
  ?"AI决策：等待 · "+(q.waitReason||"短线信号未满足开仓条件")+(q.text?" · "+q.text:"")
  :"AI决策：准备"+(q.side==="LONG"?"做多":"做空")+" · "+modeName+" · "+q.text+" · "+q.score+"分";
}
const now=new Date().toLocaleTimeString("zh-CN",{hour12:false});
const liveDetails=[
  {type:"stage",name:"["+now+"] 实时行情",score:null,detail:"BTC/USDT 最新价 "+price.toFixed(2)+" · 1h实时多 "+(q.hLongScore??"—")+" / 空 "+(q.hShortScore??"—")+" · 30m/15m/5m短线同步更新"},
 {type:"stage",name:"["+now+"] 趋势判断",score:null,detail:"EMA20/EMA50 · 多周期方向一致性 · 趋势强度"},
 {type:"stage",name:"["+now+"] 动量判断",score:null,detail:"RSI14 · 当前动量方向 · 超买/超卖状态"},
 {type:"stage",name:"["+now+"] 波动判断",score:null,detail:"ATR14 · 波动率 · 动态止损/止盈距离"},
 {type:"stage",name:"["+now+"] 成交量判断",score:null,detail:"当前成交量与20周期均量比较 · 确认突破有效性"},
 {type:"stage",name:"["+now+"] 结构判断",score:null,detail:"前20周期高低点 · 突破/跌破 · 假突破过滤"},
 {type:"stage",name:"["+now+"] 行情状态",score:null,detail:"当前环境："+(q.marketRegime||"mixed")+" · 自动在趋势/突破/震荡/高波动逻辑间切换"},
 {type:"stage",name:"["+now+"] 震荡交易价值",score:q.marketRegime==="range"?q.score:null,detail:q.marketRegime==="range"?(q.waitReason?.includes("震荡交易价值不足")?"不可做T · 避免中间追价/窄区间手续费损耗":"可做T · 由震荡策略确认后执行"):"非震荡环境 · 由趋势/突破策略接管"},
 {type:"stage",name:"["+now+"] 策略竞争",score:null,detail:"突破 · 回踩再启动 · 动量 · 趋势跟随 · 均值回归 · 震荡区间 · 快速拉升/下杀 · 急拉/急跌反转 · 趋势切换同时竞争"},
 {type:"stage",name:"["+now+"] 周期选择",score:null,detail:"1h只做方向过滤 · 30m环境 · 15m确认 · 5m快进快出执行"},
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
  const liveScore=p.score||q.score||0;const regimeHold=q.marketRegime==="trend"?1.25:q.marketRegime==="volatile"?.65:q.marketRegime==="range"?.8:1;const holdHours=clamp((liveScore>=90?8:liveScore>=82?5.5:liveScore>=72?3.5:1.8)*regimeHold,.75,10);const holdLimit=p.holdLimit||holdHours*3600000;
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
   const tpFloor=p.tp||candidateTP;
   const extend=(trendStrength>0.62&&confidence>0.58)?price+atrNow*.55:tpFloor;
   p.tp=Math.max(tpFloor,candidateTP,extend);
   // 止损只能向上收紧；若结构止损已经在盈利区，则允许锁利。
   p.sl=Math.max(p.sl||rawSL,rawSL);
  }else{
   const tpCeil=p.tp||candidateTP;
   const extend=(trendStrength>0.62&&confidence>0.58)?price-atrNow*.55:tpCeil;
   p.tp=Math.min(tpCeil,candidateTP,extend);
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
  const prevRegime=p.regime,prevStrategy=p.strategy,prevScore=p.score||99;
  p.atr=atrNow;p.score=q.score;p.strategy=q.evidence?.strategy||p.strategy;p.regime=q.marketRegime||p.regime;p.timeframe=q.evidence?.tf||p.timeframe;p.riskReason="ATR "+(atrPct*100).toFixed(2)+"% · 趋势 "+(trendStrength*100).toFixed(0)+"% · 结构 "+(ev.tf||"多周期")+" · RR≥"+rrTarget.toFixed(1);
  // 持仓不是“买入后不管”：每轮重新分析，行情状态变化就重新评估持仓。
  const opposite=q.side!==p.side&&q.side!=="WAIT";
  const scoreDrop=q.score<prevScore-10;
  const severeScoreDrop=q.score<prevScore-15;
  const regimeChanged=q.marketRegime&&prevRegime&&q.marketRegime!==prevRegime;
  const strategyChanged=q.evidence?.strategy&&prevStrategy&&q.evidence.strategy!==prevStrategy;
  const reversal=p.side!==q.side&&q.side!=="WAIT"&&q.reverseConfirmed;
  const trendWeak=p.side!==q.side&&q.side!=="WAIT"&&q.score<68;
  const fastDecay=q.side===p.side&&q.score<(p.score||99)-18&&age>60000&&floating<=0;
  const momentumFade=q.side===p.side&&q.score<64&&age>90000;
  if(opposite&&q.score>=72){p.reversalWatch=true;p.reversalReason="新方向评分 "+q.score+" · "+(q.evidence?.strategy||"新策略")+" · "+(q.evidence?.tf||"多周期")}
  if(!opposite&&q.side===p.side){p.reversalWatch=false}
  if(scoreDrop||regimeChanged||strategyChanged){
   p.marketChangedAt=Date.now();
   p.marketChangedReason=scoreDrop?"原信号强度下降":regimeChanged?"周期/行情状态切换":"主导策略发生变化";
  }
  const adaptiveSwitch=severeScoreDrop||(regimeChanged&&q.score<68)||(strategyChanged&&q.score<66);

  const initialRisk=Math.max(Math.abs(p.entry-(p.initialSl||p.sl)),atrNow*.35);
  const tp1=p.entry+sideDir*initialRisk*(1.15+0.35*confidence);
  const tp2=p.entry+sideDir*initialRisk*(1.9+0.8*trendStrength+0.45*confidence);
  if((p.side==="LONG"?price>=tp1:price<=tp1)&&!p.tp1Taken&&p.qty>1e-8){
   partialClose(p,price,0.35,"AI TP1分批止盈");p.tp1Taken=true;
   const be1=p.entry+sideDir*Math.max(initialRisk*.08,atrNow*.06);
   if(p.side==="LONG")p.sl=Math.max(p.sl,be1);else p.sl=Math.min(p.sl,be1);
  }
  if((p.side==="LONG"?price>=tp2:price<=tp2)&&!p.tp2Taken&&p.qty>1e-8){
   partialClose(p,price,0.30,"AI TP2分批止盈");p.tp2Taken=true;
   const be2=p.entry+sideDir*Math.max(initialRisk*.35,atrNow*.2);
   if(p.side==="LONG")p.sl=Math.max(p.sl,be2);else p.sl=Math.min(p.sl,be2);
  }
  const hit=p.qty>1e-8&&((p.side==="LONG"&&(price<=p.sl||price>=p.tp))||(p.side==="SHORT"&&(price>=p.sl||price<=p.tp)));
  const marketChangeExit=adaptiveSwitch&&!hit&&!reversal;
  if(hit||age>holdLimit||trendWeak||reversal||marketChangeExit||fastDecay||momentumFade){
   const wasRange=p.regime==="range";
   close(p,price,hit?"AI动态止盈/止损":age>holdLimit?"AI持仓状态切换":reversal?"AI强趋势反转平仓":fastDecay?"AI信号快速衰减退出":momentumFade?"AI动量衰减退出":marketChangeExit?"AI行情变化切换":"AI趋势信号减弱");
   if(wasRange){s.rangeLastExit=Date.now();if(floating<0)s.rangeFailStreak=Math.min(5,(s.rangeFailStreak||0)+1);else s.rangeFailStreak=0;if(s.rangeFailStreak>=2)s.rangePausedUntil=Date.now()+45000;}
  }
 }
 const lastExitOrder=s.orders.at(-1)?.text||"";
 const currentVol=(q.at||price*.003)/Math.max(price,1);const exitWait=lastExitOrder.includes("止损")?clamp(26000*(currentVol/.004),18000,45000):lastExitOrder.includes("动量衰减")||lastExitOrder.includes("信号快速衰减")?clamp(14000*(currentVol/.004),9000,24000):clamp(9000*(currentVol/.004),6000,18000);
 const reverseReentry=q.reverseConfirmed&&q.score>=82;const exitCooldown=!reverseReentry&&Date.now()-(s.lastExit||0)<(s.lastExitSide?exitWait:0);
 const pendingNow=Date.now(),pendingGrace=clamp(6500+(q.score>=86?4500:0)+(q.marketRegime==="trend"?2500:0),6500,13000);const regimeEntryFloor=q.marketRegime==="trend"?63:q.marketRegime==="volatile"?68:q.marketRegime==="range"?64:65;const volatilityPct=(q.at||price*.003)/Math.max(price,1);const volatilityAdj=volatilityPct>.012?3:volatilityPct>.008?2:volatilityPct<.003?-1:0;const dynamicEntryFloor=clamp(regimeEntryFloor+volatilityAdj,60,71);const scoreGapFloor=q.score>=90?1.25:q.score>=82?1.75:2.25;
 if(q.side!=="WAIT"&&q.score>=dynamicEntryFloor&&!exitCooldown){
  if(s.pendingSide===q.side){s.pendingCount=(s.pendingCount||0)+1;s.pendingBestScore=Math.max(s.pendingBestScore||0,q.score)}
  else{s.pendingSide=q.side;s.pendingCount=1;s.pendingBestScore=q.score}
  s.pendingLastAt=pendingNow;
 }else if(s.pendingSide!=="WAIT"&&pendingNow-(s.pendingLastAt||0)<=pendingGrace){
  /* 短暂 WAIT/轻微回撤保留确认，避免实时行情抖动反复从零开始。 */
 }else{s.pendingSide="WAIT";s.pendingCount=0;s.pendingLastAt=0;s.pendingBestScore=0}
 const confirmCount=s.pendingSide===q.side?(s.pendingCount||0):0;
 const confirmRelief=confirmCount>=10?6:confirmCount>=6?4.5:confirmCount>=3?2.5:0;
 const directionAligned=q.hBias===q.side;
 const confirmationReady=q.side!=="WAIT"&&q.score>=clamp(dynamicEntryFloor-confirmRelief-(directionAligned?1.5:0),56,dynamicEntryFloor)&&confirmCount>=3&&(s.pendingBestScore||q.score)<=q.score+1.5&&(!q.hBias||directionAligned||q.score>=72);
 const entryStrength=q.side==="WAIT"?0:q.score>=90?3:q.score>=82?2:confirmationReady?2:q.score>=dynamicEntryFloor?1:0;
 const fastOpportunity=["快速拉升","快速下杀","急拉反转","急跌反转","突破"].includes(q.evidence?.strategy||"");const opportunityBurst=q.side!=="WAIT"&&q.score>=88&&fastOpportunity;const nearFloorEntry=q.side!=="WAIT"&&q.score>=clamp(dynamicEntryFloor-5,55,dynamicEntryFloor)&&s.pendingSide===q.side&&s.pendingCount>=2&&(s.pendingBestScore||q.score)<=q.score+3;const adaptiveEntryReady=q.side!=="WAIT"&&entryStrength>0&&s.pendingSide===q.side&&((s.pendingCount>=3&&q.score>=adaptiveConfirmFloor)||entryStrength>=2||opportunityBurst||nearFloorEntry);
 const entryCooldown=clamp(10000-(q.score>=92?6500:0)-(q.score>=88?4200:0)-(q.score>=82?2600:0)-(q.score>=72?1200:0)-(volatilityPct>.009?1800:0),2800,10000);if(s.enabled&&q.side!=="WAIT"&&!exitCooldown&&Date.now()-s.lastEntry>entryCooldown&&s.allocated>0&&adaptiveEntryReady&&!(q.marketRegime==="range"&&((Date.now()<(s.rangePausedUntil||0))||Math.abs((q.evidence?.high||price)-(q.evidence?.low||price))/Math.max(price,1)<.0025))){
  const same=s.positions.filter(p=>p.side===q.side), existing=same.length;
  const oppositePositions=s.positions.filter(p=>p.side!==q.side);
  const oppositeRisk=oppositePositions.reduce((z,p)=>z+Math.abs((p.entry-p.sl)*p.qty),0);
  const strongReversal=q.reverseConfirmed&&q.score>=76&&oppositePositions.length>0;
  const avg=same.length?same.reduce((z,p)=>z+p.entry*p.qty,0)/same.reduce((z,p)=>z+p.qty,0):price;
  const favorable=!same.length||(q.side==="LONG"?price>=avg*.9995:price<=avg*1.0005);
  const lastSame=same.at(-1),newStrategy=q.evidence?.strategy||"";
  const strategyChanged=!lastSame||lastSame.strategy!==newStrategy;
  const confirmN=s.pendingSide===q.side?(s.pendingCount||0):0;
  const confirmRelief=confirmN>=10?6:confirmN>=6?4.5:confirmN>=3?2.5:0;
  const aligned1h=q.hBias===q.side;
  const scoreStable=(s.pendingBestScore||q.score)<=q.score+1.5;
  const adaptiveConfirmFloor=clamp(dynamicEntryFloor-confirmRelief-(aligned1h?1.5:0),56,dynamicEntryFloor);
  const confirmationEntryReady=q.score>=adaptiveConfirmFloor&&confirmN>=3&&scoreStable&&(!q.hBias||aligned1h||q.score>=72);
  const addQuality=(q.score>=64&&((q.evidence?.trend||0)>=3||(q.evidence?.mom||0)>=2||(q.evidence?.strategy==="震荡区间")))||confirmationEntryReady;
  const strongAdd=q.score>=80&&(q.evidence?.trend||0)>=6||q.score>=88&&["突破","快速拉升","快速下杀","趋势切换"].includes(q.evidence?.strategy||"");
  const addSignalStable=strongAdd||strategyChanged||!lastSame||confirmationEntryReady;
  const sameSideCooldown=!!lastSame&&Date.now()-(lastSame.openedAt||0)<(strongAdd?10000:15000);
  const drawdown=Math.max(0,(s.peak-s.equity)/Math.max(1,s.peak));
  const addAllowed=!!q.side&&q.side!=="WAIT"&&favorable&&addQuality&&addSignalStable&&!sameSideCooldown&&drawdown<0.12&&(!oppositePositions.length||!strongReversal);
  if(addAllowed&&!sameSideCooldown){
   const volatility=Math.max(q.at/Math.max(price,1),0.0001),lev=volatility>0.012?3:volatility>0.008?5:q.score>=92?10:q.score>=80?7:5;
   const risk=Math.max(q.at*(q.score>=85?1.35:1.15),price*(volatility>0.01?.0035:.0025)),riskPct=(q.score>=90?.01:q.score>=78?.0075:.005);
   const totalRiskUsed=s.positions.reduce((z,p)=>z+Math.abs((p.entry-p.sl)*p.qty),0),cap=Math.max(50,s.equity)*riskPct;
   const lossPenalty=clamp(1-(s.lossStreak||0)*.12,.55,1);
   const regimeRisk=q.marketRegime==="trend"?1.12:q.marketRegime==="volatile"?.78:q.marketRegime==="range"?.88:1;const strategy=q.evidence?.strategy||"";const strongStrategy=["突破","快速拉升","快速下杀","急拉反转","急跌反转","趋势切换"].includes(strategy);const gap=q.longScore!=null&&q.shortScore!=null?Math.abs(q.longScore-q.shortScore):0;const aiConfidence=clamp((q.score-55)/40,0,1)*.58+clamp(gap/18,0,1)*.22+(q.hBias===q.side?.12:0)+(strongStrategy?.08:0);const certaintyBoost=aiConfidence>=.9?1.35:aiConfidence>=.78?1.2:aiConfidence>=.64?1.08:1;const stagedBoost=existing===0?(aiConfidence>=.86?1:aiConfidence>=.68?.72:.48):existing===1?(aiConfidence>=.8?1.08:.72):aiConfidence>=.82?1.1:.86;const openRiskCap=clamp(.08*lossPenalty*regimeRisk*certaintyBoost*stagedBoost,.022,.12);
   const riskBudget=Math.max(0,s.equity*openRiskCap-totalRiskUsed*.25);
   const totalMarginUsed=s.positions.reduce((z,p)=>z+(p.margin||0),0);
   const aggregateMarginCap=Math.max(0,s.equity*.50*(q.score>=88?1.08:1)*regimeRisk*lossPenalty-totalMarginUsed);
   const potentialReward=q.at*(1.55+q.score/48+(q.marketRegime==="trend"?0.35:0)),rr=potentialReward/Math.max(risk,1),maxMargin=Math.min(s.allocated*(q.score>=88?.62:q.score>=76?.55:.48),aggregateMarginCap),maxQtyByMargin=Math.max(0,maxMargin*lev/price),maxQtyByRisk=Math.max(0,riskBudget/Math.max(risk,1)),qty=Math.max(0,Math.min(maxQtyByRisk,maxQtyByMargin,(s.equity*.35*lev)/price)),margin=qty*price/lev,entryFee=qty*price*FEE;
   if(rr>=1.2&&margin>0&&margin<=maxMargin&&entryFee<=s.balance*.05){
     if(q.marketRegime==="range"){
      const rangeCooldown=q.score>=86?14000:22000;
      const recentRangeExit=Date.now()-(s.rangeLastExit||0)<rangeCooldown;
      const recentSame=Date.now()-(s.rangeLastEntry||0)<(q.score>=90?9000:15000);
      if(recentRangeExit||recentSame){s.rangeFailStreak=Math.min(5,(s.rangeFailStreak||0)+1);if(s.rangeFailStreak>=3)s.rangePausedUntil=Date.now()+30000;await save();return}
     }const fill= q.side==="LONG"?price*(1+SLIP):price*(1-SLIP); s.allocated-=margin;s.balance-=entryFee;const tpMult=q.marketRegime==="trend"?(q.score>=88?3.2:q.score>=76?2.7:2.35):q.marketRegime==="volatile"?(q.score>=88?2.7:q.score>=76?2.25:1.9):(q.score>=88?2.9:q.score>=76?2.35:1.85);let sl=q.side==="LONG"?fill-risk:fill+risk,tp=q.side==="LONG"?fill+q.at*tpMult:fill-q.at*tpMult;s.positions.push({id:Date.now()+Math.random(),side:q.side,entry:fill,qty,lev,margin,sl,tp,initialSl:sl,atr:q.at,score:q.score,openedAt:Date.now(),holdLimit:(q.score>=88?8:q.score>=76?4:2)*3600000,unrealized:0,build:existing+1,strategy:q.evidence?.strategy||"自适应多策略",regime:q.marketRegime||"adaptive",timeframe:q.evidence?.tf||"multi"});if(q.marketRegime==="range"){s.rangeLastEntry=Date.now();s.rangeLastSide=q.side;s.rangeFailStreak=0}
   const sizeLabel=existing===0?(q.score>=94?"高确定性大仓":"小仓试单"):q.score>=88?"强确认加仓":q.score>=78?"确认后加仓":"继续观察式加仓";add((existing?"AI顺势加仓":"AI自动建仓")+" "+(q.side==="LONG"?"多":"空")+" · 第"+(existing+1)+"层 · "+sizeLabel+" · "+lev+"x · "+q.score+"分 · RR "+rr.toFixed(1)+" · 模拟成本 "+entryFee.toFixed(2));s.lastEntry=Date.now();s.decision=q.side;s.decisionText=(existing?"AI决策：顺势加仓":"AI决策：自动"+(q.side==="LONG"?"做多":"做空"))+" · "+modeName+" · "+strategyName+" · "+q.score+"分 · "+(existing===0?(q.score>=94?"高确定性大仓":"小仓试单"):q.score>=88?"强确认加仓":"确认后加仓")+" · RR "+rr.toFixed(1)}
  } else if(q.side!=="WAIT"&&adaptiveEntryReady&&Date.now()-decisionLogAt>=5000){
   console.log("开仓拦截",JSON.stringify({side:q.side,score:q.score,regime:q.marketRegime,confirmN:s.pendingCount,allocated:s.allocated,balance:s.balance,equity:s.equity,rr:+rr.toFixed(2),margin:+margin.toFixed(2),maxMargin:+maxMargin.toFixed(2),riskBudget:+riskBudget.toFixed(2),reason:rr<1.2?"RR不足":margin<=0?"保证金计算为0":margin>maxMargin?"超过最大保证金":entryFee>s.balance*.05?"手续费预算不足":q.marketRegime==="range"?"震荡冷却/重复开仓限制":"未知"}));
  }
 }
 s.totalRisk=s.positions.reduce((x,p)=>x+Math.abs((p.entry-p.sl)*p.qty),0);s.totalMargin=s.positions.reduce((x,p)=>x+(p.margin||0),0);s.equity=s.balance+s.allocated+s.positions.reduce((x,p)=>x+(p.margin||0)+(p.unrealized||0),0);s.peak=Math.max(s.peak,s.equity);s.maxdd=Math.max(s.maxdd,(s.peak-s.equity)/Math.max(1,s.peak)*100);await save()
}
async function fastTicker(){for(;;){try{const t=await safe(G+"/tickers?contract=BTC_USDT");const price=+(t[0]?.last||0);if(price){liveTicker={price,at:Date.now()};s.lastPrice=price;for(const p of s.positions||[]){const d=p.side==="LONG"?1:-1;p.unrealized=(price-p.entry)*p.qty*d;}s.equity=s.balance+s.allocated+(s.positions||[]).reduce((z,p)=>z+(p.margin||0)+(p.unrealized||0),0);await save()}}catch(e){console.error("Fast ticker:",e.message)}await new Promise(z=>setTimeout(z,250))}}
async function main(){await r.connect();let x=JSON.parse(await r.get("jc:state")||"null");if(x)s={...s,...x};console.log("Jiacheng AI Master adaptive strategy worker started · fast ticker 250ms · AI 250ms · candles 1.2s · OpenAI "+(OPENAI_API_KEY?"enabled":"fallback-local"));fastTicker().catch(e=>console.error("Fast ticker stopped:",e));for(;;){try{await tick()}catch(e){console.error(e.message)}await new Promise(z=>setTimeout(z,250))}}
main().catch(e=>{console.error(e);process.exit(1)})