import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { createClient } from 'redis';

const app=express();
app.use(express.json({limit:'64kb'}));

const PORT=process.env.PORT||3000;
const BASE=(process.env.GATE_BASE_URL||'https://api.gateio.ws/api/v4').replace(/\/$/,'');
const KEY=process.env.GATE_API_KEY;
const SECRET=process.env.GATE_API_SECRET;
const LIVE=process.env.GATE_LIVE_TRADING==='true';
const OPENAI_KEY=process.env.OPENAI_API_KEY;
const OPENAI_MODEL=process.env.OPENAI_MODEL||'gpt-6.2-astra';
const FRONTEND=path.resolve(process.cwd(),'..');
const REDIS_URL=process.env.REDIS_URL;
let redis=null;
if(REDIS_URL){ redis=createClient({url:REDIS_URL}); redis.on('error',e=>console.error('Redis:',e.message)); redis.connect().catch(e=>console.error('Redis connect:',e.message)); }
async function redisGet(key){ if(!redis||!redis.isReady)return null; const v=await redis.get(key); return v?JSON.parse(v):null; }
async function redisSet(key,value){ if(!redis||!redis.isReady)throw new Error('后台状态存储未连接'); await redis.set(key,JSON.stringify(value)); }
const cleanDecision=d=>({action:['LONG','SHORT','WAIT'].includes(d?.action)?d.action:'WAIT',symbol:String(d?.symbol||''),confidence:Number.isFinite(Number(d?.confidence))?Number(d.confidence):0,reason:String(d?.reason||d?.waitReason||'等待实时市场信号'),marketMessage:String(d?.marketMessage||d?.reason||'等待实时市场信号'),score:Number.isFinite(Number(d?.score))?Number(d.score):null,longScore:Number.isFinite(Number(d?.longScore))?Number(d.longScore):null,shortScore:Number.isFinite(Number(d?.shortScore))?Number(d.shortScore):null});

app.use(express.static(FRONTEND));

function sign(method,pathName,query='',body=''){
  if(!KEY||!SECRET) throw new Error('Gate API credentials are not configured');
  const bodyHash=crypto.createHash('sha512').update(body).digest('hex');
  const ts=Math.floor(Date.now()/1000).toString();
  const payload=[method.toUpperCase(),pathName,query,bodyHash,ts].join('\n');
  const signature=crypto.createHmac('sha512',SECRET).update(payload).digest('hex');
  return {KEY,SIGN:signature,Timestamp:ts};
}

async function gatePrivate(method,pathName,query='',body=''){
  const headers=sign(method,pathName,query,body);
  const url=BASE+pathName+(query?'?'+query:'');
  const response=await fetch(url,{method,headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:body||undefined});
  const text=await response.text();
  let data; try{data=JSON.parse(text)}catch{data={raw:text}};
  return {ok:response.ok,status:response.status,data};
}

function safeError(e){return e instanceof Error?e.message:'Unknown error';}

async function gatePublic(pathName,query=''){
  const url=BASE+pathName+(query?'?'+query:'');
  const response=await fetch(url,{headers:{Accept:'application/json'}});
  const text=await response.text();
  let data; try{data=JSON.parse(text)}catch{data={raw:text}};
  if(!response.ok) throw new Error('Gate public API '+response.status);
  return data;
}

app.get('/api/gate/contracts',async(req,res)=>{
  try{res.json(await gatePublic('/futures/usdt/contracts'))}
  catch(e){res.status(502).json({ok:false,error:safeError(e)})}
});

app.get('/api/gate/tickers',async(req,res)=>{
  try{res.json(await gatePublic('/futures/usdt/tickers'))}
  catch(e){res.status(502).json({ok:false,error:safeError(e)})}
});

