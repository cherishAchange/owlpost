(() => {
  const path = location.pathname;
  const site = location.hostname;
  const active = () => location.hash === '#relay-c-test' && location.pathname === path;
  if (!active() || !/^\/(?:app|chat)\/[\w-]+\/?$/.test(path)) return;
  const digest = async value => Array.from(new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  ), b => b.toString(16).padStart(2, '0')).join('');
  const key = digest(location.origin + path);
  const mounted = new Map();
  const rows = () => relayC.pairs(document, site);
  const host = document.createElement('aside');
  host.style.cssText = 'position:fixed;right:16px;bottom:20px;z-index:2147483646';
  const root = host.attachShadow({mode:'open'});
  const style = 'button,summary{cursor:pointer;color:#fff;background:#125952;font:14px system-ui;padding:6px 10px;border:0;border-radius:7px;margin:3px}summary{width:max-content}button:focus-visible{outline:3px solid #faa}';
  root.innerHTML = '<style>' + style + 'section{font:14px/1.6 system-ui;background:white;color:#193641;border:1px solid #aacac4;box-shadow:0 4px 18px #0002;border-radius:12px;padding:12px;max-width:320px}output{display:block}</style><section><b>Relay C · 本地验证</b><output>等待问答</output><button>定位已记回答</button><button>清除记录</button></section>';
  document.body.append(host);
  const status = msg => { root.querySelector('output').textContent = msg; };
  const [locate, clear] = root.querySelectorAll('button');
  let attempt = 0;
  const signature = ({question,answer}) => digest(JSON.stringify([question,answer]));
  function highlight(node) {
    node.scrollIntoView({block:'center',behavior:'instant'});
    node.animate([{outline:'4px solid #f59e0b',backgroundColor:'#ffbb3338'},
      {outline:'4px solid #f59e0b',offset:.8},{outline:'0px solid transparent'}],4500);
  }
  async function capture(row) {
    const serial = ++attempt;
    const list = rows();
    const current = relayC.unique(list, row.id);
    if (!active() || current?.q !== row.q || current.a !== row.a) return status('问答不唯一或已变化');
    const pair = relayC.extract(current);
    const hash = await signature(pair);
    const id = await digest(row.id);
    const storageKey = await key;
    if (attempt !== serial || !active()) return;
    await chrome.storage.local.set({[storageKey]: {id, hash}});
    const {question:q,answer:a} = pair;
    const nums = [[47,53,59],[61,67,71],[73,79,83]];
    const idx = nums.findIndex(ns => q.includes(ns.join('、')));
    let result = '问 ' + q.length + ' 字 · 答 ' + a.length + ' 字';
    if (idx >= 0) {
      const [x,y,z] = nums[idx].map(n => String(n ** 3));
      const expected = [x,'|key|value|','|---|---|','|A|' + y + '|','```python','print("海棠")','```',z].join('\n');
      const mode = expected === a ? 'EXACT' : expected.replace(/\s/g,'') === a.replace(/\s/g,'') ? 'SPACE' : 'DIFF';
      result += ' · 题' + (idx+1) + ' ' + mode + ' · 首中末 ' +
        [x,y,z].map(n=>Number(a.includes(n))).join('') + ' · 执行前缀 ' + /\*\*\s*3/.test(a);
    }
    if (serial === attempt && active()) {
      status('已记第 ' + (list.indexOf(current)+1) + ' 组 · ' + result);
      highlight(current.a);
    }
  }

  async function restore() {
    const serial = ++attempt;
    const storageKey = await key;
    const saved = (await chrome.storage.local.get(storageKey))[storageKey];
    if (!saved) return status('当前会话没有记录');
    const end = Date.now() + 30000;
    status('正在查找原回答');
    while (active() && serial === attempt) {
      const list = rows();
      const hashes = await Promise.all(list.map(r=>digest(r.id)));
      const matches = list.filter((_,i)=>hashes[i] === saved.id);
      if (matches.length > 1) return status('重复标识，未定位');
      const row = matches[0];
      if (row && await signature(relayC.extract(row)) === saved.hash) {
        if (!active() || serial !== attempt || !row.a.isConnected) return;
        highlight(row.a);
        return status('已定位第 ' + (list.indexOf(row)+1) + ' 组 · 标识与问答摘要一致');
      }
      if (Date.now() >= end) return status('未找到相同版本，保留在会话页');
      await new Promise(resolve => setTimeout(resolve,500));
    }
  }

  function bind(button, task) {
    button.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      if (e.isTrusted && active()) task().catch(() => status('本次未完成，请检查页面加载与扩展状态'));
    };
  }
  bind(locate, restore);
  bind(clear, async () => {
    attempt++;
    await chrome.storage.local.remove(await key);
    status('已清除当前会话记录');
  });
  let count = -1;
  function sync() {
    const list = active() ? rows() : [];
    host.hidden = !active();
    for (const [q, item] of mounted) {
      if (!item.menu.isConnected || !list.some(r=>r.q === q && r.a === item.a && r.id === item.id)) {
        item.menu.remove();
        mounted.delete(q);
      }
    }
    for (const row of list) {
      if (mounted.has(row.q)) continue;
      const menu = document.createElement('div');
      const ui = menu.attachShadow({mode:'open'});
      ui.innerHTML = '<style>' + style + '</style><details><summary>检视验证</summary><button>提取并记位置 · 不发送</button></details>';
      bind(ui.querySelector('button'), () => capture(row));
      const review = document.createElement('button');
      review.textContent = '发送固定题给' + (row.gemini ? '豆包' : 'Gemini') + '检视';
      ui.querySelector('details').append(review);
      bind(review,async()=>{
        if(review.disabled)return;
        const selected=relayC.unique(rows(),row.id);
        if(selected?.q!==row.q || selected.a!==row.a)return status('来源已变化');
        const pair=relayC.extract(row);
        try{reviewC.pack(pair,site)}catch{return status('仅允许已核对的固定题')}
        review.disabled=true;
        const from=await reviewC.point(row,pair,location.origin+path);
        const result=await chrome.runtime.sendMessage({type:'send',from,pair});
        status(result===true?'目标页已接收任务，请在目标页核对':result?.error||'未确认，请勿重发');
      });
      const restoreLink=document.createElement('button');
      restoreLink.textContent='L42 补记关联 · 不发送';
      ui.querySelector('details').append(restoreLink);
      bind(restoreLink,async()=>{
        const selected=relayC.unique(rows(),row.id);
        if(selected?.q!==row.q||selected.a!==row.a)return status('来源已变化');
        const pair=relayC.extract(row);
        const point=await reviewC.point(row,pair,location.origin+path);
        const stage=pair.question===reviewC.longQuestion;
        if(!stage&&!reviewC.strict(pair.question))return status('仅限 L42 原题及其检视');
        const request=stage?{type:'stage',from:point,pair}:
          {type:'recover',key:crypto.randomUUID(),to:point,pair};
        const response=await chrome.runtime.sendMessage(request);
        if(response===true&&!stage){
          restoreLink.disabled=true;
          const jump=document.createElement('button');
          jump.textContent='打开已补记结果';
          ui.querySelector('details').append(jump);
          bind(jump,async()=>{
            const reply=await chrome.runtime.sendMessage({type:'jump',key:request.key,side:'to'});
            if(reply!==true)status(reply?.error||'打开未确认');
          });
        }
        status(response===true?(stage?'已暂存原题位置 · 15 分钟内在对应检视页补记':'已补记 · 可打开结果'):
          response?.error||'补记未确认');
      });
      row.q.after(menu);
      mounted.set(row.q, {...row,menu});
    }
    if (count !== mounted.size) {
      count = mounted.size;
      status('已绑定 ' + count + ' 组问答');
    }
  }
  sync();
  let timer;
  const observer = new MutationObserver(() => {
    if (!timer) timer = setTimeout(() => { timer = null; sync(); }, 300);
  });
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-message-id','id']});
  window.addEventListener('hashchange', sync);
  window.addEventListener('popstate', sync);
})();
