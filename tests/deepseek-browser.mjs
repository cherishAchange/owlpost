import assert from 'node:assert/strict';
import { mockChat, turn, answer } from './chatgpt-browser.mjs';

const base = 'https://chat.deepseek.com/';
const conversation = base + 'a/chat/s/00000000-0000-0000-0000-000000000052';
const gpt = 'https://chatgpt.com/';
const source = gpt + 'c/00000000-0000-0000-0000-000000000051';
const result = gpt + 'c/00000000-0000-0000-0000-000000000053';
const first = 'D52 计算一下 17+25';
const second = 'D53 继续计算，给上轮结果加 8。';
const native = [
  'D52=42\n\n| 算式 | 结果 |\n| --- | --- |\n| 17+25 | 42 |\n\n```text\n17+25=42\n```',
  'D53=50\n\n```text\n20^2=400\n```',
];
const copy =
  '<div class="ds-flex"><div role="button" class="ds-button ds-button--icon"><span class="ds-cross-fade"></span></div><div role="button" class="ds-button ds-button--icon"></div></div>';
const question = (id) =>
  `<div data-virtual-list-item-key="${id}"><div class="ds-message"><div class="ds-collapsible-text"><div><span></span></div></div></div>${copy}</div>`;
const reply = (id, which) => `<div data-virtual-list-item-key="${id}"><div class="ds-message">
 <div class="ds-markdown ds-assistant-message-main-content"><p>${which ? 'D53=50' : 'D52=42'}</p>
 <div class="md-code-block-banner-wrap"><button>复制</button></div><pre>仅渲染的代码</pre></div></div>${copy}</div>`;
const list = (rows) =>
  `<div class="ds-virtual-list" style="height:470px;overflow:auto"><div class="ds-virtual-list-visible-items">${rows}</div></div>`;
const composer = `<div><div><textarea class="ds-scroll-area" placeholder="给 DeepSeek 发送消息 "></textarea></div>
<div role="button" class="ds-button ds-button--icon"></div><div role="button" class="ds-button ds-button--primary ds-button--circle ds-button--disabled"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M8.3125 0.980206L10 12"/></svg></div></div>`;
const landing = `${list('')}${composer}<script>
  const box = document.querySelector('textarea'), send = document.querySelector('.ds-button--circle');
  window.writes = 0; window.sends = 0; window.pastes = 0;
  box.onpaste = (ev) => { window.pastes++; ev.preventDefault(); };
  box.oninput = () => { window.writes++; send.classList.toggle('ds-button--disabled', !box.value); };
  send.onclick = () => {
    window.sends++;
    window.pasted = box.value;
    box.value = '';
    send.classList.add('ds-button--disabled');
    history.pushState({}, '', '${conversation}');
    document.querySelector('.ds-virtual-list-visible-items').innerHTML = ${JSON.stringify(
      question(-2) + reply(-3, 0)
    )};
    document.querySelector('.ds-collapsible-text span').innerText = window.pasted;
  };
</script>`;
function historyPage(prompt) {
  return `${list(question(1) + reply(2, 0) + question(3) + reply(4, 1))}${composer}<script>
    window.copies = [];
    const contents = ${JSON.stringify([prompt, native[0], second, native[1]])};
    document.querySelectorAll('[data-virtual-list-item-key]').forEach((n,i)=>{
      if(i%2===0)n.querySelector('.ds-collapsible-text span').innerText = contents[i];
      n.onclick = ev=>{
        if(!ev.target.closest('[role=button],button'))return;
        const whole = ev.target.querySelector('.ds-cross-fade');
        window.copies.push(whole ? i+1 : -1);
        navigator.clipboard.writeText(whole ? contents[i] : '错误的代码块');
      };
    });
    document.querySelector('[data-virtual-list-item-key="4"] .ds-message').style.height = '900px';
    const box = document.querySelector('.ds-virtual-list');
    box.scrollTop = box.scrollHeight;
  </script>`;
}
const receiving = `<main></main><form><div class="ProseMirror" contenteditable="true" role="textbox"></div><button type="submit" aria-label="发送">发送</button></form><script>
  const editor = document.querySelector('.ProseMirror');
  editor.onpaste = ev=>{ev.preventDefault(); editor.innerText = ev.clipboardData.getData('text/plain')};
  editor.closest('form').onsubmit = ev=>{
    ev.preventDefault();
    window.pasted=editor.innerText;
    history.pushState({}, '', '${result}');
    document.querySelector('main').innerHTML=${JSON.stringify(turn(0, answer(0)))};
    document.querySelector('main span').innerText=window.pasted;
    editor.replaceChildren();
  };
</script>`;

