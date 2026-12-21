// 用真实 MV3 构建产物和模拟的 Chrome API 检查跨页面协议，无网络请求。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { reviewPresets, continuePresets } from '../src/prompts.ts';
import { languageKey, translate } from '../src/i18n.ts';
import { digest, historyKey, point, sites, pack, packContinue } from '../src/model.ts';

const read = (file) => readFile(new URL('../.output/chrome-mv3/' + file, import.meta.url), 'utf8');
const manifest = JSON.parse(await read('manifest.json'));
assert.equal(manifest.default_locale, 'en');
for (const locale of ['en', 'zh_CN']) {
  const messages = JSON.parse(await read('_locales/' + locale + '/messages.json'));
  const name = locale === 'zh_CN' ? '阿咕邮局 · OwlPost' : 'OwlPost';
  assert.equal(messages.appName.message, name);
  assert.equal(translate(locale === 'zh_CN' ? 'zh-CN' : 'en', '阿咕邮局 · OwlPost'), name);
  assert.ok(messages.openPanel.message.includes(name));
  assert.ok(messages.appDescription.message.length <= 132);
  for (const field of [manifest.name, manifest.description, manifest.action.default_title]) {
    const key = field.match(/^__MSG_(\w+)__$/)?.[1];
    assert.ok(messages[key]?.message, '缺少清单翻译 ' + locale + ' / ' + field);
    assert.equal(/\p{Script=Han}/u.test(messages[key].message), locale === 'zh_CN');
  }
}
const panelHtml = await read('sidepanel.html');
assert.match(panelHtml, /<title>阿咕邮局 · OwlPost<\/title>/);
const cssPath = panelHtml.match(/href="\/?([^"]+\.css)"/)?.[1];
assert.ok(cssPath, '缺少侧栏样式文件');
const css = await read(cssPath);
assert.doesNotMatch(css, /\banchors-visible\b/);
assert.match(css, /position-visibility:\s*anchor-visible\b/);
assert.deepEqual(manifest.permissions.sort(), ['sidePanel', 'storage']);
assert.deepEqual(manifest.host_permissions.sort(), [
  'https://chat.deepseek.com/*',
  'https://chatgpt.com/*',
  'https://gemini.google.com/*',
  'https://www.doubao.com/*',
]);
assert.equal(manifest.content_scripts.length, 2);
assert.equal(manifest.content_scripts.filter((c) => c.world === 'MAIN').length, 1);
for (const c of manifest.content_scripts)
  assert.deepEqual(c.matches.sort(), manifest.host_permissions);
assert.deepEqual(manifest.content_scripts[0].matches.sort(), manifest.host_permissions);
const code = await read(manifest.background.service_worker);
const script = (await Promise.all(manifest.content_scripts.map((c) => read(c.js[0])))).join('');
assert.doesNotMatch(code + script, /CHECKEND|LONGEND42|ai-relay-quotas/);
assert.match(script, /再看一眼/);
const storage = {},
  notifications = [],
  jobs = [];
const panel = { url: 'chrome-extension://test/sidepanel.html' };
const sender = (url) => ({ url, frameId: 0, tab: { id: 1 } });
let current, listener;
const chrome = {
  runtime: {
    getURL: (path) => 'chrome-extension://test' + path,
    sendMessage: async (data) => {
      notifications.push([data, storage[historyKey]?.rows.length]);
      throw Error('模拟侧栏未打开');
    },
    onMessage: { addListener: (fn) => (listener = fn) },
  },
  storage: {
    session: { get: async () => ({}), set: async () => {} },
    local: {
      get: async () => structuredClone(storage),
      set: async (data) => Object.assign(storage, structuredClone(data)),
    },
  },
  sidePanel: { setPanelBehavior: () => {} },
  tabs: {
    query: async () => [],
    create: async ({ url }) => ({ url, id: 2 }),
    sendMessage: async (id, data) => {
      if (data.type === 'current') return current;
      if (data.type === 'ready') return true;
      jobs.push(structuredClone(data));
      return true;
    },
  },
};
function start() {
  runInNewContext(code, {
    chrome,
    crypto,
    URL,
    TextEncoder,
    console,
    setTimeout: (fn, delay) => {
      if (delay < 8000) queueMicrotask(fn);
    },
  });
}
async function call(data, who = panel) {
  const response = await new Promise((resolve) => listener(data, who, resolve));
  assert.ok(response.ok, response.error);
  return response.value;
}
start();
const source = sites.doubao.home + 'test',
  target = sites.gemini.home + '/result';
