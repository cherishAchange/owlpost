import { languageKey, translateKnown, type Preference } from '../../src/i18n';
import { language, reviewLabel, siteName, t } from '../../src/language';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowUpRight,
  Bookmark as BookmarkIcon,
  ChevronDown,
  ChevronUp,
  Languages,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { browser } from 'wxt/browser';
import owl from '../../src/owl.svg?inline';
import {
  activeSites,
  emptyHistory,
  groups,
  historyKey,
  siteOf,
  type Bookmark,
  type History,
  type Point,
  type Review,
  type Site,
} from '../../src/model';
import { history, historyUpdated, request, type Request } from '../../src/protocol';

function Logo({ site }: { site: Site }) {
  if (site === 'deepseek') return (
    <svg className="logo" aria-hidden viewBox="0 0 32 32">
      <rect width="32" height="32" rx="11" fill="#e6eeff" />
      <path fill="#416af4" d="M5 16q8-7 16 1 0-6 5-7l-1 4 4 1q-2 4-6 4Q19 27 10 23q-4-2-5-7" />
      <circle cx="10" cy="17" r="1.3" fill="white" />
      <path d="m12 10-1-3m4 3 2-2" fill="none" stroke="#416af4" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
  if (site === 'chatgpt') return (
    <svg className="logo" aria-hidden viewBox="0 0 32 32">
      <rect width="32" height="32" rx="11" fill="#0b806c" />
      <path d="M23 19a8 8 0 1 0-11 4l-2 3 7-2m-3-8h9v3"
        fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  return site === 'gemini' ? (
    <svg className="logo" aria-hidden viewBox="0 0 32 32">
      <path fill="url(#gem)" d="M16 0Q17 14 32 16Q18 17 16 32Q14 18 0 16Q14 14 16 0" />
    </svg>
  ) : (
    <svg className="logo" aria-hidden viewBox="0 0 32 32">
      <rect width="32" height="32" rx="11" fill="#daeeff" />
      <path fill="#3579ed" d="M5 15C5 2 27 2 27 15Q27 25 17 25L10 28V24Q5 22 5 15" />
      <rect x="9" y="11" width="14" height="10" rx="5" fill="white" />
      <path d="M13 15v2m6-2v2" stroke="#2364cf" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
function date(time: number) {
  return new Date(time).toLocaleString(language, {
    hour12: false,
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
function formatCounts(list: Review[]) {
  const reviews = list.filter((r) => r.kind !== 'continue').length;
  const continues = list.length - reviews;
  const parts: string[] = [];
  if (reviews) parts.push(t('{0} 次检视', reviews));
  if (continues) parts.push(t('{0} 次接着聊', continues));
  return parts.join(' · ') || t('{0} 次检视', 0);
}

function closeCardMenu() {
  document.querySelector<HTMLElement>('.options:popover-open')?.hidePopover();
}

function CardMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="more"
        aria-label={label}
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={open}
        popoverTarget={id}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          e.currentTarget.click();
          const items = menu.current!.querySelectorAll('button');
          items[e.key === 'ArrowUp' ? items.length - 1 : 0]?.focus();
        }}
      >
        <MoreHorizontal />
      </button>
      <div
        ref={menu}
        id={id}
        className="options"
        popover="auto"
        role="menu"
        aria-label={label}
        onToggle={(e) => {
          const box = e.currentTarget;
          setOpen(e.newState === 'open');
          if (e.newState === 'open' && !box.contains(document.activeElement))
            box.querySelector('button')?.focus({ preventScroll: true });
        }}
        onClick={(e) => {
          if ((e.target as Element).closest('button')) e.currentTarget.hidePopover();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') return e.currentTarget.hidePopover();
          const items = Array.from(e.currentTarget.querySelectorAll('button'));
          const i = items.indexOf(document.activeElement as HTMLButtonElement);
          const next: Record<string, number> = {
            ArrowUp: (i + items.length - 1) % items.length,
            ArrowDown: (i + 1) % items.length,
            Home: 0,
            End: items.length - 1,
          };
          const index = next[e.key];
          if (index === undefined) return;
          e.preventDefault();
          items[index]?.focus();
        }}
      >
        {children}
      </div>
    </>
  );
}

export default function App({ choice }: { choice: Preference }) {
  async function chooseLanguage(value: string) {
    try {
      await browser.storage.local.set({ [languageKey]: value });
    } catch {
      setNotice({ text: '未能保存语言设置' });
    }
  }
  const [state, setState] = useState(emptyHistory);
  const [tab, setTab] = useState<'relay' | 'bookmarks'>('relay');
  const [active, setActive] = useState('');
  const [openUrls, setOpenUrls] = useState(new Set<string>());
  const [opened, setOpened] = useState<string | null>(null);
  const [editingBm, setEditingBm] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [search, setSearch] = useState(false);
  const [term, setTerm] = useState('');
  const [notice, setNotice] = useState<{ text: string; undo?: string }>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stopped = false,
      revision = 0,
      locationRevision = 0;
    let activeId: number | undefined;
    let activeUrl = '';
    const update = async () => {
      const n = ++revision;
      try {
        const value = await history();
        if (!stopped && n === revision) flushSync(() => setState(value));
      } catch {
        if (!stopped && n === revision) setNotice({ text: '读取记录失败，切回侧栏时会重试' });
      }
    };
    const location = async () => {
      const n = ++locationRevision;
      const tabs = await browser.tabs.query({ currentWindow: true });
      if (stopped || n !== locationRevision) return;
      const activeTab = tabs.find((t) => t.active);
      const url = activeTab?.url?.split(/[?#]/)[0] ?? '';
      flushSync(() => {
        setOpenUrls(new Set(tabs.map((t) => t.url?.split(/[?#]/)[0] ?? '')));
        if (activeId === activeTab?.id && activeUrl === url) return;
        activeId = activeTab?.id;
        activeUrl = url;
        setActive(url);
        setOpened(null);
        closeCardMenu();
      });
    };
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      const change = changes[historyKey];
      if (stopped || area !== 'local' || !change) return;
      // 事件自带完整快照。使更早发起的读取失效，避免覆盖新记录。
      ++revision;
      const next = change.newValue as History | undefined;
      // 在浏览器事件回调里提交视图，不等侧栏再次获得输入焦点。
      const value = next ? { ...emptyHistory(), ...next, bookmarks: next.bookmarks ?? [] } : emptyHistory();
      flushSync(() => setState(value));
    };
    const written = (message: unknown) => {
      if (message !== historyUpdated || stopped) return;
      // 目标页可能刚从临时地址转正，同时校准当前会话和记录。
      void update();
      void location();
    };
    const sync = () => {
      if (document.hidden) return;
      void update();
      void location();
    };
    const urlChanged = (_id: number, change: { url?: string; status?: string }) => {
      if (change.url || change.status === 'complete') void location();
    };
    const tabEvents = [
      browser.tabs.onCreated,
      browser.tabs.onRemoved,
      browser.tabs.onAttached,
      browser.tabs.onDetached,
      browser.tabs.onReplaced,
    ];
    for (const event of tabEvents) event.addListener(location);
    browser.storage.onChanged.addListener(changed);
    browser.runtime.onMessage.addListener(written);
    browser.tabs.onActivated.addListener(sync);
    browser.tabs.onUpdated.addListener(urlChanged);
    window.addEventListener('focus', sync);
    window.addEventListener('blur', closeCardMenu);
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      stopped = true;
      for (const event of tabEvents) event.removeListener(location);
      browser.storage.onChanged.removeListener(changed);
      browser.runtime.onMessage.removeListener(written);
      browser.tabs.onActivated.removeListener(sync);
      browser.tabs.onUpdated.removeListener(urlChanged);
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', closeCardMenu);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), notice.undo ? 7000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  async function run(data: Request) {
    if (busy) return;
    setBusy(true);
    try {
      if (data.type === 'jump' || data.type === 'bookmarkJump')
        data.windowId = (await browser.windows.getCurrent()).id;
      const token = await request(data);
      if (data.type === 'delete') setNotice({ text: '已移除本地记录', undo: token });
      if (data.type === 'bookmarkDelete') setNotice({ text: '已移除本地书签', undo: token });
      if (data.type === 'bookmarkUpdate') {
        setEditingBm('');
        setNotice({ text: '已保存书签' });
      }
      if (data.type === 'undo') setNotice({ text: '已恢复记录' });
    } catch (e) {
      setNotice({ text: e instanceof Error ? e.message : '操作未确认，请检查目标页' });
    } finally {
      setBusy(false);
    }
  }

  const allGroups = groups(state);
  const allBookmarks = [...(state.bookmarks ?? [])].sort(
    (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.time - a.time,
  );
  const q = term.trim().toLowerCase();
  const shown = allGroups.filter(
    (list) =>
      !q ||
      list[0]!.title.toLowerCase().includes(q) ||
      list.some(
        (r) =>
          r.label.toLowerCase().includes(q) ||
          (r.kind !== 'continue' && reviewLabel(r.label).toLowerCase().includes(q)) ||
          r.fromTurns?.some((t) => t.title.toLowerCase().includes(q)),
      ),
  );
  const shownBookmarks = allBookmarks.filter(
    (b) => !q || b.title.toLowerCase().includes(q) || (b.note ?? '').toLowerCase().includes(q),
  );

  const current = shown.find((list) =>
    list.some((r) => r.target === active || r.from.url === active),
  )?.[0]?.group;
  const activeHasRelay = allGroups.some((list) =>
    list.some((r) => r.target === active || r.from.url === active),
  );
  const activeHasBookmark = allBookmarks.some((b) => b.point.url === active);
  const expanded = opened ?? current ?? shown[0]?.[0]?.group;

  function isPointBookmarked(pt: Point | undefined) {
    if (!pt) return false;
    return allBookmarks.some((b) => b.point.url === pt.url && b.point.id === pt.id);
  }

  function group(list: Review[]) {
    const first = list.find((r) => !r.parent)!;
    const key = first.group,
      pinned = state.pins.includes(key),
      open = expanded === key,
      countLabel = formatCounts(list);
    const toggle = () => setOpened(open ? '' : key);
    function tree(r: Review | null, depth = 0): ReactNode {
      const url = r ? r.target : first.from.url,
        site = siteOf(url),
        children = list.filter((n) => n.parent === (r?.key ?? null));
      const here = active === url;
      const status = here ? t('当前会话') : openUrls.has(url) ? t('已打开') : '';
      const isContinue = r?.kind === 'continue';
      const bookmarked = isPointBookmarked(r ? r.to : first.from);
      return (
        <>
          <button
            className={'node' + (here ? ' here' : '') + (isContinue ? ' continue-node' : '')}
            disabled={busy}
            title={(r ? date(r.time) : t('打开原回答')) + t(' · ⌘ / Ctrl + 点击另开标签页')}
            aria-current={here ? 'page' : undefined}
            onClick={(e) =>
              run({
                type: 'jump',
                key: r?.key ?? first.key,
                side: r ? 'to' : 'from',
                newTab: e.metaKey || e.ctrlKey,
              })
            }
          >
            <Logo site={site} />
            <span>
              {r && (
                <small>
                  #{list.indexOf(r) + 1}
                  {depth > 1 && (
                    <span className="parent-ref">
                      {t(' 接 #') + (list.findIndex((x) => x.key === r.parent) + 1)}
                    </span>
                  )}{' '}
                </small>
              )}
              {isContinue ? (
                <>
                  {siteName(site)} · {t('接着聊')}
                  {!!r.fromTurns?.length && (
                    <span className="turn-count">{t('（带 {0} 轮）', r.fromTurns.length)}</span>
                  )}
                </>
              ) : (
                <>
                  {siteName(site)} · {r ? reviewLabel(r.label) : t('原回答')}
                </>
              )}
              {bookmarked && <BookmarkIcon className="bm-mark" aria-label={t('已加书签')} />}
            </span>
            {status ? <em>{status}</em> : <ArrowUpRight aria-label={t('打开会话')} />}
          </button>
          {isContinue && r && (
            <div className="continue-meta">
              {r.label && r.label !== '接着聊' && (
                <div className="continue-ask" title={r.label}>
                  {t('追问：“{0}”', r.label)}
                </div>
              )}
              {!!r.fromTurns?.length && (
                <div className="source-chips">
                  <span>{t('源轮次：')}</span>
                  {r.fromTurns.map((ft) => (
                    <button
                      key={ft.index}
                      type="button"
                      className="source-chip"
                      disabled={busy}
                      title={
                        (ft.title ? `#${ft.index} ${ft.title}` : t('回跳原会话第 {0} 轮', ft.index)) +
                        t(' · ⌘ / Ctrl + 点击另开标签页')
                      }
                      onClick={(e) =>
                        run({
                          type: 'jump',
                          key: r.key,
                          side: 'from',
                          turnIndex: ft.index,
                          newTab: e.metaKey || e.ctrlKey,
                        })
                      }
                    >
                      {t('源 #{0}', ft.index)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {!!children.length && (
            <div className="children" role="list">
              {children.map((child) => (
                <div className="branch" role="listitem" key={child.key}>
                  {tree(child, depth + 1)}
                </div>
              ))}
            </div>
          )}
        </>
      );
    }
    return (
      <section className={current === key ? 'active' : ''} key={key}>
        <div className="meta">
          {pinned && <Pin />}
          {key === current && <strong>{t('当前会话')}</strong>}
          {date(list.at(-1)!.time)}
          <CardMenu label={t('管理记录')}>
            <button role="menuitem" onClick={() => run({ type: 'pin', group: key })}>
              <Pin />
              {pinned ? t('取消置顶') : t('置顶')}
            </button>
            <button role="menuitem" onClick={() => run({ type: 'delete', group: key })}>
              <Trash2 />
              {t('移除整组')}
            </button>
          </CardMenu>
        </div>
        <button className="title" onClick={toggle} aria-expanded={open}>
          <span>{first.title}</span>
          {open ? <ChevronUp /> : <ChevronDown />}
        </button>
        {open ? (
          <div className="tree">
            {tree(null)}
            <div className="end">
              {countLabel}
              <button
                disabled={busy}
                onClick={(e) =>
                  run({
                    type: 'jump',
                    key: first.key,
                    side: 'from',
                    newTab: e.metaKey || e.ctrlKey,
                  })
                }
              >
                <Plus />
                {t('回原页再检视')}
              </button>
            </div>
          </div>
        ) : (
          <div className="summary">
            <Logo site={siteOf(first.from.url)} />
            <Logo site={siteOf(first.target)} />
            {countLabel}
          </div>
        )}
      </section>
    );
  }

  function bookmarkCard(bm: Bookmark) {
    const url = bm.point.url;
    const site = siteOf(url);
    const here = active === url;
    const status = here ? t('当前会话') : openUrls.has(url) ? t('已打开') : '';
    const isEditing = editingBm === bm.key;
    return (
      <section className={'bm-card' + (here ? ' active' : '')} key={bm.key}>
        <div className="meta">
          {bm.pinned && <Pin />}
          <Logo site={site} />
          <span>{siteName(site)}</span>
          {here && <strong>{t('当前会话')}</strong>}
          <span>{date(bm.time)}</span>
          <CardMenu label={t('管理书签')}>
            <button
              role="menuitem"
              onClick={() => {
                setEditingBm(bm.key);
                setEditTitle(bm.title);
                setEditNote(bm.note ?? '');
              }}
            >
              <Pencil />
              {t('编辑')}
            </button>
            <button role="menuitem" onClick={() => run({ type: 'bookmarkPin', key: bm.key })}>
              <Pin />
              {bm.pinned ? t('取消置顶') : t('置顶')}
            </button>
            <button role="menuitem" onClick={() => run({ type: 'bookmarkDelete', key: bm.key })}>
              <Trash2 />
              {t('移除')}
            </button>
          </CardMenu>
        </div>
        {isEditing ? (
          <div className="bm-edit">
            <input
              type="text"
              maxLength={60}
              aria-label={t('书签标题')}
              placeholder={t('书签标题')}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
            />
            <input
              type="text"
              maxLength={80}
              aria-label={t('书签备注')}
              placeholder={t('可选备注（如关键结论或公式）')}
              value={editNote}
              onChange={(e) => setEditNote(e.target.value)}
            />
            <div className="bm-edit-actions">
              <button type="button" onClick={() => setEditingBm('')}>
                {t('取消')}
              </button>
              <button
                type="button"
                className="save-btn"
                disabled={busy || !editTitle.trim()}
                onClick={() =>
                  run({
                    type: 'bookmarkUpdate',
                    key: bm.key,
                    title: editTitle.trim(),
                    note: editNote.trim(),
                  })
                }
              >
                {t('保存')}
              </button>
            </div>
          </div>
        ) : (
          <button
            className={'bm-jump' + (here ? ' here' : '')}
            disabled={busy}
            title={t('回到收藏的这一轮问答') + t(' · ⌘ / Ctrl + 点击另开标签页')}
            aria-current={here ? 'page' : undefined}
            onClick={(e) =>
              run({
                type: 'bookmarkJump',
                key: bm.key,
                newTab: e.metaKey || e.ctrlKey,
              })
            }
          >
            <div className="bm-text">
              <div className="bm-title">{bm.title}</div>
              {bm.note && <div className="bm-note">{bm.note}</div>}
            </div>
            {status ? <em>{status}</em> : <ArrowUpRight aria-label={t('定位书签')} />}
          </button>
        )}
      </section>
    );
  }

  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <linearGradient id="gem" x1="0" y1="1" x2="1" y2="0">
            <stop stopColor="#eb6a95" />
            <stop offset=".48" stopColor="#755ff3" />
            <stop offset="1" stopColor="#32c1fa" />
          </linearGradient>
        </defs>
      </svg>
      <header>
        <div className="brand">
          <img src={owl} alt={t('阿咕')} title={t('我是阿咕，替你捎话，也替你记路。')} />
          {t('阿咕邮局')}
          <label className="language" title={t('语言')}>
            <Languages aria-hidden />
            <span>{language === 'en' ? 'English' : '简体中文'}</span>
            <ChevronDown aria-hidden />
            <select
              aria-label={t('语言')}
              value={choice}
              onChange={(e) => void chooseLanguage(e.target.value)}
            >
              <option value="auto">{t('跟随浏览器')}</option>
              <option value="zh-CN" lang="zh-CN">简体中文</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
          <button
            aria-label={t('入口呼吸光')}
            title={state.motion ? t('关闭呼吸光') : t('开启呼吸光')}
            aria-pressed={state.motion}
            onClick={() => run({ type: 'motion' })}
          >
            <Sparkles />
          </button>
        </div>
        <nav>
          {activeSites.map((site) => (
            <button key={site} disabled={busy} onClick={() => run({ type: 'launch', site })}>
              <Logo site={site} />
              {siteName(site)}
              <ArrowUpRight />
            </button>
          ))}
        </nav>
      </header>
      <main>
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label={t('记录分类')}>
            <button
              role="tab"
              aria-selected={tab === 'relay'}
              className={'tab' + (tab === 'relay' ? ' on' : '')}
              onClick={() => setTab('relay')}
            >
              {t('接力记录')}
              <em>{allGroups.length}</em>
              {tab !== 'relay' && activeHasRelay && <i className="dot" aria-hidden />}
            </button>
            <button
              role="tab"
              aria-selected={tab === 'bookmarks'}
              className={'tab' + (tab === 'bookmarks' ? ' on' : '')}
              onClick={() => setTab('bookmarks')}
            >
              <BookmarkIcon className="tab-icon" />
              {language === 'en' ? 'Bookmarks' : '书签'}
              <em>{allBookmarks.length}</em>
              {tab !== 'bookmarks' && activeHasBookmark && <i className="dot" aria-hidden />}
            </button>
          </div>
          <button
            className="search-toggle"
            aria-label={search ? t('关闭搜索') : t('搜索问题')}
            onClick={() => {
              setSearch(!search);
              setTerm('');
            }}
          >
            {search ? <X /> : <Search />}
          </button>
        </div>
        {search && (
          <input
            autoFocus
            type="search"
            placeholder={tab === 'relay' ? t('按问题标题或追问查找…') : t('按书签标题或备注查找…')}
            aria-label={tab === 'relay' ? t('搜索问题标题') : t('搜索书签')}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        )}

        {tab === 'relay' ? (
          <>
            {shown.length ? (
              shown.map(group)
            ) : (
              <div className="empty">
                <img src={owl} alt="" />
                <h3>{q ? t('没有匹配的记录') : allBookmarks.length ? t('还没有接力记录') : t('嗨，我是阿咕！')}</h3>
                <p>
                  {q
                    ? t('试试别的关键词')
                    : t('悬停或轻点回答下方的小猫头鹰，选择「再看一眼」或「接着聊」。')}
                </p>
              </div>
            )}
            {q && shownBookmarks.length > 0 && (
              <button className="cross-hit" onClick={() => setTab('bookmarks')}>
                {t('书签中另有 {0} 条匹配 →', shownBookmarks.length)}
              </button>
            )}
          </>
        ) : (
          <>
            {shownBookmarks.length ? (
              shownBookmarks.map(bookmarkCard)
            ) : (
              <div className="empty">
                <img src={owl} alt="" />
                <h3>{q ? t('没有匹配的书签') : t('还没有会话书签')}</h3>
                <p>
                  {q
                    ? t('试试别的关键词')
                    : t('在原页任意回答下方点「书签」，无需发起检视也能收藏那一轮随时回跳。')}
                </p>
              </div>
            )}
            {q && shown.length > 0 && (
              <button className="cross-hit" onClick={() => setTab('relay')}>
                {t('接力记录中另有 {0} 组匹配 →', shown.length)}
              </button>
            )}
          </>
        )}

        <footer>
          <LockKeyhole />
          {t('仅在本机保存短标题、可选短备注和位置索引。回答全文留在原页，书签不计入检视轮次。')}
        </footer>
      </main>
      {notice && (
        <div className="toast" role="status">
          {translateKnown(language, notice.text)}
          {notice.undo && (
            <button onClick={() => run({ type: 'undo', token: notice.undo! })}>{t('撤销')}</button>
          )}
        </div>
      )}
    </>
  );
}
