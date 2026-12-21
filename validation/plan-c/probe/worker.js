importScripts('review.js','index.js');
const {home,target,pack,conversation}=reviewC;
const running=new Set();
const prefix='review-';
const store=chrome.storage.local;
const get=async id=>(await store.get(prefix+id))[prefix+id];
const list=async()=>Object.entries(await store.get(null)).filter(([k])=>k.startsWith(prefix)).map(([,r])=>r);
const panel=chrome.runtime.getURL('panel.html');
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true});
function clean(p){
  const u=new URL(p.url);
  if(!conversation(p.url)||p.url!==u.origin+u.pathname||![p.id,p.hash].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw Error('定位数据无效');
  return {url:p.url,id:p.id,hash:p.hash};
}
// 新对话可在同一文档里从首页切换到会话。向发起消息的顶层文档核验实时地址。
async function verifyPage(sender,url){
  if(!sender.tab || sender.frameId!==0 || new URL(sender.url).origin!==new URL(url).origin)
    throw Error('会话站点不符');
  const options=sender.documentId?{documentId:sender.documentId}:{frameId:0};
  const current=await chrome.tabs.sendMessage(sender.tab.id,{type:'currentPage'},options);
  if(current!==url)throw Error('当前会话已切换');
}
async function openOnce(data,sender) {
  const site=new URL(sender.url).hostname;
  let url, payload;
  if (data.type==='send'||data.type==='follow') {
    const from=clean(data.from);
    await verifyPage(sender,from.url);
    if (!home[site] ||
        await reviewC.digest(JSON.stringify(data.pair))!==from.hash) throw Error('来源不匹配');
    let prompt,parent=null;
    if(data.type==='follow'){
      const row=await get(data.key);
      if(!row||row.parent!==null||!indexC.same(row.to,from))throw Error('原检视记录已失效');
      prompt=reviewC.follow(data.pair,site);
      parent=row.id;
    }else{
      if(!sender.url.endsWith('#relay-c-test'))throw Error('需要测试页');
      prompt=pack(data.pair,site);
    }
    url=home[target(site)];
    payload={type:'deliver',prompt,from,parent};
  } else if (data.type==='jump') {
    const link=await get(data.key);
    if (!link || !['from','to'].includes(data.side)) throw Error('记录不存在');
    url=clean(link[data.side]).url;
    payload={type:'locate',link,side:data.side,key:data.key};
  } else throw Error('无效操作');
  const tab=await chrome.tabs.create({url,active:true});
  for(let i=0;i<100;i++){
    await new Promise(resolve=>setTimeout(resolve,300));
    const ready=await chrome.tabs.sendMessage(tab.id,{type:'ready',url},{frameId:0}).catch(()=>false);
    if(ready) return chrome.tabs.sendMessage(tab.id,payload,{frameId:0});
  }
  throw Error('目标页未就绪');
}
// 串行提交，避免删除父轮与保存下一轮同时发生。
let queue=Promise.resolve();
async function change(data,sender){
  const rows=await list();
  if(data.type==='remove'){
    if(rows.some(r=>r.parent===data.key))throw Error('请先移除接续检视');
    await store.remove(prefix+data.key);
    return true;
  }
  if(data.type==='stage'){
    const from=clean(data.from);
    await verifyPage(sender,from.url);
    if(!sender.url.endsWith('#relay-c-test')||data.pair.question!==reviewC.longQuestion||
       await reviewC.digest(JSON.stringify(data.pair))!==from.hash)throw Error('仅限 L42 原题');
    const prompt=pack(data.pair,new URL(from.url).hostname);
    await chrome.storage.session.set({pendingL42:{from,hash:await reviewC.digest(prompt),time:Date.now()}});
    return true;
  }
  let link=data.link;
  if(data.type==='recover'){
    const {pendingL42:pending}=await chrome.storage.session.get('pendingL42');
    if(!pending||Date.now()-pending.time>900000)throw Error('请先在 L42 原题暂存位置');
    if(!sender.url.endsWith('#relay-c-test')||await reviewC.digest(data.pair.question)!==pending.hash||
       await reviewC.digest(JSON.stringify(data.pair))!==data.to.hash||!data.pair.answer.endsWith('CHECKEND'))
      throw Error('不是对应的已完成检视');
    link={from:pending.from,to:data.to};
  }
  const from=clean(link.from),to=clean(link.to);
  await verifyPage(sender,to.url);
  if(new URL(to.url).hostname===new URL(from.url).hostname)throw Error('两端厂商相同');
  const row={id:data.key,from,to,parent:data.parent??null,time:Date.now()};
  if(rows.some(r=>indexC.same(r.to,to)))throw Error('结果已经记录');
  indexC.rebuild([...rows,row]);
  await store.set({[prefix+row.id]:row});
  if(data.type==='recover')await chrome.storage.session.remove('pendingL42');
  return true;
}
async function handle(data,sender) {
  if(sender.url===panel && data.type==='launch' && Object.hasOwn(home,data.site)){
    await chrome.tabs.create({url:home[data.site],active:true});
    return true;
  }
  if(['save','remove','stage','recover'].includes(data.type)){
    const job=queue.then(()=>change(data,sender));
    queue=job.catch(()=>{});
    return job;
  }
  const id=sender.url===panel?'panel':sender.tab.id;
  if(running.has(id)) throw Error('请勿重复操作');
  running.add(id);
  try {return await openOnce(data,sender)} finally {running.delete(id)}
}
chrome.runtime.onMessage.addListener((data,sender,reply)=>{
  handle(data,sender).then(reply, e=>reply({error:e.message}));
  return true;
});
