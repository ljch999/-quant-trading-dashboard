const chat=document.getElementById("chat"),prompt=document.getElementById("prompt"),send=document.getElementById("send"),clear=document.getElementById("clear"),newChat=document.getElementById("newChat");
let history=JSON.parse(localStorage.getItem("jc_ai_history")||"[]");

function esc(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\n/g,"<br>");}
function render(){
  if(!history.length){
    chat.innerHTML='<div class="aiWelcome"><div class="aiLogo">✦</div><h2>有什么可以帮你的？</h2><p>我是佳成 AI，可以陪你分析行情、策略、代码和网站问题。</p><div class="suggestions"><button class="suggestion" data-q="帮我分析一下现在的市场行情"><b>📈 分析市场</b><span>看看当前行情和机会</span></button><button class="suggestion" data-q="帮我优化现在的量化策略"><b>🤖 优化策略</b><span>检查开仓、加仓和平仓逻辑</span></button><button class="suggestion" data-q="帮我检查一下这个网站有什么问题"><b>🔧 检查网站</b><span>排查功能和交互问题</span></button><button class="suggestion" data-q="给我解释一下人工智能决策是怎么工作的"><b>💡 解释 AI</b><span>用简单方式说明决策逻辑</span></button></div></div>';
    chat.querySelectorAll(".suggestion").forEach(b=>b.onclick=()=>{prompt.value=b.dataset.q;ask()});
    return;
  }
  chat.innerHTML=history.map(m=>'<div class="aiMessage '+(m.role==="user"?"user":"assistant")+'"><div class="aiAvatar">'+(m.role==="user"?"你":"✦")+'</div><div class="aiMessageContent">'+esc(m.content)+'</div></div>').join("");
  window.scrollTo({top:document.body.scrollHeight,behavior:"smooth"});
}
function save(){localStorage.setItem("jc_ai_history",JSON.stringify(history.slice(-30)))}
function resize(){prompt.style.height="auto";prompt.style.height=Math.min(prompt.scrollHeight,150)+"px"}
async function ask(){
  const q=prompt.value.trim();
  if(!q||send.disabled)return;
  history.push({role:"user",content:q});prompt.value="";resize();render();save();
  send.disabled=true;send.textContent="…";
  const typing={role:"assistant",content:"正在思考…"};history.push(typing);render();
  try{
    const r=await fetch("/api/ai/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:history.filter(m=>m!==typing).slice(-20)})});
    const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"AI暂时无法回答");
    history.pop();history.push({role:"assistant",content:d.answer||"暂无回答"});render();save();
  }catch(e){history.pop();history.push({role:"assistant",content:"AI连接失败："+e.message});render();save()}
  finally{send.disabled=false;send.textContent="↑";prompt.focus()}
}
send.onclick=ask;
prompt.addEventListener("input",resize);
prompt.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();ask()}});
clear.onclick=()=>{history=[];save();render();prompt.focus()};
newChat.onclick=()=>{history=[];save();render();prompt.focus()};
render();resize();