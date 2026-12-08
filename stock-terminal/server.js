const http=require('http'),fs=require('fs'),path=require('path'),{URL}=require('url');
const PORT=process.env.PORT||10000;
const root=path.join(__dirname,'public');
const headers={'User-Agent':'Mozilla/5.0','Accept':'application/json,text/plain,*/*'};
async function json(url){
  const r=await fetch(url,{headers});
  if(!r.ok) throw new Error('upstream '+r.status);
  return r.json();
}
function secid(code){
  code=String(code).toUpperCase().replace(/^SH/,'').replace(/^SZ/,'');
  return (/^(60|68|11|51|56)/.test(code)?'1.':'0.')+code;
}
const demo={
  '600519':{name:'贵州茅台',price:1518.20,pct:0.86},
  '601318':{name:'中国平安',price:52.18,pct:-0.42},
  '600036':{name:'招商银行',price:39.62,pct:0.31},
  '000001':{name:'平安银行',price:11.08,pct:-0.18},
  '300750':{name:'宁德时代',price:378.50,pct:1.42},
  '002594':{name:'比亚迪',price:105.68,pct:0.72},
  '600460':{name:'士兰微',price:24.49,pct:7.13},
  '688172':{name:'燕东微',price:45.97,pct:6.44}
};
async function api(u,res){
  try{
    if(u.pathname==='/api/rank'){
      const sort=u.searchParams.get('sort')||'f3';
      const x=await json('https://push2.eastmoney.com/api/qt/clist/get?pn=1&pz=80&po=1&np=1&fltt=2&invt=2&fid='+encodeURIComponent(sort)+'&fs=m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23&fields=f12,f14,f2,f3,f4,f5,f6,f7,f8,f10,f15,f16,f17,f18');
      return out(res,{data:x.data?.diff||[],total:x.data?.total||0});
    }
    if(u.pathname==='/api/market'){
      const x=await json('https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f2,f3,f4,f12,f14,f15,f16,f17,f18&secids=1.000001,0.399001,0.399006,1.000300,100.HSI,100.NDX,100.DJIA');
      return out(res,x.data?.diff||[]);
    }
    if(u.pathname==='/api/quote'){
      const code=u.searchParams.get('code')||'600519';
      const x=await json('https://push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid='+secid(code)+'&fields=f57,f58,f43,f44,f45,f46,f47,f48,f49,f50,f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f116,f117,f162,f163,f164,f165,f167,f168,f169,f170');
      return out(res,x.data||demo[code]||{name:code});
    }
    if(u.pathname==='/api/kline'){
      const code=u.searchParams.get('code')||'600519', klt=u.searchParams.get('klt')||'101';
      const x=await json('https://push2his.eastmoney.com/api/qt/stock/kline/get?secid='+secid(code)+'&klt='+klt+'&fqt=1&beg=20260101&end=20500101&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f57,f58');
      return out(res,{code,rows:x.data?.klines||[]});
    }
    if(u.pathname==='/api/search'){
      const q=encodeURIComponent(u.searchParams.get('q')||'600519');
      const x=await json('https://searchapi.eastmoney.com/api/suggest/get?input='+q+'&type=14&count=20&cb=&token=');
      return out(res,x);
    }
    if(u.pathname==='/api/news'){
      const x=await json('https://np-list.eastmoney.com/comm/web/getNewsByColumns?client=web&biz=web_news_col&column=102,103,104,105&limit=12');
      return out(res,x.data||x);
    }
    out(res,{error:'not found'},404);
  }catch(e){out(res,{error:e.message},502);}
}
function out(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/')) return api(u,res);
 let p=path.normalize(path.join(root,u.pathname==='/'?'/index.html':u.pathname));
 if(!p.startsWith(root)) return out(res,{error:'forbidden'},403);
 fs.readFile(p,(e,b)=>{if(e){res.writeHead(404);return res.end('Not found')} const ext=path.extname(p); const ct={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8'}[ext]||'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(b);});
});
server.listen(PORT,()=>console.log('Jiacheng Stock Terminal listening on '+PORT));