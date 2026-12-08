import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';

const app=express();
app.use(express.json({limit:'64kb'}));

const PORT=process.env.PORT||3000;
const BASE=(process.env.GATE_BASE_URL||'https://api.gateio.ws/api/v4').replace(/\/$/,'');
const KEY=process.env.GATE_API_KEY;
const SECRET=process.env.GATE_API_SECRET;
const LIVE=process.env.GATE_LIVE_TRADING==='true';
const FRONTEND=path.resolve(process.cwd(),'..');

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

app.get('/api/health',(req,res)=>res.json({ok:true,liveTrading:LIVE,configured:Boolean(KEY&&SECRET),mode:LIVE?'LIVE':'PAPER'}));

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
