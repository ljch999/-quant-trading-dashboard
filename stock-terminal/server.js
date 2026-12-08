const http=require('http'),fs=require('fs'),path=require('path'),{URL}=require('url');
const PORT=process.env.PORT||10000,root=path.join(__dirname,'public');
const H={'User-Agent':'Jiacheng-BTC-Quant/2.0','Accept':'application/json'};
async function j(u){const r=await fetch(u,{headers:H});if(!r.ok)throw Error('Gate API '+r.status);return r.json()}
function out(res,d,s=200){res.writeHead(s,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(d))}
async function api(u,res){
 try{
  if(u.pathname==='/api/ticker') return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/tickers?contract=BTC_USDT'));
  if(u.pathname==='/api/contracts') return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/contracts?limit=1000'));
  if(u.pathname==='/api/book'){const n=Math.min(50,Math.max(5,+(u.searchParams.get('limit')||20)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/order_book?contract=BTC_USDT&limit='+n+'&with_id=true'))}
  if(u.pathname==='/api/candles'){const interval=u.searchParams.get('interval')||'1m',limit=Math.min(1000,Math.max(50,+(u.searchParams.get('limit')||500)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=BTC_USDT&interval='+encodeURIComponent(interval)+'&limit='+limit))}
  if(u.pathname==='/api/trades'){const limit=Math.min(100,Math.max(10,+(u.searchParams.get('limit')||50)));return out(res,await j('https://api.gateio.ws/api/v4/futures/usdt/trades?contract=BTC_USDT&limit='+limit))}
  out(res,{error:'not found'},404)
 }catch(e){out(res,{error:e.message},502)}
}
http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/'))return api(u,res);
 let p=path.normalize(path.join(root,u.pathname==='/'?'/index.html':u.pathname));
 if(!p.startsWith(root))return out(res,{error:'forbidden'},403);
 fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);return res.end('Not found')}const ct={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css'}[path.extname(p)]||'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(b)})
}).listen(PORT,()=>console.log('Jiacheng Gate BTC Quant listening on '+PORT));