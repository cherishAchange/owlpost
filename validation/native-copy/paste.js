// Runs only on an empty new chat. Never clicks send or clears a draft.
(() => {
  const gem = location.hostname === 'gemini.google.com';
  const path = gem ? '/app' : '/chat/';
  const selector = gem
    ? 'rich-textarea .ql-editor[contenteditable=true]'
    : 'div.ProseMirror[contenteditable=true],[data-testid="chat_input_input"] [contenteditable=true]';
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;right:12px;top:80px;z-index:2147483646';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>section{font:14px/1.6 system-ui;color:#193354;background:white;padding:12px;border:1px solid #abc;border-radius:12px;width:248px}button{font:inherit;padding:5px;background:#edf4ff;color:inherit;border:1px solid #bcd;border-radius:6px;margin:2px;cursor:pointer}output{display:block}</style>
    <section>草稿对照 · 不发送<br>
    <button id="arm">准备手动粘贴</button><button id="clear">忘记样本</button><br>
    <button id="paste">重放粘贴</button><button id="insert">重放插入</button>
    <output>仅在空白新会话测试</output></section>`;
  const log = (text) => (root.querySelector('output').textContent = text);
  const button = (id) => root.querySelector('#' + id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const blank = () =>
    location.pathname === path &&
    !document.querySelector(
      'user-query,model-response,[data-testid=send_message],[data-testid=receive_message]',
    );
  const editor = () => {
    const nodes = [...document.querySelectorAll(selector)].filter((n) => n.getClientRects().length);
    if (blank() && nodes.length === 1) return nodes[0];
  };
  const empty = (e) =>
    e &&
    !e.innerText.trim() &&
    !e.textContent.trim() &&
    !e.querySelector('img,[contenteditable=false],video,iframe');
  function shape(e) {
    // Ignore generated ids, retain paragraph/list nesting, formatting and visible text.
    const tree = (n) =>
      n.nodeType === 3
        ? n.data
        : [
            n.nodeName,
            n.getAttribute?.('data-list'),
            n.getAttribute?.('start'),
            n.getAttribute?.('style'),
            n.getAttribute?.('class'),
            n.getAttribute?.('href'),
            [...n.childNodes].map(tree),
          ];
    return {
      text: e.innerText,
      html: e.innerHTML,
      tree: JSON.stringify([...e.childNodes].map(tree)),
      counts: [...['p', 'li', 'br', 'pre', 'table']]
        .map((tag) => e.querySelectorAll(tag).length)
        .join('/'),
    };
  }
  let source = '',
    base,
    session,
    timer,
    round = 0;
  function forget() {
    clearTimeout(timer);
    session?.abort();
    session = undefined;
    source = '';
    base = undefined;
    log('已忘记样本');
  }
  window.addEventListener('pagehide', forget);
  button('clear').onclick = (e) => {
    if (e.isTrusted) forget();
  };
  button('arm').onclick = (event) => {
    if (!event.isTrusted) return;
    const e = editor();
    if (!empty(e)) return log('需要空白新会话和空输入框');
    forget();
    const current = (session = new AbortController());
    timer = setTimeout(forget, 60000);
    log('60 秒内在输入框粘贴拼装文本');
    e.focus();
    e.addEventListener(
      'paste',
      async (ev) => {
        if (!ev.isTrusted || !empty(e) || editor() !== e) return;
        const value = ev.clipboardData?.getData('text/plain');
        if (
          !value?.startsWith('【原问题】\n') ||
          !value.includes('\n【待检视回答】\n') ||
          !value.includes('\n【检视要求】\n')
        )
          return forget();
        clearTimeout(timer);
        timer = setTimeout(forget, 300000);
        log('正在记录手动效果');
        await wait(1400);
        if (session !== current) return;
        if (editor() !== e || empty(e)) return forget();
        source = value;
        base = shape(e);
        log('基准 ' + source.length + ' 字符 · ' + base.counts + ' · 清空草稿后重放');
      },
      { once: true, capture: true, signal: current.signal },
    );
  };
  for (const mode of ['paste', 'insert']) {
    button(mode).onclick = async (event) => {
      if (!event.isTrusted || !base) return log('请先建立手动基准');
      const e = editor(),
        current = session;
      if (!empty(e)) return log('已有草稿，未写入');
      e.focus();
      if (document.activeElement !== e || e !== editor() || !empty(e)) return log('输入框变化');
      const id = ++round;
      log('正在重放 ' + id);
      let method = mode;
      if (mode === 'paste') {
        const dt = new DataTransfer();
        dt.setData('text/plain', source);
        e.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
        );
        await wait(600);
      }
      if (session !== current || id !== round) return;
      if (mode === 'insert' || (gem && empty(e))) {
        if (document.activeElement !== e || e !== editor() || !empty(e)) return log('中断，未插入');
        if (mode === 'paste') method = 'paste→insert';
        document.execCommand('insertText', false, source);
      }
      await wait(mode === 'paste' ? 800 : 1400);
      if (session !== current || id !== round) return;
      if (e !== editor()) return log('输入框变化');
      const actual = shape(e);
      const match = (key) => (actual[key] === base[key] ? '相同' : '不同');
      log(
        '#' +
          id +
          ' ' +
          method +
          ' 文本' +
          match('text') +
          ' 结构' +
          match('tree') +
          ' HTML' +
          match('html') +
          ' · ' +
          actual.counts,
      );
    };
  }
  if (blank()) document.body.append(host);
})();
