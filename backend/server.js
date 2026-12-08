import express from 'express';
import crypto from 'node:crypto';

const app=express();
app.use(express.json({limit:'64kb'}));

const PORT=process.env.PORT||3000;
const BASE=(process.env.GATE_BASE_URL||'https://api.gateio.ws/api/v4').replace(/\/$/,'');
const KEY=process.env.GATE_API_KEY;
const SECRET=process.env.GATE_API_SECRET;
const LIVE=process.env.GATE_LIVE_TRADING==='true';

function sign(method,path,query='',body=''){
  if(!KEY||!SECRET) throw new Error('Gate API credentials are not configured');
  const bodyHash=crypto.createHash('sha512').update(body).digest('hex');
  const ts=Math.floor(Date.now()/1000).toString();
  const payload=[method.toUpperCase(),path,query,bodyHash,ts].join('\n');
  const signature=crypto.createHmac('sha512',SECRET).update(payload).digest('hex');
  return {KEY,SIGN:signature,Timestamp:ts};
}

async function gatePrivate(method,path,query='',body=''){
  const headers=sign(method,path,query,body);
  const url=BASE+path+(query?'?'+query:'');
  const response=await fetch(url,{method,headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:body||undefined});
  const text=await response.text();
  let data; try{data=JSON.parse(text)}catch{data={raw:text}};
  return {ok:response.ok,status:response.status,data};
}

function safeError(e){return e instanceof Error?e.message:'Unknown error';}

app.get('/api/health',(req,res)=>res.json({
  ok:true,
  liveTrading:LIVE,
  configured:Boolean(KEY&&SECRET),
  mode:LIVE?'LIVE':'PAPER'
}));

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

// Intentionally no live order placement yet. This prevents accidental real-money orders.
app.post('/api/gate/order',async(req,res)=>{
  return res.status(403).json({
    ok:false,
    error:'Live order placement is locked. Set up and test paper trading first.'
  });
});

app.listen(PORT,()=>console.log('Gate backend listening on '+PORT));
