// 仅用固定的自造样本做比对。由 manifest 在 probe.js 之前加载。
(() => {
  const providers = {
    'gemini.google.com': { selector: 'model-response', hosts: ['google.com', 'googleapis.com'] },
    'www.doubao.com': { selector: '[data-testid="receive_message"]', hosts: ['doubao.com'] },
  };
  const examples = [[47, 53, 59], [61, 67, 71], [73, 79, 83]];
  const cases = examples.map(numbers => {
    const [first, middle, last] = numbers.map(n => String(n ** 3));
    const expected = [first, '|key|value|', '|---|---|', '|A|' + middle + '|',
      '```python', 'print("海棠")', '```', last].join('\n');
    const template = expected.replace(first, 'X').replace(middle, 'Y').replace(last, 'Z');
    const prompt = '将模板中 X、Y、Z 分别替换为 ' + numbers.join('、') +
      ' 各自的三次方（十进制无逗号）。严格逐行输出，保留原始 Markdown，不加外层围栏、解释或空行。模板如下：\n' + template;
    return { first, middle, last, expected, prompt };
  });

  function scan(text, label, mark) {
    if (!text) return;
    for (const [index, item] of cases.entries()) {
      if (!text.includes(item.first)) continue;
      const start = text.indexOf(item.first);
      const end = text.indexOf(item.last, start);
      const body = text.slice(start, end < 0 ? start + 256 : end + item.last.length);
      const flags = [item.middle, '海棠', item.last].map(word => Number(body.includes(word))).join('');
      const match = text.includes(item.expected) ? 'EXACT' :
        body.replace(/\s/g, '') === item.expected.replace(/\s/g, '') ? 'SPACE' : flags;
      mark(label + (index + 1), match);
    }
  }

  function inspect(body, mode, mark) {
    const fields = new Map();
    function visit(value, path, depth) {
      if (depth > 24 || value == null) return;
      if (typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) visit(child, path + '/' + key, depth + 1);
      } else if (typeof value === 'string') {
        if (/^\s*[[{]/.test(value)) {
          try {
            visit(JSON.parse(value), path, depth + 1);
            return;
          } catch { /* Markdown 等普通文本 */ }
        }
        scan(value, mode, mark);
        if (mode === 'SSE') fields.set(path, (fields.get(path) || '') + value);
      }
    }
    for (const line of body.split(/\r?\n/)) {
      const data = line.replace(/^data:\s*/, '');
      if (!/^[{[]/.test(data)) continue;
      try { visit(JSON.parse(data), '', 0); } catch { /* 非 JSON 或未完整接收 */ }
    }
    for (const value of fields.values()) scan(value, 'JOIN', mark);
  }

  function decoded(text, mark) {
    // 字节中可能混合二进制头部和文本。区分原始 UTF-8 与解转义后的匹配。
    scan(text, 'B64', mark);
    for (let i = 0; i < 2 && text.includes('\\'); i++) {
      text = text.replace(/\\(u[0-9a-fA-F]{4}|["\\/bfnrt])/g, token => JSON.parse('"' + token + '"'));
      scan(text, 'ESC', mark);
    }
  }
  function traceFields(body, note) {
    let event = '';
    const groups = new Map();
    function collect(value, path, depth) {
      if (depth > 20) return;
      if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
          const name = /^[a-z_]{1,32}$/i.test(key) ? key : '*';
          collect(child, path + '/' + name, depth + 1);
        }
      } else if (typeof value === 'string') {
        if (/^\s*[[{]/.test(value)) {
          try {
            collect(JSON.parse(value), path, depth + 1);
            return;
          } catch { /* 可能为分段的 Markdown */ }
        }
        if (!groups.has(path)) groups.set(path, { parts: [], events: new Set() });
        const group = groups.get(path);
        group.parts.push(value);
        group.events.add(event);
      }
    }
    for (const line of body.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim().replace(/[^A-Z_]/g, '').slice(0, 30);
      if (!line.startsWith('data:')) continue;
      try { collect(JSON.parse(line.slice(5)), '', 0); } catch { /* 非 JSON */ }
    }
    let n = 0;
    for (const [path, { parts, events }] of groups) {
      const joined = parts.join('');
      const flags = ['海棠', 'print', ...cases.flatMap(c => [c.first, c.middle, c.last])]
        .filter(word => joined.includes(word));
      if (flags.length && n < 8) note('path' + ++n, [...events].join(',') + ' ' + path.slice(-95) + ' ' + flags.map(word => word === '海棠' ? 'CN' : word).join(','));
    }
  }

  const checks = { providers, cases, inspect, scan, decoded, traceFields };
  if (typeof module !== 'undefined' && module.exports && typeof window === 'undefined') module.exports = checks;
  else window.__relayValidationChecks = checks;
})();
