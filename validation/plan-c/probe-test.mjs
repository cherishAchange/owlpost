import {parseHTML} from 'linkedom';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = file => readFileSync(new URL('./probe/'+file,import.meta.url),'utf8');
const manifest = JSON.parse(read('manifest.json'));
const scripts = manifest.content_scripts[0].js.map(read);
const gem = 'gemini.google.com';
const db = 'www.doubao.com';
const html = inner => parseHTML('<html><body>'+inner+'</body></html>').document;
const api = vm.runInNewContext(scripts[0]+';relayC');
const turn = (id,n) => `<div class="conversation-container"><user-query><h5>重复标题</h5><p class="query-text-line">问题${n}</p></user-query>
<model-response><message-content id="${id}"><div class="markdown"><response-element><code-block><pre>工具执行</pre><pre class="code-result-container">结果</pre></code-block></response-element><p>开头</p><div><table><tr><th>key</th><th>value</th></tr><tr><td>A</td><td>B</td></tr></table></div><response-element><code-block><button>复制</button><pre><code class="language-python">if True:

  print("海棠")
</code></pre></code-block></response-element><p>结束</p></div></message-content></model-response></div>`;
const fixture = turn('a',1)+turn('b',2);
const rows=api.pairs(html(fixture),gem);
assert.equal(rows.length,2);
const multiline=api.pairs(html(turn('c',1).replace('问题1','问题1</p><p class="query-text-line"><br></p><p class="query-text-line">第二行')),gem);
assert.equal(api.extract(multiline[0]).question,'问题1\n\n第二行');
assert.equal(api.extract(rows[0]).question,'问题1');
assert.equal(api.extract(rows[1]).question,'问题2');
assert.equal(api.extract(rows[0]).answer,'开头\n|key|value|\n|---|---|\n|A|B|\n```python\nif True:\n\n  print("海棠")\n```\n结束');
assert.equal(api.unique(rows,'z'),null);
assert.equal(api.unique([...rows,rows[0]],'a'),null);
const msg=(type,id,body)=>`<div data-testid="${type}_message"><div data-testid="message_content" data-message-id="${id}"><div data-testid="message_text_content"><div>${body}</div></div></div></div>`;
const q=msg('send','1','问题');
const a=msg('receive','2','<div>首行</div><div class="code-block-element-X"><button>运行</button><pre><code class="language-python">  print(1)</code></pre></div><div>末行</div>');
assert.equal(api.pairs(html(a+q+a+a),db).length,0);
assert.equal(api.extract(api.pairs(html(q+a),db)[0]).answer,'首行\n```python\n  print(1)\n```\n末行');
assert.ok(api.extract(api.pairs(html(turn('long',1).replace('开头','字'.repeat(5000))),gem)[0]).answer.endsWith('结束'));
const split=a.replace('<div class="code-block-element-X">','</div><div><div class="code-block-element-X">').replace('</pre></div><div>末行','</pre></div></div><div><div>末行');
assert.equal(api.extract(api.pairs(html(q+split),db)[0]).answer,api.extract(api.pairs(html(q+a),db)[0]).answer);
const saved={};
function boot(markup,site=gem,hash='#relay-c-test') {
  const document=html(markup);
  let scrolled;
  for(const row of api.pairs(document,site)){
    row.a.scrollIntoView=()=>{scrolled=row.id};
    row.a.animate=()=>{};
  }
  const local={set: async v=>Object.assign(saved,v),get:async()=>saved,remove:async k=>delete saved[k]};
  const context=vm.createContext({document,location:{hostname:site,hash,origin:'https://'+site,pathname:'/app/test'},
    window:{addEventListener(){}},crypto,TextEncoder,chrome:{storage:{local}},MutationObserver:class{observe(){}},
    setTimeout(fn){setImmediate(fn)},Date:class{static now(){return 40000*(++this.n)}static n=0}});
  for(const script of scripts)vm.runInContext(script,context);
  const controls=document.querySelector('aside')?.shadowRoot;
  const buttons=controls?.querySelectorAll('button');
  const menus=Array.from(document.querySelectorAll('div')).filter(n=>n.shadowRoot);
  return {menus,buttons,scrolled:()=>scrolled,status:()=>controls.querySelector('output').textContent};
}
const press=async button=>{
  button.onclick({isTrusted:true,preventDefault(){},stopPropagation(){}});
  await new Promise(resolve=>setTimeout(resolve,30));
};
assert.equal(boot(fixture,gem,'').menus.length,0);
const first=boot(fixture);
assert.equal(first.menus.length,2);
assert.deepEqual(saved,{});
await press(first.menus[0].shadowRoot.querySelector('button'));
assert.equal(first.scrolled(),'a');
assert.match(first.status(),/已记第 1 组/);
assert.ok(!JSON.stringify(saved).includes('海棠'));
for(const [markup,expected] of [[turn('b',2)+turn('a',1),'a'],[turn('a',3),undefined],[turn('a',1)+turn('a',1),undefined],[turn('b',2),undefined]]){
  const page=boot(markup);
  await press(page.buttons[0]);
  assert.equal(page.scrolled(),expected);
}
await press(first.buttons[1]);
assert.deepEqual(saved,{});
const doubao=boot(q+a,db);
await press(doubao.menus[0].shadowRoot.querySelector('button'));
const next=boot(q+a,db);
await press(next.buttons[0]);
assert.equal(next.scrolled(),'2');
console.log('两站模拟页面通过：菜单、旧轮、代码、表格、长文、摘要存储、重排定位、拒绝重复与变更、清除。');

const dbSpacing=api.pairs(html(msg('send','1','题目<br>    if x:<br><br>        return 1')+a),db)[0];
Object.defineProperty(dbSpacing.q.querySelector('[data-testid=message_text_content]'),'innerText',{value:'题目\n if x:\n\n return 1'});
assert.equal(api.extract(dbSpacing).question,'题目\n    if x:\n\n        return 1');

const dbTable=msg('receive','3','<div>正文表格</div><div class="table-wrapper-x"><div class="table-header-y">表格</div><div class="table-body-z"><div class="mdbox-table-root"><table><tr><th>key</th><th>value</th></tr><tr><td>A</td><td>7391</td></tr></table></div></div></div><div>末段</div>');
const tableAnswer=api.extract(api.pairs(html(q+dbTable),db)[0]).answer;
assert.equal(tableAnswer,'正文表格\n|key|value|\n|---|---|\n|A|7391|\n末段');
assert.ok(api.extract(api.pairs(html(q+dbTable.replace('mdbox-table-root','other')),db)[0]).answer.includes('表格\n表格'));
console.log('豆包表格工具栏排除、同名正文保留通过。');

// 同一会话同一轮，切换版本后即使正文完全一样也不能沿用旧定位。
for (const [site,original,other,changed] of [
  [gem,turn('old',1),turn('new',1),turn('old',1).replace('结束','改写')],
  [db,q+a,q+a.replace('data-message-id="2"','data-message-id="3"'),q+a.replace('末行','改写')]
]) {
  const origin=boot(original,site);
  await press(origin.menus[0].shadowRoot.querySelector('button'));
  for(const variant of [other,changed]){
    const page=boot(variant,site);
    await press(page.buttons[0]);
    assert.equal(page.scrolled(),undefined);
    assert.match(page.status(),/未找到相同版本/);
  }
  const restored=boot(original,site);
  await press(restored.buttons[0]);
  assert.equal(restored.scrolled(),site===gem?'old':'2');
  await press(restored.buttons[1]);
}
console.log('两站换版保护与原版恢复通过。');
