let rows=[],watch=JSON.parse(localStorage.getItem('aShareWatch')||'["600519","300750","601318"]');
const $=id=>document.getElementById(id);
function fmt(n,d=2){return Number.isFinite(Number(n))?Number(n).toFixed(d):'--'}
function money(n){n=Number(n)||0;return n>=1e8?(n/1e8).toFixed(1)+'亿':n>=1e4?(n/1e4).toFixed(1)+'万':Math.round(n)}
function signal(r){if(r.score>=78&&r.change>3&&r.volumeRatio>1.5)return '强势突破';if(r.score>=70)return '趋势关注';if(r.change< -4)return '风险预警';return '观察'}
function render(){
 const q=($('search').value||'').trim(); const list=rows.filter(r=>!q||r.name.includes(q)||r.code.includes(q));
 $('tbody').innerHTML=list.slice(0,100).map(r=>`<tr><td>${r.code}</td><td>${r.name}</td><td>${fmt(r.price)}</td><td class="${r.change>=0?'up':'down'}">${r.change>=0?'+':''}${fmt(r.change)}%</td><td>${money(r.amount)}</td><td>${fmt(r.turnover)}%</td><td>${fmt(r.volumeRatio)}</td><td class="score">${r.score}</td><td><span class="badge">${signal(r)}</span></td></tr>`).join('');
 const strong=rows.filter(r=>r.score>=70).length, avg=rows.reduce((a,r)=>a+r.turnover,0)/(rows.length||1), up=rows.filter(r=>r.change>0).length, down=rows.filter(r=>r.change<0).length;
 $('strong').textContent=strong;$('turn').textContent=fmt(avg)+'%';$('breadth').textContent=up+' ↑ / '+down+' ↓';
 $('radar').innerHTML=[['上涨家数',up,'家'],['下跌家数',down,'家'],['强势信号',rows.filter(r=>signal(r)==='强势突破').length,'个'],['最高评分',rows.length?Math.max(...rows.map(r=>r.score)):0,'分']].map(x=>'<div><small>'+x[0]+'</small><b>'+x[1]+' <small>'+x[2]+'</small></b></div>').join('');
 $('signals').innerHTML=rows.filter(r=>signal(r)!=='观察').slice(0,5).map(r=>'<div class="signal '+(r.change<0?'red':'')+'"><b>'+r.code+' '+r.name+' · '+signal(r)+'</b><span>'+r.change.toFixed(2)+'% · 量比 '+r.volumeRatio.toFixed(2)+' · 评分 '+r.score+'</span></div>').join('')||'<div class="signal">暂无明显信号</div>';
}
function rank(){const sorted=[...rows].sort((a,b)=>b.score-a.score);$('ranklist').innerHTML=sorted.slice(0,30).map((r,i)=>'<div class="rankitem"><div class="num">#'+(i+1)+'</div><div><b>'+r.name+'</b><small>'+r.code+'</small></div><div>'+r.price.toFixed(2)+'</div><div class="'+(r.change>=0?'up':'down')+'">'+(r.change>=0?'+':'')+r.change.toFixed(2)+'%</div><div class="score">量化 '+r.score+'</div></div>').join('')}
function renderWatch(){ $('watchlist').innerHTML=watch.map(c=>{const r=rows.find(x=>x.code===c);return '<div class="watchrow"><span>'+c+' '+(r?r.name:'')+'</span><b class="'+(r&&r.change>=0?'up':'down')+'">'+(r?r.change.toFixed(2)+'%':'等待行情')+'</b></div>'}).join('') }
async function load(){ $('status').textContent='行情刷新中';try{const j=await fetch('/api/market').then(r=>r.json());rows=j.data||[];$('status').textContent=j.ok?'行情已连接':'数据源暂不可用';$('updated').textContent='更新 '+new Date(j.updatedAt).toLocaleTimeString();render();rank();renderWatch()}catch(e){$('status').textContent='连接失败'}}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{document.querySelectorAll('nav button').forEach(x=>x.classList.remove('active'));document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));b.classList.add('active');$(b.dataset.tab).classList.add('active')});
$('refresh').onclick=load;$('search').oninput=render;$('run').onclick=rank;
$('add').onclick=()=>{const c=$('codeInput').value.trim();if(/^\\d{6}$/.test(c)&&!watch.includes(c)){watch.push(c);localStorage.setItem('aShareWatch',JSON.stringify(watch));renderWatch();$('codeInput').value=''}};
setInterval(()=>{$('clock').textContent=new Date().toLocaleTimeString()},1000);setInterval(load,30000);load();