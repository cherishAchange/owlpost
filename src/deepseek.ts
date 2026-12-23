import type { Row } from './read.ts';

const item = '[data-virtual-list-item-key]';
const items = '.ds-virtual-list-visible-items > ' + item;
const prompt = '.ds-message .ds-collapsible-text';
const answer = '.ds-message .ds-assistant-message-main-content';
export const deepEditor = 'textarea.ds-scroll-area[placeholder*="DeepSeek"]';
export const deepCopy = '.ds-message ~ * [role="button"].ds-button--icon:has(.ds-cross-fade)';

export function deepQuestions(doc: Document) {
  return Array.from(doc.querySelectorAll<HTMLElement>(items + ' ' + prompt)).filter(
    (n) => !n.closest('[role=dialog],dialog'),
  );
}

export function deepRows(doc: Document): Row[] {
  const rows: Row[] = [];
  for (const row of doc.querySelectorAll<HTMLElement>(items)) {
    // 生成时的负数回答 ID 会被替换。复制工具栏就绪前也不挂入口。
    const id = row.dataset.virtualListItemKey;
    const prev = row.previousElementSibling;
    if (
      !id ||
      !/^[1-9]\d*$/.test(id) ||
      !Number.isSafeInteger(Number(id)) ||
      !prev?.matches(item) ||
      row.closest('[role=dialog],dialog') ||
      row.querySelectorAll(deepCopy).length !== 1
    )
      continue;
    // 刷新后的历史提问 key 为回答 ID 减一；本页新发追问在刷新前使用前端临时负 ID（不限于 -id）。
    const qid = prev.getAttribute('data-virtual-list-item-key');
    if (!qid || (qid !== String(Number(id) - 1) && !/^-[1-9]\d*$/.test(qid))) continue;
    const qs = prev.querySelectorAll<HTMLElement>(prompt);
    const bodies = row.querySelectorAll<HTMLElement>(answer);
    const q = qs[0];
    const a = bodies[0]?.closest<HTMLElement>('.ds-message');
    if (qs.length !== 1 || bodies.length !== 1 || !q || !a || !bodies[0]?.textContent.trim())
      continue;
    rows.push({ q, a, id, site: 'deepseek', index: Math.ceil(Number(id) / 2) });
  }
  return rows;
}

export function deepSources(target: HTMLElement, q: HTMLElement) {
  const row = target.closest(item);
  const prev = q.closest(item);
  if (!row || !prev || row.previousElementSibling !== prev) throw Error('无法确认对应问题');
  return { row, prev };
}

// 空框和编辑后均是同一个向上箭头。生成中的加载和停止控件也可能是圆形主按钮。
export function deepSend(editor: HTMLElement) {
  for (let box = editor.parentElement; box && box !== document.body; box = box.parentElement) {
    const buttons = box.querySelectorAll<HTMLElement>(
      '[role=button].ds-button--primary.ds-button--circle',
    );
    if (!buttons.length) continue;
    const btn = buttons[0];
    if (
      buttons.length !== 1 ||
      !btn ||
      box.querySelectorAll(deepEditor).length !== 1 ||
      btn.querySelector('svg')?.getAttribute('viewBox') !== '0 0 16 16' ||
      !btn.querySelector('svg path[d^="M8.3125 0.980206"]') ||
      btn.querySelector('.ds-loading') ||
      !btn.getClientRects().length
    )
      return;
    return btn;
  }
}
