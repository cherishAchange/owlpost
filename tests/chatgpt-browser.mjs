import assert from 'node:assert/strict';

// browser.mjs 已把四个域名指向回环地址。仅使用合成内容和标识。
const home = 'https://chatgpt.com/';
const path = '/c/00000000-0000-0000-0000-000000000050';
const url = home.slice(0, -1) + path;
const gem = 'https://gemini.google.com/app/source';
const code = '```text\n17+25=42\n```';
const markdown = '- 甲：17\n- 乙：25\n\n| 项 | 值 |\n| --- | --- |\n| 合计 | 42 |\n\n' + code;
const native = ['R50=42\n\n' + markdown, 'R51=50\n\n```\n1²=1\n20²=400\n```'];
const question = 'R50 排版测试，17 加 25 等于多少？';
export const turn = (i, response = '') => `<div data-virtualized-turn><div data-turn-key="q${i}">
  <div data-accepted-prompt-id="q${i}"><div data-user-message-bubble><span data-search-result-target></span><button data-markdown-copy="exclude">显示更多</button></div><button aria-label="复制消息"></button></div>
  <div data-talvt-turn-state="complete"></div>${response}</div></div>`;
export const answer = (
  i
) => `<div data-turn-response="answer"><div data-chatgpt-assistant-response data-final-response>
  <div data-response-body="a${i}"><div data-markdown-text-style="assistant-message">渲染结果 ${i}<button aria-label="复制代码"></button></div></div>
  </div></div><div class="turn-action-controls"><button aria-label="复制"></button></div>`;
const transcript = `<main><div class="thread-scroll-container" style="height:450px;overflow:auto">${turn(
  0
)}${turn(1)}</div></main>`;
const editor = `<form><div class="ProseMirror" contenteditable="true" role="textbox"></div>
  <button type="submit" disabled aria-label="发送">发</button></form>
  <form><button type="submit" aria-label="发送">干扰按钮</button></form>`;

export function mockChat(prompt) {
  return `${transcript}${editor}<script>
  const questions = [${JSON.stringify(prompt)}, 'R51 数字测试，给上轮结果加 8。'];
  const answers = ${JSON.stringify(native)};
  window.copies = [];
  // 模拟聊天页在捕获阶段把键盘输入送入网页编辑器。页面看不见闭合的影子树。
  window.addEventListener('keydown', ev => {
    if (ev.target.matches('[data-relay-host]') && ev.key.length === 1) {
      document.querySelector('.ProseMirror').append(ev.key);
      ev.preventDefault();
    }
  }, true);
  const cachedWrite = navigator.clipboard.writeText.bind(navigator.clipboard);
  window.addEventListener('load', () => window.initial = navigator.clipboard.writeText);
  window.oldCommand = document.execCommand;
  document.querySelectorAll('[data-turn-key]').forEach((t,i) => {
    t.querySelector('span').innerText = questions[i].replace(${JSON.stringify(
      code
    )}, '\\n17+25=42\\n');
    t.insertAdjacentHTML('beforeend', ${JSON.stringify([answer(0), answer(1)])}[i]);
    t.onclick = ev => {
      const name = ev.target.ariaLabel;
      if(!name) return;
      window.copies.push(name);
      const text = name === '复制消息' ? questions[i] : name === '复制' ? answers[i] : '错误的单段代码';
      if (i === 0) return cachedWrite(text);
      if (name === '复制消息') {
        setTimeout(() => {
          document.addEventListener('copy', ev => {
            ev.preventDefault();
            ev.clipboardData.setData('text/plain', text);
          }, {once: true});
          document.execCommand('copy');
        }, 20);
        return;
      }
      const temp = document.createElement('textarea');
      temp.value = text;
      document.body.append(temp);
      temp.select();
      queueMicrotask(() => {
        document.execCommand('copy');
        temp.remove();
      });
    };
  });
  document.querySelector('[data-response-body=a1]').style.height = '1000px';
  </script>`;
}

