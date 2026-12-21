import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import {
  conversation,
  sites,
  emptyHistory,
  add,
  bind,
  groups,
  point,
  same,
  rootKey,
  digest,
  pack,
  packContinue,
  groupForSource,
} from '../src/model.ts';
import { pairs, question } from '../src/read.ts';
import { sendOnce, matchesPrompt, canLeaveReader } from '../src/editor.ts';

const page = (html) => parseHTML('<html><body>' + html + '</body></html>').document;
const source = sites.doubao.home + '123';
const target = sites.gemini.home + '/abc';
const pair = { question: '验证  这个问题', answer: '私有的回答全文'.repeat(1200) };
test('豆包与 Gemini 只允许独立会话地址', () => {
  for (const url of [source, target]) assert.ok(conversation(url));
  for (const url of [
    sites.doubao.home,
    sites.doubao.home + 'local_123',
    sites.gemini.home,
    'http://www.doubao.com/chat/1',
    'https://gemini.google.com.example.com/app/1',
    target + '/a',
    source + '?key=x',
  ])
    assert.equal(conversation(url), false);
});
test('并行检视和接续检视共用原问题，阻止串版、重复入库和全文落盘', async () => {
  const h = emptyHistory(),
    from = await point(source, 'a', pair);
  const question = pack(pair, '查证');
  const row = {
    key: '1',
    parent: null,
    group: rootKey(from),
    from,
    target,
    promptHash: await digest(question),
    title: pair.question,
    time: 1,
  };
  add(h, row);
  assert.throws(() => add(h, { ...row, key: '2' }));
  const result = { question, answer: '检视结论一' };
  const to = await point(target, 'b', result);
  assert.throws(() => bind(h, '1', from));
  bind(h, '1', to);
  const stale = await point(target, 'b', { ...result, answer: '修改后的回答' });
  assert.equal(same(to, stale), false);
  assert.throws(() => bind(h, '1', stale));
  const next = pack(result, '找例外', row);
  assert.ok(
    next.includes(pair.question) && next.includes(result.answer) && !next.includes(pair.answer),
  );
  const child = {
    ...row,
    key: '2',
    parent: '1',
    from: to,
    to: undefined,
    target: source + '4',
    promptHash: await digest(next),
  };
  assert.throws(() => add(h, { ...child, from: stale }));
  add(h, child);
  const third = pack({ question: next, answer: '检视结论二' }, '查证', child);
  assert.ok(third.includes(pair.question) && !third.includes(result.answer));
  add(h, { ...row, key: '3', target: target + '4', to: undefined });
  assert.deepEqual(
    groups(h).map((g) => g.length),
    [3],
  );
  assert.ok(!JSON.stringify(h).includes('私有的回答全文'));
  assert.throws(() => pack({ ...pair, question: 'a\n【待检视回答】\nb' }, '检查'));
});
test('Gemini 同题多轮按容器配对，回显保留多行', () => {
  const turn = (id) =>
    `<div class="conversation-container"><user-query><p class="query-text-line">同  题</p><p class="query-text-line">第二行</p></user-query><model-response><message-content id="${id}"><div class="markdown"><p>${id}</p><button>复制</button><a href="https://example.org/?secret">文献</a><pre><code class="language-js">a  b</code></pre><table><tr><th>列</th></tr><tr><td>值</td></tr></table></div></message-content></model-response></div>`;
  const rows = pairs(page(turn('first') + turn('last')), 'gemini');
  assert.deepEqual(
    rows.map((r) => r.id),
    ['first', 'last'],
  );
  assert.equal(question(rows[1].q, 'gemini'), '同  题\n第二行');
});
test('豆包连续两个回答时拒绝猜测', () => {
  const msg = (type, value) =>
    `<div data-testid="${type}_message"><div data-testid="message_content" data-message-id="a"><div data-testid="message_text_content">${value}</div></div></div>`;
  const html = msg('send', pair.question) + msg('receive', pair.answer);
  assert.equal(pairs(page(html), 'doubao').length, 1);
  assert.equal(pairs(page(html + msg('receive', '其他')), 'doubao').length, 0);
});
test('允许列表和表格格式变化，拦截中段缺失和空白', () => {
  const prompt = pack({ question: '原问', answer: '- 甲\n- 乙\n|丙|丁|\n|---|---|' }, '核对');
  const rich = prompt.replace('- 甲\n- 乙\n|丙|丁|\n|---|---|', '甲\n乙\n丙 丁');
  assert.ok(matchesPrompt(rich, prompt));
  for (const bad of ['', rich.replace('乙', ''), rich.replace('甲', '戊'), rich.slice(0, -1)])
    assert.ok(!matchesPrompt(bad, prompt));
});
test('目标页只点击一次，已有草稿、截断、换页和多按钮均不点击', async () => {
  const prompt = '验证  正文';
  for (const mode of ['ok', 'draft', 'short', 'navigate', 'multiple']) {
    const button = '<button data-testid="send_btn"></button>';
    const doc = page(
      '<div class="ProseMirror" contenteditable="true">' +
        (mode === 'draft' ? '草稿' : '') +
        '</div>' +
        button +
        (mode === 'multiple' ? button : ''),
    );
    globalThis.document = doc;
    globalThis.location = new URL(sites.doubao.home);
    let clicks = 0,
      writes = 0;
    const editor = doc.querySelector('div');
    for (const n of doc.querySelectorAll('div,button')) {
      n.getClientRects = () => [{}];
      n.onclick = () => clicks++;
    }
    editor.focus = () => {
      doc.activeElement = editor;
    };
    globalThis.DataTransfer = class {
      setData(k, v) {
        this.value = v;
      }
    };
    globalThis.ClipboardEvent = class extends doc.defaultView.Event {
      constructor(type, opts) {
        super(type, opts);
        this.clipboardData = opts.clipboardData;
      }
    };
    editor.addEventListener('paste', (event) => {
      const value = event.clipboardData.value;
      writes++;
      const paragraph = doc.createElement('p');
      editor.replaceChildren(paragraph);
      paragraph.textContent = mode === 'short' ? value.slice(0, 2) : value;
      if (mode === 'navigate') globalThis.location = new URL(source);
    });
    const result = sendOnce('doubao', prompt, async () => {});
    if (mode === 'ok') await result;
    else await assert.rejects(result);
    assert.equal(clicks, mode === 'ok' ? 1 : 0, mode);
    assert.equal(writes, mode === 'draft' ? 0 : 1, mode);
  }
  delete globalThis.DataTransfer;
  delete globalThis.ClipboardEvent;
  delete globalThis.location;
  delete globalThis.document;
});

