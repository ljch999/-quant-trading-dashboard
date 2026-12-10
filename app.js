const c=document.getElementById('game'),x=c.getContext('2d');const moneyEl=document.getElementById('money'),toast=document.getElementById('toast');
let W,H,dpr,px=0,py=0,angle=0,playerAngle=0,carMode=false,money=10000000,joy={x:0,y:0},drag=false,lastX=0,moveVX=0,moveVY=0;
const npcs=[{x:-130,y:-70,n:'林晓'}, {x:170,y:-120,n:'王浩'}, {x:90,y:160,n:'苏雅'}];
function resize(){dpr=Math.min(devicePixelRatio,2);W=innerWidth;H=innerHeight;c.width=W*dpr;c.height=H*dpr;c.style.width=W+'px';c.style.height=H+'px';x.setTransform(dpr,0,0,dpr,0,0)}addEventListener('resize',resize);resize();
function worldToScreen(wx,wy){let cs=Math.cos(angle),sn=Math.sin(angle),dx=wx-px,dy=wy-py;return{x:W/2+dx*cs-dy*sn,y:H/2+dx*sn+dy*cs}}
function box(wx,wy,w,h,color){let p=worldToScreen(wx,wy);x.fillStyle=color;x.fillRect(p.x-w/2,p.y-h/2,w,h)}
function text(t,wx,wy){let p=worldToScreen(wx,wy);x.font='12px sans-serif';x.textAlign='center';x.fillStyle='#fff';x.strokeStyle='#000';x.lineWidth=3;x.strokeText(t,p.x,p.y);x.fillText(t,p.x,p.y)}
function draw(){x.clearRect(0,0,W,H);x.fillStyle='#65a956';x.fillRect(0,H*.52,W,H*.48);
for(let i=-700;i<=700;i+=70){let p=worldToScreen(i,0);x.strokeStyle='#777';x.lineWidth=42;x.beginPath();x.moveTo(p.x-1000,p.y);x.lineTo(p.x+1000,p.y);x.stroke()}
for(let i=-600;i<=600;i+=120)for(let j=-500;j<=500;j+=120)box(i,j,74,58,(i+j)%240?'#d8c7ad':'#c9d1d8');
box(0,0,170,110,'#f3f0e8');text('贺思杰豪宅',0,-75);box(250,80,120,75,'#d8d0c0');text('私人会所',250,25);
npcs.forEach(n=>{let p=worldToScreen(n.x,n.y);x.fillStyle='#20252b';x.beginPath();x.arc(p.x,p.y-12,12,0,7);x.fill();x.fillStyle='#dca27d';x.beginPath();x.arc(p.x,p.y-26,9,0,7);x.fill();text(n.n,n.x,n.y-45)});
if(carMode)box(55,45,90,48,'#111');else box(55,45,78,38,'#b31220');text('豪车',55,15);
let p=worldToScreen(px,py);x.fillStyle='#263238';x.beginPath();x.arc(p.x,p.y+8,15,0,7);x.fill();x.fillStyle='#e8b08a';x.beginPath();x.arc(p.x,p.y-10,11,0,7);x.fill();text('贺思杰',px,py-35);requestAnimationFrame(draw)}
draw();
function setJoy(e){let r=document.getElementById('joystick').getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,dist=Math.hypot(dx,dy),max=42,dead=8;if(dist<dead){joy.x=joy.y=0}else{let m=Math.min(max,dist),a=Math.atan2(dy,dx),v=(m-dead)/(max-dead);joy.x=Math.cos(a)*v;joy.y=Math.sin(a)*v}document.getElementById('stick').style.transform=`translate(${joy.x*42}px,${joy.y*42}px)`}
const j=document.getElementById('joystick');j.onpointerdown=e=>{j.setPointerCapture(e.pointerId);setJoy(e)};j.onpointermove=e=>{if(e.buttons)setJoy(e)};j.onpointerup=j.onpointercancel=()=>{joy.x=joy.y=0;document.getElementById('stick').style.transform=''};
c.onpointerdown=e=>{drag=true;lastX=e.clientX};c.onpointermove=e=>{if(drag){angle+=(e.clientX-lastX)*.003;lastX=e.clientX}};c.onpointerup=c.onpointercancel=()=>drag=false;
function interact(){let near=npcs.some(n=>Math.hypot(n.x-px,n.y-py)<55);toast.textContent=near?'NPC：你好，贺先生！':'这里暂时没有可互动对象';toast.style.opacity=1;setTimeout(()=>toast.style.opacity=0,1400)}
document.getElementById('interact').onclick=interact;document.getElementById('car').onclick=()=>{carMode=!carMode;document.getElementById('car').textContent=carMode?'下车':'上车';toast.textContent=carMode?'已进入豪车':'已下车';toast.style.opacity=1;setTimeout(()=>toast.style.opacity=0,1000)};
setInterval(()=>{let speed=carMode?3.4:1.8,cs=Math.cos(angle),sn=Math.sin(angle);let tx=(joy.x*cs-joy.y*sn)*speed,ty=(joy.x*sn+joy.y*cs)*speed;moveVX+=(tx-moveVX)*.22;moveVY+=(ty-moveVY)*.22;if(Math.hypot(joy.x,joy.y)>.08){let target=Math.atan2(moveVY,moveVX);let d=Math.atan2(Math.sin(target-playerAngle),Math.cos(target-playerAngle));playerAngle+=d*.18}px+=moveVX;py+=moveVY;if(!joy.x&&!joy.y){moveVX*=.72;moveVY*=.72}},16);