const pair = { question: '可以吗？', answer: '不要保存这段回答' };
const from = await point(source, 'a', pair);
const review = { type: 'review', targetSite: 'gemini', from, pair, parent: null, focus: '查证' };
current = target;
await assert.rejects(call(review, sender(source)), /切换/);
assert.equal(jobs.length, 0);
current = source;
for (const targetSite of [undefined, 'doubao', 'evil']) {
  await assert.rejects(call({ ...review, targetSite }, sender(source)), /目标厂商/);
}
assert.equal(jobs.length, 0);
await call(review, sender(source));
assert.equal(jobs.length, 1);
const { record, prompt } = jobs[0];
assert.equal(prompt, pack(pair, review.focus));
assert.equal(storage[historyKey], undefined);
current = target;
await call({ type: 'record', row: { ...record, target } }, sender(target));
assert.deepEqual(notifications, [['relay:history-updated', 1]]);
const to = await point(target, 'b', { question: prompt, answer: '另一段结论' });
await call(
  { type: 'bind', key: record.key, point: to, promptHash: record.promptHash },
  sender(target)
);
start();
await call({ type: 'jump', key: record.key, side: 'to', windowId: 1 });
assert.deepEqual(jobs.at(-1).record.to, to);
assert.doesNotMatch(JSON.stringify(storage), /不要保存这段回答|另一段结论/);
const group = record.group;
await Promise.all([call({ type: 'pin', group }), call({ type: 'motion' })]);
assert.equal(storage[historyKey].motion, false);
const token = await call({ type: 'delete', group });
assert.equal(storage[historyKey].rows.length, 0);
await call({ type: 'undo', token });
assert.deepEqual(storage[historyKey].pins, [group]);
assert.equal(storage[historyKey].rows.length, 1);

// 验证书签独立增删改查、置顶、跳转与撤销，不计入检视记录且不落盘全文。
current = source;
const bmKey = await call(
  { type: 'bookmarkAdd', point: from, title: '收藏的问题标题', note: '关键换算公式' },
  sender(source),
);
const bmKeyDup = await call(
  { type: 'bookmarkAdd', point: from, title: '更新后的收藏标题', note: '更新备注' },
  sender(source),
);
assert.equal(bmKeyDup, bmKey);
assert.equal(storage[historyKey].bookmarks.length, 1);
assert.equal(storage[historyKey].rows.length, 1);
await call(
  { type: 'bookmarkUpdate', key: bmKey, title: '侧栏改名书签', note: '精简备注' },
  panel,
);
await call({ type: 'bookmarkPin', key: bmKey }, panel);
assert.equal(storage[historyKey].bookmarks[0].pinned, true);
await call({ type: 'bookmarkJump', key: bmKey, windowId: 1 }, panel);
assert.equal(jobs.at(-1).type, 'locateBookmark');
assert.equal(jobs.at(-1).bookmark.title, '侧栏改名书签');
const bmUndo = await call({ type: 'bookmarkDelete', key: bmKey }, panel);
assert.equal(storage[historyKey].bookmarks.length, 0);
await call({ type: 'undo', token: bmUndo }, panel);
assert.equal(storage[historyKey].bookmarks.length, 1);

// 验证多轮跨厂商接着聊自动归入同一会话分组，并支持按源轮次序号回跳。
const secondPair = { question: '追问二', answer: '同样不落盘的第二轮回答' };
const from2 = await point(source, 'a2', secondPair);
await call(
  {
    type: 'continue',
    targetSite: 'gemini',
    turns: [
      { index: 3, pair: secondPair, from: from2 },
      { index: 1, pair, from },
    ],
    focus: '换家继续探讨',
    parent: null,
  },
  sender(source),
);
const contJob = jobs.at(-1);
assert.equal(contJob.type, 'deliver');
assert.equal(contJob.record.kind, 'continue');
assert.equal(contJob.record.group, group);
assert.equal(
  contJob.prompt,
  packContinue(
    [
      { index: 1, pair },
      { index: 3, pair: secondPair },
    ],
    '换家继续探讨',
  ),
);
const contTarget = sites.gemini.home + '/cont';
current = contTarget;
await call({ type: 'record', row: { ...contJob.record, target: contTarget } }, sender(contTarget));
assert.equal(storage[historyKey].rows.length, 2);
await call(
  { type: 'jump', key: contJob.record.key, side: 'from', turnIndex: 3, windowId: 1 },
  panel,
);
assert.equal(jobs.at(-1).turnIndex, 3);
assert.doesNotMatch(JSON.stringify(storage), /不要保存这段回答|另一段结论|同样不落盘的第二轮回答/);

// The preview language is part of the request. A subsequent preference change
// must not alter the submitted prompt, digest or preset identifier.
current = source;
storage[languageKey] = 'zh-CN';
const enReview = { ...review, language: 'en', focus: reviewPresets.en.核对事实 };
await call(enReview, sender(source));
const reviewJob = jobs.at(-1);
assert.equal(reviewJob.prompt, pack(pair, enReview.focus, undefined, 'en'));
assert.equal(reviewJob.record.promptHash, await digest(reviewJob.prompt));
assert.equal(reviewJob.record.label, '核对事实');
assert.equal(reviewJob.record.title, pair.question);
const focus = continuePresets.en.仅同步上下文待命;
const turns = [{ index: 1, pair, from }, { index: 3, pair: secondPair, from: from2 }];
await call({
  type: 'continue', language: 'en', targetSite: 'deepseek', turns, focus, parent: null,
}, sender(source));
const followJob = jobs.at(-1);
assert.equal(followJob.prompt, packContinue(turns, focus, 'en'));
assert.match(followJob.prompt, /\[Turn 2 question\]\n追问二/);
assert.equal(followJob.record.promptHash, await digest(followJob.prompt));
assert.equal(storage[languageKey], 'zh-CN');
assert.equal(storage[historyKey].rows.length, 2);

console.log(
  '通过构建检查及后台模拟，覆盖权限、换页拦截、投递、记录、书签、多轮续聊、重启回跳、并发写入和删除撤销。',
);
