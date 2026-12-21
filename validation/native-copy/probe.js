(() => {
  const doubao = location.hostname === 'www.doubao.com';
  const roles = doubao
    ? [
        ['[data-testid=send_message]', '问题'],
        ['[data-testid=receive_message]', '回答'],
      ]
    : [
        ['user-query', '问题'],
        ['model-response', '回答'],
      ];
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:12px;bottom:80px;z-index:2147483646';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    section{background:white;color:#193354;font:14px/1.6 system-ui;padding:10px;
      box-shadow:0 2px 15px #1234;border:1px solid #abc;border-radius:12px}
    button,select{font:inherit;padding:4px;margin:2px;color:inherit;background:#edf4ff;
      border:1px solid #bcd;border-radius:6px;cursor:pointer}
    output{display:block;max-width:245px}
  </style><section>原生复制对照 <button id="refresh">刷新列表</button>
    <button id="close" aria-label="关闭复制对照">×</button><br>
    <select aria-label="选择消息"></select><button id="run">脚本复制</button>
    <output>会覆盖剪贴板，仅验证点击</output><hr><button id="pair">一次取问答</button><output id="result" style="overflow-wrap:anywhere">请选择回答 · 仅显示摘要</output></section>`;
  const select = root.querySelector('select');
  const output = root.querySelector('output');
  const entries = new Map();
  let count = 0;
  function refresh() {
    entries.clear();
    select.replaceChildren();
    for (const [selector, role] of roles) {
      const rows = [...document.querySelectorAll(selector)].filter(
        (row) => row.getClientRects().length,
      );
      rows.forEach((row, index) => {
        const key = role + ' ' + (index + 1);
        entries.set(key, { row, role, url: location.href });
        select.add(new Option(key, key));
      });
    }
    if (select.length) select.selectedIndex = select.length - 1;
    output.textContent = '已列出 ' + select.length + ' 条消息';
  }
  root.querySelector('#refresh').onclick = refresh;
  root.querySelector('#close').onclick = () => host.remove();
  root.querySelector('#run').onclick = (event) => {
    if (!event.isTrusted) return;
    const entry = entries.get(select.value);
    if (!entry || entry.url !== location.href || !entry.row.isConnected) {
      output.textContent = '请刷新列表';
      return;
    }
    const { row, role } = entry;
    const selector = doubao
      ? 'button[data-testid=message_action_copy]'
      : role === '问题'
      ? 'button[aria-label="复制提示"]'
      : 'button[aria-label="复制"]';
    const find = () => row.querySelectorAll(selector);
    const attempt = ++count;
    const finish = () => {
      if (
        attempt !== count ||
        !row.isConnected ||
        entry.url !== location.href ||
        entries.get(select.value) !== entry ||
        !host.isConnected ||
        !document.hasFocus()
      )
        return;
      const buttons = find();
      const ok =
        buttons.length === 1 &&
        !buttons[0].disabled &&
        buttons[0].getAttribute('aria-disabled') !== 'true';
      output.textContent =
        '#' +
        attempt +
        ' ' +
        select.value +
        (ok ? ' 已触发，待核对' : ' 未触发，候选 ' + buttons.length);
      if (ok) buttons[0].click();
    };
    if (doubao && !find().length) {
      row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: host }));
      setTimeout(finish, 180);
    } else finish();
  };
  document.body.append(host);
  const pair = root.querySelector('#pair');
  const result = root.querySelector('#result');
  pair.onclick = (event) => {
    if (!event.isTrusted || pair.disabled) return;
    const entry = entries.get(select.value);
    if (entry?.role !== '回答' || entry.url !== location.href || !entry.row.isConnected) {
      result.textContent = '请刷新列表并选择回答';
      return;
    }
    const id = ++count;
    result.textContent = '#' + id + ' 正在验证';
    pair.disabled = true;
    const done = (e) => {
      clearTimeout(timer);
      entry.row.removeEventListener('relay-pair-result', done);
      pair.disabled = false;
      result.textContent = '#' + id + ' ' + (e?.detail || '停止 无响应');
    };
    const timer = setTimeout(done, 3500);
    entry.row.addEventListener('relay-pair-result', done);
    entry.row.dispatchEvent(new CustomEvent('relay-verify-pair', { bubbles: true }));
  };
  refresh();
})();
