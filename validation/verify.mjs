import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto, createHash } from 'node:crypto';
import vm from 'node:vm';

const read = name => readFileSync(new URL('./relay-probe/' + name, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const scripts = manifest.content_scripts[0].js;
const context = vm.createContext({ window: {}, TextDecoder, atob });
vm.runInContext(read(scripts[0]), context);
const { providers, cases, inspect, decoded } = context.window.__relayValidationChecks;
for (const site of manifest.content_scripts[0].matches) {
  assert.ok(providers[new URL(site).hostname]?.selector, '缺少站点配置 ' + site);
}
for (const file of scripts) new vm.Script(read(file), { filename: file });

if (process.argv[2] === 'prompt') {
  const item = cases[Number(process.argv[3]) - 1];
  if (!item) throw new Error('用法：node validation/verify.mjs prompt 1（或 2、3）');
  console.log(item.prompt);
} else {
  for (const [i, { expected, prompt, first, middle, last }] of cases.entries()) {
    const result = new Map();
    const mark = (key, value) => result.set(key, value);
    for (const word of [first, middle, last]) assert.ok(!prompt.includes(word));
    inspect(JSON.stringify({ prompt }), 'JSON', mark);
    assert.equal(result.size, 0);
    inspect(JSON.stringify([[JSON.stringify([expected])]]), 'JSON', mark);
    assert.equal(result.get('JSON' + (i + 1)), 'EXACT');
    const pieces = [expected.slice(0, 9), expected.slice(9)];
    inspect(pieces.map(text => 'data: ' + JSON.stringify({ text })).join('\r\n'), 'SSE', mark);
    assert.equal(result.get('JOIN' + (i + 1)), 'EXACT');
    decoded(JSON.stringify(expected), mark);
    assert.equal(result.get('ESC' + (i + 1)), 'EXACT');
    decoded(expected.replace('海棠', '牡丹'), mark);
    assert.equal(result.get('B64' + (i + 1)), '101');
    decoded(expected.replace('|A|', '| A |'), mark);
    assert.equal(result.get('B64' + (i + 1)), 'SPACE');
    decoded(expected.slice(0, -6), mark);
    assert.equal(result.get('B64' + (i + 1)), '110');
  }
  console.log('三组样本通过：提示回显、嵌套 JSON、SSE 拼接、转义、中文差异、空白差异、截断。');
}

// 用模拟页面跑实际监听入口，验证分片、编码对齐和原页面消费响应的行为。
async function replay(hostname) {
  let button, panel, tick;
  const location = { hostname, href: 'https://' + hostname + '/' };
  const document = {
    addEventListener: (_, ready) => ready(),
    createElement: () => ({
      style: {},
      attachShadow: () => ({ append(start, reload, output) { button = start; panel = output; } }),
    }),
    body: { append() {} },
    querySelectorAll: () => [],
  };
  const { expected } = cases[0];
  class XHR extends EventTarget {
    open() {}
    send() {
      this.status = 200;
      this.responseType = 'text';
      const encoded = Buffer.from('r_123456789abc ' + expected).toString('base64');
      const line = JSON.stringify([[encoded]]) + '\n';
      this.responseText = '';
      for (let i = 0; i < line.length; i += 7) {
        this.responseText += line.slice(i, i + 7);
        this.dispatchEvent(new Event('progress'));
      }
      this.dispatchEvent(new Event('abort'));
      this.dispatchEvent(new Event('loadend'));
    }
  }
  const body = 'event: delta\ndata: ' + JSON.stringify({ text: expected }) + '\n\nevent: SSE_REPLY_END\ndata: {}\n';
  const window = { fetch: async () => new Response(body) };
  const page = vm.createContext({
    window, location, document, sessionStorage: { getItem: () => null },
    XMLHttpRequest: XHR, performance, TextDecoder, TextEncoder, crypto: webcrypto, URL, atob,
    setInterval(fn) { tick = fn; }, clearInterval() {},
  });
  for (const script of scripts) vm.runInContext(read(script), page);
  button.onclick({ isTrusted: true });
  const xhr = new XHR();
  xhr.open('POST', '/processSession');
  xhr.send();
  tick();
  assert.match(panel.textContent, /B641=EXACT/);
  assert.match(panel.textContent, /abort/);
  const response = await window.fetch('/completion');
  assert.equal(await response.text(), body);
  for (let i = 0; i < 20 && !panel.textContent.includes('EOF'); i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.match(panel.textContent, /SSE1=EXACT/);
  assert.match(panel.textContent, /last=SSE_REPLY_END/);
  assert.match(panel.textContent, /path1=.{0,20}\/text CN,print/);
  const tag = createHash('sha256').update('r_123456789abc').digest().readUInt32BE().toString(16);
  for (let i = 0; i < 50 && !panel.textContent.includes(tag); i++) {
    await new Promise(resolve => setTimeout(resolve, 2));
    tick();
  }
  assert.ok(panel.textContent.includes('xhr1:r1=' + tag));
  assert.ok(!panel.textContent.includes('123456789abc'));
  assert.ok(!panel.textContent.includes('海棠'));
}
if (process.argv[2] !== 'prompt') {
  const fields = new Map();
  const stream = ['海', '棠'].map((part, i) => 'event: CHUNK\ndata: ' +
    JSON.stringify({ patch: JSON.stringify({ code: part, text: i ? cases[0].last : cases[0].first }) })
  ).join('\n\n');
  context.window.__relayValidationChecks.traceFields(stream, (key, value) => fields.set(key, value));
  assert.equal(fields.get('path1'), 'CHUNK /patch/code CN');
  assert.equal(fields.get('path2'), 'CHUNK /patch/text ' + cases[0].first + ',' + cases[0].last);
  for (const hostname of Object.keys(providers)) await replay(hostname);
  console.log('模拟页面通过：实际清单加载顺序、跨段 Base64、XHR abort、Fetch 副本、SSE 尾事件、跨段字段定位、标识摘要。');
}
