function compare(text, cases) {
  const value = text.replace(/\r\n?/g, '\n');
  for (const [i, {expected, first, middle, last}] of cases.entries()) {
    if (!value.includes(first)) continue;
    const mode = value === expected ? 'EXACT' :
      value.trim() === expected ? 'EDGE' :
      value.replace(/\s/g, '') === expected.replace(/\s/g, '') ? 'SPACE' : 'DIFF';
    const lines = value.split('\n').map(s => s.trim()).filter(Boolean);
    const structure = lines.map(s => {
      if (s === first) return '首';
      if (s === last) return '末';
      if (s.startsWith('|')) return '表';
      if (/^```python$/i.test(s)) return 'Py';
      if (s === '```') return '围';
      if (s === 'print("海棠")') return '代码';
      if (/^python$/i.test(s)) return '语言';
      return '?' + s.length;
    }).join('/').slice(0,160);
    // 只用于已知固定题，不按数字截取真实用户回答。
    const index = value.search(new RegExp('^' + first + '[ \t]*$', 'm'));
    const prefix = index < 0 ? '' : value.slice(0, index);
    const body = index < 0 ? '' : value.slice(index);
    const compact = s => s.replace(/\s/g, '');
    const markdown = s => s.split('\n').filter(line => line.trim()).map(line =>
      line.startsWith('|') ? line.replace(/ /g, '') : line.replace(/^```Python$/, '```python')).join('\n');
    const status = index < 0 ? 'NA' : body === expected ? 'EXACT' :
      markdown(body) === expected ? 'LAYOUT' : compact(body) === compact(expected) ? 'SPACE' : 'DIFF';
    const result = [first, middle, last].every(n => prefix.includes(n));
    const cube = /(?:\*\*\s*3|pow\([^)]*,\s*3\))/.test(prefix);
    return '题' + (i + 1) + ' ' + mode + ' 字符数=' + value.length +
      ' 行数=' + value.split('\n').length + ' 首中末=' +
      [first, middle, last].map(t => Number(value.includes(t))).join('') +
      ' 表格行=' + value.split('\n').filter(s => s.trim().startsWith('|')).length +
      ' 代码=' + value.includes('```python\nprint("海棠")\n```') +
      ' 语句=' + value.includes('print("海棠")') +
      ' 空白行=' + (value.split('\n').length - lines.length) +
      ' 非空行=' + structure +
      ' 前缀长=' + index + ' 立方运算=' + cube + ' 前缀三数=' + result +
      ' 正文=' + status + ' 输出标签=' + /(?:text|output|result|输出|结果)/i.test(prefix);
  }
  return '未识别合成样本';
}
if (typeof document === 'undefined') module.exports = compare;
else {
  const box = document.querySelector('textarea');
  const output = document.querySelector('output');
  let count = 0;
  box.addEventListener('beforeinput', event => event.preventDefault());
  box.addEventListener('paste', event => {
    event.preventDefault();
    const result = compare(event.clipboardData.getData('text/plain'), window.__relayValidationChecks.cases);
    output.textContent = '采样' + ++count + ' ' + result;
    document.title = '方案 C · 复制校验 · ' + count;
  });
  output.textContent = '等待粘贴 · 就绪';
}
