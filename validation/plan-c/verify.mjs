import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const ctx = vm.createContext({ window: {}, module: {} });
for (const path of ['../relay-probe/checks.js', 'compare.js']) {
  vm.runInContext(readFileSync(new URL(path, import.meta.url), 'utf8'), ctx);
}
const {cases} = ctx.window.__relayValidationChecks;
if (process.argv[2] === 'sample') {
  const item = cases[Number(process.argv[3]) - 1];
  if (!item) throw new Error('用法：node validation/plan-c/verify.mjs sample 3');
  process.stdout.write(item.expected);
} else verify();

function verify() {
  const check = text => ctx.module.exports(text, cases);
  for (const {expected, prompt} of cases) {
    assert.match(check(expected.replaceAll('\n','\r\n')), /EXACT .*首中末=111 表格行=3 代码=true/);
    assert.match(check(expected+'\n'), /EDGE/);
    assert.match(check(expected.replace('print', '  print')), /SPACE/);
    assert.match(check(expected.slice(0,-6)), /DIFF .*首中末=110/);
    assert.match(check('前缀'+expected), /DIFF/);
    assert.match(check(expected.replace('print', '\nprint')), /语句=true 空白行=1 非空行=首\/表\/表\/表\/Py\/代码\/围\/末/);
    const prefix = '```python\nprint(73**3)\n```\n' + expected.match(/\d{6}/g).join(' ') + '\n';
    assert.match(check(prefix + expected), /立方运算=true 前缀三数=true 正文=EXACT/);
    assert.match(check(expected.replace('print', '\nprint')), /正文=LAYOUT/);
    assert.match(check(expected.replace('print', '  print')), /正文=SPACE/);
    assert.match(check(prefix), /正文=NA/);
    assert.match(check(prompt), /未识别/);
  }
  console.log('三组复制样本各 11 项通过');
}
