import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { conversation, pack, sites, targetHome, targets, siteOf } from '../src/model.ts';
import { pairs, question, questions } from '../src/read.ts';
import { matchesPrompt, sendOnce } from '../src/editor.ts';

const page = (html) => parseHTML('<html><body>' + html + '</body></html>').document;
const code = '```text\n17+25=42\n```';
const prompt = pack(
  {
    question: 'R50 排版测试，17 加 25 等于多少？',
    answer: '- 甲：17\n- 乙：25\n\n| 项 | 值 |\n| --- | --- |\n| 合计 | 42 |\n\n' + code,
  },
  '第一行写 R50=计算结果。再用两项列表、含两行数据的 Markdown 表格和一个 text 代码块核对，不用额外解释。'
);
const echo = prompt.replace(code, '\n17+25=42\n');

test('四站只允许跨厂商目标，新站限普通会话路径', () => {
  const id = '00000000-0000-0000-0000-000000000001';
  for (const [site, path] of [
    ['chatgpt', 'c/'],
    ['deepseek', 'a/chat/s/'],
  ]) {
    const url = sites[site].home + path + id;
    assert.equal(siteOf(url), site);
    assert.ok(conversation(url));
    for (const bad of [
      url + '/x',
      url + '?share=1',
      sites[site].home,
      sites[site].home + 'share/' + id,
      sites[site].home + path + 'local_1',
    ])
      assert.ok(!conversation(bad));
  }
  for (const source of Object.keys(sites)) {
    assert.equal(targets(source).length, 3);
    for (const dest of targets(source)) assert.equal(targetHome(source, dest), sites[dest].home);
    for (const bad of [source, undefined, 'other']) assert.throws(() => targetHome(source, bad));
  }
});

test('ChatGPT 仅接受主对话内同轮的唯一完整回答，比较弹窗、流式和重复标识不挂入口', () => {
  const final =
    '<div data-turn-response="answer"><div data-chatgpt-assistant-response data-final-response><div data-response-body="a">回答</div></div></div>';
  const turn = `<div data-turn-key="q"><div data-accepted-prompt-id="q">问题</div><div data-talvt-turn-state="complete"></div>${final}</div>`;
  const doc = page(
    `<div role="dialog">${turn}</div><main>${turn}<div role="dialog">${turn}</div></main>`
  );
  const list = pairs(doc, 'chatgpt');
  assert.deepEqual(
    list.map((r) => r.id),
    ['a']
  );
  assert.equal(question(list[0].q, 'chatgpt'), '问题');
  assert.deepEqual(questions(doc, 'chatgpt'), [list[0].q]);
  for (const html of [
    turn.replace('complete', 'streaming'),
    turn.replace(final, ''),
    turn.replace(final, final + final),
    turn.replace('data-final-response', ''),
    turn.replace('data-turn-key="q"', 'data-turn-key="x"'),
    turn + turn,
  ]) {
    assert.equal(pairs(page('<main>' + html + '</main>'), 'chatgpt').length, 0);
  }
});

test('ChatGPT 发送后允许代码围栏折叠，仍需核对代码内容', () => {
  assert.equal(prompt.length, 205);
  assert.equal(echo.length, 195);
  assert.ok(matchesPrompt(echo, prompt));
  assert.ok(!matchesPrompt(echo.replace('17+25=42', '17+25=43'), prompt));
});

test('DeepSeek → ChatGPT 长问题回显仅去掉折叠控件，仍校验平方表末行', () => {
  const squares = Array.from({ length: 20 }, (_, i) => `${i + 1}^2=${(i + 1) ** 2}`).join('\n');
  const expected = pack(
    {
      question: 'D53 继续计算。请把上一轮的合计数加 8。第一行写 D53=结果，用数字代替“结果”。\n附一段 text 代码块，逐行列出 1 到 20 的平方，每行一个等式。',
      answer: 'D53=50\n\n```text\n' + squares + '\n```',
    },
    '核对代码块最后一行的计算结果。只回复一行 G54=数字，不加其他内容。'
  );
  const shown = expected.replace('```text', '').replace('```', '');
  assert.equal(expected.length, 344);
  assert.equal(shown.length, 334);
  const doc = page(
    '<div data-accepted-prompt-id="q"><div data-user-message-bubble><span data-search-result-target></span><button>显示更多</button></div></div>'
  );
  const q = doc.querySelector('[data-accepted-prompt-id]');
  const body = q.querySelector('[data-search-result-target]');
  body.textContent = shown;
  assert.ok(!matchesPrompt(q.innerText, expected));
  for (const label of ['显示更多', '收起']) {
    q.querySelector('button').textContent = label;
    assert.ok(matchesPrompt(question(q, 'chatgpt'), expected));
  }
  body.textContent = shown.replace('20^2=400', '20^2=401');
  assert.ok(!matchesPrompt(question(q, 'chatgpt'), expected));
});

test('ChatGPT 发送前拒绝草稿、非空会话、附件、弹窗、歧义按钮和粘贴时丢失围栏', async (t) => {
  t.after(() => {
    for (const key of ['document', 'location', 'DataTransfer', 'ClipboardEvent'])
      delete globalThis[key];
  });
  const button = '<button type="submit" aria-label="发送"></button>';
  for (const mode of ['draft', 'existing', 'attachment', 'dialog', 'multiple', 'changed', 'stop']) {
    const before =
      {
        existing: '<main><div data-turn-key="q"></div></main>',
        attachment: '<div data-testid="attachment"></div>',
        dialog: '<div role="dialog"></div>',
        stop: '<button aria-label="停止"></button>',
      }[mode] ?? '';
    const doc = page(
      `${before}<form><div role="textbox" contenteditable="true" class="ProseMirror">${
        mode === 'draft' ? '已有草稿' : ''
      }</div>${button}${mode === 'multiple' ? button : ''}</form>`
    );
    globalThis.document = doc;
    globalThis.location = new URL(sites.chatgpt.home);
    const editor = doc.querySelector('.ProseMirror');
    let writes = 0,
      clicks = 0;
    for (const n of doc.querySelectorAll('div,button')) {
      n.getClientRects = () => [{}];
      if (n.matches('button')) {
        n.form = n.closest('form');
        n.onclick = () => clicks++;
      }
    }
    editor.focus = () => {
      doc.activeElement = editor;
    };
    globalThis.DataTransfer = class {
      setData() {}
    };
    globalThis.ClipboardEvent = doc.defaultView.Event;
    editor.addEventListener('paste', () => {
      writes++;
      editor.innerHTML =
        '<p>' + (mode === 'changed' ? echo : prompt).replaceAll('\n', '<br>') + '</p>';
    });
    await assert.rejects(
      sendOnce('chatgpt', prompt, async () => {}),
      mode === 'multiple' ? /发送按钮/ : mode === 'changed' ? /草稿内容/ : /未发送/
    );
    assert.equal(writes, ['multiple', 'changed'].includes(mode) ? 1 : 0, mode);
    assert.equal(clicks, 0, mode);
  }
});
