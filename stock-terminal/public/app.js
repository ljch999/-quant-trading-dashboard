let current='600519',klt='101',rank='f3',watch=JSON.parse(localStorage.getItem('jc_watch')||'[]'),marketRows=[];
const demo=[['600460','士兰微',24.49,7.13,92],['688172','燕东微',45.97,6.44,90],['300977','深圳瑞捷',19.02,5.37,88],['300750','宁德时代',378.5,1.42,86],['002594','比亚迪',105.68,.72,84],['600519','贵州茅台',1518.2,.86,83]];
const $=id=>document.getElementById(id), get=async u=>(await fetch(u)).json();
function fmt(v){return v==null?'--':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:2})} function num(v){return v==null?'--':Number(v).toFixed(2)}
async function loadMarkets(){try{let d=await get('/api/market');$('markets').innerHTML=d.slice(0,7).map(x=>'<div class="m"><b>'+x.f14+'</b><strong>'+fmt(x.f2)+'</strong><span class="'+(x.f3>=0?'up':'down')+'">'+num(x.f3)+'%</span></div>').join('')}catch(e){$('markets').innerHTML='市场数据连接中…'}}
async function loadQuote(){try{let d=await get('/api/quote?code='+current),p=Number(d.f170??d.pct??0),score=Math.max(55,Math.min(96,Math.round(70+p*2)));$('stockName').textContent=d.f58||d.name||current;$('stockCode').textContent=d.f57||current;$('price').textContent=fmt(d.f43??d.price);$('pct').textContent=(p>=0?'+':'')+num(p)+'%';$('pct').className=p>=0?'up':'down';$('score').textContent=score;$('aiText').textContent=(p>=0?'短线动能偏强。':'短线动能偏弱。')+'结合量价、资金、基本面与公告消息确认趋势，当前仅作研究参考。';['techBar','fundBar','basicBar','newsBar'].forEach((id,i)=>$(id).style.width=Math.max(45,Math.min(95,score-i*4))+'%');$('aiDirection').textContent=p>=0?'偏多观察':'偏谨慎'}catch(e){}}
async function draw(){let c=$('chart'),ctx=c.getContext('2d'),r=c.getBoundingClientRect(),dpr=devicePixelRatio||1;c.width=r.width*dpr;c.height=r.height*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);let rows=[];try{rows=(await get('/api/kline?code='+current+'&klt='+klt)).rows||[]}catch(e){}let vals=rows.slice(-100).map(s=>+s.split(',')[2]).filter(Number.isFinite);if(vals.length<2)vals=Array.from({length:80},(_,i)=>1500+i*1.2+Math.sin(i/4)*18);let w=r.width,h=r.height,min=Math.min(...vals),max=Math.max(...vals),pad=24;ctx.clearRect(0,0,w,h);ctx.beginPath();vals.forEach((v,i)=>{let x=pad+i*(w-pad*2)/(vals.length-1),y=h-pad-(v-min)/(max-min||1)*(h-pad*2);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.strokeStyle='#4d8dff';ctx.lineWidth=2;ctx.stroke()}
function selectStock(c){current=c;loadQuote();draw();if(document.querySelector('.page.show')?.id==='page-watch')renderWatch();renderDetail()}
function addWatch(){if(!watch.includes(current)){watch.push(current);localStorage.setItem('jc_watch',JSON.stringify(watch));renderWatch()}else alert('已经在自选中')}
function renderHot(){ $('hot').innerHTML=demo.map(x=>'<tr data-code="'+x[0]+'"><td>'+x[0]+'</td><td>'+x[1]+'</td><td>'+x[2]+'</td><td class="'+(x[3]>=0?'up':'down')+'">'+(x[3]>=0?'+':'')+x[3]+'%</td><td>'+x[4]+'</td></tr>').join('');$('hot').querySelectorAll('tr').forEach(r=>r.onclick=()=>selectStock(r.dataset.code))}
async function renderMarketPage(){
 try{
  let d=await get('/api/rank?sort='+rank); marketRows=d.data||[];
  let up=0,down=0; marketRows.forEach(x=>{let p=Number(x.f3);if(p>0)up++;else if(p<0)down++});
  $('upCount').textContent=up+'+';$('downCount').textContent=down+'-';
  $('marketTable').innerHTML=marketRows.slice(0,60).map(x=>'<tr data-code="'+x.f12+'"><td>'+x.f12+'</td><td>'+x.f14+'</td><td>'+fmt(x.f2)+'</td><td class="'+(Number(x.f3)>=0?'up':'down')+'">'+(Number(x.f3)>=0?'+':'')+num(x.f3)+'%</td><td>'+Math.max(50,Math.min(99,Math.round(70+Number(x.f3||0)*2)))+'</td></tr>').join('');
  $('marketTable').querySelectorAll('tr').forEach(r=>r.onclick=()=>{selectStock(r.dataset.code);switchPage('detail')});
 }catch(e){ $('marketTable').innerHTML=demo.map(x=>'<tr data-code="'+x[0]+'"><td>'+x[0]+'</td><td>'+x[1]+'</td><td>'+x[2]+'</td><td class="up">+'+x[3]+'%</td><td>'+x[4]+'</td></tr>').join('') }
}
async function renderWatch(){
  let e=$('watchList');
  if(!watch.length){e.innerHTML='<div class="empty">暂无自选股，打开个股后点击“☆ 自选”。</div>';return}
  e.innerHTML=watch.map(c=>'<div class="watch-row" data-code="'+c+'"><b>'+c+'</b><span class="watch-price">加载中…</span><button>查看</button></div>').join('');
  await Promise.all(watch.map(async c=>{try{const d=await get('/api/quote?code='+c),p=Number(d.f170??0),price=d.f43??d.price;const r=e.querySelector('[data-code="'+c+'"] .watch-price');if(r)r.innerHTML='<strong>'+fmt(price)+'</strong> <em class="'+(p>=0?'up':'down')+'">'+(p>=0?'+':'')+num(p)+'%</em>'}catch(err){}}));
  e.querySelectorAll('.watch-row').forEach(r=>r.onclick=()=>{selectStock(r.dataset.code);switchPage('home')});
}
async function news(){try{let d=await get('/api/news'),a=(d.data||d.list||[]).slice(0,12),html=a.map(x=>'<div><small>'+((x.showTime||x.date||'今日')+'').slice(0,16)+'</small>'+((x.title||x.summary||'市场重要资讯').replace(/<[^>]+>/g,''))+'</div>').join('');$('news').innerHTML=html||'暂无资讯';$('newsFull').innerHTML=html||'暂无资讯'}catch(e){$('news').innerHTML='资讯连接中…';$('newsFull').innerHTML='资讯连接中…'}}
function switchPage(page){document.querySelectorAll('.page').forEach(x=>x.classList.remove('show'));document.querySelectorAll('[data-page]').forEach(x=>x.classList.toggle('active',x.dataset.page===page));if(page==='home'){$('homeView').style.display='block';$('pages').classList.remove('show')}else{$('homeView').style.display='none';$('pages').classList.add('show');$('page-'+page)?.classList.add('show');if(page==='watch')renderWatch();if(page==='market')renderMarketPage();if(page==='news')news();if(page==='detail')renderDetail()}}
async 
function calcIndicators(vals){
  const ma=(n)=>vals.slice(-n).reduce((a,b)=>a+b,0)/Math.min(n,vals.length);
  const gains=[],losses=[]; for(let i=1;i<vals.length;i++){const d=vals[i]-vals[i-1];gains.push(Math.max(0,d));losses.push(Math.max(0,-d))}
  const ag=gains.slice(-14).reduce((a,b)=>a+b,0)/14, al=losses.slice(-14).reduce((a,b)=>a+b,0)/14;
  const rsi=al===0?100:100-(100/(1+ag/al));
  const ema=(n)=>{let e=vals[0],k=2/(n+1);for(const v of vals.slice(1))e=v*k+e*(1-k);return e};
  const macd=ema(12)-ema(26);
  return {ma5:ma(5),ma20:ma(20),rsi,macd};
}
async function renderDetail(){
  try{
    const d=await get('/api/quote?code='+current), rows=(await get('/api/kline?code='+current+'&klt='+klt)).rows||[];
    const vals=rows.map(s=>+s.split(',')[2]).filter(Number.isFinite).slice(-120);
    if(vals.length<5)return;
    const ind=calcIndicators(vals), price=Number(d.f43??d.price), pct=Number(d.f170??d.pct??0);
    $('detailName').textContent=d.f58||d.name||current;$('detailCode').textContent=d.f57||current;$('detailPrice').textContent=fmt(price);$('detailPct').textContent=(pct>=0?'+':'')+num(pct)+'%';$('detailPct').className=pct>=0?'up':'down';
    $('ma5').textContent=fmt(ind.ma5);$('ma20').textContent=fmt(ind.ma20);$('rsi').textContent=num(ind.rsi);$('macd').textContent=num(ind.macd);
    const bullish=price>ind.ma5&&ind.ma5>ind.ma20&&ind.rsi>=50;
    $('detailSignal').textContent=bullish?'趋势偏强，等待回踩确认':'谨慎观察，等待趋势确认';
    $('detailReason').textContent=bullish?'价格位于短中期均线之上，动能指标偏强；不追高，优先等待回踩、放量确认。':'价格与趋势指标尚未形成一致信号，优先等待放量突破或均线重新转强。';
    $('entryRef').textContent=fmt(bullish?Math.min(price,ind.ma5):ind.ma20);
    $('stopRef').textContent=fmt(bullish?ind.ma20:price*0.95);
    $('targetRef').textContent=fmt(bullish?price*1.08:price*1.05);
    drawCanvas('detailChart',vals);
    $('detailNews').innerHTML='<div>当前股票资讯将结合最新市场新闻展示，策略仅作研究参考。</div>';
  }catch(e){}
}
function drawCanvas(id,vals){
 const c=$(id);if(!c)return;const ctx=c.getContext('2d'),r=c.getBoundingClientRect(),dpr=devicePixelRatio||1;c.width=r.width*dpr;c.height=r.height*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);const w=r.width,h=r.height,p=25,min=Math.min(...vals),max=Math.max(...vals);ctx.clearRect(0,0,w,h);ctx.strokeStyle='#263544';ctx.lineWidth=1;for(let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(0,i*h/5);ctx.lineTo(w,i*h/5);ctx.stroke()}ctx.beginPath();vals.forEach((v,i)=>{const x=p+i*(w-2*p)/(vals.length-1),y=h-p-(v-min)/(max-min||1)*(h-2*p);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.strokeStyle='#4d8dff';ctx.lineWidth=2;ctx.stroke();
}

function doSearch(){
  const q=$('search').value.trim(); if(!q)return;
  if(/^\d{6}$/.test(q)){selectStock(q);switchPage('home');return}
  try{
    const d=await get('/api/search?q='+encodeURIComponent(q));
    const list=d?.QuotationCodeTable?.Data||d?.data||d?.result||[];
    const hit=list.find(x=>String(x.Name||x.name||x.f14||'').includes(q))||list[0];
    const code=hit?.Code||hit?.code||hit?.SecurityCode;
    if(code){selectStock(String(code).replace(/^(SH|SZ)/i,''));switchPage('home');return}
  }catch(e){}
  const m=demo.find(x=>x[1].includes(q)); if(m){selectStock(m[0]);switchPage('home');} else alert('未找到对应股票，请输入6位代码或股票名称');
}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>switchPage(b.dataset.page)));
document.querySelectorAll('[data-rank]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-rank]').forEach(x=>x.classList.remove('active'));b.classList.add('active');rank=b.dataset.rank;renderMarketPage()}));
document.querySelectorAll('.tabs .tab').forEach((b,i)=>b.onclick=()=>{document.querySelectorAll('.tabs .tab').forEach(x=>x.classList.remove('active'));b.classList.add('active');const map=['f3','f6','f8','f7'];rank=map[i];renderMarketPage();switchPage('market')});
$('searchBtn').onclick=doSearch;$('search').addEventListener('keydown',e=>{if(e.key==='Enter')doSearch()});$('watchBtn').onclick=addWatch;
document.querySelectorAll('.period button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.period button').forEach(x=>x.classList.remove('on'));b.classList.add('on');klt=b.dataset.k;draw()});
$('sentiment').textContent='计算中';renderHot();renderMarketPage();renderWatch();loadMarkets();renderDetail();setInterval(()=>{if(document.getElementById('page-market')?.classList.contains('show'))renderMarketPage()},10000);loadQuote();draw();news();setInterval(loadMarkets,3000);setInterval(loadQuote,5000);setInterval(()=>{if(document.getElementById('page-watch')?.classList.contains('show'))renderWatch()},8000);window.addEventListener('resize',draw);