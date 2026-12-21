import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const chatgpt = process.argv.includes('--chatgpt');
const deepseek = process.argv.includes('--deepseek');
const path = process.cwd() + '/.output/chrome-mv3';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
// 仅在临时 Chromium 配置中把测试站点映射到回环地址。证书与私钥只在内存里使用。
const pem = execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-nodes',
    '-newkey',
    'rsa:2048',
    '-keyout',
    '-',
    '-out',
    '-',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] }
);
const server = https.createServer({ key: pem, cert: pem });
server.unref();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: [
    '--no-proxy-server',
    '--ignore-certificate-errors',
    '--host-resolver-rules=' +
      ['www.doubao.com','gemini.google.com','chatgpt.com','chat.deepseek.com']
        .map(host => 'MAP ' + host + ' 127.0.0.1:' + port).join(', ') +
      ', MAP * ~NOTFOUND',
    '--disable-extensions-except=' + path,
    '--load-extension=' + path,
  ],
});
async function run() {
  const worker =
    ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 6000 }));
  // Keep the existing Chinese fixtures independent of the machine locale.
  await worker.evaluate(() => chrome.storage.local.set({ 'relay-language-v1': 'zh-CN' }));
  const stored = () =>
    worker.evaluate(
      async () =>
        (await chrome.storage.local.get('relay-history-v1'))['relay-history-v1']?.rows ?? []
    );
  async function waitForRecord(index, predicate) {
    for (let i = 0; i < 60; i++) {
      const row = (await stored())[index];
      if (row && predicate(row)) return row;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw Error('自动关联未完成');
  }
  async function checkButton(page) {
    const session = await ctx.newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
    function find(n, cls) {
      if (
        n.attributes?.some((v, i) => n.attributes[i - 1] === 'class' && v.split(' ').includes(cls))
      )
        return n;
      for (const child of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) {
        const hit = find(child, cls);
        if (hit) return hit;
      }
    }
    const b = find(root, 'roost');
    assert.ok(b && find(b, 'bird') && find(b, 'bough'));
    const style = async (name, node = b) =>
      (await session.send('CSS.getComputedStyleForNode', { nodeId: node.nodeId })).computedStyle.find(
        (p) => p.name === name
      ).value;
    assert.equal(await style('width', find(root, 'perch')), '50px');
    assert.equal(await style('height'), '44px');
    assert.match(await style('animation-name'), /relay-breathe/);
    const filters = new Set();
    for (let i = 0; i < 4; i++) {
      filters.add(await style('filter'));
      await page.waitForTimeout(120);
    }
    assert.ok(filters.size >= 3, '视口内最后一只猫头鹰有呼吸光');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await style('animation-name'), 'none');
    await session.send('DOM.focus', { nodeId: b.nodeId });
    await page.keyboard.press('Enter');
    await expectEntries(page, ink);
    const { root: expanded } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
    assert.ok(!find(expanded, 'trail'), '减少动态效果时直接显示操作');
    const review = find(expanded, 'review');
    assert.equal(await style('width', find(expanded, 'inks')), '264px');
    assert.equal(await style('height', review), '44px');
    const light = await style('color', review);
    await page.evaluate(() => { document.body.style.backgroundColor = '#030304'; });
    assert.notEqual(await style('color', review), light, '跟随网页实际背景切换涂鸦配色');
    await page.evaluate(() => { document.body.style.removeProperty('background-color'); });
    await page.keyboard.press('Escape');
    await expectEntries(page, ['owl']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const answer = page.locator(
      'message-content,[data-testid="receive_message"] [data-testid="message_content"]'
    );
    assert.equal(await page.locator('[data-relay-host]:not(body > [data-relay-host])').count(), 1);
    assert.ok(await answer.evaluate((n) => n.nextElementSibling?.hasAttribute('data-relay-host')));
    await session.detach();
    await reveal(page);
    await answer.click({ position: { x: 12, y: 8 } });
    await expectEntries(page, ['owl']);
  }
  const entries = (page) => page.locator('[data-relay-host]:not(body > [data-relay-host])');
  async function expectEntries(page, expected) {
    const session = await ctx.newCDPSession(page);
    try {
      await session.send('Accessibility.enable');
      let modes;
      for (let i = 0; i < 40; i++) {
        const { nodes } = await session.send('Accessibility.getFullAXTree');
        // AX returns a breadth-first list. The action group puts its buttons one
        // level deeper than the owl, so walk its children in reading order.
        const byId = new Map(nodes.map((node) => [node.nodeId, node]));
        const buttons = [];
        function walk(node) {
          if (node.role.value === 'button') buttons.push(node);
          for (const id of node.childIds ?? []) walk(byId.get(id));
        }
        walk(nodes[0]);
        modes = buttons.flatMap((n) => {
          const name = n.name?.value ?? '';
          if (name.startsWith('展开回答操作')) return ['owl'];
          if (name === '再看一眼') return ['review'];
          if (name === '接着聊') return ['continue'];
          if (name === '书签' || name === '已加书签') return ['bookmark'];
          if (name.includes('加入续聊')) return [name.includes('已加入') ? 'picked' : 'pick'];
          return [];
        });
        if (modes.join() === expected.join()) return;
        await page.waitForTimeout(60);
      }
      assert.deepEqual(modes, expected);
    } finally {
      await session.detach();
    }
  }
  const ink = ['review', 'continue', 'bookmark'];
  async function reveal(page, index = 0, expected = ink) {
    const host = entries(page).nth(index);
    await host.hover({ position: { x: 28, y: 24 }, timeout: 4000 });
    await expectEntries(page, expected);
  }
  const base = worker.url().replace('background.js', '');
  const dou = 'https://www.doubao.com/chat/',
    gem = 'https://gemini.google.com/app';
  const content =
    '<div data-testid="message_content" data-message-id="123"><div data-testid="message_text_content">';
  const turn = (q, a) =>
    '<div data-testid="send_message">' +
    content +
    q +
    '</div></div><button data-testid="message_action_copy">复制</button></div><div data-testid="receive_message">' +
    content +
    a +
    '</div></div><button data-testid="message_action_copy">复制</button></div>';
  const sourceText = '页面仅显示摘要';
  const copied =
    '回答第一行\n回答第二行\n|格0|格1|格2|\n|---|---|---|\n|格21|格22|格23|\n- 甲\n- 乙';
  const pages = new Map([[dou + '1', turn('验证一下', sourceText)]]);
  server.on('request', (r, res) => {
    const url = 'https://' + r.headers.host + r.url;
    let html = pages.get(url);
    if (url === gem || url === dou) {
      html =
        (url === gem
          ? '<rich-textarea><div class="ql-editor" contenteditable="true"></div></rich-textarea>'
          : '<div class="ProseMirror" contenteditable="true"></div>') +
        '<button class="send-button" data-testid="send_btn">发送</button><script>let e=document.querySelector("div");e.onpaste=ev=>{ev.preventDefault();window.pasted=ev.clipboardData.getData("text/plain");e.innerText=window.pasted.replaceAll("- 甲","甲").replaceAll("- 乙","乙")};document.querySelector("button").onclick=()=>{window.sent=e.innerText;if(location.pathname.endsWith("/"))history.pushState({},"",location.pathname+"local_123");}</script>';
    }
    if (!html) return res.end();
    res.setHeader('Content-Type', 'text/html');
    res.end(
      `<!doctype html><meta charset=utf-8><style>div{white-space:pre-wrap}
    .conversation-container{display:flex;flex-direction:column;align-items:center}
    model-response,message-content{display:block;width:100%}
    .conversation-container{margin-left:clamp(0px, 20vw, 292px)}
    user-query,.markdown>p{display:block;width:100%;max-width:708px;margin:0 auto}
    .markdown{width:100%}
    .query-bubble-anchor{max-width:508px;margin:0 8px 0 auto}
    .luminous-actions-container{display:flex;justify-content:flex-end;margin:4px 0 12px;padding-right:20px}
    @media(max-width:700px){.query-bubble-anchor{margin-right:4px}.luminous-actions-container{padding-right:10px}}
    .luminous-actions-container button{width:36px;height:36px;opacity:0}
    .query-text-line{margin:0;text-align:right}</style><script>
    document.addEventListener('click',ev=>{
      const btn=ev.target.closest('button');
      if(!btn)return;
      const row=btn.closest('[data-testid=send_message],[data-testid=receive_message],user-query,model-response');
      if(!row)return;
      let text;
      if(row.matches('user-query'))text=Array.from(row.querySelectorAll('.query-text-line, li'),e=>e.textContent).join('\\n');
      else if(row.matches('model-response'))text=row.querySelector('.markdown').textContent;
      else if(row.matches('[data-testid=send_message]')) text=row.querySelector('[data-testid=message_content]').innerText;
      else text=${JSON.stringify(copied)};
      navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'})})]);
    });
    </script>` + html
    );
  });
  // 通过可访问性树定位闭合 Shadow DOM 内的真实按钮。
  async function click(page, title, activate = true) {
    const c = await ctx.newCDPSession(page);
    await c.send('Accessibility.enable');
    let nodes;
    for (let i = 0; i < 65; i++) {
      nodes = (await c.send('Accessibility.getFullAXTree')).nodes;
      const n = nodes.find(
        (x) =>
          (activate ? x.role.value === 'button' : x.role.value === 'StaticText') &&
          x.name?.value.includes(title)
      );
      if (n) {
        if (!activate) {
          await c.detach();
          return;
        }
        const { model } = await c.send('DOM.getBoxModel', { backendNodeId: n.backendDOMNodeId });
        const [x, y, , , u, v] = model.border;
        await page.mouse.click((x + u) / 2, (y + v) / 2);
        await c.detach();
        return;
      }
      await page.waitForTimeout(100);
    }
    throw Error(title + ' missing ' + nodes.map((n) => n.name?.value).join(' '));
  }
  // 用同源扩展页观察真实的 Chrome 侧栏，不能用普通标签页代替它。
  const panel = await ctx.newPage();
  await panel.goto(base + 'sidepanel.html');
  await panel.evaluate(async () => {
    const { id } = await chrome.windows.getCurrent();
    await chrome.sidePanel.open({ windowId: id });
  });
  async function expectSidePanel(count, current = '') {
    await panel.waitForFunction(
      ([count, current]) => {
        const view = chrome.extension
          .getViews()
          .find((v) => v !== window && v.location.href === location.href);
        const doc = view?.document;
        return (
          doc?.visibilityState === 'visible' &&
          doc.querySelectorAll('.branch').length === count &&
          (doc.querySelector('.node.here')?.innerText ?? '').includes(current)
        );
      },
      [count, current],
      { timeout: 4000, polling: 100 }
    );
    console.log('原生侧栏', count, current);
  }
  await expectSidePanel(0);
  const p = ctx.pages()[0];
  if (process.argv.includes('--reload')) {
    // 仅重载本次测试使用的临时配置中的构建，保留旧的模拟会话页面。
    await p.goto(dou + '1');
    await p.bringToFront();
    await expectEntries(p, ['owl']);
    const client = await ctx.newCDPSession(p);
    const exceptions = [];
    client.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) =>
      exceptions.push(e.exception?.description ?? e.text)
    );
    await client.send('Runtime.enable');
    const unloaded = worker.waitForEvent('close', { timeout: 7000 });
    await worker.evaluate(() => setTimeout(() => chrome.runtime.reload(), 50));
    await unloaded;
    await p.evaluate(() => document.body.append(document.createElement('p')));
    await p.waitForTimeout(850);
    assert.deepEqual(exceptions, []);
    assert.equal(await p.locator('[data-relay-host]').count(), 0, '失效页面仍有旧操作入口');
    console.log('临时配置的旧扩展环境失效后操作入口销毁、无未处理异常');
    return;
  }
  if (deepseek) {
    const { verifyDeepSeek } = await import('./deepseek-browser.mjs');
    return verifyDeepSeek({ ctx, p, panel, pages, click, reveal, expectEntries, stored, waitForRecord });
  }
  if (chatgpt) {
    const { verifyChatGPT } = await import('./chatgpt-browser.mjs');
    return verifyChatGPT({ ctx, p, panel, pages, click, reveal, expectEntries, stored, waitForRecord });
  }
  await p.goto(dou + '1');
  let current = p;

  for (const dest of [gem, dou]) {
    await current.bringToFront();
    await current.evaluate(() => (window.originalWrite = navigator.clipboard.write));
    await expectEntries(current, ['owl']);
    await reveal(current);
    await click(current, '再看一眼');
    await click(current, '想请它重点看什么', false);
    assert.ok(await current.evaluate(() => navigator.clipboard.write === window.originalWrite));
    const session = await ctx.newCDPSession(current);
    const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
    function previewText(node) {
      if (node.nodeName === 'PRE') return node.children?.[0]?.nodeValue;
      for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
        const preview = previewText(child);
        if (preview) return preview;
      }
    }
    const preview = previewText(root);
    await session.detach();
    const ready = ctx.waitForEvent('page', { timeout: 10000 });
    await click(current, '发送给');
    current = await ready;
    await current.waitForFunction(() => !!window.sent, null, { timeout: 7000 });
    const q = await current.evaluate(() => window.sent);
    assert.equal(await current.evaluate(() => window.pasted), preview);
    if (dest === gem) {
      assert.ok(q.includes('回答第一行\n回答第二行\n|格0|格1|格2|'));
      assert.ok(q.includes('|格21|格22|格23|\n甲\n乙'));
    }
    assert.ok(q.includes('验证一下'));
    if (dest === dou) assert.ok(!q.includes('回答第一行') && q.includes('检视一'));
    const html =
      dest === dou
        ? turn(q.replaceAll('\n', '<br>'), '检视二')
        : '<div class="conversation-container"><user-query><div class="query-bubble-anchor query-text"><h5 hidden>你说 摘要</h5>' +
          q
            .split('\n')
            .map((line) => {
              if (line === '甲') return '<ul><li>甲</li></ul>';
              if (line === '乙') return '<ol><li>乙</li></ol>';
              return '<p class="query-text-line">' + line + '</p>';
            })
            .join('') +
          '</div><div class="luminous-actions-container"><button aria-label="复制提示">复制</button><button>修改</button></div></user-query><model-response><message-content id="answer"><div class="markdown"><p>检视一</p></div></message-content><button aria-label="复制">复制</button></model-response></div>';
    if (dest === gem) {
      assert.equal(current.url(), gem);
      // Optional slow regression: open recent chat after the former 40 s timeout.
      if (process.env.RELAY_SLOW) {
        await current.waitForTimeout(42000);
        await click(current, '最近对话', false);
        assert.equal((await stored()).length, 0);
      }
      await current.evaluate(() => history.pushState({}, '', '/app/abc'));
    }

    await current.evaluate((html) => document.body.insertAdjacentHTML('afterbegin', html), html);
    if (dest === dou) {
      await current.waitForTimeout(1200);
      assert.equal((await stored()).length, 1);
      await current.evaluate(() => history.replaceState({}, '', '/chat/2'));
    }
    pages.set(current.url(), html);
    await click(current, dest === gem ? '已送达 Gemini' : '已送达 豆包', false);
    const saved = await waitForRecord(dest === gem ? 0 : 1, (r) => r.automatic && r.to);
    assert.equal(saved.target, current.url());
    await expectSidePanel(dest === gem ? 1 : 2, dest === gem ? '#1' : '#2');
    await checkButton(current);
    if (dest === gem) {
      await current.locator('.markdown p').evaluate((p) => {
        p.firstChild.data += '，补充结论';
      });
      const updated = await waitForRecord(0, (r) => r.to?.hash !== saved.to.hash);
      assert.equal(updated.to.id, saved.to.id);
      pages.set(current.url(), html.replace('检视一', '检视一，补充结论'));
    } else {
      const first = (await stored())[0];
      assert.equal(first.automatic, false);
      assert.deepEqual(first.to, saved.from);
    }
    if (dest === gem) {
      // 模拟问题外层居中、回答外层全宽，以及打开侧边栏后可用宽度改变。
      for (const width of [1860, 660, 1280]) {
        await current.setViewportSize({ width, height: 800 });
        await current.waitForFunction(
          () => {
            const column = document.querySelector('.markdown > p').getBoundingClientRect();
            const hosts = document.querySelectorAll('.conversation-container [data-relay-host]');
            if (hosts.length !== 1) return false;
            const rect = hosts[0].getBoundingClientRect();
            return (
              rect.top >= column.bottom &&
              Math.abs(rect.left - column.left) < 1 &&
              Math.abs(rect.right - column.right) < 1
            );
          },
          null,
          { timeout: 2500 }
        );
      }
    }
  }
  // Restore an old temporary row and repair it without sending again.
  await worker.evaluate(async () => {
    const key = 'relay-history-v1';
    const data = await chrome.storage.local.get(key);
    const r = data[key].rows[1];
    r.target = 'https://www.doubao.com/chat/local_123';
    delete r.to;
    await chrome.storage.local.set(data);
  });
  await current.reload();
  await click(current, '修复回跳');
  await waitForRecord(1, (r) => r.target === dou + '2' && r.to?.url === r.target);
  await expectSidePanel(2, '#2');
  // 在隔离配置里复现同一问题 2 → 3 条的场景。
  // 让原生侧栏的额外读取失败，观察它能否单靠变更事件刷新。
  await panel.evaluate(() => {
    const view = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href);
    const local = view.chrome.storage.local;
    const get = local.get;
    window.restoreRead = () => {
      local.get = get;
    };
    local.get = () => Promise.reject(new Error('模拟侧栏读取失败'));
  });
  const original = await worker.evaluate(() => chrome.storage.local.get('relay-history-v1'));
  try {
    await worker.evaluate(async (data) => {
      const rows = data['relay-history-v1'].rows;
      rows.push({
        ...rows[1],
        key: 'third',
        target: 'https://www.doubao.com/chat/3',
        to: undefined,
        label: '找找例外',
      });
      await chrome.storage.local.set(data);
    }, original);
    await expectSidePanel(3, '#2');
  } finally {
    await panel.evaluate(() => window.restoreRead());
    await worker.evaluate((data) => chrome.storage.local.set(data), original);
  }
  await expectSidePanel(2, '#2');
  await panel.bringToFront();
  await panel.getByText('2 次检视', { exact: false }).first().waitFor({ timeout: 3000 });
  console.log(await panel.locator('body').innerText());
  // 在同源扩展页控制视口宽高，检查浮层定位、键盘操作和多级树的布局。
  const originalSize = panel.viewportSize();
  const title = panel.locator('.title').first();
  const more = panel.getByRole('button', { name: '管理记录' }).first();
  const menu = panel.getByRole('menu', { name: '管理记录' });
  await panel.setViewportSize({ width: 320, height: 700 });
  const titleRect = await title.boundingBox();
  const textRect = await title.locator('span').boundingBox();
  const chevron = await title.locator('svg').boundingBox();
  assert.ok(textRect.x - titleRect.x >= 7);
  assert.ok(titleRect.x + titleRect.width - chevron.x - chevron.width >= 7);
  const branches = await panel.locator('.branch > .node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const line = getComputedStyle(node, '::before');
      return [node.getBoundingClientRect().left, line.borderLeftStyle, line.borderRightStyle];
    })
  );
  assert.equal(branches.length, 2);
  assert.ok(branches[0][0] < branches[1][0]);
  assert.ok(branches.every(([, left, right]) => left === 'solid' && right === 'none'));
  await more.click();
  const anchor = await more.boundingBox();
  const floating = await menu.boundingBox();
  assert.deepEqual(await title.boundingBox(), titleRect, '菜单不能推开卡片内容');
  assert.ok(Math.abs(floating.x + floating.width - anchor.x - anchor.width) < 1);
  assert.ok(floating.y >= anchor.y + anchor.height && floating.y < anchor.y + anchor.height + 10);
  await menu.locator('button:focus').waitFor({ timeout: 2000 });
  await panel.keyboard.press('ArrowDown');
  assert.equal(await menu.locator('button:focus').innerText(), '移除整组');
  await panel.keyboard.press('Escape');
  assert.equal(await menu.count(), 0);
  assert.ok(await more.evaluate((b) => b === document.activeElement));
  await panel.setViewportSize({ width: 320, height: Math.ceil(anchor.y + anchor.height + 8) });
  await more.click();
  const above = await menu.boundingBox();
  assert.ok(above.y >= 0 && above.y + above.height <= anchor.y, '靠近窗口底部时向上展开');
  await panel.mouse.click(8, 8);
  assert.equal(await menu.count(), 0);
  await panel.setViewportSize(originalSize);
  console.log('标题两端留白、树形缩进、悬浮菜单定位和键盘交互通过');
  async function selectRow(index, force = false) {
    await panel.evaluate(
      ([index, force]) => {
        const doc = chrome.extension
          .getViews()
          .find((v) => v !== window && v.location.href === location.href).document;
        const row = doc.querySelectorAll('.node')[index];
        if (!row || row.disabled) throw Error('记录不可点击');
        row.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: force }));
      },
      [index, force]
    );
  }
  async function newReader(index, force = false) {
    const next = ctx.waitForEvent('page', { timeout: 5000 });
    await selectRow(index, force);
    const page = await next;
    await click(page, '页面摘要一致', false);
    return page;
  }
  const count = ctx.pages().length;
  const gemPage = ctx.pages().find((page) => page.url() === gem + '/abc');
  assert.equal(await panel.locator('.node em').filter({ hasText: '已打开' }).count(), 3);
  await selectRow(0);
  await click(p, '查看检视结果');
  await click(gemPage, '页面摘要一致', false);
  await expectSidePanel(2, '#1');
  await selectRow(2);
  await click(current, '页面摘要一致', false);
  await expectSidePanel(2, '#2');
  await selectRow(2);
  await expectSidePanel(2, '#2');
  assert.equal(ctx.pages().length, count);
  // 关闭测试会话后，只用一个豆包阅读页来回切换。
  await p.close();
  await current.close();
  await panel.bringToFront();
  await panel.waitForFunction(() => document.querySelectorAll('.node em').length === 1);
  for (const url of [dou + '1', dou + '2']) {
    pages.set(url, pages.get(url) + '<div class="ProseMirror" contenteditable="true"><br></div>');
  }
  const reader = await newReader(0);
  await selectRow(2);
  await reader.waitForURL(dou + '2', { timeout: 4000 });
  await click(reader, '页面摘要一致', false);
  assert.equal(ctx.pages().length, count - 1);
  const compare = await newReader(2, true);
  assert.equal(compare.url(), reader.url());
  await compare.close();
  await reader.locator('.ProseMirror').fill('保留草稿');
  const next = await newReader(0);
  assert.equal(await reader.locator('.ProseMirror').innerText(), '保留草稿');
  await reader.close();
  await next.evaluate(() =>
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div data-testid="chat_input_local_break_button" style="width:24px;height:24px"></div>'
    )
  );
  const third = await newReader(2);
  assert.equal(next.url(), dou + '1');
  await next.close();
  await third.evaluate(() => history.pushState({}, '', '/chat/manual'));
  await newReader(0);
  assert.equal(third.url(), dou + 'manual');
  console.log('同会话定位、阅读页复用、强制新开、草稿、生成与手动换页保护通过');
  // 另一个窗口有同一会话，当前窗口的侧栏仍应显示箭头并建立自己的阅读页。
  const otherId = await panel.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url, currentWindow: true });
    return (await chrome.windows.create({ tabId: tab.id, focused: false })).id;
  }, gem + '/abc');
  await panel.bringToFront();
  await panel.waitForFunction(
    () => !document.querySelectorAll('.node')[1].querySelector('em'),
    null,
    { timeout: 4000 }
  );
  const gemHtml =
    pages.get(gem + '/abc') +
    '<rich-textarea><div class="ql-editor" contenteditable="true"><br></div></rich-textarea>';
  pages.set(gem + '/abc', gemHtml);
  pages.set(gem + '/xyz', gemHtml);
  const gemReader = await newReader(1);
  await expectSidePanel(2, '#1');
  await worker.evaluate(async (data) => {
    const rows = data['relay-history-v1'].rows;
    const target = 'https://gemini.google.com/app/xyz';
    rows.push({ ...rows[0], key: 'gem3', target, to: { ...rows[0].to, url: target } });
    await chrome.storage.local.set(data);
  }, original);
  await expectSidePanel(3, '#1');
  await selectRow(3);
  await gemReader.waitForURL(gem + '/xyz', { timeout: 4000 });
  await click(gemReader, '页面摘要一致', false);
  await expectSidePanel(3, '#3');
  assert.equal(gemPage.url(), gem + '/abc');
  await panel.evaluate((id) => chrome.windows.remove(id), otherId);
  await worker.evaluate((data) => chrome.storage.local.set(data), original);
  await expectSidePanel(2);
  console.log('Gemini 阅读页复用、跨窗口隔离通过');
  // 长会话滚动时只让屏幕内最后一枚按钮呼吸，侧边栏开关应立即生效。
  const long = await ctx.newPage();
  pages.set(
    dou + 'long',
    turn('第一问', '第一答') +
      '<div style="height:150vh"></div>' +
      turn('第二问', '第二答').replaceAll('data-message-id="123"', 'data-message-id="456"')
  );
  await long.goto(dou + 'long');
  const dom = await ctx.newCDPSession(long);
  await dom.send('DOM.enable');
  async function expectMotion(expected) {
    for (let i = 0; i < 30; i++) {
      const { root } = await dom.send('DOM.getDocument', { depth: -1, pierce: true });
      const buttons = [];
      function walk(n) {
        if (n.nodeName === 'DIV' && n.attributes?.includes('class')) {
          const classes = n.attributes[n.attributes.indexOf('class') + 1].split(' ');
          if (classes.includes('stage')) buttons.push(classes.includes('glow'));
        }
        for (const child of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(child);
      }
      walk(root);
      if (JSON.stringify(buttons) === JSON.stringify(expected)) return;
      await long.waitForTimeout(100);
    }
    assert.fail('滚动或动效开关未生效 ' + expected);
  }
  await expectMotion([true, false]);
  await long.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expectMotion([false, true]);
  const toggle = panel.getByRole('button', { name: '入口呼吸光' });
  await toggle.click({ timeout: 2500 });
  await expectMotion([false, false]);
  await toggle.click({ timeout: 2500 });
  await expectMotion([false, true]);
  const missing = await ctx.newPage();
  pages.set(
    dou + 'missing',
    turn('无法复制', '不要提取这段 DOM').replace(/<button[^>]*>复制<\/button>/g, '')
  );
  await missing.goto(dou + 'missing');
  await missing.emulateMedia({ reducedMotion: 'reduce' });
  await reveal(missing);
  await click(missing, '再看一眼');
  await click(missing, '暂不支持整条复制', false);
  assert.equal((await stored()).length, 2);
  const timeout = await ctx.newPage();
  pages.set(dou + 'timeout', turn('超时', '未写入'));
  await timeout.goto(dou + 'timeout');
  await timeout.evaluate(() => {
    window.write = navigator.clipboard.write;
    document.querySelector('[data-testid=message_action_copy]').onclick = (e) =>
      e.stopPropagation();
  });
  await reveal(timeout);
  await click(timeout, '再看一眼');
  await click(timeout, '未取得原生复制文本', false);
  assert.ok(await timeout.evaluate(() => navigator.clipboard.write === window.write));
  assert.equal((await stored()).length, 2);

  // 会话书签：不调用原生复制与剪贴板，支持备注编辑、侧边栏独立展示、回跳定位与删除撤销，不计入检视轮次。
  await long.bringToFront();
  await long.evaluate(() => {
    scrollTo(0, 0);
    window.copyCount = 0;
    const orig = navigator.clipboard.write.bind(navigator.clipboard);
    navigator.clipboard.write = (...args) => {
      window.copyCount++;
      return orig(...args);
    };
  });
  await expectEntries(long, ['owl', 'owl']);
  await reveal(long, 0, [...ink, 'owl']);
  await click(long, '书签');
  await click(long, '阿咕记住这里了', false);
  assert.equal(await long.evaluate(() => window.copyCount), 0, '书签不应触发原生复制');
  assert.equal((await stored()).length, 2, '书签不应计入检视记录');
  await click(long, '已加书签');
  await click(long, '编辑会话书签', false);
  await long.evaluate(() => {
    for (const host of document.querySelectorAll('[data-relay-host]')) {
      // Closed shadow DOM input via focused / accessibility action: test via sidepanel inline edit below as well
      void host;
    }
  });
  await click(long, '保存书签');
  await click(long, '已更新书签', false);

  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    const bmTab = Array.from(doc.querySelectorAll('[role="tab"]')).find((b) =>
      b.textContent.includes('书签')
    );
    bmTab.click();
  });
  await panel.waitForFunction(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    return doc.querySelectorAll('.bm-card').length === 1;
  });
  // 在侧边栏原地编辑书签备注、切走后再从侧边栏书签一键回跳定位，并测试移除与撤销。
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    doc.querySelector('button[aria-label="管理书签"]').click();
  });
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    Array.from(doc.querySelectorAll('.options:popover-open button'))
      .find((b) => b.textContent.includes('编辑'))
      .click();
  });
  await panel.evaluate(() => {
    const view = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href);
    const noteInput = view.document.querySelector('input[aria-label="书签备注"]');
    const setter = Object.getOwnPropertyDescriptor(
      view.HTMLInputElement.prototype,
      'value'
    ).set;
    setter.call(noteInput, '关键换算备注');
    noteInput.dispatchEvent(new view.Event('input', { bubbles: true }));
    view.document.querySelector('.save-btn').click();
  });
  await panel.waitForFunction(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    return doc.querySelector('.bm-note')?.textContent === '关键换算备注';
  });
  // 滚走后再回跳。模拟长回答、嵌套滚动区，以及站点在切换标签页后异步恢复到底部。
  const savedAnswer = long.locator('[data-testid="receive_message"] [data-testid="message_content"]').first();
  await savedAnswer.evaluate((answer) => {
    const box = answer.parentElement;
    box.style.cssText = 'height:350px;overflow:auto';
    answer.style.cssText = 'margin-top:500px;height:1500px';
    box.scrollTop = box.scrollHeight;
    scrollTo(0, document.body.scrollHeight);
    window.addEventListener('scroll', function restore() {
      if (scrollY > box.offsetTop + box.clientHeight) return;
      window.removeEventListener('scroll', restore);
      setTimeout(() => {
        box.scrollTop = box.scrollHeight;
        scrollTo(0, document.body.scrollHeight);
        window.restored = true;
      }, 250);
    });
  });
  await missing.bringToFront();
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    doc.querySelector('.bm-jump').click();
  });
  await click(long, '已定位书签', false);
  assert.ok(await long.evaluate(() => window.restored), '站点恢复滚动后才能确认定位');
  assert.ok(await savedAnswer.evaluate((answer) => {
    const start = answer.getBoundingClientRect().top;
    const box = answer.parentElement.getBoundingClientRect();
    return start >= Math.max(0, box.top) && start + 48 < Math.min(innerHeight, box.bottom);
  }), '长回答开头应在页面和内层滚动区内');
  // 在下一次回跳刚滚到答案时主动向下翻，校验循环不能把用户拉回去。
  await long.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    doc.querySelector('.bm-jump').click();
  });
  await long.waitForFunction(() => scrollY < 100, null, { timeout: 3000 });
  await long.mouse.move(100, 100);
  await long.mouse.wheel(0, 600);
  await long.waitForTimeout(800);
  assert.ok(await savedAnswer.evaluate((answer) => answer.getBoundingClientRect().top < 0),
    '手动滚动应中断书签定位');
  await savedAnswer.evaluate((answer) => {
    answer.removeAttribute('style');
    answer.parentElement.removeAttribute('style');
  });
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    doc.querySelector('button[aria-label="管理书签"]').click();
  });
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    Array.from(doc.querySelectorAll('.options:popover-open button'))
      .find((b) => b.textContent.includes('移除'))
      .click();
  });
  await panel.waitForFunction(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    return doc.querySelectorAll('.bm-card').length === 0 && !!doc.querySelector('.toast button');
  });
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    doc.querySelector('.toast button').click();
  });
  await panel.waitForFunction(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    return doc.querySelectorAll('.bm-card').length === 1;
  });
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    Array.from(doc.querySelectorAll('[role="tab"]'))
      .find((b) => b.textContent.includes('接力记录'))
      .click();
  });
  console.log('会话书签收藏、零剪贴板干扰、侧边栏编辑、回跳定位与撤销恢复通过');

  // 多轮跨厂商接着聊：在两轮会话中逆序先点第 2 轮「接着聊」再勾选第 1 轮，验证按原对话顺序拼装、发送收录及「源 #N」精确回跳。
  await long.bringToFront();
  await long.evaluate(() => scrollTo(0, document.body.scrollHeight));
  // 点击视口内第 2 轮的「接着聊」
  await reveal(long, 1, [...ink, ...ink]);
  const cdpLong = await ctx.newCDPSession(long);
  await cdpLong.send('Accessibility.enable');
  const axNodes = (await cdpLong.send('Accessibility.getFullAXTree')).nodes;
  const contBtns = axNodes.filter((x) => x.role.value === 'button' && x.name?.value === '接着聊');
  assert.equal(contBtns.length, 2);
  const { model: contBox2 } = await cdpLong.send('DOM.getBoxModel', {
    backendNodeId: contBtns[1].backendDOMNodeId,
  });
  await long.mouse.click(
    (contBox2.border[0] + contBox2.border[4]) / 2,
    (contBox2.border[1] + contBox2.border[5]) / 2
  );
  await click(long, '已按序选 1 轮', false);
  // 再从右下角悬浮收纳坞点击勾选第 1 轮（逆序勾选 #2 -> #1）
  await click(long, '☐ #1');
  await click(long, '已按序选 2 轮', false);
  await click(long, '下一步：写追问');
  await click(long, '接下来想聊什么', false);
  await click(long, '仅同步上下文待命');
  const contPagePromise = ctx.waitForEvent('page', { timeout: 10000 });
  await click(long, '发送给 Gemini');
  const contPage = await contPagePromise;
  await contPage.waitForFunction(() => !!window.sent, null, { timeout: 7000 });
  const contSent = await contPage.evaluate(() => window.sent);
  assert.ok(
    contSent.indexOf('第一问') > 0 &&
      contSent.indexOf('第一问') < contSent.indexOf('第二问') &&
      contSent.includes('等待我下一步提问'),
    '逆序勾选仍须严格按原对话顺序拼装'
  );
  const contHtml =
    '<div class="conversation-container"><user-query><div class="query-bubble-anchor query-text">' +
    contSent
      .split('\n')
      .map((line) => '<p class="query-text-line">' + line + '</p>')
      .join('') +
    '</div><div class="luminous-actions-container"><button aria-label="复制提示">复制</button></div></user-query>' +
    '<model-response><message-content id="cont_ans"><div class="markdown"><p>已收到前两轮上下文，随时继续。</p></div></message-content><button aria-label="复制">复制</button></model-response></div>';
  await contPage.evaluate(() => history.pushState({}, '', '/app/cont99'));
  await contPage.evaluate(
    (h) => document.body.insertAdjacentHTML('afterbegin', h),
    contHtml
  );
  pages.set(contPage.url(), contHtml);
  await click(contPage, '已送达 Gemini', false);
  await waitForRecord(2, (r) => r.kind === 'continue' && r.fromTurns?.length === 2 && r.to);
  await expectSidePanel(1, '接着聊（带 2 轮）');
  // 从侧边栏点击「源 #2」与「源 #1」，验证分别精确回跳到原会话第 2 轮与第 1 轮
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    Array.from(doc.querySelectorAll('.source-chip'))
      .find((b) => b.textContent.includes('源 #2'))
      .click();
  });
  await click(long, '已定位第 2 组 · 页面摘要一致', false);
  await panel.evaluate(() => {
    const doc = chrome.extension
      .getViews()
      .find((v) => v !== window && v.location.href === location.href).document;
    Array.from(doc.querySelectorAll('.source-chip'))
      .find((b) => b.textContent.includes('源 #1'))
      .click();
  });
  await click(long, '已定位第 1 组 · 页面摘要一致', false);
  await cdpLong.detach();
  console.log('多轮跨厂商接着聊选轮、按序拼装、自动收录及多源精确回跳通过');

  // 模拟豆包把整个上屏从 DOM 移除，而不只是移到视口外。
  const virtual = await ctx.newPage();
  function virtualTurn(index, answer = '回答') {
    const start = (index - 1) * 2;
    const html = turn('虚拟问题' + index, answer).replaceAll('data-message-id="123"', `data-message-id="id${index}"`);
    const split = html.indexOf('<div data-testid="receive_message">');
    const wrap = (n, inner) => `<div class="v_list_row" style="--cls:r-${n}-0_block_99">${inner}</div>`;
    return wrap(start, html.slice(0, split)) + wrap(start + 1, html.slice(split));
  }
  const top = virtualTurn(1) + virtualTurn(3);
  const bottom = virtualTurn(7);
  // 两轮都已展开时，点正文只召回对应的一只。双击选词、链接及站点控件不触发召回。
  pages.set(dou + 'recall',
    '<section tabindex="0">' + virtualTurn(1,
      '<span>Answer one</span> <a>参考链接</a> <span role="button">展开来源</span>'
    ) + virtualTurn(2) + '</section>'
  );
  await virtual.goto(dou + 'recall');
  await reveal(virtual, 0, [...ink, 'owl']);
  await reveal(virtual, 1, [...ink, ...ink]);
  const firstAnswer = virtual.getByText('Answer one');
  await firstAnswer.dblclick();
  assert.ok(await virtual.evaluate(() => !getSelection().isCollapsed));
  await virtual.waitForTimeout(300);
  await expectEntries(virtual, [...ink, ...ink]);
  for (const text of ['参考链接', '展开来源']) {
    await virtual.getByText(text).click();
    await virtual.waitForTimeout(300);
    await expectEntries(virtual, [...ink, ...ink]);
  }
  await firstAnswer.click();
  await expectEntries(virtual, ['owl', ...ink]);
  await reveal(virtual, 0, [...ink, ...ink]);
  console.log('点击正文独立召回、重新起飞和原页交互保护通过');
  pages.set(dou + 'virtual', '<section>' + top + '</section>');
  await virtual.goto(dou + 'virtual');
  // 单独打开侧栏页面，屏蔽其 storage 事件，验证无焦点时后台通知也会刷新。
  const mutedPanel = await ctx.newPage();
  await mutedPanel.addInitScript(() => {
    chrome.storage.onChanged.addListener = () => { window.blockedStorageEvent = true; };
  });
  await mutedPanel.goto(base + 'sidepanel.html');
  await mutedPanel.getByRole('tab', { name: /书签/ }).click();
  await mutedPanel.waitForFunction(
    () => window.blockedStorageEvent && document.querySelectorAll('.bm-card').length === 1,
    null, { timeout: 4000 }
  );
  await virtual.bringToFront();
  await mutedPanel.evaluate(() => {
    window.focusEvents = 0;
    window.addEventListener('focus', () => window.focusEvents++);
    window.updates = 0;
    chrome.runtime.onMessage.addListener((m) => {
      if (m === 'relay:history-updated') window.updates++;
    });
  });
  await reveal(virtual, 0, [...ink, 'owl']);
  await click(virtual, '书签');
  await click(virtual, '已加入书签', false);
  await mutedPanel.waitForFunction(
    () => window.updates > 0 && document.querySelectorAll('.bm-card').length === 2,
    null, { polling: 100, timeout: 4000 }
  );
  assert.equal(await mutedPanel.evaluate(() => window.focusEvents), 0);
  console.log('屏蔽存储事件后，侧栏无需重新聚焦即可通过后台通知更新书签');

  // 从只挂载 #7 的位置跳回 #1。上滚时才挂载前两条，随后再次换掉节点。
  const section = virtual.locator('section');
  await section.evaluate((box, { top, bottom }) => {
    box.style.cssText = 'height:300px;overflow:auto;overflow-anchor:none';
    const gap = '<div style="height:1200px"></div>';
    box.innerHTML = gap + bottom;
    box.scrollTop = box.scrollHeight;
    box.addEventListener('scroll', function load() {
      if (box.scrollTop > 0) return;
      box.removeEventListener('scroll', load);
      // 到顶后站点异步拉取历史。第一批绘制之后还会重新挂载并恢复旧位置。
      setTimeout(() => {
        box.innerHTML = top + gap;
        setTimeout(() => {
          box.innerHTML = gap + bottom;
          box.scrollTop = box.scrollHeight;
          // 站点把阅读位置拉回底部，只有回到之前的偏移量才再次挂载 #1。
          setTimeout(() => {
            if (box.scrollTop > 100) return;
            box.innerHTML = top + gap;
            box.scrollTop = 230;
            window.remounted = true;
          }, 550);
        }, 550);
      }, 450);
    });
  }, { top, bottom });
  await expectEntries(virtual, ['owl']);
  await mutedPanel.locator('.bm-jump').filter({ hasText: '虚拟问题1' }).click({ timeout: 3000 });
  await click(virtual, '已定位书签 · 第 1 组', false);
  assert.ok(await section.evaluate((box) => {
    const a = box.querySelector('[data-testid="receive_message"] [data-message-id="id1"]');
    const rect = a?.getBoundingClientRect();
    const outer = box.getBoundingClientRect();
    return window.remounted && rect && rect.top >= outer.top && rect.bottom <= outer.bottom;
  }), '虚拟列表重新挂载后，书签指向的回答仍应可见');
  await section.evaluate((box) => {
    box.removeAttribute('style');
    box.lastElementChild.remove();
  });
  await mutedPanel.close();
  await expectEntries(virtual, [...ink, 'owl']);
  console.log('书签回跳可加载虚拟列表中的历史问答，并在重挂载后校验视口');

  const replaceWindow = (html) => virtual.locator('section').evaluate((s, v) => s.innerHTML = v, html);
  await click(virtual, '接着聊');
  await click(virtual, '已按序选 1 轮', false);
  await expectEntries(virtual, ['picked', 'pick']);
  await virtual.locator('[data-testid="receive_message"] [data-testid="message_text_content"]').first().click();
  await virtual.waitForTimeout(300);
  await expectEntries(virtual, ['picked', 'pick']);
  // 直接点击原先未悬停的猫头鹰，加入后不改变该轮的展开状态。
  await entries(virtual).nth(1).click({ position: { x: 28, y: 24 } });
  await click(virtual, '已按序选 2 轮', false);
  await expectEntries(virtual, ['picked', 'picked']);
  await virtual.keyboard.press('Escape');
  await expectEntries(virtual, [...ink, 'owl']);
  await click(virtual, '接着聊');
  await click(virtual, '已按序选 1 轮', false);
  await click(virtual, '☐ #3');
  await click(virtual, '已按序选 2 轮', false);
  await replaceWindow(bottom);
  await click(virtual, '已缓存', false);
  await expectEntries(virtual, ['pick']);
  await click(virtual, '已按序选 2 轮', false);
  await click(virtual, '全部已加载 (1)');
  await click(virtual, '已按序选 3 轮', false);
  await click(virtual, '☑ #1');
  await click(virtual, '已按序选 2 轮', false);
  await replaceWindow(virtualTurn(3, '换版'));
  await click(virtual, '原会话 #3', false);
  await click(virtual, '下一步：写追问');
  await click(virtual, '问答已变化，请重新勾选', false);
  // 在操作栏重新挂载之前立即重选，覆盖快速换屏时的复制时序。
  await replaceWindow(top);
  await click(virtual, '☑ #3');
  await click(virtual, '☐ #3');
  await click(virtual, '已按序选 2 轮', false);
  await click(virtual, '☐ #1');
  await click(virtual, '已按序选 3 轮', false);
  await replaceWindow(bottom);
  await click(virtual, '原会话 #7', false);
  await click(virtual, '下一步：写追问');
  await click(virtual, '#1, #3, #7', false);
  await click(virtual, '暂未加载，将使用勾选时的副本', false);
  await click(virtual, '仅同步上下文待命');
  const receiving = ctx.waitForEvent('page', { timeout: 10000 });
  await click(virtual, '发送给 Gemini');
  const sentPage = await receiving;
  await sentPage.waitForFunction(() => !!window.sent, null, { timeout: 7000 });
  const text = await sentPage.evaluate(() => window.sent);
  assert.deepEqual(text.match(/虚拟问题\d/g), ['虚拟问题1', '虚拟问题3', '虚拟问题7']);
  await sentPage.close();
  await expectEntries(virtual, ['owl']);
  await replaceWindow(top);
  await expectEntries(virtual, [...ink, 'owl']);
  await virtual.evaluate(() => history.pushState({}, '', '/chat/new'));
  await expectEntries(virtual, ['owl', 'owl']);
  console.log('豆包虚拟滚动跨屏选择、取消、换版拦截及三轮按序投递通过');

  console.log('browser pass');
}
try {
  await run();
} finally {
  server.close();
  await ctx.close();
}
