import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pack, presets, sites } from '../src/model.ts';

const dir = resolve('validation/native-copy');
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
});
try {
  for (const site of ['gemini', 'doubao']) {
    const page = await ctx.newPage();
    const prompt = pack(
      { question: '测试', answer: '- 一\n- 二\n\n|a|b|\n|---|---|\n|1|2|' },
      presets.核对事实,
    );
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<rich-textarea><div class="ql-editor ProseMirror" contenteditable="true"></div></rich-textarea>
  <script>const box=document.querySelector('div');box.onpaste=e=>{e.preventDefault();let p=document.createElement("p");p.textContent=e.clipboardData.getData("text/plain");box.replaceChildren(p)};</script>`,
      }),
    );
    await page.goto(sites[site].home);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(page.url()).origin,
    });
    const click = (name) => page.getByRole('button', { name }).click({ timeout: 3000 });
    const see = (pattern) => page.getByText(pattern).waitFor({ timeout: 4000 });
    const box = page.locator('[contenteditable]');
    await click('准备手动粘贴');
    await page.evaluate((v) => navigator.clipboard.writeText(v), prompt);
    await box.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await see(/基准 \d+ 字符/);
    await click('重放粘贴');
    await see('已有草稿，未写入');
    assert.equal(await box.textContent(), prompt);
    await box.fill('');
    await click('重放粘贴');
    await see(/paste 文本相同 结构相同 HTML相同/);
    await box.fill('');
    await click('重放插入');
    await see(/insert .*结构不同/);
    await click('忘记样本');
    await click('重放粘贴');
    await see('请先建立手动基准');
    console.log(site, '模拟页对照通过');
    await page.close();
  }
} finally {
  await ctx.close();
}
