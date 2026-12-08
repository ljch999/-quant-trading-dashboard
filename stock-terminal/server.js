const http=require('http'),fs=require('fs'),path=require('path'),{URL}=require('url'),{createClient}=require('redis'),{spawn}=require('child_process');
const PORT=process.env.PORT||10000,root=path.join(__dirname,'public');
const H={'User-Agent':'Jiacheng-BTC-Quant/2.1','Accept':'application/json'};
const redisUrl=process.env.REDIS_URL||'';
let rc=null,rcReady=false;
async function redis(){if(!redisUrl)return null;if(!rc){rc=createClient({url:redisUrl});rc.on('error',e=>console.error('Redis',e.message));await rc.connect();rcReady=true}return rc}
async function j(u){const r=await fetch(u,{headers:H});if(!r.ok)throw Error('Gate API '+r.status);return r.json()}
function out(res,d,s=200){res.writeHead(s,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(d))}
async function body(req){return await new Promise((resolve,reject)=>{let b='';req.on('data',x=>b+=x);req.on('end',()=>{try{resolve(b?JSON.parse(b):{})}catch(e){reject(e)}});req.on('error',reject)})}
async function api(u,req,res){
 try{
  if(u.pathname==='/api/ticker') return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=BTC_USDT'));
  if(u.pathname==='/api/contracts') return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/contracts?limit=1000'));
  if(u.pathname==='/api/book'){const n=Math.min(50,Math.max(5,+(u.searchParams.get('limit')||20)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=BTC_USDT&limit='+n+'&with_id=true'))}
  if(u.pathname==='/api/candles'){const interval=u.searchParams.get('interval')||'1m',limit=Math.min(1000,Math.max(50,+(u.searchParams.get('limit')||500)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=BTC_USDT&interval='+encodeURIComponent(interval)+'&limit='+limit))}
  if(u.pathname==='/api/trades'){const limit=Math.min(100,Math.max(10,+(u.searchParams.get('limit')||50)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/trades?contract=BTC_USDT&limit='+limit))}
  if(u.pathname==='/api/automation/state'){const r=await redis();return out(res,r?JSON.parse(await r.get('jc:state')||'{"enabled":false,"equity":10000,"realized":0,"positions":[],"orders":[],"wins":0,"losses":0,"peak":10000,"maxdd":0}'): {enabled:false,available:false,equity:10000,realized:0,positions:[],orders:[],wins:0,losses:0,peak:10000,maxdd:0})}
  if(u.pathname==='/api/automation'&&req.method==='POST'){const b=await body(req),r=await redis();if(!r)return out(res,{error:'后台自动化存储未配置'},503);const enabled=!!b.enabled;await r.set('jc:control',JSON.stringify({enabled,updatedAt:Date.now()}));return out(res,{ok:true,enabled})}
  if(u.pathname==='/api/automation/close'&&req.method==='POST'){const r=await redis();if(!r)return out(res,{error:'后台自动化存储未配置'},503);await r.set('jc:command',JSON.stringify({type:'close_all',at:Date.now()}));return out(res,{ok:true})}
  out(res,{error:'not found'},404)
 }catch(e){out(res,{error:e.message},502)}
}
http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/'))return api(u,req,res);
 let p=path.normalize(path.join(root,u.pathname==='/'?'/index.html':u.pathname));
 if(!p.startsWith(root))return out(res,{error:'forbidden'},403);
 fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);return res.end('Not found')}const ct={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css'}[path.extname(p)]||'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(b)})
}).listen(PORT,()=>{console.log('Jiacheng Gate BTC Quant listening on '+PORT);if(redisUrl){const w=spawn(process.execPath,[path.join(__dirname,'worker.js')],{env:process.env,stdio:'inherit'});w.on('exit',(c)=>console.log('automation worker exited',c));}});