test('自动摘要可随同一条回答更新，接续后固定，过期写入不能覆盖', async () => {
  const h = emptyHistory();
  h.rows.push({ key: '1', target });
  const first = await point(target, 'b', pair);
  const second = await point(target, 'b', { ...pair, answer: '后续文字' });
  bind(h, '1', first, true);
  assert.throws(() => bind(h, '1', { ...second, id: 'other' }, true, first.hash));
  bind(h, '1', second, true, first.hash);
  assert.throws(() => bind(h, '1', first, true, first.hash));
  bind(h, '1', second);
  assert.throws(() => bind(h, '1', first, true, second.hash));
  assert.equal(h.rows[0].to.hash, second.hash);
});

test('标题和编号被转成段落，负号缺失不能放行', () => {
  const p = pack({ question: '测试', answer: '### 1. 段落\n- 结果 -12' }, '确认');
  const rich = p.replace('### 1. 段落\n- ', '段落\n');
  assert.ok(matchesPrompt(rich, p));
  assert.ok(!matchesPrompt(rich.replace('-12', '12'), p));
});

test('多轮接着聊按序拼装、分段校验草稿，并与同会话检视共享分组且可继续检视', async () => {
  const h = emptyHistory();
  const t1Pair = { question: '第一问', answer: '- 要点一\n|列A|列B|\n|---|---|' };
  const t2Pair = { question: '第二问', answer: '结论含【检视要求】字样' };
  const p1 = await point(source, 'm1', t1Pair);
  const p2 = await point(source, 'm2', t2Pair);

  const r1Prompt = pack(t1Pair, '核对');
  add(h, {
    key: 'r1',
    kind: 'review',
    parent: null,
    group: rootKey(p1),
    from: p1,
    target,
    promptHash: await digest(r1Prompt),
    title: t1Pair.question,
    label: '核对事实',
    time: 1,
  });

  const contPrompt = packContinue(
    [
      { index: 1, pair: t1Pair },
      { index: 3, pair: t2Pair },
    ],
    '沿着第二问继续推进',
  );
  assert.ok(
    contPrompt.indexOf('第一问') < contPrompt.indexOf('第二问') &&
      !contPrompt.includes('结论含【检视要求】'),
  );
  assert.throws(() =>
    packContinue([{ index: 1, pair: t1Pair }], '夹带【继续提问】保留分隔符'),
  );
  const richCont = contPrompt.replace('- 要点一\n|列A|列B|\n|---|---|', '要点一\n列A 列B');
  assert.ok(matchesPrompt(richCont, contPrompt));
  assert.ok(!matchesPrompt(richCont.replace('第二问', ''), contPrompt));

  const sharedGroup = groupForSource(h.rows, source, [p1, p2]);
  assert.equal(sharedGroup, rootKey(p1));
  const contTarget = sites.gemini.home + '/cont1';
  const contRow = {
    key: 'r2',
    kind: 'continue',
    parent: null,
    group: sharedGroup,
    from: p2,
    fromTurns: [
      { index: 1, title: '第一问', point: p1 },
      { index: 3, title: '第二问', point: p2 },
    ],
    target: contTarget,
    promptHash: await digest(contPrompt),
    title: t1Pair.question,
    label: '沿着第二问继续推进',
    time: 2,
  };
  add(h, contRow);
  assert.deepEqual(
    groups(h).map((g) => g.length),
    [2],
  );

  const contAnswer = { question: contPrompt, answer: '新模型的续聊回答' };
  const contTo = await point(contTarget, 'g1', contAnswer);
  bind(h, 'r2', contTo);
  const reviewAfterCont = pack(contAnswer, '核对续聊结论', h.rows[1]);
  assert.ok(
    reviewAfterCont.includes('沿着第二问继续推进') &&
      reviewAfterCont.includes('新模型的续聊回答') &&
      !reviewAfterCont.includes('要点一'),
  );
});

