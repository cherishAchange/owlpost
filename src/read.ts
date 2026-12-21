import type { Pair, Site } from './model.ts';
import { deepQuestions, deepRows } from './deepseek.ts';
export interface Row {
  q: HTMLElement;
  a: HTMLElement;
  id: string;
  site: Site;
  // 虚拟列表中的问答序号，不能用当前挂载的节点数替代。
  index?: number;
}
const all = (node: ParentNode, s: string) => Array.from(node.querySelectorAll<HTMLElement>(s));
function one(n: ParentNode, s: string) {
  const list = all(n, s);
  return list.length === 1 ? list[0] : undefined;
}
const send = '[data-testid="send_message"]',
  receive = '[data-testid="receive_message"]';
const block = '[data-testid="message_text_content"]',
  content = '[data-testid="message_content"]';
const chatPrompt = '[data-accepted-prompt-id]';
// 「比较回复」里的候选也有 turn key 和 final-response，不能跨容器找问答。
function chatTurns(doc: Document) {
  return all(doc, 'main [data-turn-key]').filter((n) => !n.closest('dialog,[role=dialog]'));
}
function uniqueRows(rows: Row[]) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of rows) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return rows.filter((r) => !duplicates.has(r.id));
}
function chatRows(doc: Document): Row[] {
  const rows: Row[] = [];
  // 虚拟化卸载时保留了占位容器，按容器次序计算，不能丢掉空的前几轮。
  const slots = new Map(
    all(doc, 'main [data-virtualized-turn]')
      .filter((n) => !n.closest('dialog,[role=dialog]'))
      .map((n, i) => [n, i + 1]),
  );
  for (const turn of chatTurns(doc)) {
    const q = one(turn, chatPrompt);
    if (!q?.dataset.acceptedPromptId || q.dataset.acceptedPromptId !== turn.dataset.turnKey)
      continue;
    if (!turn.querySelector('[data-talvt-turn-state="complete"]')) continue;
    const final = one(
      turn,
      '[data-turn-response="answer"] [data-chatgpt-assistant-response][data-final-response]',
    );
    const a = final && one(final, '[data-response-body]');
    const id = a?.dataset.responseBody;
    if (!a || !id || a.closest('dialog,[role=dialog]') || !a.textContent.trim()) continue;
    const slot = turn.closest<HTMLElement>('[data-virtualized-turn]');
    const index = slot ? slots.get(slot) : undefined;
    rows.push({ q, a, id, site: 'chatgpt', index });
  }
  return uniqueRows(rows);
}
function virtualRow(node: HTMLElement) {
  const wrapper = node.closest<HTMLElement>('.v_list_row');
  const key = wrapper?.style.getPropertyValue('--cls')?.trim();
  const match = key?.match(/^r-(\d+)-\d+_block_/);
  return match ? Number(match[1]) : undefined;
}

export function pairs(doc: Document, site: Site) {
  if (site === 'chatgpt') return chatRows(doc);
  if (site === 'deepseek') return uniqueRows(deepRows(doc));
  const rows: Row[] = [];
  if (site === 'gemini') {
    for (const turn of all(doc, '.conversation-container')) {
      const q = one(turn, 'user-query'),
        a = one(turn, 'model-response message-content[id]');
      if (q && a?.id) rows.push({ q, a, id: a.id, site });
    }
  } else {
    const nodes = all(doc, send + ',' + receive);
    nodes.forEach((n, i) => {
      const prev = nodes[i - 1];
      if (!n.matches(receive) || !prev?.matches(send)) return;
      // 虚拟列表有时在末尾保留最后一条回答，即使其问题早已卸载。
      const start = virtualRow(prev),
        end = virtualRow(n);
      if (start != null || end != null) {
        if (start == null || end !== start + 1) return;
      }
      const next = nodes[i + 1];
      if (next?.matches(receive) && (end == null || (virtualRow(next) ?? 0) <= end + 1)) return;
      const q = one(prev, content),
        a = one(n, content);
      if (q && a?.dataset.messageId) {
        const index = start == null ? undefined : Math.floor(start / 2) + 1;
        rows.push({ q, a, id: a.dataset.messageId, site, index });
      }
    });
  }
  return rows;
}
export function questions(doc: Document, site: Site) {
  if (site === 'chatgpt') return chatTurns(doc).flatMap((turn) => all(turn, chatPrompt));
  if (site === 'deepseek') return deepQuestions(doc);
  return all(doc, site === 'gemini' ? 'user-query' : send + ' ' + content);
}
const text = (n: HTMLElement) => n.innerText ?? n.textContent;
function raw(n: Node): string {
  if (n.nodeType === 3) return n.textContent ?? '';
  if (n.nodeName === 'BR') return '\n';
  return Array.from(n.childNodes).map(raw).join('');
}
export function question(q: HTMLElement, site: Site) {
  if (site === 'chatgpt') {
    // 长问题的「显示更多」和「收起」都是气泡内的按钮，会随交互变化。
    const body = one(q, '[data-user-message-bubble] [data-search-result-target]');
    return text(body ?? q);
  }
  if (site === 'deepseek') return q.querySelector('span')?.textContent ?? text(q);
  if (site === 'gemini')
    // Gemini renders lists as siblings of paragraphs. Skip the hidden duplicate title.
    return all(q, '.query-text-line, .query-text > :is(ol, ul) > li')
      .map((n) => n.textContent)
      .join('\n');
  return all(q, block)
    .map((n) => {
      const value = raw(n),
        shown = text(n);
      return value.replace(/\s/g, '') === shown.replace(/\s/g, '') &&
        value.split('\n').length === shown.split('\n').length
        ? value
        : shown;
    })
    .join('\n');
}

// Only used to detect edits and locate a rendered turn, never as prompt material.
export function rendered(row: Row): Pair {
  if (row.site === 'chatgpt' || row.site === 'deepseek') {
    // 代码块的「复制」提示会短暂变动，深度思考区也能单独折叠。
    const content = row.a.querySelector('.ds-assistant-message-main-content') ?? row.a;
    const clone = content.cloneNode(true) as HTMLElement;
    for (const n of clone.querySelectorAll(
      '[data-markdown-copy=exclude],.md-code-block-banner-wrap,button,[role=button]',
    ))
      n.remove();
    return { question: question(row.q, row.site), answer: clone.textContent ?? '' };
  }
  const body = row.a.querySelector('.markdown') ?? row.a;
  return {
    question: question(row.q, row.site),
    answer: body.textContent ?? '',
  };
}
export function nativePair(row: Row): Promise<Pair> {
  return new Promise((resolve, reject) => {
    const done = (event?: Event) => {
      clearTimeout(timer);
      row.a.removeEventListener('relay-turn-result', done);
      try {
        if (!event) throw Error('无法连接原生复制，请刷新页面后重试');
        const data = JSON.parse((event as CustomEvent).detail);
        if (
          typeof data.question !== 'string' ||
          typeof data.answer !== 'string' ||
          !data.question.trim() ||
          !data.answer.trim()
        )
          throw Error(typeof data.error === 'string' ? data.error : '原生复制结果为空');
        resolve({ question: data.question, answer: data.answer });
      } catch (e) {
        reject(e);
      }
    };
    const timer = setTimeout(done, 3500);
    row.a.addEventListener('relay-turn-result', done, { once: true });
    row.a.dispatchEvent(new CustomEvent('relay-read-turn', { bubbles: true }));
  });
}
