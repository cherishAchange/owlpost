import { isRelayPrompt } from '../src/prompts';
import { siteName, t, watchLanguage } from '../src/language';
import { browser } from 'wxt/browser';
import { blank, canLeaveReader, current, ExistingChatDraft, sendOnce, matchesPrompt } from '../src/editor';
import {
  cleanQuestion,
  continueTurnChars,
  conversation,
  digest,
  historyKey,
  hostMatches,
  message,
  point,
  shortText,
  temporary,
  repairCandidate,
  same,
  siteOf,
  sites,
  sleep,
  type Bookmark,
  type Pair,
  type Review,
  type Point,
} from '../src/model';
import { nativePair, rendered, pairs, question, questions, type Row } from '../src/read';
import { revealPoint, showAnswer } from '../src/locate';
import { darkBackdrop, entry } from '../src/entry';
import { widgets } from '../src/widgets';
import { history, request, type Command, type Job } from '../src/protocol';

// Gemini 的 markdown 外层横跨聊天区，表格还会单独加宽。
// user-query 与普通段落共用内容列。采用页面实际宽度，保留原生左右留白。
function alignGemini(row: Row, host: HTMLElement) {
  host.style.maxWidth = '100%';
  host.style.marginInline = 'auto';
  const align = () => {
    host.style.width = row.q.getBoundingClientRect().width + 'px';
  };
  const resize = new ResizeObserver(align);
  resize.observe(row.q);
  align();
  return () => resize.disconnect();
}

