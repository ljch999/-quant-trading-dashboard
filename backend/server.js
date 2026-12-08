import express from 'express';
import crypto from 'node:crypto';

const app=express();
app.use(express.json());
const PORT=process.env.PORT||3000;
const BASE=process.env.GATE_BASE_URL||'https://api.gateio.ws/api/v4';
const KEY=process.env.GATE_API_KEY;
const SECRET=process.env.GATE_API_SECRET;
const LIVE=process.env.GATE_LIVE_TRADING==='true';

function sign(method,path,query='',body=''){
  if(!KEY||!SECRET) throw new Error('Gate API credentials are not configured');
  const bodyHash=crypto.createHash('sha512').update(body).digest('hex');
  const ts=Math.floor(Date.now()/1000).toString();
  const payload=[method.toUpperCase(),path,query,bodyHash,ts].join('\n');
  const sign=crypto.createHmac('sha512',SECRET).update(payload).digest('hex');
  return {KEY,SIGN:sign,Timestamp:ts};
}
async function gatePrivate(method,path,query='',body=''){
  const headers=sign(method,path,query,body);
  const url=BASE+path+(query?'?'+query:'');
  const r=await fetch(url,{method,headers:{Accept:'application/json','Content-Type':'application/json',...headers},body:body||undefined});
  const text=await r.text();
  let data; try{data=JSON.parse(text)}catch{data={raw:text}};
  if(!r.ok) return {ok:false,status:r.status,data};
  return {ok:true,status:r.status,data};
}
app.get('/api/health',(req,res)=>res.json({ok:true,liveTrading:LIVE,configured:Boolean(KEY&&SECRET)}));
app.get('/api/gate/account',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/accounts'))}catch(e){res.status(500).json({ok:false,error:e.message})}
});
app.get('/api/gate/positions',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/positions'))}catch(e){res.status(500).json({ok:false,error:e.message})}
});
app.get('/api/gate/orders',async(req,res)=>{
  try{res.json(await gatePrivate('GET','/futures/usdt/orders','status=open'))}catch(e){res.status(500).json({ok:false,error:e.message})}
});
app.post('/api/gate/order',async(req,res)=>{
  if(!LIVE) return res.status(403).json({ok:false,error:'Live trading is disabled'});
  return res.status(403).json({ok:false,error:'Live order endpoint is intentionally locked until explicitly enabled'});
});
app.listen(PORT,()=>console.log('Gate backend listening on '+PORT));
