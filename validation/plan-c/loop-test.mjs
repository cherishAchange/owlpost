// 离线模拟 MV3 消息收发、原生输入框和已读关联，不打开网页。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
const samples={window:{}};
vm.runInNewContext(read('../relay-probe/checks.js'),samples);
const cases=samples.window.__relayValidationChecks.cases;
const shared={URL,crypto,TextEncoder};
const api=vm.runInNewContext(read('probe/review.js')+';reviewC',shared);
const [gem,db]=Object.keys(api.home);
for(const {expected,prompt} of cases){
  const pair={question:prompt,answer:expected};
  const packed=api.pack(pair);
  assert.ok(packed.includes(prompt)&&packed.includes(expected));
  assert.throws(()=>api.pack({...pair,answer:expected.slice(0,-6)}));
  assert.throws(()=>api.pack({...pair,question:prompt+'额外内容'}));
}
const {prompt,expected}=cases[0];
const raw={question:prompt.replaceAll('\n','\n\n'),answer:expected};
const packed=api.pack(raw);
assert.equal(packed.length,318);
assert.equal(packed.replaceAll('\n\n','\n').length,310);
assert.ok(packed.replaceAll('\n\n','\n').includes(expected));
const dbUrl=api.home[db]+'123';
const gemUrl=api.home[gem]+'/abc';
const from=await api.point({id:'sample'},raw,gemUrl);
const link={from,to:await api.point({id:'reply'},{question:packed,answer:'正确 CHECKEND'},dbUrl)};
const local={},session={};
let currentPage;
const sent=[];
let worker;
const chrome={sidePanel:{setPanelBehavior(){}},runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener(fn){worker=fn}}},storage:{session:{
  set:async x=>Object.assign(session,x),get:async k=>({[k]:session[k]}),remove:async k=>delete session[k]
},local:{
  set:async x=>Object.assign(local,x),get:async k=>k===null?structuredClone(local):({[k]:local[k]}),remove:async k=>delete local[k]
}},tabs:{create:async ({url})=>({id:url}),sendMessage:async(id,payload)=>{
  if(payload.type==='currentPage')return currentPage;
  if(payload.type!=='ready')sent.push([id,payload.type]);
  return true;
}}};
const indexC=vm.runInNewContext(read('probe/index.js')+';indexC',{reviewC:api});
const startWorker=()=>vm.runInNewContext(read('probe/worker.js'),{chrome,importScripts(){},reviewC:api,indexC,URL,setTimeout:setImmediate});
startWorker();
const run=(data,url=gemUrl+'#relay-c-test',live=url.split('#')[0])=>{
  currentPage=live;
  return new Promise(resolve=>worker(data,{url,tab:{id:7},frameId:0},resolve));
};
const send={type:'send',from,pair:raw};
assert.ok((await run(send,gemUrl)).error);
const [once,duplicate]=await Promise.all([run(send),run(send)]);
assert.equal(once,true);
assert.ok(duplicate.error);
assert.deepEqual(sent,[[api.home[db],'deliver']]);
assert.equal(await run({type:'save',key:'test',link},dbUrl),true);
assert.ok(!JSON.stringify(local).includes('海棠'));
for(const side of ['from','to'])assert.equal(await run({type:'jump',key:'test',side}),true);
assert.deepEqual(sent.slice(1),[[gemUrl,'locate'],[dbUrl,'locate']]);
await run({type:'remove',key:'test'});
assert.ok((await run({type:'jump',key:'test',side:'to'})).error);
assert.deepEqual(local,{});

