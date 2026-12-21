import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const dir = resolve('validation/native-copy');
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
});
try {
  for (const doubao of [true, false]) {
    const page = await ctx.newPage();
    const origin = doubao ? 'https://www.doubao.com' : 'https://gemini.google.com';
    const copy = doubao ? 'data-testid="message_action_copy"' : 'aria-label="复制"';
    const ask = doubao ? 'data-testid="message_action_copy"' : 'aria-label="复制提示"';
    const answer = doubao ? 'div data-testid="receive_message"' : 'model-response';
    const user = doubao ? 'div data-testid="send_message"' : 'user-query';
    const button = (attr, text) =>
      `<button ${attr} onclick="document.body.dataset.hit=event.isTrusted+':${text}'">copy</button>`;
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `
      <${user}>${button(ask, 'question')}</${user.split(' ')[0]}>
      <${answer}>${button('aria-label="复制代码"', 'code')}${button(copy, 'first')}</${
          answer.split(' ')[0]
        }>
      <${answer}>${button(copy, 'second')}</${answer.split(' ')[0]}>
      <${answer}>${button(copy, 'x')}${button(copy, 'y')}</${answer.split(' ')[0]}>
    `,
      }),
    );
    await page.goto(origin);
    const run = page.getByRole('button', { name: '脚本复制' });
    const hit = () => page.locator('body').getAttribute('data-hit');
    await run.click({ timeout: 4000 });
    assert.equal(await hit(), null);
    for (const [key, value] of [
      ['回答 2', 'second'],
      ['问题 1', 'question'],
      ['回答 1', 'first'],
    ]) {
      await page.getByLabel('选择消息').selectOption(key);
      await run.click();
      assert.equal(await hit(), 'false:' + value);
    }
    if (doubao) {
      await page
        .locator('[data-testid=receive_message]')
        .first()
        .evaluate((row) => {
          const btn = row.lastElementChild;
          btn.remove();
          row.onmouseover = () => row.append(btn);
        });
      await page.locator('body').evaluate((body) => delete body.dataset.hit);
      await run.click();
      await page.waitForFunction(() => document.body.dataset.hit === 'false:first', null, {
        timeout: 2000,
      });
    }
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await page.evaluate(
      ({ user, answer, ask, copy }) => {
        document
          .querySelector('body')
          .querySelectorAll('model-response,[data-testid=receive_message]')
          .forEach((r, i) => {
            if (i) r.remove();
          });
        const q = document.querySelector('user-query,[data-testid=send_message]').lastElementChild;
        const a = document.querySelector(
          'model-response,[data-testid=receive_message]',
        ).lastElementChild;
        window.saved = [
          navigator.clipboard.writeText,
          navigator.clipboard.write,
          document.execCommand,
        ];
        q.onclick = () => navigator.clipboard.writeText('问题 1');
        a.onclick = () =>
          setTimeout(
            () =>
              navigator.clipboard.write([
                new ClipboardItem({
                  'text/plain': new Blob(['表格\n|甲|'], { type: 'text/plain' }),
                }),
              ]),
            30,
          );
        return navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob(['marker'], { type: 'text/plain' }),
            'text/html': new Blob(['<b>marker</b>'], { type: 'text/html' }),
          }),
        ]);
      },
      { user, answer, ask, copy },
    );
    const clipboard = () =>
      page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return Promise.all(
          item.types.map(async (type) => [type, await (await item.getType(type)).text()]),
        );
      });
    const before = await clipboard();
    assert.equal(before.length, 2);
    const pair = page.getByRole('button', { name: '一次取问答' });
    const sha = (s) => createHash('sha256').update(s).digest('hex');
    const check = async (pattern) => {
      await pair.click({ timeout: 3000 });
      await page.getByText(pattern).waitFor({ timeout: 4500 });
      assert.deepEqual(await clipboard(), before);
      assert.deepEqual(
        await page.evaluate(async () => [
          await navigator.clipboard.readText(),
          ...window.saved.map(
            (f, i) =>
              f ===
              [navigator.clipboard.writeText, navigator.clipboard.write, document.execCommand][i],
          ),
        ]),
        ['marker', true, true, true],
      );
    };
    await check(
      new RegExp('完成 问题 writeText 4 ' + sha('问题 1') + ' 回答 write 6 ' + sha('表格\n|甲|')),
    );
    const a = page.locator('model-response,[data-testid=receive_message]').first();
    await a.evaluate(
      (row) =>
        (row.lastElementChild.onclick = () => {
          document.addEventListener(
            'copy',
            (e) => {
              e.preventDefault();
              e.clipboardData.setData('text/plain', '答案');
            },
            { once: true },
          );
          document.execCommand('copy');
        }),
    );
    await check(new RegExp('完成 .*回答 execCommand 2 ' + sha('答案')));
    await a.evaluate((row) => (row.lastElementChild.onclick = () => {}));
    await check(/停止 .*未观察到写入/);
    await pair.click();
    await page.keyboard.press('Escape');
    await page.getByText(/停止 .*中断/).waitFor({ timeout: 2000 });
    await page.evaluate(() => navigator.clipboard.writeText('normal'));
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'normal');
    console.log(origin, '模拟消息定位、一次取问答、文本与 HTML 剪贴板保护、超时和中断通过');
    await page.close();
  }
} finally {
  await ctx.close();
}