app.get('/api/gate/candlesticks',async(req,res)=>{
  try{
    const contract=String(req.query.contract||'BTC_USDT');
    const interval=String(req.query.interval||'1h');
    const limit=Math.min(Math.max(Number(req.query.limit)||120,10),1000);
    const q=new URLSearchParams({contract,interval,limit:String(limit)}).toString();
    res.json(await gatePublic('/futures/usdt/candlesticks',q));
  }catch(e){res.status(502).json({ok:false,error:safeError(e)})}
});

app.get('/api/news/global/stream',async(req,res)=>{
  res.status(200);
  res.set({
    'Content-Type':'text/event-stream; charset=utf-8',
    'Cache-Control':'no-cache, no-transform',
    'Connection':'keep-alive',
    'X-Accel-Buffering':'no'
  });
  res.flushHeaders?.();
  res.write(': connected\n\n');
  res.flush?.();
  let closed=false,last='';
  req.on('close',()=>{closed=true});

  const fetchNews=async()=>{
    const query=encodeURIComponent('(bitcoin OR ethereum OR crypto OR cryptocurrency OR blockchain OR bitcoin ETF OR crypto regulation)');
    const url='https://api.gdeltproject.org/api/v2/doc/doc?query='+query+'&mode=artlist&maxrecords=20&format=json&sort=datedesc';
    const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw new Error('GDELT '+r.status);
    const data=await r.json();
    return (data.articles||[]).map(a=>{
      const title=String(a.title||'').trim(),text=title.toLowerCase();
      let impact='市场';
      if(/hack|exploit|ban|lawsuit|sec|crackdown|liquidat|selloff|outflow|fraud|collapse|bankrupt/.test(text))impact='利空';
      else if(/etf|approval|approved|inflow|adoption|launch|partnership|reserve|surge|rally|bull|record high/.test(text))impact='利多';
      return {title,url:a.url||'',source:a.domain||'全球媒体',time:a.seendate||'',impact};
    }).filter(x=>x.title&&x.url);
  };

  const send=async()=>{
    if(closed)return;
    try{
      const items=await fetchNews();
      const sig=items.map(x=>x.url+'|'+x.title+'|'+x.time).join('\n');
      if(sig!==last){
        last=sig;
        res.write('event: news\ndata: '+JSON.stringify({ok:true,updatedAt:new Date().toISOString(),items})+'\n\n');
        res.flush?.();
      }
    }catch(e){
      if(!closed){
        res.write('event: ping\ndata: '+JSON.stringify({ok:false,error:safeError(e)})+'\n\n');
        res.flush?.();
      }
    }
  };

  await send();
  const timer=setInterval(send,3000);
  const keep=setInterval(()=>{if(!closed){res.write(': ping\n\n');res.flush?.()}},1000);
  req.on('close',()=>{clearInterval(timer);clearInterval(keep)});
});
app.get('/api/news/global',async(req,res)=>{
  try{
    const limit=Math.min(Math.max(Number(req.query.limit)||20,5),40);
    const query=encodeURIComponent('(bitcoin OR ethereum OR crypto OR cryptocurrency OR blockchain OR bitcoin ETF OR crypto regulation)');
    const url='https://api.gdeltproject.org/api/v2/doc/doc?query='+query+'&mode=artlist&maxrecords='+limit+'&format=json&sort=datedesc';
    const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(7000)});
    if(!r.ok) throw new Error('GDELT '+r.status);
    const data=await r.json();
    const items=(data.articles||[]).map(a=>{
      const title=String(a.title||'').trim();
      const text=title.toLowerCase();
      let impact='市场';
      if(/hack|exploit|ban|lawsuit|sec|crackdown|liquidat|selloff|outflow|fraud|collapse|bankrupt/.test(text)) impact='利空';
      else if(/etf|approval|approved|inflow|adoption|launch|partnership|reserve|surge|rally|bull|record high/.test(text)) impact='利多';
      return {title,url:a.url||'',source:a.domain||'全球媒体',time:a.seendate||a.socialimage||'',impact};
    }).filter(x=>x.title&&x.url);
    res.set('Cache-Control','no-store');
    res.json({ok:true,updatedAt:new Date().toISOString(),items});
  }catch(e){res.status(502).json({ok:false,error:safeError(e),items:[]})}
});

