const main=document.querySelector('main');
const status=document.querySelector('output');
const nameOf=p=>new URL(p.url).hostname==='www.doubao.com'?'豆包':'Gemini';
function add(host,tag,text){
  const n=document.createElement(tag);
  n.textContent=text;
  host.append(n);
  return n;
}
function bind(button,data){
  button.onclick=async()=>{
    if(button.disabled)return;
    if(data.type==='remove'&&!confirm('从本地移除此条检视记录？厂商对话将保留。'))return;
    button.disabled=true;
    try{
      const reply=await chrome.runtime.sendMessage(data);
      if(reply!==true)throw Error(reply?.error||'未确认操作');
      if(data.type==='jump')status.textContent='已打开会话，请在目标页确认定位结果';
    }catch(e){status.textContent=e.message}finally{button.disabled=false}
  };
}
for(const b of document.querySelectorAll('nav button'))bind(b,{type:'launch',site:b.dataset.site});
let revision=0;
async function refresh(){
  const token=++revision;
  const saved=await chrome.storage.local.get(null);
  if(token!==revision)return;
  main.replaceChildren();
  const records=Object.entries(saved).filter(([k])=>k.startsWith('review-')).map(([,v])=>v);
  const groups=new Map();
  for(const row of indexC.rebuild(records).sort((a,b)=>a.time-b.time)){
    if(!groups.has(row.group))groups.set(row.group,[]);
    groups.get(row.group).push(row);
  }
  status.textContent=records.length?groups.size+' 个来源版本 · '+records.length+' 次检视':'在测试页发起检视，阅读后点「记录已读检视结果」。';
  for(const rows of [...groups.values()].reverse()){
    const box=add(main,'section','');
    const first=rows.find(r=>!r.parent);
    add(box,'h2',nameOf(first.from)+' · 合成题 '+first.from.hash.slice(0,6));
    bind(add(box,'button','查看原回答'),{type:'jump',key:first.id,side:'from'});
    rows.forEach((r,i)=>{
      const card=add(box,'article','');
      const parent=rows.findIndex(p=>p.id===r.parent);
      add(card,'strong','#'+(i+1)+'　'+nameOf(r.from)+' → '+nameOf(r.to));
      add(card,'p',(parent<0?'直接检视':'接续 #'+(parent+1))+' · 第 '+r.depth+' 轮 · '+new Date(r.time).toLocaleString('zh-CN'));
      for(const [label,side] of [['来源','from'],['结果','to']])bind(add(card,'button',label),{type:'jump',key:r.id,side});
      const remove=add(card,'button','移除');
      remove.disabled=rows.some(x=>x.parent===r.id);
      if(remove.disabled)remove.title='请先移除接续检视';
      bind(remove,{type:'remove',key:r.id});
    });
  }
}
function update(){refresh().catch(e=>{status.textContent=e.message})}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&Object.keys(changes).some(k=>k.startsWith('review-')))update();
});
update();