export default defineContentScript({
  matches: hostMatches,
  runAt: 'document_idle',
  async main(ctx) {
    const site = siteOf(current()),
      ui = widgets();
    const rows = () => pairs(document, site);
    type Menu = ReturnType<typeof entry> & { row: Row; disconnect?: () => void };
    const menus = new Map<HTMLElement, Menu>();
    // 豆包滚动会回收节点。只记本次会话里主动展开过的消息 ID。
    const revealed = new Set<string>();
    // 长对话里只让视口内最靠后的一条回答呼吸，滚回历史回答时跟随切换。
    const visible = new Set<Element>();
    let ordered: Menu[] = [];
    function refreshMotion() {
      const active =
        motion && !selecting ? ordered.findLast((m) => visible.has(m.stage)) : undefined;
      for (const menu of ordered) menu.stage.classList.toggle('glow', menu === active);
    }
    const visibility = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && e.target.isConnected) visible.add(e.target);
        else visible.delete(e.target);
      }
      refreshMotion();
    });
    function removeMenu(menu: Menu) {
      visibility.unobserve(menu.stage);
      visible.delete(menu.stage);
      menu.row.a.removeEventListener('click', menu.onAnswerClick);
      menu.dispose();
      menu.disconnect?.();
      menu.host.remove();
    }
    let path = current(),
      motion = true,
      delivered = false,
      readerUrl = '',
      busy = false;
    let locating: AbortController | undefined;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const report = (err: unknown) => ui.notify(message(err));
    function selected(row: Row) {
      const list = rows().filter((r) => r.id === row.id);
      if (list.length !== 1 || list[0]?.a !== row.a || list[0]?.q !== row.q || !row.a.isConnected)
        throw Error('问答已变化，请重新选择');
      return rendered(row);
    }
    function flashElement(node: HTMLElement) {
      if (!reduced.matches && motion)
        node.animate(
          [
            { outline: '3px solid #3887ef' },
            { outline: '3px solid #3887ef', offset: 0.65 },
            { outline: '3px solid transparent' },
          ],
          3500,
        );
    }
    function collected(r: Review) {
      ui.notify(
        () => t('已送达 {0}！可在侧栏的「接力记录」中回看。', siteName(site)),
        [['查看来源', () => request({ type: 'jump', key: r.key, side: 'from' })]],
        4500,
      );
    }

    // 检视与跨站接着聊始终在新会话中发送。只关联首问，重复回显时不猜测。
    function isFirstTurn(row: Row) {
      // 虚拟列表可能只挂载了后面几轮，首个可见问题不一定是首问。
      return row.index != null ? row.index === 1 : questions(document, site)[0] === row.q;
    }
    function uniquePrompt(row: Row, prompt: string) {
      if (row.index != null && row.index !== 1) return false;
      const qs = questions(document, site);
      return qs[0] === row.q && !qs.slice(1).some((q) => question(q, site) === prompt);
    }
    let records: Review[] = [];
    let bookmarks: Bookmark[] = [];
    const idHashes = new Map<string, string>();
    function ensureIdHash(rawId: string) {
      if (idHashes.has(rawId)) return;
      idHashes.set(rawId, '');
      void digest(rawId).then((h) => {
        idHashes.set(rawId, h);
        refreshMenus();
      });
    }
    function findBookmark(row: Row) {
      const h = idHashes.get(row.id);
      return h ? bookmarks.find((b) => b.point.url === path && b.point.id === h) : undefined;
    }

    type PickedTurn = {
      index: number;
      virtual: boolean;
      invalidated?: boolean;
      uniqueFirst: boolean;
      pair: Pair;
      renderedPair: Pair;
      from: Point;
    };
    let selecting = false;
    let selectionEpoch = 0;
    let trayStatus: (() => string) | undefined;
    const picked = new Map<string, PickedTurn>();
    const loadingIds = new Set<string>();

    function exitSelection() {
      if (!selecting && !picked.size) return;
      selecting = false;
      selectionEpoch++;
      document.dispatchEvent(new CustomEvent('relay-end-batch'));
      trayStatus = undefined;
      picked.clear();
      loadingIds.clear();
      ui.hideTray();
      refreshMenus();
      refreshMotion();
    }

    function refreshMenus() {
      const currentRows = conversation(path) ? rows() : [];
      const chosen = orderedPicks();
      const orderById = new Map(chosen.map(([id], i) => [id, i + 1]));
      ordered.forEach((m, i) => {
        m.setBookmark(!!findBookmark(m.row));
        const p = picked.get(m.row.id);
        m.setSelect({
          active: selecting,
          index: m.row.index ?? i + 1,
          selectedOrder: orderById.get(m.row.id),
          totalSelected: picked.size,
          chars: p ? continueTurnChars(p.pair) : undefined,
          loading: loadingIds.has(m.row.id),
        });
      });
      if (selecting) {
        const loaded = new Set(currentRows.map((r) => r.id));
        const turns = currentRows.map((r, i) => {
          const item = picked.get(r.id);
          return {
            id: r.id,
            index: r.index ?? i + 1,
            title: shortText(cleanQuestion(rendered(r).question), 30),
            selected: !!item,
            chars: item ? continueTurnChars(item.pair) : 0,
            cached: false,
          };
        });
        for (const [id, item] of chosen) {
          if (loaded.has(id)) continue;
          turns.push({
            id,
            index: item.index,
            title: shortText(cleanQuestion(item.pair.question), 30),
            selected: true,
            chars: continueTurnChars(item.pair),
            cached: true,
          });
        }
        ui.tray({
          site,
          busy,
          status: trayStatus?.(),
          turns: turns.sort((a, b) => a.index - b.index),
          onToggleTurn: (id) => {
            if (busy) return;
            if (picked.delete(id)) {
              trayStatus = undefined;
              refreshMenus();
              return;
            }
            void toggleTurnFromTray(id).catch(report);
          },
          onJumpTurn: (id) => {
            const row = rows().find((r) => r.id === id);
            if (row) {
              showAnswer(row.a);
              flashElement(row.a);
            } else ui.notify('本轮暂未加载，可滚回原位置核对。', [], 3000);
          },
          onRecent3: () => {
            const list = rows();
            void batchPickFromTray(list.slice(-3)).catch(report);
          },
          onSelectAll: () => {
            void batchPickFromTray(rows()).catch(report);
          },
          onClear: () => {
            picked.clear();
            trayStatus = undefined;
            refreshMenus();
          },
          onNext: () => {
            try {
              openContinueDialog();
            } catch (e) {
              report(e);
            }
          },
          onExit: exitSelection,
        });
      }
    }

    function orderedPicks() {
      return [...picked.entries()].sort(([, a], [, b]) => a.index - b.index);
    }

    // 只能在用户点击时复制；缓存属于本次选轮，不保留已卸载的 DOM 节点。
    async function capture(row: Row, url: string, epoch: number) {
      const before = selected(row);
      const index = row.index ?? rows().findIndex((r) => r.id === row.id) + 1;
      const pair = await nativePair(row);
      const latest = selected(row);
      if (url !== current() || latest.question !== before.question || latest.answer !== before.answer)
        throw Error('复制时问答已变化，请重新选择');
      const from = await point(url, row.id, pair);
      from.renderedHash = (await point(url, row.id, before)).hash;
      if (epoch !== selectionEpoch || !selecting || url !== current()) return;
      picked.set(row.id, {
        index,
        virtual: row.index != null,
        pair,
        renderedPair: before,
        from,
        uniqueFirst: index === 1 && uniquePrompt(row, before.question),
      });
    }

    async function toggleTurnDirect(row: Row, forceSelect = false) {
      readerUrl = '';
      if (busy) throw Error('正在读取问答，请稍候');
      if (!selecting) {
        selecting = true;
        picked.clear();
      } else if (!forceSelect && picked.delete(row.id)) {
        trayStatus = undefined;
        refreshMenus();
        return;
      }
      if (picked.has(row.id)) return;
      loadingIds.add(row.id);
      // 直接点击必须在当前事件中同步启动原生复制。
      const copyTask = capture(row, current(), selectionEpoch);
      busy = true;
      trayStatus = undefined;
      refreshMenus();
      refreshMotion();
      try {
        await copyTask;
      } finally {
        loadingIds.delete(row.id);
        busy = false;
        refreshMenus();
      }
    }

    async function captureInBatch(id: string, url: string, epoch: number) {
      const row = rows().find((r) => r.id === id);
      if (!row) throw Error('本轮暂未加载，请滚回原位置重试');
      const rect = row.a.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > innerHeight) {
        row.a.scrollIntoView({ block: 'center', behavior: 'instant' });
        await sleep(50);
      }
      if (epoch !== selectionEpoch || current() !== url) return;
      // 滚动后虚拟列表可能重建同一条消息。
      const live = rows().find((r) => r.id === id);
      if (!live) throw Error('本轮暂未加载，请滚回原位置重试');
      // 换屏后收纳坞可能先于延迟挂载的操作栏可用。先补挂，再按原有点击授权复制。
      const menu = menus.get(live.q);
      if (!menu || menu.host !== live.a.nextElementSibling) sync();
      await capture(live, url, epoch);
    }

    async function toggleTurnFromTray(id: string) {
      readerUrl = '';
      if (busy) return;
      const url = current();
      busy = true;
      loadingIds.add(id);
      trayStatus = undefined;
      refreshMenus();
      try {
        await captureInBatch(id, url, selectionEpoch);
      } finally {
        document.dispatchEvent(new CustomEvent('relay-end-batch'));
        loadingIds.delete(id);
        busy = false;
        refreshMenus();
      }
    }

    async function batchPickFromTray(targets: Row[]) {
      readerUrl = '';
      if (busy || !targets.length) return;
      const url = current();
      // 快捷操作只追加，不能因列表卸载或复制失败清掉先前明确勾选的轮次。
      const epoch = selectionEpoch;
      const todo = targets.filter((r) => !picked.has(r.id));
      if (!todo.length) {
        trayStatus = undefined;
        refreshMenus();
        return;
      }
      busy = true;
      let skipped = 0;
      try {
        for (let i = 0; i < todo.length; i++) {
          if (selectionEpoch !== epoch || current() !== url) break;
          const r = todo[i]!;
          loadingIds.add(r.id);
          trayStatus = () => t('正在读取第 {0}/{1} 轮原生复制…', i + 1, todo.length);
          refreshMenus();
          try {
            await captureInBatch(r.id, url, epoch);
          } catch {
            skipped++;
          } finally {
            loadingIds.delete(r.id);
          }
        }
        if (selectionEpoch === epoch)
          trayStatus = skipped ? () => t('有 {0} 轮未能读取，请单独勾选重试', skipped) : undefined;
      } finally {
        document.dispatchEvent(new CustomEvent('relay-end-batch'));
        busy = false;
        refreshMenus();
      }
    }

    function openContinueDialog() {
      const url = current();
      const epoch = selectionEpoch;
      const chosen = orderedPicks().map(([id, item]) => ({ id, index: item.index, item }));
      if (!chosen.length) throw Error('请先选择至少一轮问答');
      const verifyUnchanged = (preview?: number[]) => {
        if (epoch !== selectionEpoch || url !== current()) throw Error('当前会话已切换，未发送');
        const liveById = new Map<string, { row: Row; index: number }>();
        const occupied = new Set<number>();
        const ambiguous = new Set<number>();
        rows().forEach((row, i) => {
          const index = row.index ?? i + 1;
          const other = liveById.get(row.id);
          if (other) ambiguous.add(other.index);
          if (other || occupied.has(index)) ambiguous.add(index);
          occupied.add(index);
          liveById.set(row.id, { row, index });
        });
        const cached: number[] = [];
        for (const [i, { id, index, item }] of chosen.entries()) {
          const live = liveById.get(id);
          if (
            chosen[i - 1]?.index === index ||
            ambiguous.has(index) ||
            (live ? live.index !== index : occupied.has(index))
          ) {
            item.invalidated = true;
            throw Error(t('第 {0} 轮位置已变化，请重新核对', index));
          }
          if (live) {
            const now = rendered(live.row);
            if (now.question !== item.renderedPair.question || now.answer !== item.renderedPair.answer)
              item.invalidated = true;
          }
          if (item.invalidated) throw Error(t('第 {0} 轮问答已变化，请重新勾选', index));
          if (!live) {
            if (!item.virtual)
              throw Error(t('第 {0} 轮暂未加载，请滚回原位置核对', index));
            if (preview && !preview.includes(index))
              throw Error(t('第 {0} 轮已离开页面，请返回选轮重新预览', index));
            cached.push(index);
          }
        }
        return cached;
      };
      const cached = verifyUnchanged();
      ui.continueChat(
        site,
        chosen.map((c) => ({ index: c.index, pair: c.item.pair })),
        async (focus, targetSite, language, options) => {
          if (busy) throw Error('请勿重复操作');
          verifyUnchanged(cached);
          busy = true;
          try {
            const { rows: storedRows } = await history();
            const record = storedRows.find((r) => r.target === url);
            const firstTurn = chosen.find((c) => c.index === 1);
            if (
              record &&
              firstTurn &&
              (await digest(firstTurn.item.renderedPair.question)) === record.promptHash
            ) {
              const first = rows().find((r) => r.id === firstTurn.id);
              if (
                !firstTurn.item.uniqueFirst ||
                (first && !uniquePrompt(first, firstTurn.item.renderedPair.question))
              )
                throw Error('无法唯一匹配原会话首问');
              await request({
                type: 'bind',
                key: record.key,
                point: firstTurn.item.from,
                promptHash: record.promptHash,
              });
            }
            verifyUnchanged(cached);
            await request({
              type: 'continue',
              targetSite,
              language,
              turns: chosen.map((c) => ({
                index: c.index,
                pair: c.item.pair,
                from: c.item.from,
              })),
              focus,
              parent: record?.key ?? null,
              summarize: options.summarize,
              keepHistory: options.keepHistory,
            });
            exitSelection();
            ui.notify('阿咕出发了！请到新标签页确认发送状态。', [], 5000);
          } finally {
            busy = false;
          }
        },
        cached,
      );
    }

    function openBookmarkEditor(anchor: HTMLElement | undefined, bm: Bookmark) {
      readerUrl = '';
      ui.editBookmark(
        anchor,
        bm,
        async (title, note) => {
          await request({ type: 'bookmarkUpdate', key: bm.key, title, note });
          ui.notify('已更新书签', [], 3000);
        },
        async () => {
          const token = await request({ type: 'bookmarkDelete', key: bm.key });
          ui.notify(
            '已移除书签',
            token
              ? [
                  [
                    '撤销',
                    async () => {
                      await request({ type: 'undo', token });
                      ui.notify('已恢复书签', [], 3000);
                    },
                  ],
                ]
              : [],
            6000,
          );
        },
      );
    }

    async function handleBookmark(row: Row, anchor: HTMLButtonElement) {
      readerUrl = '';
      if (!conversation(current())) throw Error('请等待正式会话地址生成后再加书签');
      const existing = findBookmark(row);
      if (existing) {
        openBookmarkEditor(anchor, existing);
        return;
      }
      const url = current();
      const pair = selected(row);
      const pt = await point(url, row.id, pair);
      pt.renderedHash = pt.hash;
      const title = shortText(cleanQuestion(pair.question), 52) || t('会话书签');
      const key = await request({ type: 'bookmarkAdd', point: pt, title });
      ui.notify(
        '已加入书签。阿咕记住这里了！',
        [
          [
            '改标题 / 加备注',
            async () => {
              const latest = (await history()).bookmarks?.find((b) => b.key === key);
              if (latest) openBookmarkEditor(anchor, latest);
            },
          ],
          [
            '撤销',
            async () => {
              if (!key) return;
              await request({ type: 'bookmarkDelete', key });
              ui.notify('已撤销书签', [], 3000);
            },
          ],
        ],
        5500,
      );
    }

    let watched: Row | undefined;
    let watchingKey: string | undefined;
    let settle: number | undefined;
    const changes = new MutationObserver(deferSnapshot);
    function deferSnapshot() {
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        const row = watched;
        const record = records.find((r) => r.key === watchingKey);
        if (row && record)
          void snapshot(row, record).catch(() => {
            // 切页、删除、页面占位或其他标签先固定版本时保留原来的会话索引。
          });
      }, 1500);
    }
    async function snapshot(row: Row, record: Review) {
      if (record.target !== current() || (record.to && !record.automatic)) return;
      const prompt = question(row.q, site);
      const promptHash = await digest(prompt);
      if (promptHash !== record.promptHash || !uniquePrompt(row, prompt)) return;
      const pair = selected(row);
      if (pair.question !== prompt) return;
      if (!pair.answer.trim()) return;
      const dest = await point(record.target, row.id, pair);
      if (record.to && (record.to.id !== dest.id || same(record.to, dest))) return;
      if (!ctx.isValid || row !== watched || current() !== record.target) return;
      const latest = selected(row);
      if (latest.question !== pair.question || latest.answer !== pair.answer) return;
      await request({
        type: 'bind',
        key: record.key,
        point: dest,
        promptHash,
        automatic: true,
        previous: record.to?.hash,
      });
    }
    function watchAnswer(list: Row[]) {
      const record = records.find((r) => r.target === path);
      const first = list[0];
      const row = record && (!record.to || record.automatic) && first && isFirstTurn(first)
        ? first
        : undefined;
      if (
        watchingKey === record?.key &&
        watched?.id === row?.id &&
        watched?.a === row?.a &&
        watched?.q === row?.q
      )
        return;
      changes.disconnect();
      clearTimeout(settle);
      watched = row;
      watchingKey = record?.key;
      if (row) {
        const opts = { subtree: true, childList: true, characterData: true };
        changes.observe(row.a, opts);
        changes.observe(row.q, opts);
        deferSnapshot();
      }
    }
    async function open(row: Row, anchor: HTMLButtonElement) {
      readerUrl = '';
      if (busy) throw Error('正在打开目标页');
      const url = current(),
        before = selected(row);
      busy = true;
      let pair;
      try {
        pair = await nativePair(row);
      } finally {
        busy = false;
      }
      const changed = () => {
        const latest = selected(row);
        return (
          url !== current() ||
          latest.question !== before.question ||
          latest.answer !== before.answer
        );
      };
      const from = await point(url, row.id, pair);
      from.renderedHash = (await point(url, row.id, before)).hash;
      const { rows: storedRows } = await history();
      const record = storedRows.find((r) => r.target === url);
      const isFirstQuestion = isFirstTurn(row);
      const matchedPrompt =
        isFirstQuestion && record && (await digest(before.question)) === record.promptHash;
      const parent = matchedPrompt
        ? record
        : record?.kind === 'continue' && !isFirstQuestion && record.to?.id !== from.id
          ? record
          : undefined;
      if (
        matchedPrompt &&
        parent &&
        (!uniquePrompt(row, before.question) ||
          (parent.to &&
            (parent.to.id !== from.id || (!parent.automatic && !same(parent.to, from)))))
      )
        throw Error('无法唯一匹配原版本，请在原页核对');
      if (!parent && record && (record.to?.id === from.id || isFirstQuestion))
        throw Error('原检视问题已变化');
      if (changed()) throw Error('复制时问答已变化，请重新选择');
      ui.review(anchor, site, pair, parent, async (focus, targetSite, language) => {
        if (busy) throw Error('请勿重复操作');
        if (changed()) throw Error('回答已变化，未发送');
        busy = true;
        try {
          if (matchedPrompt && parent) {
            if (!uniquePrompt(row, before.question)) throw Error('无法唯一匹配原检视问题');
            await request({
              type: 'bind',
              key: parent.key,
              point: from,
              promptHash: parent.promptHash,
            });
            if (changed()) throw Error('回答已变化，未发送');
          }
          await request({
            type: 'review',
            targetSite,
            language,
            pair,
            from,
            parent: matchedPrompt ? (parent?.key ?? null) : null,
            focus,
          });
          ui.notify('阿咕出发了！请到新标签页确认发送状态。', [], 5000);
        } finally {
          busy = false;
        }
      });
    }
    // Old releases could save a local_ route. Never infer a replacement from
    // a title or timestamp. Offer a repair only for a unique exact echo.
    let offered: string | undefined;
    async function offerRepair(row: Row, url: string) {
      const prompt = question(row.q, site);
      if (
        !isRelayPrompt(prompt) ||
        !uniquePrompt(row, prompt)
      )
        return;
      const hash = await digest(prompt);
      const r = repairCandidate(records, url, hash);
      if (!r || offered === url || current() !== url || !row.q.isConnected) return;
      offered = url;
      ui.notify('本会话与一条失效的检视记录提问一致。是否更新回跳地址？', [
        [
          '修复回跳',
          async () => {
            if (current() !== url || !uniquePrompt(row, prompt) || question(row.q, site) !== prompt)
              throw Error('会话已变化，请重新打开');
            await request({ type: 'repair', key: r.key, target: url, promptHash: hash });
            ui.notify('已更新回跳地址', [], 3500);
          },
        ],
      ]);
    }
    function sync() {
      // 扩展重载后，旧文档的 MutationObserver 仍可能运行。先触发 WXT 的失效清理。
      if (!ctx.isValid) return;
      if (path !== current()) {
        readerUrl = '';
        path = current();
        offered = undefined;
        exitSelection();
        revealed.clear();
        for (const menu of menus.values()) removeMenu(menu);
        menus.clear();
        ui.clear();
        locating?.abort();
      }
      const list = conversation(path) ? rows() : [];
      for (const r of list) ensureIdHash(r.id);
      watchAnswer(list);
      if (
        site === 'doubao' &&
        list[0] &&
        offered !== path &&
        records.some((r) => temporary(r.target) && !r.to)
      )
        void offerRepair(list[0], path).catch(report);
      const byQ = new Map(list.map((r) => [r.q, r]));
      // DeepSeek 先把历史滚到末尾，后挂入的每条操作栏又会增加 46px。
      // 只在用户原本读到末尾时保持贴底，不干预阅读旧消息或书签定位。
      const box = site === 'deepseek' && !locating && !selecting
        ? list.at(-1)?.a.closest<HTMLElement>('.ds-virtual-list')
        : undefined;
      const followEnd = box && box.clientHeight > 0 &&
        box.scrollHeight - box.clientHeight - box.scrollTop <= 2;
      let inserted = false;
      for (const [q, m] of menus) {
        const r = byQ.get(q);
        if (
          !r ||
          r.id !== m.row.id ||
          r.index !== m.row.index ||
          r.a !== m.row.a ||
          r.a.nextElementSibling !== m.host
        ) {
          removeMenu(m);
          menus.delete(q);
        }
      }
      ordered = list.map((r) => {
        const existing = menus.get(r.q);
        if (existing) return existing;
        const mounted = entry({
          onReveal: (open) => {
            if (open) revealed.add(r.id);
            else revealed.delete(r.id);
          },
          onReview: (anchor) => {
            open(r, anchor).catch(report);
          },
          onContinue: () => {
            toggleTurnDirect(r, true).catch(report);
          },
          onBookmark: (anchor) => {
            handleBookmark(r, anchor).catch(report);
          },
          onPickToggle: () => {
            toggleTurnDirect(r).catch(report);
          },
        }, revealed.has(r.id));
        r.a.addEventListener('click', mounted.onAnswerClick);
        r.a.after(mounted.host);
        inserted = true;
        const disconnect = site === 'gemini' ? alignGemini(r, mounted.host) : undefined;
        const menu = { ...mounted, row: r, disconnect };
        menus.set(r.q, menu);
        visibility.observe(mounted.stage);
        return menu;
      });
      if (inserted && followEnd) box.scrollTop = box.scrollHeight;
      refreshTheme();
      refreshMenus();
      refreshMotion();
    }
    function refreshTheme() {
      if (!ordered.length) return;
      const dark = darkBackdrop(ordered[0]!.row.a.parentElement!);
      for (const menu of ordered) menu.stage.classList.toggle('dark', dark);
    }
    const themes = new MutationObserver(refreshTheme);
    for (const root of [document.documentElement, document.body])
      themes.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'theme'] });
    let timer: number | undefined;
    const schedule = () => {
      if (!timer)
        timer = window.setTimeout(() => {
          timer = undefined;
          sync();
        }, 300);
    };
    const observer = new MutationObserver(schedule);
    ctx.addEventListener(window, 'focus', schedule);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: site === 'chatgpt'
        ? ['data-turn-key', 'data-accepted-prompt-id', 'data-talvt-turn-state',
           'data-turn-response', 'data-chatgpt-assistant-response', 'data-final-response', 'data-response-body',
           'data-virtualized-turn']
        : site === 'deepseek' ? ['data-virtual-list-item-key']
        : ['id', 'data-message-id'],
    });
    // 用户开始编辑、上传或离开该文档后，原阅读页不再归扩展调度。
    const release = () => {
      readerUrl = '';
    };
    for (const event of ['beforeinput', 'input', 'paste', 'drop', 'change', 'pagehide'] as const)
      ctx.addEventListener(window, event, release, true);
    ctx.addEventListener(
      window,
      'keydown',
      (e) => {
        if (e instanceof KeyboardEvent && e.key === 'Escape' && selecting && !ui.hasDialog()) {
          e.stopPropagation();
          exitSelection();
        }
      },
      true,
    );
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      if (current() !== readerUrl) release();
      schedule();
    });
    const update = () => {
      history()
        .then((h) => {
          records = h.rows;
          bookmarks = h.bookmarks ?? [];
          motion = h.motion;
          refreshMenus();
          schedule();
        })
        .catch(() => {});
    };
    const unwatch = await watchLanguage(() => {
      ui.refreshLanguage();
      refreshMenus();
    });
    if (!ctx.isValid) {
      unwatch();
      ui.destroy();
      return;
    }
    browser.storage.onChanged.addListener(changed);
    function changed(changes: Record<string, unknown>, area: string) {
      if (area === 'local' && changes[historyKey]) update();
    }
    update();
    sync();
    async function deliver(job: Extract<Job, { type: 'deliver' }>, expires = Date.now() + 120_000) {
      const { record, prompt } = job;
      ui.notify('正在核对新会话与输入内容…');
      try {
        await sendOnce(site, prompt);
      } catch (err) {
        // ChatGPT 可能恢复上次已发出的首页草稿。不自动清空，也不因输入框变空自动发送。
        if (!(err instanceof ExistingChatDraft) || Date.now() >= expires) throw err;
        ui.notify(
          'ChatGPT 有草稿，未发送。请先保留需要的内容并自行清空输入框，或关闭提示取消本次投递。',
          [[
            record.kind === 'continue' ? '已清空，发送本次续聊' : '已清空，发送本次检视',
            async () => {
              if (!ctx.isValid || Date.now() >= expires || !blank(site))
                throw Error('会话已变化或等待超时，未发送');
              await deliver(job, expires).catch(report);
            },
          ]],
          expires - Date.now(),
        );
        return;
      }
      ui.notify('已点击发送，正在核对会话。请勿重复发送。');
      const capture = async () => {
        const qs = questions(document, site);
        if (!conversation(current()) || qs.length !== 1) return false;
        const echo = question(qs[0]!, site),
          target = current();
        if (!matchesPrompt(echo, prompt)) return false;
        const row = { ...record, target, promptHash: await digest(echo) };
        const live = questions(document, site);
        if (
          current() !== target ||
          live.length !== 1 ||
          live[0] !== qs[0] ||
          question(live[0]!, site) !== echo
        )
          return false;
        await request({ type: 'record', row });
        if (current() === row.target) {
          sync();
          collected(row);
        }
        return true;
      };
      // Gemini can accept the message but leave /app open. Never guess a
      // conversation from its title or resend. Let the user open it in this tab.
      if (site === 'gemini') {
        const start = Date.now();
        let hinted = false;
        while (ctx.isValid && current() === sites.gemini.home) {
          const elapsed = Date.now() - start;
          if (elapsed >= 300_000) {
            ui.notify('核对已超时，未收录。请查看最近对话，避免重复发送。');
            return;
          }
          if (!hinted && elapsed >= 10_000) {
            hinted = true;
            ui.notify(
              '若已发送但仍在首页，请在此标签页从最近对话打开本次检视。5 分钟内会自动核对，请勿刷新或重复发送。',
            );
          }
          await sleep(hinted ? 1000 : 500);
        }
      }
      const destination = current();
      for (let i = 0; i < 80 && ctx.isValid; i++) {
        await sleep(500);
        if (site === 'gemini' && current() !== destination) return;
        if (await capture()) return;
      }
      if (!ctx.isValid) return;
      ui.notify('发送状态或回显未确认，请核对目标页。不会自动重发。', [
        [
          '重新核对',
          async () => {
            if (!(await capture())) throw Error('仍未找到相同的检视问题');
          },
        ],
      ]);
    }
    type Jump = Extract<Job, { type: 'locate' | 'locateBookmark' }>;
    function destination(job: Jump) {
      if (job.type === 'locateBookmark') {
        const live = bookmarks.find((b) => b.key === job.bookmark.key);
        return (live ?? job.bookmark).point;
      }
      const { record, side, turnIndex } = job;
      const live = records.find((entry) => entry.key === record.key) ?? record;
      if (side === 'to') return live.to;
      return live.fromTurns?.find((t) => t.index === turnIndex)?.point ?? record.from;
    }
    async function locate(job: Jump) {
      const url =
        job.type === 'locateBookmark'
          ? job.bookmark.point.url
          : job.side === 'from'
          ? job.record.from.url
          : job.record.target;
      if (url !== current()) return;
      locating?.abort();
      const controller = new AbortController();
      locating = controller;
      const { signal } = controller;
      const active = () => ctx.isValid && current() === url && !signal.aborted;
      const resolve = () => {
        const dest = destination(job);
        return dest?.url === url ? dest : undefined;
      };
      // 用户接管滚动、切走页面、再次定位时，不再把页面拉回旧目标。
      const stop = () => controller.abort();
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
        window.addEventListener(event, stop, { capture: true, passive: true, signal });
      document.addEventListener(
        'visibilitychange',
        () => {
          if (document.hidden) stop();
        },
        { signal }
      );
      try {
        ui.notify(
          job.type === 'locateBookmark'
            ? '阿咕正在找你收藏的那一轮…'
            : job.side === 'to' && !job.record.to
            ? '已打开会话，正在关联回答…'
            : '正在查找原版本…',
          [],
          5000
        );
        let checked = 0;
        const progress = (count: number) => {
          checked = count;
          ui.notify(() => t('正在查找历史问答，已核对 {0} 组…', count), [], 5000);
        };
        const found = await revealPoint(
          rows,
          resolve,
          active,
          site !== 'gemini' && (job.type === 'locateBookmark' || site !== 'doubao') ? progress : undefined,
        );
        if (!active() || !found) return;
        if (typeof found === 'string') {
          ui.notify(
            found === 'obscured'
              ? '已找到回答，但未能滚动到可见区域。'
              : checked
              ? () => t('已核对 {0} 组问答，未找到书签保存时的版本。可滚到对应位置后重试。', checked)
              : job.type === 'locateBookmark'
              ? '阿咕找到了会话，没找到书签保存时的版本。'
              : '阿咕找到了会话，没找到当时的版本。可切回旧版后再试。',
            [['重新定位', () => locate(job)]]
          );
          return;
        }
        flashElement(found.node);
        if (job.type === 'locateBookmark') {
          ui.notify(() => t('已定位书签 · 第 {0} 组 · 页面摘要一致', found.index), [], 6500);
          return;
        }
        const { record: r, side } = job;
        ui.notify(
          () => t('已定位第 {0} 组 · 页面摘要一致', found.index),
          [
            [
              side === 'from'
                ? r.kind === 'continue'
                  ? '查看接着聊会话'
                  : '查看检视结果'
                : '查看来源',
              () => request({ type: 'jump', key: r.key, side: side === 'from' ? 'to' : 'from' }),
            ],
          ],
          7500
        );
      } finally {
        controller.abort();
        if (locating === controller) locating = undefined;
      }
    }
    const receive = (data: Command, _sender: unknown, reply: (v: unknown) => void) => {
      if (data.type === 'current') {
        reply(current());
        return;
      }
      if (data.type === 'ready') {
        reply((!data.deliver || !delivered) && current() === data.url);
        return;
      }
      if (data.type === 'navigateReader') {
        const safe =
          readerUrl === current() &&
          !busy &&
          !selecting &&
          !ui.hasDialog() &&
          conversation(data.url) &&
          siteOf(data.url) === site &&
          canLeaveReader(site);
        release();
        if (safe) location.assign(data.url);
        reply(safe);
        return;
      }
      if (
        (data.type === 'deliver' && (delivered || !blank(site))) ||
        (data.type === 'locate' &&
          current() !== (data.side === 'from' ? data.record.from.url : data.record.target)) ||
        (data.type === 'locateBookmark' && current() !== data.bookmark.point.url)
      ) {
        reply(false);
        return;
      }
      if (data.type !== 'deliver' && data.type !== 'locate' && data.type !== 'locateBookmark')
        return;
      if (data.type === 'deliver') delivered = true;
      else if (data.reader) readerUrl = current();
      reply(true);
      (data.type === 'deliver' ? deliver(data) : locate(data)).catch(report);
    };
    browser.runtime.onMessage.addListener(receive);
    ctx.onInvalidated(() => {
      unwatch();
      locating?.abort();
      changes.disconnect();
      clearTimeout(settle);
      observer.disconnect();
      themes.disconnect();
      clearTimeout(timer);
      // Chrome 已卸载旧环境时，原监听器随之失效，不能再调用扩展 API。
      if (browser.runtime?.id) {
        browser.runtime.onMessage.removeListener(receive);
        browser.storage.onChanged.removeListener(changed);
      }
      visibility.disconnect();
      for (const m of menus.values()) removeMenu(m);
      ui.destroy();
    });
  },
});