app.get('/api/health',(req,res)=>res.json({ok:true,liveTrading:LIVE,configured:Boolean(KEY&&SECRET),aiConfigured:Boolean(OPENAI_KEY),aiModel:OPENAI_MODEL,mode:LIVE?'LIVE':'PAPER'}));

app.get('/api/automation/state',async(req,res)=>{try{const state=await redisGet('jc:state');res.set('Cache-Control','no-store');res.json({ok:true,available:Boolean(state),state:state?{...state,decision:state.decision||'WAIT',decisionText:state.decisionText||'等待实时市场信号',analysis:Array.isArray(state.analysis)?state.analysis:[],positions:Array.isArray(state.positions)?state.positions:[],orders:Array.isArray(state.orders)?state.orders:[],updatedAt:state.updatedAt||Date.now()}:null});}catch(e){res.status(503).json({ok:false,error:'后台状态暂不可用'})}});
app.post('/api/automation/control',async(req,res)=>{try{const current=await redisGet('jc:control')||{};const enabled=Boolean(req.body?.enabled);const amount=Math.max(0,Number(req.body?.amount)||0);const next={...current,enabled,amount,updatedAt:Date.now()};await redisSet('jc:control',next);res.json({ok:true,control:next});}catch(e){res.status(503).json({ok:false,error:'后台自动化服务未连接，请先启动 Render Worker'})}});

app.post('/api/ai/analyze',async(req,res)=>{
  if(!OPENAI_KEY) return res.status(503).json({ok:false,error:'OPENAI_API_KEY is not configured on the server'});
  try{
    const body=req.body||{};
    const market=Array.isArray(body.market)?body.market.slice(0,10):[];
    const positions=Array.isArray(body.positions)?body.positions.slice(0,5):[];
    const risk=Math.max(.1,Math.min(5,Number(body.risk)||1));
    const daily=Math.max(.5,Math.min(20,Number(body.daily)||3));
    const prompt=[
      '你是一个高级量化交易决策模型。你正在分析 Gate USDT 永续合约模拟盘。',
      '目标是寻找高质量机会并尽量提高风险调整后收益，不保证盈利。只能基于给出的数据做判断。',
      '当前账户风险设置：单笔风险 '+risk+'%，最大日亏损 '+daily+'%。',
      '只允许从给出的 TOP 10 标的中选择。弱信号必须 WAIT。',
      '输出必须是严格 JSON，不要 Markdown，不要额外文字。',
      'JSON格式：{"action":"LONG|SHORT|WAIT","symbol":"BTC_USDT或空","confidence":0-100,"leverage":1-100,"riskPct":0.1-5,"tpPct":0.1-10,"slPct":0.1-5,"strategy":"趋势|动量|突破|均值回归|综合","reason":"简短中文理由","marketMessage":"给用户看的实时市场重点消息，简短中文"}',
      '要求：杠杆随信号强度和波动率调整；波动率突然升高时降低杠杆；置信度低于70优先WAIT；不要为了交易而交易。',
      '市场数据：'+JSON.stringify(market),
      '当前模拟持仓：'+JSON.stringify(positions)
    ].join('\n');
    const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+OPENAI_KEY},body:JSON.stringify({model:OPENAI_MODEL,input:prompt,max_output_tokens:500})});
    const raw=await response.text();
    if(!response.ok) return res.status(502).json({ok:false,error:'OpenAI API '+response.status,detail:raw.slice(0,500)});
    let data;try{data=JSON.parse(raw)}catch{data={}};
    const text=String(data.output_text||'').trim();
    let decision;try{decision=JSON.parse(text)}catch{
      const m=text.match(/\{[\s\S]*\}/); if(m) decision=JSON.parse(m[0]);
    }
    if(!decision) throw new Error('AI returned invalid JSON');
    decision.action=['LONG','SHORT','WAIT'].includes(decision.action)?decision.action:'WAIT';
    decision=cleanDecision(decision); decision.marketMessage=decision.marketMessage.slice(0,180);
    decision.confidence=Math.max(0,Math.min(100,Number(decision.confidence)||0));
    decision.leverage=Math.max(1,Math.min(100,Math.round(Number(decision.leverage)||1)));
    decision.riskPct=Math.max(.1,Math.min(5,Number(decision.riskPct)||risk));
    decision.tpPct=Math.max(.1,Math.min(10,Number(decision.tpPct)||1));
    decision.slPct=Math.max(.1,Math.min(5,Number(decision.slPct)||.5));
    res.json({ok:true,model:OPENAI_MODEL,decision});
  }catch(e){res.status(500).json({ok:false,error:safeError(e)})}
});