test('豆包真实流式 div 中止按钮与加载态均阻止阅读页切走', () => {
  const doc = page(
    '<div class="ProseMirror" contenteditable="true"></div>' +
      '<div data-testid="chat_input_local_break_button"></div>',
  );
  globalThis.document = doc;
  const editor = doc.querySelector('.ProseMirror');
  const breakDiv = doc.querySelector('[data-testid="chat_input_local_break_button"]');
  editor.getClientRects = () => [{}];
  breakDiv.getClientRects = () => [];
  assert.equal(canLeaveReader('doubao'), true);
  breakDiv.getClientRects = () => [{}];
  assert.equal(canLeaveReader('doubao'), false);
  delete globalThis.document;
});

test('豆包虚拟列表按原行号识别问答，跳过跨缺口的末尾回答和半轮', () => {
  const row = (index, role, id) =>
    `<div class="v_list_row" style="--cls: r-${index}-0_block_${id}"><div data-testid="${role}_message"><div data-testid="message_content" data-message-id="${id}"></div></div></div>`;
  const doc = page(
    row(1, 'receive', 'a') +
    row(4, 'send', 'b') + row(5, 'receive', 'c') +
    row(8, 'send', 'd') + row(13, 'receive', 'e')
  );
  assert.deepEqual(pairs(doc, 'doubao').map((r) => [r.id, r.index]), [['c', 3]]);
  const gap = page(row(8, 'send', 'q') + row(9, 'receive', 'a') + row(13, 'receive', 'last'));
  assert.deepEqual(pairs(gap, 'doubao').map((r) => [r.id, r.index]), [['a', 5]]);
});
