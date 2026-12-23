import { reviewPresets } from '../src/prompts';
import { browser, type Browser } from 'wxt/browser';
import {
  add,
  activeSites,
  bind,
  cleanQuestion,
  conversation,
  digest,
  groupForSource,
  historyKey,
  message,
  targetHome,
  pack,
  packContinue,
  repairCandidate,
  shortText,
  temporary,
  same,
  siteOf,
  sites,
  sleep,
  type Bookmark,
  type Review,
} from '../src/model';
import { history, historyUpdated, type Job, type Request } from '../src/protocol';

type Sender = Browser.runtime.MessageSender;
const busy = new Set<number | string>();
const panel = (sender: Sender) => sender.url === browser.runtime.getURL('/sidepanel.html');
async function verify(sender: Sender, url: string) {
  if (
    !sender.tab?.id ||
    sender.frameId !== 0 ||
    !conversation(url) ||
    siteOf(sender.url!) !== siteOf(url)
  )
    throw Error('会话站点不符');
  // SPA 路由会在同一文档里变化，不能只比较最初打开时的地址。
  const live = await browser.tabs.sendMessage(
    sender.tab.id,
    { type: 'current' },
    sender.documentId ? { documentId: sender.documentId } : { frameId: 0 }
  );
  if (live !== url) throw Error('当前会话已切换，请重新选择');
}
async function connect(id: number, url: string, job: Job, existing = false) {
  for (let i = 0; i < 360; i++) {
    if (i) await sleep(250);
    const ready = await browser.tabs
      .sendMessage(id, { type: 'ready', url, deliver: job.type === 'deliver' }, { frameId: 0 })
      .catch(() => false);
    if (!ready) {
      if (existing && i >= 4 && (await browser.tabs.get(id)).status === 'complete')
        throw Error('已切到会话，请刷新该页后再定位，或按住 Ctrl / ⌘ 点击另开');
      continue;
    }
    // 只轮询握手。正文只投递一次，断线不自动重发。
    const accepted = await browser.tabs.sendMessage(id, job, { frameId: 0 });
    if (!accepted) throw Error('目标页状态已改变，请核对后再操作');
    return;
  }
  throw Error(
    job.type === 'deliver'
      ? '目标页连接超时，未投递正文。请确认目标网站可用后重新发起检视'
      : '目标页连接超时，请检查登录状态和页面地址'
  );
}
async function createPage(url: string, job: Job, windowId?: number) {
  const tab = await browser.tabs.create({ url, active: true, windowId });
  if (tab.id == null) throw Error('无法打开目标页');
  await connect(tab.id, url, job);
  return tab.id;
}

