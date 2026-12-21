// Test only. No persistent clipboard hooks or clipboard reads.
(() => {
  const doubao = location.hostname === 'www.doubao.com';
  const question = doubao ? '[data-testid=send_message]' : 'user-query';
  const answer = doubao ? '[data-testid=receive_message]' : 'model-response';
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fail = (reason) => {
    throw new Error(reason);
  };
  let busy = false;

  function partner(row) {
    const rows = [...document.querySelectorAll(question + ',' + answer)];
    const index = rows.indexOf(row);
    const q = rows[index - 1];
    if (!row.matches(answer) || !q?.matches(question) || rows[index + 1]?.matches(answer))
      fail('问答配对不唯一');
    if (!doubao && q.closest('.conversation-container') !== row.closest('.conversation-container'))
      fail('不在同一轮');
    return q;
  }

  async function digest(text) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Scope the replacements to a single button, stopping at the first write.
  async function capture(button, signal) {
    const cleanup = [];
    let resolve,
      settled = false;
    const result = new Promise((done) => {
      resolve = done;
    });
    function finish(kind, value) {
      if (settled) return;
      settled = true;
      while (cleanup.length) cleanup.pop()();
      resolve({ kind, value });
    }
    function replace(obj, key, fn) {
      const prev = Object.getOwnPropertyDescriptor(obj, key);
      Object.defineProperty(obj, key, { configurable: true, writable: true, value: fn });
      cleanup.push(() => {
        if (obj[key] !== fn) return;
        if (prev) Object.defineProperty(obj, key, prev);
        else delete obj[key];
      });
    }
    const abort = () => finish('中断');
    try {
      signal.throwIfAborted();
      signal.addEventListener('abort', abort, { once: true });
      cleanup.push(() => signal.removeEventListener('abort', abort));
      const cb = navigator.clipboard;
      replace(cb, 'writeText', async (text) => finish('writeText', String(text)));
      replace(cb, 'write', async (items) => {
        const plain = Array.from(items).find((item) => item.types.includes('text/plain'));
        finish(
          'write',
          plain?.getType('text/plain').then((blob) => blob.text()),
        );
      });
      const original = document.execCommand;
      replace(document, 'execCommand', function (command, ...args) {
        if (String(command).toLowerCase() !== 'copy') return original.call(this, command, ...args);
        const el = document.activeElement;
        const selected =
          el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
            ? el.value.slice(el.selectionStart, el.selectionEnd)
            : String(window.getSelection());
        const data = new DataTransfer();
        const ev = new ClipboardEvent('copy', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        (window.getSelection()?.anchorNode?.parentElement || el || document.body).dispatchEvent(ev);
        finish('execCommand', ev.defaultPrevented ? data.getData('text/plain') : selected);
        return true;
      });
      const timer = setTimeout(() => finish('未观察到写入'), 600);
      cleanup.push(() => clearTimeout(timer));
      button.click();
      const { kind, value } = await result;
      const text = await value;
      if (typeof text !== 'string' || !text) fail(kind + ' 无文本');
      return kind + ' ' + text.length + ' ' + (await digest(text));
    } finally {
      abort();
    }
  }

  // Require the original trusted click to still be dispatching.
  let gesture;
  window.addEventListener(
    'click',
    (event) => {
      const button = event.composedPath()[0];
      if (event.isTrusted && button?.id === 'pair' && button.textContent === '一次取问答')
        gesture = event;
    },
    true,
  );

  document.addEventListener('relay-verify-pair', async (event) => {
    const row = event.target;
    if (
      busy ||
      !gesture?.eventPhase ||
      !navigator.userActivation.isActive ||
      !document.hasFocus() ||
      !(row instanceof Element) ||
      !row.matches(answer)
    )
      return;
    gesture = null;
    busy = true;
    const url = location.href;
    const controller = new AbortController();
    const { signal } = controller;
    const stop = (e) => {
      if (e.isTrusted) controller.abort();
    };
    const report = (msg) =>
      row.dispatchEvent(new CustomEvent('relay-pair-result', { detail: msg }));
    const completed = [];
    try {
      const q = partner(row);
      for (const evt of ['keydown', 'pointerdown', 'blur', 'pagehide'])
        window.addEventListener(evt, stop, { capture: evt !== 'blur', signal });
      function check() {
        if (
          signal.aborted ||
          !document.hasFocus() ||
          url !== location.href ||
          !row.isConnected ||
          partner(row) !== q
        )
          fail('中断或消息变化');
      }
      for (const [node, label] of [
        [q, '问题'],
        [row, '回答'],
      ]) {
        check();
        const selector = doubao
          ? 'button[data-testid=message_action_copy]'
          : node === q
          ? 'button[aria-label="复制提示"]'
          : 'button[aria-label="复制"]';
        const find = () => node.querySelectorAll(selector);
        if (doubao && !find().length) {
          node.dispatchEvent(
            new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }),
          );
          for (let i = 0; i < 12 && !find().length; i++) await delay(30);
        }
        check();
        const buttons = find();
        if (buttons.length !== 1 || buttons[0].matches(':disabled,[aria-disabled=true]'))
          fail(label + '无唯一可用按钮');
        completed.push(label + ' ' + (await capture(buttons[0], signal)));
      }
      check();
      report('完成 ' + completed.join(' '));
    } catch (err) {
      report('停止 ' + completed.join(' ') + ' ' + err.message);
    } finally {
      controller.abort();
      busy = false;
    }
  });
})();
