import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { pairs, questions, rendered } from '../src/read.ts';
import { blank, sendOnce, canLeaveReader } from '../src/editor.ts';
import { sites } from '../src/model.ts';

const doc = (html) => parseHTML('<html><body>' + html + '</body></html>').document;
const controls =
  '<div><div role="button" class="ds-button--icon"><span class="ds-cross-fade"></span></div></div>';
const question = (id) =>
  `<div data-virtual-list-item-key="${id}"><div class="ds-message"><div class="ds-collapsible-text"><span>问题</span></div></div>${controls}</div>`;
const answer = (id, actions = controls) =>
  `<div data-virtual-list-item-key="${id}"><div class="ds-message"><p>思考中</p><div class="ds-assistant-message-main-content">答案<div class="md-code-block-banner-wrap">复制</div></div></div>${actions}</div>`;
const page = (html) => doc('<div class="ds-virtual-list-visible-items">' + html + '</div>');

test('DeepSeek 只绑定转正的相邻回答，跳过跨屏缺口、歧义入口与重复 ID', () => {
  for (const q of [-4, -2, 3]) {
    const d = page(question(q) + answer(4));
    const rows = pairs(d, 'deepseek');
    assert.deepEqual(
      rows.map((r) => [r.index, r.id]),
      [[2, '4']]
    );
    assert.deepEqual(questions(d, 'deepseek'), [rows[0].q]);
    assert.deepEqual(rendered(rows[0]), { question: '问题', answer: '答案' });
  }
  for (const html of [
    question(-2) + answer(-3),
    question(1) + answer(4),
    question(1) + answer(2, ''),
    question(1) + answer(2, controls + controls),
    (question(1) + answer(2)).repeat(2),
  ]) {
    assert.equal(pairs(page(html), 'deepseek').length, 0);
  }
});

test('ChatGPT 虚拟列表保留占位时仍按原序号，摘要忽略代码工具栏', () => {
  const d = doc(
    '<main><div data-virtualized-turn></div><div data-virtualized-turn><div data-turn-key="q"><div data-accepted-prompt-id="q">问题</div><div data-talvt-turn-state="complete"></div><div data-turn-response="answer"><div data-chatgpt-assistant-response data-final-response><div data-response-body="a"><div data-markdown-copy="exclude">已复制</div>正文</div></div></div></div></div></main>'
  );
  const [row] = pairs(d, 'chatgpt');
  assert.equal(row.index, 2);
  assert.equal(rendered(row).answer, '正文');
});

test('DeepSeek 阅读页与投递保护覆盖 textarea.value、加载态、停止、弹窗及非空页面', async (t) => {
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
  });
  for (const state of [
    'empty',
    'draft',
    'pending',
    'stop',
    'dialog',
    'existing',
    'multiple',
    'attachment',
  ]) {
    const icon =
      state === 'pending'
        ? '<div class="ds-loading"></div>'
        : `<svg viewBox="0 0 16 16"><path d="${
            state === 'stop' ? 'M0' : 'M8.3125 0.980206'
          }"></path></svg>`;
    const button = `<div class="ds-button--primary ds-button--circle ds-button--disabled" role="button">${icon}</div>`;
    const d = doc(
      `<div><textarea class="ds-scroll-area" placeholder="给 DeepSeek 发送消息 "></textarea>${button}${
        state === 'multiple' ? button : ''
      }</div>`
    );
    globalThis.document = d;
    globalThis.location = new URL(sites.deepseek.home);
    if (state === 'dialog') d.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>');
    if (state === 'existing') d.body.insertAdjacentHTML('beforeend', question(1));
    if (state === 'attachment')
      d.body.insertAdjacentHTML('beforeend', '<div data-testid="attachment"></div>');
    for (const node of d.querySelectorAll('*')) node.getClientRects = () => [{}];
    const e = d.querySelector('textarea');
    Object.defineProperty(e, 'value', { value: state === 'draft' ? '保留我' : '' });
    if (state === 'existing') assert.equal(blank('deepseek'), false);
    else assert.equal(canLeaveReader('deepseek'), state === 'empty', state);
    if (state === 'empty') continue;
    e.focus = () => {
      d.activeElement = e;
    };
    let writes = 0;
    for (const ev of ['paste', 'input']) e.addEventListener(ev, () => writes++);
    await assert.rejects(
      sendOnce('deepseek', '不应投递', async () => {}),
      /未发送/
    );
    assert.equal(writes, 0, state);
  }
});

test('DeepSeek 超长文本直接通过单次 input 填写，不触发 paste 转附件', async (t) => {
  t.after(() => {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.HTMLTextAreaElement;
    delete globalThis.InputEvent;
  });
  const d = doc(
    '<div><textarea class="ds-scroll-area" placeholder="给 DeepSeek 发送消息 "></textarea><div class="ds-button--primary ds-button--circle ds-button--disabled" role="button"><svg viewBox="0 0 16 16"><path d="M8.3125 0.980206"></path></svg></div></div>'
  );
  globalThis.document = d;
  globalThis.location = new URL(sites.deepseek.home);
  const e = d.querySelector('textarea');
  const btn = d.querySelector('[role=button]');
  globalThis.HTMLTextAreaElement = e.constructor;
  globalThis.InputEvent = d.defaultView.Event;
  for (const node of d.querySelectorAll('*')) node.getClientRects = () => [{}];
  e.focus = () => {
    d.activeElement = e;
  };
  let pastes = 0,
    inputs = 0,
    clicks = 0;
  e.addEventListener('paste', (ev) => {
    pastes++;
    ev.preventDefault();
  });
  e.addEventListener('input', () => {
    inputs++;
    btn.classList.toggle('ds-button--disabled', !e.value);
  });
  btn.addEventListener('click', () => clicks++);
  const longPrompt = '长文本校验：' + '测试段落。'.repeat(500);
  assert.ok(longPrompt.length > 2000);
  await sendOnce('deepseek', longPrompt, async () => {});
  assert.equal(pastes, 0);
  assert.equal(inputs, 1);
  assert.equal(clicks, 1);
  assert.equal(e.value, longPrompt);
});
