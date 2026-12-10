const http=require('http');
const https=require('https');
const fs=require('fs');
const path=require('path');
const PORT=process.env.PORT||10000;
const ROOT=path.join(__dirname,'..');

function json(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(data));}
function fetchText(url){return new Promise((resolve,reject)=>{https.get(url,{headers:{'User-Agent':'Mozilla/5.0'}},r=>{let b='';r.on('data',c=>b+=c);r.on('end',()=>r.statusCode>=200&&r.statusCode<300?resolve(b):reject(new Error('HTTP '+r.statusCode)));}).on('error',reject);});}

const fields='f12,f14,f2,f3,f4,f5,f6,f7,f8,f10,f15,f16,f17,f18,f20,f21,f22,f23';
const fsMarket='m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23';
async function eastmoney(page=1,size=80){
  const url='https://push2.eastmoney.com/api/qt/clist/get?pn='+page+'&pz='+size+'&po=1&np=1&fltt=2&invt=2&fid=f3&fs='+encodeURIComponent(fsMarket)+'&fields='+fields;
  const raw=await fetchText(url); const j=JSON.parse(raw);
  return (j.data&&j.data.diff)||[];
}
function mapRows(rows){
 return rows.map(x=>({code:x.f12,name:x.f14,price:Number(x.f2)||0,change:Number(x.f3)||0,changePrice:Number(x.f4)||0,volume:Number(x.f5)||0,amount:Number(x.f6)||0,amplitude:Number(x.f7)||0,turnover:Number(x.f8)||0,pe:Number(x.f9)||0,high:Number(x.f15)||0,low:Number(x.f16)||0,open:Number(x.f17)||0,prev:Number(x.f18)||0,marketCap:Number(x.f20)||0,floatCap:Number(x.f21)||0,volumeRatio:Number(x.f22)||0,peTTM:Number(x.f23)||0,
 score:calcScore(x)}));
}
function calcScore(x){
 const ch=Number(x.f3)||0, amp=Number(x.f7)||0, turn=Number(x.f8)||0, vr=Number(x.f22)||0;
 let s=50+ch*2+Math.min(12,turn*.45)+Math.min(10,Math.max(0,vr-1)*4)-Math.min(10,Math.max(0,amp-8)*.8);
 return Math.max(0,Math.min(100,Math.round(s)));
}
async function market(){try{return {ok:true,updatedAt:Date.now(),data:mapRows(await eastmoney(1,120))};}catch(e){return {ok:false,error:e.message,updatedAt:Date.now(),data:[]};}}
async function stock(code){
 const rows=await eastmoney(1,500); const hit=rows.find(x=>x.f12===code); if(hit)return mapRows([hit])[0];
 return null;
}
function serveFile(res,file){fs.readFile(file,(e,b)=>{if(e){res.writeHead(404);return res.end('Not found')} const ext=path.extname(file);const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};res.writeHead(200,{'Content-Type':types[ext]||'text/plain; charset=utf-8'});res.end(b);});}
const server=http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/api/market')return json(res,await market());
  if(u.pathname==='/api/stock')return json(res,{ok:true,data:await stock(u.searchParams.get('code')||'')});
  if(u.pathname==='/api/health')return json(res,{ok:true,service:'A股分析量化终端',time:Date.now()});
  let p=u.pathname==='/'?'/index.html':u.pathname;
  if(p.startsWith('/api/'))return json(res,{ok:false,error:'Not found'},404);
  const file=path.normalize(path.join(ROOT,p)); if(!file.startsWith(ROOT))return json(res,{ok:false,error:'bad path'},400); serveFile(res,file);
 }catch(e){json(res,{ok:false,error:e.message},500);}
});
server.listen(PORT,'0.0.0.0',()=>console.log('A-share quant terminal listening on '+PORT));