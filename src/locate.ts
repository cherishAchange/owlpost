import { digest, point, sleep, type Point } from './model';
import { rendered, type Row } from './read';

function* scrollBoxes(node: HTMLElement) {
  const root = document.scrollingElement;
  for (let box = node.parentElement; box && box !== root; box = box.parentElement) {
    if (
      box.clientHeight &&
      box.scrollHeight > box.clientHeight &&
      /^(auto|scroll|overlay)$/.test(getComputedStyle(box).overflowY)
    )
      yield box;
  }
  if (root instanceof HTMLElement && root.scrollHeight > root.clientHeight) yield root;
}

// 逐层滚动。长回答从开头读，按整个回答居中会把第一段卷出屏幕。
export function showAnswer(node: HTMLElement) {
  if (!node.getBoundingClientRect().height) return;
  const positions: Array<() => void> = [];
  for (const box of scrollBoxes(node)) {
    const top =
      box === document.scrollingElement ? 0 : box.getBoundingClientRect().top + box.clientTop;
    const rect = node.getBoundingClientRect();
    const offset = Math.max(box.clientHeight * 0.18, (box.clientHeight - rect.height) / 2);
    box.scrollBy({ top: rect.top - top - offset, behavior: 'instant' });
    const topAfter = box.scrollTop;
    positions.push(() => box.scrollTo({ top: topAfter, behavior: 'instant' }));
  }
  return () => positions.forEach((restore) => restore());
}

function openingVisible(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  if (!rect.width || !rect.height || rect.top < -1) return false;
  const x = (Math.max(0, rect.left) + Math.min(innerWidth, rect.right)) / 2;
  // 命中测试同时排除内层滚动区裁剪、页面固定顶栏和底部输入框遮挡。
  return [12, 60].every((dy) =>
    node.contains(document.elementFromPoint(x, rect.top + Math.min(dy, rect.height / 2)))
  );
}

// 虚拟列表只挂载临近的几轮。先触发顶部历史加载，之后从原位置分别向上、向下找。
// 翻屏只用来触发挂载，不能根据滚动位置或轮次猜测书签。
function* virtualPages(box: HTMLElement) {
  const start = box.scrollTop;
  const initialHeight = box.scrollHeight;
  const reversed = getComputedStyle(box).flexDirection === 'column-reverse';
  // 列表头部插入历史消息后，按原位置距底部的距离恢复。
  const origin = () => (reversed ? start : start + box.scrollHeight - initialHeight);
  const scroll = (top: number) => box.scrollTo({ top, behavior: 'instant' });
  for (let i = 0; i < 3 && box.isConnected; i++) {
    scroll(-box.scrollHeight);
    yield 400;
  }
  let remaining = 48;
  for (const direction of [-1, 1]) {
    scroll(origin());
    let stalled = 0;
    while (box.isConnected && remaining-- > 0) {
      const before = box.scrollTop;
      box.scrollBy({ top: direction * box.clientHeight * 0.85, behavior: 'instant' });
      // 触顶时豆包可能异步插入更早的消息，等它更新高度和滚动锚点。
      // 用实际位移判断边界，也兼容从底部开始、scrollTop 为负的列表。
      if (Math.abs(box.scrollTop - before) < 1) {
        if (++stalled > 2) break;
        yield 400;
      } else {
        stalled = 0;
        yield 140;
      }
    }
  }
  scroll(origin());
}

export async function revealPoint(
  rows: () => Row[],
  resolveDest: () => Point | undefined,
  active: () => boolean,
  onSearch?: (count: number) => void
) {
  const started = performance.now();
  const checked = new Set<string>();
  let pages: ReturnType<typeof virtualPages> | undefined;
  let target: HTMLElement | undefined;
  let positioned = 0;
  let restore: (() => void) | undefined;
  let corrections = 0;
  while (active() && performance.now() - started < 60_000) {
    const dest = resolveDest();
    if (!dest || document.hidden) {
      await sleep(250);
      continue;
    }
    const list = rows();
    const ids = await Promise.all(list.map((row) => digest(row.id)));
    if (!active()) return;
    const hits = list.filter((_, i) => ids[i] === dest.id);
    if (hits.length > 1) throw Error('有多条相似回答，请在会话内核对');
    const row = hits[0];
    if (!row) {
      // 已找到的节点可能被虚拟列表暂时回收。先恢复刚才的位置并等待重挂载，
      // 此时继续翻屏会把刚找到的回答越推越远。
      if (target && restore && performance.now() - positioned < 1500) {
        restore();
        await sleep(200);
        continue;
      }
      target = undefined;
      if (onSearch && !pages && performance.now() - started >= 400) {
        const message = document.querySelector<HTMLElement>(
          '.v_list_row:has([data-testid="receive_message"]),main [data-virtualized-turn],.ds-virtual-list-visible-items'
        );
        const [box] = message ? scrollBoxes(message) : [];
        if (box) pages = virtualPages(box);
      }
      if (pages) {
        const previous = checked.size;
        for (const id of ids) checked.add(id);
        if (previous !== checked.size) onSearch?.(checked.size);
        const next = pages.next();
        if (next.done) return 'missing';
        await sleep(next.value);
      } else await sleep(250);
      continue;
    }
    const actual = await point(dest.url, row.id, rendered(row));
    if (!active()) return;
    if (
      !row.a.isConnected ||
      !row.q.isConnected ||
      actual.hash !== (dest.renderedHash ?? dest.hash)
    ) {
      target = undefined;
      await sleep(500);
      continue;
    }
    const node = row.a.getBoundingClientRect().height
      ? row.a
      : row.a.querySelector<HTMLElement>('.markdown, [data-testid="message_text_content"]') ??
        row.a;
    const now = performance.now();
    // 站点可能在激活标签、恢复阅读进度或重新挂载消息时再次改写滚动位置。
    if (node !== target || !openingVisible(node)) {
      if (++corrections > 20) return 'obscured';
      if (node === target && corrections % 4 === 0)
        node.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
      restore = showAnswer(node);
      positioned = now;
      target = node;
    } else if (now - positioned >= 800) {
      return { node, index: row.index ?? list.indexOf(row) + 1 };
    }
    await sleep(120);
  }
  return 'missing';
}