async function editorTest({prompt=packed,draft='',mutate=s=>s,buttons=1,history=false,replaceAt=0,replacementDraft='',useGem=false}={}){
  const {document}=parseHTML('<html><body><div class="ProseMirror" contenteditable="true"></div>'+
    '<button data-testid="chat_input_send_button"></button>'.repeat(buttons)+
    (history?'<div data-testid="send_message"></div>':'')+'</body></html>');
  let editor=document.querySelector('div');
  if(useGem){
    const wrapper=document.createElement('rich-textarea');
    editor.replaceWith(wrapper);
    wrapper.append(editor);
    editor.className='ql-editor';
    document.querySelector('button').className='send-button';
  }
  // 模拟编辑器的一行一段，保留段内空格。
  editor.textContent=draft;
  Object.defineProperty(editor,'innerText',{get(){
    return editor.children.length ? Array.from(editor.children,n=>n.textContent).join('\n\n') : editor.textContent;
  }});
  let count=0,receive;
  editor.focus=()=>{document.activeElement=editor};
  document.execCommand=(_,__,text)=>{editor.replaceChildren(...mutate(text).split('\n').map(line=>{
    const p=document.createElement('p');
    p.textContent=line;
    return p;
  }))};
  for(const n of document.querySelectorAll('button,div')){
    n.getClientRects=()=>[{}];
    n.click=()=>count++;
  }
  let replaced=false;
  function clock(fn,ms){
    setImmediate(()=>{
      if(ms===replaceAt&&!replaced){
        replaced=true;
        const next=editor.cloneNode(false);
        next.getClientRects=()=>[{}];
        next.focus=()=>{document.activeElement=next};
        Object.defineProperty(next,'innerText',Object.getOwnPropertyDescriptor(editor,'innerText'));
        next.textContent=replacementDraft;
        editor.replaceWith(next);
        editor=next;
      }
      fn();
    });
  }
  vm.runInNewContext(read('probe/transfer.js'),{
    chrome:{sidePanel:{setPanelBehavior(){}},runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener(fn){receive=fn}}}},location:new URL(api.home[useGem?gem:db]),
    DataTransfer:class{setData(){}},ClipboardEvent:document.defaultView.Event,
    reviewC:api,document,setTimeout:clock
  });
  for(let i=0;i<2;i++)receive({type:'deliver',prompt,from},{},()=>{});
  for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
  return count;
}
assert.equal(await editorTest(),1);
assert.equal(await editorTest({useGem:true,replaceAt:1200}),1);
assert.equal(await editorTest({useGem:true,replaceAt:1200,replacementDraft:'恢复的草稿'}),0);
assert.equal(await editorTest({replaceAt:600}),0);
console.log('模拟编辑器替换通过：空框恢复、草稿拦截、写入后禁止重试。');
assert.equal(await editorTest({draft:'既有草稿'}),0);
assert.equal(await editorTest({history:true}),0);
assert.equal(await editorTest({mutate:s=>s.replaceAll('|','')}),0);
assert.equal(await editorTest({buttons:2}),0);
console.log('闭环回放通过：固定题、回显空行、重复发送、草稿、已有会话、格式缺失、按钮歧义、双向定位与清理。');

for(const site of [gem,db]){
  const question=api.longQuestion;
  const answer=api.longAnswer(site===gem?'':'text');
  const prompt=api.pack({question,answer},site);
  assert.ok(api.strict(prompt));
  assert.equal(prompt.length,site===gem?3313:3172);
  const restored=site===gem?JSON.parse(prompt.split('\n')[3]):prompt.split('【待检视回答】\n')[1].split('\n【检视要求】')[0];
  assert.equal(restored,answer);
  for(const bad of [answer.slice(0,2400),answer.replace('21:','22:'),answer.replace('    if',' if'),answer.replace('\n\n','\n'),answer.replace('|A|','A')]){
    assert.throws(()=>api.pack({question,answer:bad},site));
  }
}
const longPrompt=api.pack({question:api.longQuestion,answer:api.longAnswer('')},gem);
assert.equal(await editorTest({prompt:longPrompt}),1);
assert.equal(await editorTest({prompt:longPrompt,mutate:s=>s.replace(/ +/g,' ')}),0);
console.log('L42 双向拼装、逐字还原、空行与缩进拦截通过。');