export async function verifyDeepSeek({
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
  pages.set(source, mockChat(first));
  pages.set(base, landing);
  pages.set(gpt, receiving);
  await panel.setViewportSize({ width: 300, height: 750 });
  assert.deepEqual(await panel.locator('nav button').allTextContents(), [
    '豆包',
    'Gemini',
    'ChatGPT',
    'DeepSeek',
  ]);
  assert.ok(
    await panel.evaluate(() =>
      Array.from(document.querySelectorAll('nav button')).every(
        (n) => n.scrollWidth <= n.clientWidth
      )
    )
  );
  await p.goto(source);
  await p.bringToFront();
  await reveal(p, 0, ['review', 'continue', 'bookmark', 'owl']);
  await click(p, '再看一眼');
  await click(p, 'DeepSeek');
  const start = ctx.waitForEvent('page', { timeout: 8000 });
  await click(p, '发送给 DeepSeek');
  const deep = await start;
  await deep.waitForURL(conversation, { timeout: 8000 });
  const prompt = await deep.evaluate(() => window.pasted);
  assert.ok(prompt.includes(first) && prompt.includes('17+25=42'));
  const row = await waitForRecord(0, (r) => r.target === conversation);
  assert.equal(row.from.url, source);
  await deep.waitForTimeout(1800);
  assert.equal((await stored())[0].to, undefined);
  assert.equal(await deep.locator('.ds-virtual-list [data-relay-host]').count(), 0);
  assert.deepEqual(await deep.evaluate(() => [window.pastes, window.writes, window.sends]), [0, 1, 1]);
  await deep
    .locator('[data-virtual-list-item-key="-3"]')
    .evaluate((n) => (n.dataset.virtualListItemKey = '2'));
  await expectEntries(deep, ['owl']);
  const bound = await waitForRecord(0, (r) => r.to?.url === conversation);
  assert.equal(bound.automatic, true);
  console.log('ChatGPT → DeepSeek 使用 textarea 单次投递，临时回答转正后才绑定');
  await reveal(deep);
  await click(deep, '书签');
  await click(deep, '已加入书签', false);
  pages.set(conversation, historyPage(prompt));
  await deep.reload();
  await expectEntries(deep, ['owl', 'owl']);
  assert.ok(
    await deep.locator('.ds-virtual-list').evaluate(
      (n) => Math.abs(n.scrollHeight - n.clientHeight - n.scrollTop) <= 2
    ), '挂入两轮操作后应保持贴底'
  );
  const target = deep.locator('[data-virtual-list-item-key="2"] .ds-message');
  assert.ok((await target.boundingBox()).y < 0);
  await panel.bringToFront();
  await panel.getByRole('tab', { name: /书签/ }).click();
  await panel.locator('.bm-jump').click({ timeout: 4000 });
  await click(deep, '已定位书签', false);
  assert.ok((await target.boundingBox()).y >= 0);
  assert.deepEqual(await deep.evaluate(() => window.copies), []);
  const listBox = deep.locator('.ds-virtual-list');
  const top = await listBox.evaluate((n) => n.scrollTop);
  await listBox.locator('[data-relay-host]').last().evaluate((n) => n.remove());
  await listBox.locator('[data-relay-host]').nth(1).waitFor({state: 'attached', timeout: 3000});
  assert.equal(await listBox.evaluate((n) => n.scrollTop), top, '阅读历史时重挂不应拉回末尾');
  console.log('DeepSeek 问题从负数变成正数后书签可定位，未触发原生复制');
  await reveal(deep, 0, ['review', 'continue', 'bookmark', 'owl']);
  await click(deep, '接着聊');
  await click(deep, '已按序选 1 轮', false);
  await listBox.locator('[data-virtual-list-item-key="1"],[data-virtual-list-item-key="2"]')
    .evaluateAll((nodes) => nodes.forEach((node) => node.remove()));
  await expectEntries(deep, ['pick']);
  await click(deep, '☐ #2');
  await click(deep, '已按序选 2 轮', false);
  assert.deepEqual(await deep.evaluate(() => window.copies), [1, 2, 3, 4]);
  await click(deep, '下一步：写追问');
  await click(deep, '暂未加载，将使用勾选时的副本', false);
  await click(deep, '仅同步上下文待命');
  await click(deep, 'ChatGPT');
  const next = ctx.waitForEvent('page', { timeout: 8000 });
  await click(deep, '发送给 ChatGPT');
  const dest = await next;
  await dest.waitForURL(result, { timeout: 8500 });
  const pasted = await dest.evaluate(() => window.pasted);
  assert.ok(
    pasted.includes(first) &&
      pasted.includes(second) &&
      pasted.includes(native[0]) &&
      pasted.includes(native[1])
  );
  assert.ok(pasted.indexOf(native[0]) < pasted.indexOf(native[1]));
  const child = await waitForRecord(1, (r) => r.to?.url === result);
  assert.equal(child.parent, bound.key);
  assert.deepEqual(
    child.fromTurns.map((t) => t.index),
    [1, 2]
  );
  assert.ok(!JSON.stringify(await stored()).includes('20^2=400'));
  await panel.bringToFront();
  await panel.getByRole('tab', { name: /接力记录/ }).click();
  if (!(await panel.locator('.source-chips button').count()))
    await panel.locator('.title').first().click({ timeout: 2000 });
  await panel.locator('.source-chips button').nth(1).click({ timeout: 4000 });
  await click(deep, '已定位第 2 组', false);
  console.log('DeepSeek → ChatGPT 两轮续聊按序复制、同组收录、回跳源 #2 通过');
  await reveal(deep);
  await click(deep, '再看一眼');
  await click(deep, '想请它重点看什么', false);
  console.log('DeepSeek 仅剩第 2 轮时可单独检视，不会误认为原检视首问');
}
