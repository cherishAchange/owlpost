(() => {
  if (!chrome.runtime?.onMessage) return;
  const {home,compact,conversation,point,digest}=reviewC;
  const site=location.hostname;
  const gem=site==='gemini.google.com';
  const current=()=>location.origin+location.pathname;
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const rows=()=>relayC.pairs(document,site);
  const call=async data=>{
    const result=await chrome.runtime.sendMessage(data);
    if(result!==true)throw Error(result?.error || '未确认，禁止重发');
  };
  let used=false;
  function panel(){
    const box=document.createElement('aside');
    box.style.cssText='position:fixed;right:16px;bottom:22px;z-index:2147483646';
    const root=box.attachShadow({mode:'open'});
    root.innerHTML='<style>section{font:14px/1.7 system-ui;background:white;color:#153a42;padding:14px;border:1px solid #87aaa9;border-radius:12px;max-width:340px}button{font:14px system-ui;background:#125952;color:white;border:0;border-radius:6px;padding:7px;margin:4px;cursor:pointer}output{display:block}</style><section><b>Relay C · 闭环验证</b><output>等待页面</output></section>';
    document.body.append(box);
    const status=s=>root.querySelector('output').textContent=s;
    function button(title,task){
      const b=document.createElement('button');
      b.textContent=title;
      b.onclick=async e=>{
        if(!e.isTrusted||b.disabled)return;
        b.disabled=true;
        try{await task()}catch(err){status(err.message)}finally{b.disabled=false}
      };
      root.querySelector('section').append(b);
      return b;
    }
    return {status,button};
  }
  function actions(ui,key,side,link){
    if(side==='to' && !link.parent){
      const row=rows().find(r=>r.a.isConnected);
      // 只有已验证的长题结果才展示接续操作。
      if(row && rows().length===1){
        let eligible=false;
        try{reviewC.follow(relayC.extract(row),site);eligible=true}catch{}
        if(eligible){
          const follow=ui.button('接续检视 · 发送给'+(gem?'豆包':'Gemini'),async()=>{
            if(!row.a.isConnected||rows().length!==1||rows()[0].a!==row.a)throw Error('页面已变化');
            const pair=relayC.extract(row);
            const from=await point(row,pair,current());
            if(from.hash!==link.to.hash||from.id!==link.to.id||from.url!==link.to.url)throw Error('版本已变化');
            follow.remove();
            await call({type:'follow',key,pair,from});
            ui.status('接续任务已交付，请在新页面核对');
          });
        }
      }
    }
    const other=side==='from'?'to':'from';
    ui.button(other==='to'?'跳到检视结果':'跳回原回答',()=>call({type:'jump',key,side:other}));
    ui.button('清除关联',async()=>{await call({type:'remove',key});ui.status('已清除本轮关联')});
  }
  async function jump({link,key,side},ui){
    const dest=link[side];
    ui.status('等待原消息挂载');
    for(let i=0;i<180 && current()===dest.url;i++){
      const list=rows();
      const ids=await Promise.all(list.map(r=>digest(r.id)));
      const hits=list.filter((_,j)=>ids[j]===dest.id);
      if(hits.length>1)throw Error('标识重复，未定位');
      if(hits.length===1){
        const r=hits[0];
        let pair;
        try{pair=relayC.extract(r)}catch{}
        if(pair && (await point(r,pair,current())).hash===dest.hash && r.a.isConnected && current()===dest.url){
          r.a.scrollIntoView({block:'center',behavior:'instant'});
          r.a.animate([{outline:'4px solid #f59e0b'},{outline:'4px solid #f59e0b'}],6000);
          ui.status((side==='from'?'原回答':'检视结果')+'已定位 · 第 '+(list.indexOf(r)+1)+' 组 · 摘要一致');
          actions(ui,key,side,link);
          return;
        }
      }
      await sleep(500);
    }
    throw Error('未匹配原版本，停留在会话页');
  }
  const visible=s=>Array.from(document.querySelectorAll(s)).filter(n=>n.getClientRects().length);
  function blank(){
    return current()===home[site] && !document.querySelector('user-query,model-response,[data-testid="send_message"],[data-testid="receive_message"]');
  }
  async function deliver({prompt,from,parent},ui){
    if(!blank())throw Error('不是空白会话，未发送');
    const inputSel=gem?'rich-textarea .ql-editor[contenteditable=true]':'div.ProseMirror[contenteditable=true],[data-testid="chat_input_input"] [contenteditable=true]';
    const sendSel=gem?'button.send-button,button[aria-label="发送"],button[aria-label="Send"]':'button[data-testid="chat_input_send_button"],button[data-testid="send_btn"],button[aria-label="发送"]';
    // 只在首次写入之前允许等待空编辑器替换。任何草稿都立即终止。
    let editor,stable=false;
    const read=()=>editor.innerText.replace(/\r/g,'').trim();
    function guard(){
      if(!blank())throw Error('目标会话已变化，未发送');
      if(read())throw Error('输入框中已有文字，未发送');
      if(editor.querySelector('img,[contenteditable=false]'))throw Error('输入框含附件或不可编辑内容，未发送');
    }
    const uniqueEditor=()=>{
      const visibleInputs=visible(inputSel);
      return visibleInputs.length===1?visibleInputs[0]:null;
    };
    let changes=0;
    for(let i=0;i<120;i++){
      if(!blank())throw Error('目标会话已变化，未发送');
      editor=uniqueEditor();
      if(!editor){await sleep(350);continue}
      guard();
      await sleep(1200);
      if(editor.isConnected && uniqueEditor()===editor){
        guard();
        stable=true;
        break;
      }
      if(editor.textContent.trim()||editor.querySelector('img,[contenteditable=false]'))
        throw Error('编辑器切换时存在草稿，未发送');
      if(++changes>=4)throw Error('输入框持续变化，未发送');
    }
    if(!stable)throw Error('未找到稳定的唯一输入框，未发送');
    editor.focus();
    if(uniqueEditor()!==editor)throw Error('聚焦时编辑器变化，未发送');
    guard();
    // 豆包的粘贴处理会解析 Markdown，导致竖线和围栏消失。
    if(gem){
      const dt=new DataTransfer();
      dt.setData('text/plain',prompt);
      editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
    } else if(document.activeElement===editor){
      document.execCommand('insertText',false,prompt);
    }
    await sleep(600);
    if(gem&&!read()&&editor.isConnected&&uniqueEditor()===editor&&document.activeElement===editor){
      guard();
      document.execCommand('insertText',false,prompt);
    }
    await sleep(700);
    if(!blank()||!editor.isConnected||uniqueEditor()!==editor)throw Error('写入后页面变化，未发送');
    if(editor.querySelector('img,[contenteditable=false]'))throw Error('写入后存在附件或不可编辑内容，未发送');
    const send=visible(sendSel).filter(b=>!b.disabled&&b.getAttribute('aria-disabled')!=='true');
    // 两站的段落间距可能在 innerText 中变成额外换行。
    const paragraphs=Array.from(editor.children);
    const exact=read()===prompt || (paragraphs.length>0 &&
      Array.from(editor.childNodes).every(n=>n.nodeName==='P') &&
      paragraphs.map(n=>n.textContent).join('\n')===prompt);
    if(!blank()||!editor.isConnected||compact(read())!==compact(prompt)||(reviewC.strict(prompt)&&!exact))throw Error('输入不符，未发送 · '+read().length+'/'+prompt.length);
    if(send.length!==1)throw Error('发送按钮数量 '+send.length+'，未发送');
    ui.status('已点击一次 · 输入 '+(exact?'EXACT':'SPACE')+' · 等待回答');
    send[0].click();
    let recorded=false;
    const save=ui.button('记录已读检视结果',async()=>{
      if(recorded)return;
      const list=rows();
      if(!conversation(current())||list.length!==1)throw Error('请等待唯一回答与会话地址');
      const row=list[0],pair=relayC.extract(row);
      if(reviewC.strict(prompt) ? pair.question!==prompt : compact(pair.question)!==compact(prompt))throw Error('回显不匹配 · '+pair.question.length+'/'+prompt.length);
      if(!pair.answer.includes('CHECKEND'))throw Error('尚未找到结果尾标');
      const key=crypto.randomUUID();
      const to=await point(row,pair,current());
      await call({type:'save',key,parent,link:{from,to}});
      recorded=true;
      save.remove();
      ui.status('已关联 · 回显 '+(prompt===pair.question?'EXACT':'SPACE')+' · '+pair.question.length+'/'+prompt.length+' · 回答 '+pair.answer.length+' 字');
      actions(ui,key,'to',{from,to,parent});
    });
  }
  chrome.runtime.onMessage.addListener((data,sender,reply)=>{
    if(data.type==='currentPage'){reply(current());return}
    if(data.type==='ready'){reply(!used&&current()===data.url);return}
    if(used||!['deliver','locate'].includes(data.type))return;
    used=true;
    const ui=panel();
    reply(true);
    (data.type==='deliver'?deliver:jump)(data,ui).catch(e=>ui.status(e.message));
  });
})();