// 同一个来源两条直接检视，第一条再接续一次。复用真实 worker 和面板脚本。
const original={question:api.longQuestion,answer:api.longAnswer('text')};
const source=await api.point({id:'original'},original,dbUrl);
const result={question:api.pack(original,db),answer:'40 21:ABCDE 40 7391 0/4/8/空/4 LONGEND42 CHECKEND'};
const one=await api.point({id:'one'},result,gemUrl);
const two=await api.point({id:'two'},result,gemUrl+'2');
const saveRow=(key,from,to,parent=null)=>run({type:'save',key,parent,link:{from,to}},to.url);
const stage={type:'stage',from:source,pair:original};
const recover={type:'recover',key:'one',to:one,pair:result};
const beforeRecovery=sent.length;
assert.equal(await run(stage,dbUrl+'#relay-c-test'),true);
assert.doesNotMatch(JSON.stringify(session),/海棠|L42。|原问题/);
assert.ok((await run({...recover,pair:{...result,question:'错题'}})).error);
assert.ok((await run(recover,gemUrl+'#relay-c-test',gemUrl+'wrong')).error);
assert.equal(await run(recover),true);
assert.deepEqual(session,{});
assert.equal(sent.length,beforeRecovery);
const newChat={type:'save',key:'two',link:{from:source,to:two}};
assert.ok((await run(newChat,api.home[gem],gemUrl)).error);
assert.ok((await run(newChat,api.home[db],two.url)).error);
assert.equal(await run(newChat,api.home[gem],two.url),true);
assert.ok((await saveRow('dup',source,one)).error);
startWorker();
const follow={type:'follow',key:'one',from:one,pair:result};
assert.ok((await run({...follow,key:'two'},gemUrl)).error);
assert.ok((await run({...follow,pair:{...result,answer:'替换'}},gemUrl)).error);
assert.equal(await run(follow,api.home[gem],gemUrl),true);
const reply=api.follow(result,gem);
assert.equal(reply.split(api.longQuestion).length,2);
assert.ok(reply.includes(result.answer)&&!reply.includes('【待检视回答】'));
const three=await api.point({id:'three'},{question:reply,answer:'通过 CHECKEND'},dbUrl+'3');
assert.ok((await saveRow('wrong',two,three,'one')).error);
assert.equal(await saveRow('three',one,three,'one'),true);
assert.ok((await run({type:'remove',key:'one'})).error);
assert.doesNotMatch(JSON.stringify(local),/海棠|CHECKEND|L42|原问题/);
startWorker();
const {document}=parseHTML(read('probe/panel.html'));
let repaint;
const panelChrome={storage:{...chrome.storage,onChanged:{addListener(fn){repaint=fn}}},
  runtime:{sendMessage:data=>new Promise(resolve=>worker(data,{url:chrome.runtime.getURL('panel.html')},resolve))}};
vm.runInNewContext(read('probe/panel.js'),{indexC,document,chrome:panelChrome,URL,confirm:()=>true});
await new Promise(resolve=>setImmediate(resolve));
const cards=()=>Array.from(document.querySelectorAll('article'));
assert.equal(document.querySelectorAll('main section').length,1);
assert.equal(cards().length,3);
assert.match(cards()[2].textContent,/接续 #1 · 第 2 轮/);
assert.equal(cards()[0].lastElementChild.disabled,true);
await cards()[2].querySelectorAll('button')[1].onclick();
assert.deepEqual(sent.at(-1),[three.url,'locate']);
await cards()[2].lastElementChild.onclick();
repaint({'review-three':{}},'local');
await new Promise(resolve=>setImmediate(resolve));
assert.equal(cards().length,2);
assert.equal(cards()[0].lastElementChild.disabled,false);
console.log('侧边栏模拟通过：并列与接续、两次重建 worker、面板渲染、跳转、删除保护、变更刷新。');