async function jump(
  url: string,
  job: Extract<Job, { type: 'locate' | 'locateBookmark' }>,
  windowId: number,
  newTab = false
) {
  if (newTab) return void (await createPage(url, job, windowId));
  const tabs = await browser.tabs.query({ windowId });
  const matches = tabs.filter((t) => t.url?.split(/[?#]/)[0] === url && !t.pendingUrl);
  const existing = matches.find((t) => t.active) ?? matches[0];
  if (existing?.id != null) {
    if (!existing.active) await browser.tabs.update(existing.id, { active: true });
    return connect(existing.id, url, job, true);
  }

  // 会话存储只记候选标签 ID。是否仍是可切换的阅读页由原文档现场判断。
  const key = 'reader:' + windowId + ':' + siteOf(url);
  const id = (await browser.storage.session.get(key))[key];
  const tab = tabs.find((t) => t.id === id);
  if (
    tab?.id != null &&
    !tab.pinned &&
    !tab.discarded &&
    !tab.pendingUrl &&
    tab.status === 'complete' &&
    tab.url?.startsWith(sites[siteOf(url)].home)
  ) {
    const moved = await browser.tabs
      .sendMessage(tab.id, { type: 'navigateReader', url }, { frameId: 0 })
      .catch(() => false);
    if (moved) {
      await browser.tabs.update(tab.id, { active: true });
      return connect(tab.id, url, { ...job, reader: true });
    }
  }
  const reader = await createPage(url, { ...job, reader: true }, windowId);
  await browser.storage.session.set({ [key]: reader });
}

type Write = Exclude<Request, { type: 'launch' | 'jump' | 'bookmarkJump' | 'review' | 'continue' }>;
let undo:
  | { token: string; expires: number; rows?: Review[]; pinned?: boolean; bookmark?: Bookmark }
  | undefined;
async function write(req: Write, sender: Sender) {
  const state = await history();
  const bookmarks = (state.bookmarks ??= []);
  let token: string | undefined;
  if (req.type === 'repair') {
    await verify(sender, req.target);
    const r = repairCandidate(state.rows, req.target, req.promptHash);
    if (!r || r.key !== req.key) throw Error('无法唯一匹配旧记录');
    r.target = req.target;
  } else if (req.type === 'record') {
    const row = req.row;
    await verify(sender, row.target);
    add(state, row);
  } else if (req.type === 'bind') {
    await verify(sender, req.point.url);
    const r = state.rows.find((r) => r.key === req.key);
    if (!r || r.promptHash !== req.promptHash) throw Error('未匹配到原检视问题');
    bind(state, req.key, req.point, req.automatic, req.previous);
  } else if (req.type === 'bookmarkAdd') {
    await verify(sender, req.point.url);
    const title = shortText(req.title, 60);
    if (!title) throw Error('书签标题不能为空');
    const note = req.note ? shortText(req.note, 80) : undefined;
    const existing = bookmarks.find(
      (b) => b.point.url === req.point.url && b.point.id === req.point.id
    );
    if (existing) {
      existing.point = req.point;
      existing.title = title;
      if (note !== undefined) existing.note = note || undefined;
      existing.time = Date.now();
      token = existing.key;
    } else {
      const bm: Bookmark = {
        key: crypto.randomUUID(),
        point: req.point,
        title,
        ...(note ? { note } : {}),
        time: Date.now(),
      };
      bookmarks.unshift(bm);
      token = bm.key;
    }
  } else if (req.type === 'bookmarkUpdate') {
    const bm = bookmarks.find((b) => b.key === req.key);
    if (!bm) throw Error('找不到书签');
    if (!panel(sender)) await verify(sender, bm.point.url);
    const title = shortText(req.title, 60);
    if (!title) throw Error('书签标题不能为空');
    bm.title = title;
    const note = req.note ? shortText(req.note, 80) : '';
    if (note) bm.note = note;
    else delete bm.note;
  } else if (req.type === 'bookmarkPin') {
    if (!panel(sender)) throw Error('仅限侧边栏操作');
    const bm = bookmarks.find((b) => b.key === req.key);
    if (!bm) throw Error('找不到书签');
    bm.pinned = !bm.pinned;
  } else if (req.type === 'bookmarkDelete') {
    const ix = bookmarks.findIndex((b) => b.key === req.key);
    if (ix < 0) throw Error('书签已移除');
    const bm = bookmarks[ix]!;
    if (!panel(sender)) await verify(sender, bm.point.url);
    bookmarks.splice(ix, 1);
    token = crypto.randomUUID();
    undo = { token, bookmark: bm, expires: Date.now() + 8000 };
    setTimeout(() => {
      if (undo?.token === token) undo = undefined;
    }, 8100);
  } else if (req.type === 'undo') {
    if (!undo || req.token !== undo.token || undo.expires < Date.now()) throw Error('撤销已过期');
    if (undo.bookmark) {
      if (!panel(sender)) {
        if (!sender.tab?.id || !sender.url || siteOf(sender.url) !== siteOf(undo.bookmark.point.url))
          throw Error('仅限原站点或侧边栏撤销');
      }
      if (
        !bookmarks.some(
          (b) => b.point.url === undo!.bookmark!.point.url && b.point.id === undo!.bookmark!.point.id
        )
      ) {
        bookmarks.push(undo.bookmark);
        bookmarks.sort((a, b) => b.time - a.time);
      }
    } else if (undo.rows) {
      if (!panel(sender)) throw Error('仅限侧边栏操作');
      for (const row of undo.rows) add(state, row, true);
      state.rows.sort((a, b) => a.time - b.time);
      if (undo.pinned) state.pins.push(undo.rows[0]!.group);
    }
    undo = undefined;
  } else {
    if (!panel(sender)) throw Error('仅限侧边栏操作');
    if (req.type === 'motion') state.motion = !state.motion;
    else {
      const pinned = state.pins.includes(req.group);
      state.pins = state.pins.filter((g) => g !== req.group);
      if (req.type === 'pin') {
        if (!pinned) state.pins.push(req.group);
      } else {
        const rows = state.rows.filter((r) => r.group === req.group);
        if (!rows.length) throw Error('记录已移除');
        token = crypto.randomUUID();
        undo = { token, rows, pinned, expires: Date.now() + 8000 };
        setTimeout(() => {
          if (undo?.token === token) undo = undefined;
        }, 8100);
        state.rows = state.rows.filter((r) => r.group !== req.group);
      }
    }
  }
  await browser.storage.local.set({ [historyKey]: state });
  // 侧栏未打开时没有接收者，通知失败不应影响已完成的写入。
  void browser.runtime.sendMessage(historyUpdated).catch(() => {});
  return token;
}
let queue: Promise<unknown> = Promise.resolve();
async function handle(req: Request, sender: Sender) {
  if (req.type === 'launch') {
    if (!panel(sender) || !activeSites.includes(req.site)) throw Error('未知厂商');
    await browser.tabs.create({ url: sites[req.site].home, active: true });
    return;
  }
  if (
    req.type !== 'jump' &&
    req.type !== 'bookmarkJump' &&
    req.type !== 'review' &&
    req.type !== 'continue'
  ) {
    const job = queue.then(() => write(req, sender));
    queue = job.catch(() => {});
    return job;
  }
  const caller = sender.tab?.id ?? 'panel';
  if (busy.has(caller)) throw Error('正在打开新会话，请勿重复操作');
  busy.add(caller);
  try {
    const state = await history();
    if (req.type === 'bookmarkJump') {
      const bm = (state.bookmarks ?? []).find((b) => b.key === req.key);
      if (!bm) throw Error('找不到书签');
      if (!conversation(bm.point.url)) throw Error('书签会话地址失效');
      const windowId = sender.tab?.windowId ?? (panel(sender) ? req.windowId : undefined);
      if (windowId == null) throw Error('无法确认所在窗口');
      return await jump(bm.point.url, { type: 'locateBookmark', bookmark: bm }, windowId, req.newTab);
    }
    if (req.type === 'jump') {
      const r = state.rows.find((r) => r.key === req.key);
      if (!r) throw Error('找不到记录');
      const url = req.side === 'from' ? r.from.url : r.target;
      if (temporary(url)) throw Error('旧记录使用临时地址，请从豆包历史打开对应会话修复');
      if (!conversation(url)) throw Error('会话地址失效');
      const windowId = sender.tab?.windowId ?? (panel(sender) ? req.windowId : undefined);
      if (windowId == null) throw Error('无法确认所在窗口');
      return await jump(
        url,
        {
          type: 'locate',
          record: r,
          side: req.side,
          ...(req.turnIndex != null ? { turnIndex: req.turnIndex } : {}),
        },
        windowId,
        req.newTab
      );
    }
    if (req.type === 'continue') {
      const { turns, focus } = req;
      if (!turns.length) throw Error('请先选择至少一轮问答');
      const url = turns[0]!.from.url;
      await verify(sender, url);
      const sorted = [...turns].sort((a, b) => a.index - b.index);
      const seenIds = new Set<string>();
      for (let i = 0; i < sorted.length; i++) {
        const item = sorted[i]!;
        if (
          item.from.url !== url ||
          seenIds.has(item.from.id) ||
          (i > 0 && item.index <= sorted[i - 1]!.index)
        )
          throw Error('所选轮次顺序或会话不符');
        seenIds.add(item.from.id);
        if ((await digest(JSON.stringify([item.pair.question, item.pair.answer]))) !== item.from.hash)
          throw Error('所选回答版本已变更，请重新选择');
      }
      const targetRecord = state.rows.find((r) => r.target === url);
      const parent = req.parent ? state.rows.find((r) => r.key === req.parent) : targetRecord;
      if (req.parent && (!parent || parent.target !== url)) throw Error('来源版本已变化');
      if (parent?.to) {
        const hit = sorted.find((t) => t.from.id === parent.to!.id);
        if (hit && !same(parent.to, hit.from)) throw Error('来源版本已变化');
      }
      const prompt = packContinue(sorted, focus, req.language === 'en' ? 'en' : 'zh-CN', {
        summarize: !!req.summarize,
        keepHistory: !!req.keepHistory,
      });
      const anchor = sorted.at(-1)!.from;
      const fromTurns = sorted.map((t) => ({
        index: t.index,
        title: shortText(cleanQuestion(t.pair.question), 36),
        point: t.from,
      }));
      const group = parent?.group ?? groupForSource(state.rows, url, sorted.map((t) => t.from));
      const rootTitle = state.rows.find((r) => r.group === group)?.title;
      const record: Omit<Review, 'target' | 'to'> = {
        key: crypto.randomUUID(),
        kind: 'continue',
        parent: parent?.key ?? null,
        group,
        from: anchor,
        fromTurns,
        title: rootTitle ?? shortText(cleanQuestion(sorted[0]!.pair.question), 52),
        label: shortText(focus, 32) || '接着聊',
        time: Date.now(),
        promptHash: await digest(prompt),
      };
      await createPage(
        targetHome(siteOf(url), req.targetSite),
        { type: 'deliver', prompt, record },
        sender.tab?.windowId
      );
      return;
    }
    const { pair, from, focus } = req;
    await verify(sender, from.url);
    if ((await digest(JSON.stringify([pair.question, pair.answer]))) !== from.hash)
      throw Error('回答版本已变更');
    const targetRecord = state.rows.find((r) => r.target === from.url);
    const parent = req.parent
      ? state.rows.find((r) => r.key === req.parent)
      : targetRecord?.kind === 'continue' && targetRecord.to?.id !== from.id
        ? targetRecord
        : undefined;
    if (req.parent && (!parent || !same(parent.to, from))) throw Error('来源版本已变化');
    const questionHash = await digest(pair.question);
    if (
      !parent &&
      state.rows.some(
        (r) => r.target === from.url && (r.to?.id === from.id || r.promptHash === questionHash)
      )
    )
      throw Error('无法确认来源，请从侧边栏打开这一轮检视');
    const language = req.language === 'en' ? 'en' : 'zh-CN';
    const prompt = pack(pair, focus, parent, language);
    const group = parent?.group ?? groupForSource(state.rows, from.url, [from]);
    const rootTitle = state.rows.find((r) => r.group === group)?.title;
    const record: Omit<Review, 'target' | 'to'> = {
      key: crypto.randomUUID(),
      kind: 'review',
      parent: parent?.key ?? null,
      group,
      from,
      title: rootTitle ?? shortText(cleanQuestion(pair.question), 52),
      label: Object.entries(reviewPresets[language]).find(([, v]) => v === focus)?.[0] ?? '自定义检视',
      time: Date.now(),
      promptHash: await digest(prompt),
    };
    await createPage(
      targetHome(siteOf(from.url), req.targetSite),
      { type: 'deliver', prompt, record },
      sender.tab?.windowId
    );
  } finally {
    busy.delete(caller);
  }
}

export default defineBackground(() => {
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  browser.runtime.onMessage.addListener((req: Request, sender, reply) => {
    handle(req, sender).then(
      (value) => reply({ ok: true, value }),
      (err) => reply({ error: message(err) })
    );
    return true;
  });
});
