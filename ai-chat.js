const chat=document.querySelector('#chat'),q=document.querySelector('#question'),send=document.querySelector('#send');
let history=JSON.parse(localStorage.getItem('jcAIChatV1')||'[]');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function render(){chat.innerHTML=history.map(x=>'<div class="chat-msg '+x.role+'"><div class="chat-bubble">'+esc(x.content).replace(/\n/g,'<br>')+'</div></div>').join('');chat.scrollTop=chat.scrollHeight}
async function ask(){
 const text=q.value.trim();if(!text)return; q.value='';history.push({role:'user',content:text});render();send.disabled=true;document.querySelector('#aiStatus').textContent='● 思考中…';
 const thinking={role:'assistant',content:'正在分析…'};history.push(thinking);render();
 try{
  const r=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text,history:history.slice(-12,-1)})});
  const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'AI 服务暂不可用');
  thinking.content=j.answer||'暂时没有返回答案。';
 }catch(e){thinking.content='AI 暂时无法回答：'+(e.message||'服务异常');}
 history=history.filter((x,i)=>!(x===thinking&&x.content==='正在分析…'));history.push(thinking);localStorage.setItem('jcAIChatV1',JSON.stringify(history.slice(-40)));render();send.disabled=false;document.querySelector('#aiStatus').textContent='● 在线';
}
send.onclick=ask;q.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();ask()}});
document.querySelector('#clearChat').onclick=()=>{history=[];localStorage.removeItem('jcAIChatV1');render()};render();