app.post('/api/ai/chat',async(req,res)=>{
  if(!OPENAI_KEY) return res.status(503).json({ok:false,error:'AI 服务未配置 OPENAI_API_KEY'});
  try{
    const message=String(req.body?.message||'').trim().slice(0,4000);
    if(!message)return res.status(400).json({ok:false,error:'请输入问题'});
    const history=Array.isArray(req.body?.history)?req.body.history.slice(-10):[];
    const prompt=[
      '你是佳成量化交易系统里的独立 AI 助手。你的交流方式要像高级通用 AI 助手：理解上下文、直接回答问题、解释原因、给出步骤和建议。',
      '你可以回答量化交易、技术分析、风险控制、程序设计、当前这个交易系统的使用方法以及一般知识问题。',
      '如果用户询问实时行情或实时数据，只能说明你能基于系统传入的数据或明确说当前没有该数据；不要编造实时价格、新闻或账户状态。',
      '涉及交易时要明确风险，不承诺盈利；可以分析多空条件、止盈止损、仓位和风险，但不要把不确定判断说成确定结果。',
      '回答使用中文，简洁但有用；需要时分点说明。不要输出 JSON，除非用户明确要求。',
      '历史对话：'+JSON.stringify(history),
      '用户问题：'+message
    ].join('\n');
    const response=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+OPENAI_KEY},body:JSON.stringify({model:OPENAI_MODEL,input:prompt,max_output_tokens:900})});
    const raw=await response.text();
    if(!response.ok)return res.status(502).json({ok:false,error:'AI API '+response.status});
    let data;try{data=JSON.parse(raw)}catch{data={}};
    const answer=String(data.output_text||'').trim();
    if(!answer)throw new Error('AI 没有返回内容');
    res.json({ok:true,model:OPENAI_MODEL,answer});
  }catch(e){res.status(500).json({ok:false,error:safeError(e)})}
});

app.get('/api/gate/account',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/accounts'))}
  catch(e){res.status(500).json({ok:false,error:safeError(e)})}
});

app.get('/api/gate/positions',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/positions'))}
  catch(e){res.status(500).json({ok:false,error:safeError(e)})}
});

app.get('/api/gate/orders',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/orders','status=open'))}
  catch(e){res.status(500).json({ok:false,error:safeError(e)})}
});

app.post('/api/gate/order',async(req,res)=>{
  res.status(403).json({ok:false,error:'Live order placement is locked. Paper trading only.'});
});

// Express 5 does not accept the old app.get('*') pattern.
// Use a final middleware for SPA fallback instead.
app.use((req,res)=>{
  if(req.path.startsWith('/api/')) return res.status(404).json({ok:false,error:'API route not found'});
  res.sendFile(path.join(FRONTEND,'index.html'));
});

app.listen(PORT,()=>console.log('Gate dashboard/backend listening on '+PORT));
