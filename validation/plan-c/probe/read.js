// 只验证原页 DOM。按用户点击的这一对问答取值，不监听响应。
const relayC = (() => {
  const all = (n, s) => Array.from(n.querySelectorAll(s));
  const one = (n, s) => {
    const items = all(n, s);
    return items.length === 1 ? items[0] : null;
  };
  const text = n => n.innerText ?? n.textContent;
  const content = '[data-testid="message_content"]';
  const send = '[data-testid="send_message"]';
  const receive = '[data-testid="receive_message"]';
  const block = '[data-testid="message_text_content"]';

  function pairs(doc, site) {
    const out = [];
    if (site === 'gemini.google.com') {
      for (const turn of all(doc, '.conversation-container')) {
        const q = one(turn, 'user-query');
        const a = one(turn, 'model-response message-content[id]');
        if (q && a?.id && one(a, '.markdown')) out.push({q, a, id: a.id, gemini: true});
      }
    } else if (site === 'www.doubao.com') {
      const messages = all(doc, send + ',' + receive);
      messages.forEach((msg, i) => {
        if (!msg.matches(receive) || !messages[i-1]?.matches(send) || messages[i+1]?.matches(receive)) return;
        const q = one(messages[i-1], content);
        const a = one(msg, content);
        const id = a?.getAttribute('data-message-id');
        if (q && id) out.push({q, a, id, gemini: false});
      });
    }
    return out;
  }

  function code(pre) {
    const node = pre.querySelector('code') || pre;
    const lang = node.className.match(/\blanguage-([\w+-]+)/)?.[1] || '';
    const src = node.textContent.replace(/\n$/, '');
    const fence = '`'.repeat(Math.max(3, ...(src.match(/`+/g) || []).map(x => x.length + 1)));
    return fence + lang + '\n' + src + '\n' + fence;
  }

  function table(t) {
    const rows = all(t, 'tr').map(row => all(row, 'th,td').map(cell =>
      text(cell).trim().replaceAll('|', '\\|').replaceAll('\n', '<br>')));
    if (!rows.length) return '';
    rows.splice(1, 0, rows[0].map(() => '---'));
    return rows.map(row => '|' + row.join('|') + '|').join('\n');
  }

  function render(n) {
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeType !== 1 || n.matches('button,svg,script,style,[hidden],[aria-hidden=true],.cdk-visually-hidden')) return '';
    if (n.matches('br')) return '\n';
    // 豆包的表格工具栏和正文表格是兄弟节点。仅排除已识别的工具栏。
    if (n.matches('[class*="table-wrapper-"] > [class*="table-header-"]') &&
        n.parentElement.querySelector('[class*="table-body-"] .mdbox-table-root table')) return '';
    if (n.matches('table')) return table(n);
    if (n.matches('pre')) return code(n);
    if (n.matches('response-element,code-block') && n.querySelector('.code-result-container')) return '';
    if (n.matches('code-block,[class*="code-block-element"]') && one(n, 'pre')) return code(one(n, 'pre'));
    if (n.matches('code')) return '`' + n.textContent + '`';
    if (n.children.length === 0) return n.textContent;
    const parts = Array.from(n.childNodes).map(render).filter(Boolean);
    return parts.join(n.matches('.markdown,ul,ol') ? '\n' : '');
  }

  function extract({q, a, gemini}) {
    const question = gemini ? all(q, '.query-text-line').map(line => line.textContent).join('\n') :
      all(q, block).map(n => {
        // 豆包 innerText 会合并缩进。保留文本节点空白及显式换行。
        function raw(el) {
          if (el.nodeType === 3) return el.textContent;
          if (el.nodeName === 'BR') return '\n';
          return Array.from(el.childNodes).map(raw).join('');
        }
        const value = raw(n);
        return value.replace(/\s/g,'') === text(n).replace(/\s/g,'') && value.split('\n').length === text(n).split('\n').length ? value : text(n);
      }).join('\n');
    const nodes = gemini ? [one(a, '.markdown')] : all(a, block);
    const answer = nodes.map(n => {
      if (gemini) return render(n);
      // 豆包可将正文、代码和末段置于三个并列容器中。
      const blocks = Array.from(n.children);
      if (blocks.length > 1) return blocks.map(render).filter(Boolean).join('\n');
      return blocks.length === 1 && blocks[0].children.length ?
        Array.from(blocks[0].childNodes).map(render).filter(Boolean).join('\n') : render(n);
    }).join('\n').trim();
    if (!question.trim() || !answer) throw Error('缺少问题或正文');
    return {question, answer};
  }

  function unique(rows, id) {
    const matches = rows.filter(row => row.id === id);
    return matches.length === 1 ? matches[0] : null;
  }
  return {pairs, extract, unique};
})();