export async function verifyChatGPT({
  ctx,
  p,
  panel,
  pages,
  click,
  reveal,
  expectEntries,
  stored,
  waitForRecord,
}) {
  const manifest = await panel.evaluate(() => chrome.runtime.getManifest());
  assert.deepEqual(manifest.permissions.sort(), ['sidePanel', 'storage']);
  assert.deepEqual(manifest.host_permissions.sort(), [
    'https://chat.deepseek.com/*',
    home + '*',
    'https://gemini.google.com/*',
    'https://www.doubao.com/*',
  ]);
  for (const script of manifest.content_scripts)
    assert.deepEqual(script.matches.sort(), manifest.host_permissions);
  assert.equal(await panel.locator('nav button').count(), 4);
  pages.set(
    gem,
    `<div class="conversation-container"><user-query><p class="query-text-line">${question}</p><button aria-label="复制提示"></button></user-query><model-response><message-content id="start"><div class="markdown">${markdown}</div></message-content><button aria-label="复制"></button></model-response></div>`
  );
  // 新会话收到模拟粘贴后，按一段多行回显。发送后主区先只有问题，弹窗里的两份候选都不能入库。
  pages.set(
    home,
    `<main></main>${editor}<script>
    const e = document.querySelector('.ProseMirror');
    e.innerText = '上次留在首页的草稿';
    window.sent = 0;
    window.writes = 0;
    e.onpaste = ev => {
      ev.preventDefault();
      window.writes++;
      window.pasted = ev.clipboardData.getData('text/plain');
      const para = document.createElement('p');
      para.innerHTML = window.pasted.replaceAll('\\n','<br>');
      e.replaceChildren(para);
      document.querySelector('form button').disabled = false;
    };
    e.closest('form').onsubmit = ev => {
      ev.preventDefault();
      window.sent++;
      history.pushState({}, '', '${path}');
      document.querySelector('main').innerHTML = ${JSON.stringify(turn(0))};
      document.querySelector('main span').innerText = window.pasted.replace(${JSON.stringify(
        code
      )}, '\\n17+25=42\\n');
      e.replaceChildren();
      document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(
        `<div role="dialog" aria-label="比较回复">${turn(0, answer(0))}${turn(1, answer(1))}</div>`
      )});
    };
  </script>`
  );
  await p.goto(gem);
  await p.bringToFront();
  await reveal(p);
  await click(p, '再看一眼');
  await click(p, 'ChatGPT');
  const receiving = ctx.waitForEvent('page', { timeout: 8000 });
  await click(p, '发送给 ChatGPT');
  const gpt = await receiving;
  await click(gpt, 'ChatGPT 有草稿，未发送', false);
  const editorBox = gpt.locator('.ProseMirror');
  await click(gpt, '已清空，发送本次检视');
  await click(gpt, 'ChatGPT 有草稿，未发送', false);
  assert.equal(await editorBox.innerText(), '上次留在首页的草稿');
  assert.deepEqual(await gpt.evaluate(() => [window.writes, window.sent]), [0, 0]);
  await editorBox.fill('');
  await gpt.waitForTimeout(1500);
  assert.deepEqual(await gpt.evaluate(() => [window.writes, window.sent]), [0, 0]);
  await click(gpt, '已清空，发送本次检视');
  await gpt.waitForURL(url, { timeout: 8500 });
  const prompt = await gpt.evaluate(() => window.pasted);
  assert.ok(prompt.includes(question) && prompt.includes(markdown));
  const row = await waitForRecord(0, (r) => r.target === url);
  assert.equal(row.from.url, gem);
  await gpt.waitForTimeout(2000);
  assert.equal((await stored())[0].to, undefined);
  assert.equal(await gpt.locator('[data-turn-key] [data-relay-host]').count(), 0);
  assert.deepEqual(await gpt.evaluate(() => [window.writes, window.sent]), [1, 1]);
  await gpt.evaluate((html) => {
    document.querySelector('[role=dialog]').remove();
    document.querySelector('main [data-turn-key]').insertAdjacentHTML('beforeend', html);
  }, answer(0));
  await expectEntries(gpt, ['owl']);
  const bound = await waitForRecord(0, (r) => r.to?.url === url);
  assert.equal(bound.automatic, true);
  console.log('Gemini → ChatGPT 只粘贴和发送一次，忽略弹窗，正式回答出现后自动关联');

  pages.set(url, mockChat(prompt));
  await reveal(gpt);
  await click(gpt, '书签');
  await click(gpt, '已加入书签', false);
  await gpt.reload();
  await expectEntries(gpt, ['owl', 'owl']);
  await gpt.locator('.thread-scroll-container').evaluate((n) => {
    n.scrollTop = n.scrollHeight;
  });
  const first = gpt.locator('[data-response-body=a0]');
  assert.ok((await first.boundingBox()).y < 0);
  await panel.bringToFront();
  await panel.getByRole('tab', { name: /书签/ }).click();
  await panel.locator('.bm-jump').click({ timeout: 4000 });
  await click(gpt, '已定位书签', false);
  const rect = await first.boundingBox();
  assert.ok(rect.y >= 0 && rect.y < 450);
  assert.deepEqual(await gpt.evaluate(() => window.copies), []);
  console.log('ChatGPT 刷新后从书签精确定位首答，嵌套滚动区可见，未调用复制');
  await reveal(gpt, 0, ['review', 'continue', 'bookmark', 'owl']);
  await click(gpt, '接着聊');
  await click(gpt, '已按序选 1 轮', false);
  // 虚拟列表仍有第一轮占位，但内容已被回收。第二轮的序号和来源应保留。
  await gpt.locator('[data-virtualized-turn]').first().evaluate((n) => n.replaceChildren());
  await expectEntries(gpt, ['pick']);
  await click(gpt, '☐ #2');
  await click(gpt, '已按序选 2 轮', false);
  assert.deepEqual(await gpt.evaluate(() => window.copies), [
    '复制消息',
    '复制',
    '复制消息',
    '复制',
  ]);
  assert.ok(await gpt.evaluate(() => navigator.clipboard.writeText === window.initial));
  assert.ok(await gpt.evaluate(() => document.execCommand === window.oldCommand));
  await click(gpt, '下一步：写追问');
  await click(gpt, '暂未加载，将使用勾选时的副本', false);
  await gpt.keyboard.type('Check 42+50');
  await gpt.keyboard.insertText(' 的和');
  assert.equal(await gpt.locator('.ProseMirror').innerText(), '', '追问不能写进原页草稿');
  const next = ctx.waitForEvent('page', { timeout: 8000 });
  await click(gpt, '发送给 豆包');
  const dou = await next;
  await dou.waitForFunction(() => window.sent, null, { timeout: 7000 });
  const pasted = await dou.evaluate(() => window.pasted);
  assert.ok(pasted.includes(question) && pasted.includes(native[0]) && pasted.includes(native[1]));
  assert.ok(pasted.indexOf(native[0]) < pasted.indexOf(native[1]));
  assert.ok(pasted.endsWith('Check 42+50 的和'));
  assert.doesNotMatch(pasted, /渲染结果|错误的单段代码/);
  console.log('ChatGPT → 豆包两轮续聊只复制整条问答，保留 Markdown，复制接口已恢复');

  // 复制处理器试图使用旧文本框里的选区，不能把原有草稿误作本轮问题。
  await gpt.bringToFront();
  await expectEntries(gpt, ['owl']);
  await reveal(gpt);
  await click(gpt, '再看一眼');
  await click(gpt, '想请它重点看什么', false);
  console.log('ChatGPT 仅剩第 2 轮时可单独检视，不会误认为原检视首问');
  await gpt.reload();
  await expectEntries(gpt, ['owl', 'owl']);
  await gpt.evaluate(() => {
    const draft = document.createElement('textarea');
    draft.value = '已有草稿';
    document.body.append(draft);
    document.querySelector('[data-turn-key]').onclick = () => {
      draft.select();
      document.execCommand('copy');
    };
  });
  await reveal(gpt, 0, ['review', 'continue', 'bookmark', 'owl']);
  await click(gpt, '再看一眼');
  await click(gpt, '未取得原生复制文本（问题）', false);
  assert.equal(await gpt.locator('textarea').inputValue(), '已有草稿');
  assert.ok(await gpt.evaluate(() => document.execCommand === window.oldCommand &&
    navigator.clipboard.writeText === window.initial));
  console.log('ChatGPT 拒绝旧输入框选区，失败后恢复复制接口');
}
