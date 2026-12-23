import { continuePresets, reviewPresets, isFollowup } from './prompts';
import { language, t, errorText, siteName, reviewLabel } from './language';
import { translateKnown, type Key, type Language } from './i18n';
import owl from './owl.svg?raw';
import css from './content.css?inline';
import {
  message,
  targets,
  pack,
  packContinue,
  omittedHistoryChars,
  type Bookmark,
  type ContinueOptions,
  type Pair,
  type Review,
  type Site,
} from './model';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const n = document.createElement(tag);
  n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
// All answer hosts share one parsed stylesheet, including in long conversations.
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);
export function mount() {
  const host = el('div');
  host.dataset.relayHost = '';
  host.lang = language;
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.adoptedStyleSheets = [sheet];
  return { host, shadow };
}
export function button(name: string, click: (event: MouseEvent) => void, cls = '') {
  const b = el('button', name, cls);
  b.type = 'button';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.isTrusted && !b.disabled) click(e);
  });
  return b;
}
function bird() {
  const span = el('span');
  span.innerHTML = owl;
  span.style.display = 'flex';
  return span;
}
export type TrayTurn = {
  id: string;
  index: number;
  title: string;
  selected: boolean;
  cached: boolean;
  chars: number;
};
export type TrayProps = {
  site: Site;
  turns: TrayTurn[];
  busy?: boolean;
  status?: string;
  onToggleTurn: (id: string) => void;
  onJumpTurn: (id: string) => void;
  onRecent3: () => void;
  onSelectAll: () => void;
  onClear: () => void;
  onNext: () => void;
  onExit: () => void;
};
type Action = [Key, () => Promise<unknown>];
export function widgets() {
  const { host, shadow } = mount();
  document.body.append(host);
  let dialog: HTMLDialogElement | undefined;
  let timer: number | undefined;
  let redrawDialog: (() => void) | undefined;
  let redrawNotice: (() => void) | undefined;
  const notice = el('section', '', 'notice');
  notice.setAttribute('role', 'status');
  const trayBox = el('section', '', 'tray');
  trayBox.setAttribute('aria-label', t('换家接着聊选轮面板'));
  trayBox.hidden = true;
  shadow.append(trayBox);

  function syncNoticeOffset() {
    notice.classList.toggle('above-tray', !trayBox.hidden);
  }
  function dismissNotice() {
    clearTimeout(timer);
    redrawNotice = undefined;
    notice.remove();
    notice.replaceChildren();
  }
  function notify(text: string | (() => string), actions: Action[] = [], timeout = 0) {
    clearTimeout(timer);
    const close = button('×', dismissNotice, 'close');
    const body = el('div');
    const labels: [HTMLButtonElement, Key][] = [];
    redrawNotice = () => {
      close.ariaLabel = t('关闭提示');
      body.textContent = typeof text === 'function' ? text() : translateKnown(language, text);
      for (const [b, key] of labels) b.textContent = t(key);
    };
    notice.replaceChildren(close, body);
    if (actions.length) {
      const row = el('div', '', 'row');
      for (const [name, task] of actions) {
        const b = button(name, () => {
          b.disabled = true;
          task().catch((err) => {
            if (!b.isConnected) return;
            b.disabled = false;
            text = message(err);
            body.textContent = errorText(err);
          });
        });
        labels.push([b, name]);
        row.append(b);
      }
      notice.append(row);
    }
    syncNoticeOffset();
    redrawNotice();
    shadow.append(notice);
    if (timeout) timer = window.setTimeout(dismissNotice, timeout);
  }
  function attachDialog(box: HTMLDialogElement, redraw: () => void, anchor?: HTMLElement) {
    redrawDialog = redraw;
    dialog?.close();
    dialog = box;
    box.addEventListener('focusin', ({ target }) => {
      host.toggleAttribute(
        'data-relay-editing',
        target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement,
      );
    });
    box.addEventListener('focusout', () => host.removeAttribute('data-relay-editing'));
    box.addEventListener('close', () => {
      box.remove();
      if (dialog === box) {
        host.removeAttribute('data-relay-editing');
        dialog = undefined;
        redrawDialog = undefined;
        anchor?.focus({ preventScroll: true });
      }
    });
    box.addEventListener('click', (e) => {
      const r = box.getBoundingClientRect();
      if (
        e.target === box &&
        (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      )
        box.close();
    });
    box.addEventListener('keydown', (e) => e.stopPropagation());
    shadow.append(box);
    box.showModal();
    function position() {
      if (!anchor) return;
      const r = anchor.getBoundingClientRect();
      if (innerWidth < 460 || !r.width) return;
      box.style.margin = '0';
      box.style.left =
        Math.max(10, Math.min(r.right - box.offsetWidth, innerWidth - box.offsetWidth - 12)) + 'px';
      box.style.top =
        Math.max(10, Math.min(r.bottom + 8, innerHeight - box.offsetHeight - 12)) + 'px';
    }
    position();
    return position;
  }
  function destination(
    site: Site,
    route: HTMLElement,
    send: HTMLButtonElement,
    input: HTMLTextAreaElement,
    initial?: Site,
  ) {
    const choices = targets(site);
    let selected = initial ?? choices[0]!;
    const buttons = choices.map((s) =>
      button(siteName(s), () => {
        if (input.disabled) return;
        selected = s;
        update();
      }),
    );
    function update() {
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i] === selected)));
      send.textContent = t('发送给 {0}', siteName(selected));
    }
    const picker = el('span', '', 'row');
    picker.setAttribute('role', 'group');
    picker.ariaLabel = t('选择目标厂商');
    picker.append(...buttons);
    route.className = 'row';
    route.append(picker);
    update();
    return () => selected;
  }
  type Draft = {
    target: Site;
    preview: boolean;
    text: string;
    summarize?: boolean;
    keepHistory?: boolean;
  };
  function review(
    anchor: HTMLButtonElement,
    site: Site,
    pair: Pair,
    parent: Review | undefined,
    submit: (focus: string, targetSite: Site, locale: Language) => Promise<void>,
    draft?: Draft,
  ) {
    const locale = language;
    const presets = reviewPresets[locale];
    const box = el('dialog');
    const followup = isFollowup(pair, parent);
    box.ariaLabel = followup ? t('接续检视') : t('再看一眼');
    const close = button('×', () => box.close(), 'close');
    close.ariaLabel = t('关闭');
    const header = el('header'),
      title = el('div', '', 'row');
    title.append(bird(), box.ariaLabel);
    header.append(title, close);
    const route = el(
      'p',
      siteName(site) + ' · ' + (followup
        ? parent!.kind === 'continue' ? parent!.label : reviewLabel(parent!.label)
        : t('原回答')) + ' → ',
    );
    const options = el('div', '', 'row');
    const input = el('textarea');
    input.rows = 2;
    input.ariaLabel = t('检视要求');
    const preview = el('details'),
      body = el('pre');
    preview.append(el('summary', t('查看粘贴内容')), body);
    const note = el(
      'p',
      followup
        ? t('发送原问题、这一轮结论和检视要求，不含更早的回答。')
        : t('使用原页复制的文字，不附带图片或文件。目标页会按粘贴规则排版。'),
    );
    const error = el('output');
    const send = button(
      '',
      () => {
        send.disabled = true;
        input.disabled = true;
        submit(input.value.trim(), target(), locale).then(
          () => box.close(),
          (e) => {
            send.disabled = false;
            input.disabled = false;
            error.textContent = errorText(e) + t('。请核对目标页，勿重复发送。');
          },
        );
      },
      'primary',
    );
    const target = destination(site, route, send, input, draft?.target);
    const controls: [string, HTMLButtonElement][] = [];
    function update() {
      for (const [value, b] of controls)
        b.setAttribute(
          'aria-pressed',
          String(value === input.value),
        );
      send.disabled = !input.value.trim();
      try {
        body.textContent = send.disabled ? t('请填写检视要求') : pack(pair, input.value, parent, locale);
        preview.querySelector('summary')!.textContent = send.disabled
          ? t('查看粘贴内容')
          : t('查看粘贴内容 · {0} 字符', body.textContent.length);
      } catch (e) {
        send.disabled = true;
        body.textContent = errorText(e);
      }
    }
    for (const name of Object.keys(presets) as (keyof typeof presets)[]) {
      const value = presets[name];
      const b = button(t(name), () => {
        if (!input.disabled) {
          input.value = value;
          update();
        }
      });
      controls.push([value, b]);
      options.append(b);
    }
    preview.open = draft?.preview ?? false;
    input.value = draft?.text ?? presets.核对事实;
    input.oninput = update;
    update();
    box.append(
      header,
      route,
      el('h3', t('想请它重点看什么？')),
      options,
      input,
      preview,
      note,
      error,
      send,
    );
    const position = attachDialog(box, () => {
      if (input.disabled) return;
      const preset = (Object.keys(presets) as (keyof typeof presets)[]).find((k) => presets[k] === input.value);
      review(anchor, site, pair, parent, submit, {
        text: preset ? reviewPresets[language][preset] : input.value,
        target: target(), preview: preview.open,
      });
    }, anchor);
    preview.ontoggle = position;
  }
  function editBookmark(
    anchor: HTMLElement | undefined,
    bookmark: Bookmark,
    onSave: (title: string, note: string) => Promise<void>,
    onRemove: () => Promise<void>,
  ) {
    const box = el('dialog');
    box.ariaLabel = t('编辑会话书签');
    const close = button('×', () => box.close(), 'close');
    close.ariaLabel = t('关闭');
    const header = el('header'),
      titleRow = el('div', '', 'row');
    titleRow.append(bird(), t('编辑会话书签'));
    header.append(titleRow, close);

    const titleLabel = el('label', t('书签标题（最多 60 字）'));
    const titleInput = el('input');
    titleInput.type = 'text';
    titleInput.maxLength = 60;
    titleInput.ariaLabel = t('书签标题');
    titleInput.value = bookmark.title;
    titleLabel.append(titleInput);

    const noteLabel = el('label', t('一句话备注（可选，最多 80 字，不保存回答全文）'));
    const noteInput = el('textarea');
    noteInput.rows = 2;
    noteInput.maxLength = 80;
    noteInput.ariaLabel = t('书签备注');
    noteInput.placeholder = t('例如：记录这轮的关键结论或公式…');
    noteInput.value = bookmark.note ?? '';
    noteLabel.append(noteInput);

    const error = el('output');
    const actions = el('div', '', 'row');
    actions.style.justifyContent = 'space-between';
    actions.style.marginTop = '12px';

    const save = button(
      t('保存书签'),
      () => {
        const nextTitle = titleInput.value.trim();
        if (!nextTitle) {
          error.textContent = t('请填写书签标题');
          return;
        }
        save.disabled = true;
        remove.disabled = true;
        onSave(nextTitle, noteInput.value.trim()).then(
          () => box.close(),
          (e) => {
            save.disabled = false;
            remove.disabled = false;
            error.textContent = errorText(e);
          },
        );
      },
      'primary',
    );
    save.style.width = 'auto';
    save.style.padding = '8px 16px';

    const remove = button(
      t('移除书签'),
      () => {
        save.disabled = true;
        remove.disabled = true;
        onRemove().then(
          () => box.close(),
          (e) => {
            save.disabled = false;
            remove.disabled = false;
            error.textContent = errorText(e);
          },
        );
      },
      'danger',
    );
    titleInput.oninput = () => {
      save.disabled = !titleInput.value.trim();
    };
    save.disabled = !titleInput.value.trim();
    actions.append(remove, save);
    box.append(header, titleLabel, noteLabel, error, actions);
    attachDialog(box, () => {
      if (remove.disabled) return;
      editBookmark(anchor, { ...bookmark, title: titleInput.value, note: noteInput.value }, onSave, onRemove);
    }, anchor);
  }
  function tray(props: TrayProps) {
    trayBox.hidden = false;
    syncNoticeOffset();
    const selected = props.turns.filter((t) => t.selected);
    const totalChars = selected.reduce((sum, t) => sum + t.chars, 0);

    const header = el('header');
    const title = el('div', '↪ ' + t('换家接着聊'), 'row');
    const close = button('×', props.onExit, 'close');
    close.ariaLabel = t('退出选择');
    close.title = t('退出选轮模式 (Esc)');
    header.append(title, close);

    const tools = el('div', '', 'tray-tools');
    tools.append(el('span', t('快捷：')));
    const bRecent = button(t('最近 3 轮'), props.onRecent3);
    const cached = selected.filter((t) => t.cached).length;
    const bAll = button(t('全部已加载 ({0})', props.turns.length - cached), props.onSelectAll);
    bRecent.title = t('追加当前已加载的最后 3 轮');
    bAll.title = t('追加当前已加载的全部轮次');
    const bClear = button(t('清空'), props.onClear);
    bRecent.disabled = !!props.busy;
    bAll.disabled = !!props.busy;
    bClear.disabled = !!props.busy || !selected.length;
    tools.append(bRecent, bAll, bClear);

    const list = el('div', '', 'tray-list');
    for (const turn of props.turns) {
      const row = el('div', '', 'tray-item');
      const toggle = button(
        '',
        () => props.onToggleTurn(turn.id),
        'item-toggle' + (turn.selected ? ' on' : ''),
      );
      toggle.disabled = !!props.busy;
      toggle.setAttribute('aria-pressed', String(turn.selected));
      toggle.append(
        el('strong', `${turn.selected ? '☑' : '☐'} #${turn.index}`),
        el('span', turn.title || t('第 {0} 轮问答', turn.index)),
      );
      const jump = button(turn.cached ? t('已缓存') : t('定位'), () => props.onJumpTurn(turn.id), 'item-jump');
      jump.disabled = turn.cached;
      jump.ariaLabel = turn.cached ? t('第 {0} 轮已缓存', turn.index) : t('滚动定位第 {0} 轮', turn.index);
      row.append(toggle, jump);
      list.append(row);
    }

    const children: HTMLElement[] = [header, tools, list];
    if (props.status) {
      children.push(el('div', props.status, 'tray-warn'));
    } else if (totalChars > 12000) {
      children.push(
        el('div', t('所选内容已超 1.2 万字，目标输入框可能变慢或超限，建议精简轮次。'), 'tray-warn'),
      );
    }

    const foot = el('div', '', 'tray-foot');
    foot.append(el('span', t('已按序选 {0} 轮 · {1} 字', selected.length, totalChars)));
    const next = button(t('下一步：写追问'), props.onNext, 'primary');
    next.disabled = !!props.busy || !selected.length;
    foot.append(next);
    children.push(foot);

    const scrollTop = trayBox.querySelector('.tray-list')?.scrollTop ?? 0;
    trayBox.replaceChildren(...children);
    list.scrollTop = scrollTop;
  }
  function hideTray() {
    trayBox.hidden = true;
    trayBox.replaceChildren();
    syncNoticeOffset();
  }
  function continueChat(
    site: Site,
    turns: { index: number; pair: Pair }[],
    submit: (focus: string, targetSite: Site, locale: Language, options: ContinueOptions) => Promise<void>,
    cached: number[],
    draft?: Draft,
  ) {
    const locale = language;
    const presets = continuePresets[locale];
    const box = el('dialog');
    box.ariaLabel = t('换家接着聊');
    const close = button('×', () => box.close(), 'close');
    close.ariaLabel = t('关闭');
    const header = el('header'),
      title = el('div', '', 'row');
    title.append(bird(), t('换家接着聊'));
    header.append(title, close);

    const indices = turns.map((t) => '#' + t.index).join(', ');
    const routeRow = el('div', '', 'row');
    routeRow.style.justifyContent = 'space-between';
    const route = el(
      'p',
      siteName(site) + ' · ' + t('已选 {0} 轮（{1}）', turns.length, indices) + ' → ',
    );
    route.style.margin = '4px 0';
    const reselect = button(t('重选轮次'), () => box.close());
    routeRow.append(route, reselect);
    const info = el('div');
    if (cached.length) {
      info.append(
        el(
          'div',
          t('{0} 暂未加载，将使用勾选时的副本，请核对预览。', cached.map((n) => '#' + n).join(', ')),
          'tray-warn',
        ),
      );
    }

    const options = el('div', '', 'row');
    const input = el('textarea');
    input.rows = 3;
    input.ariaLabel = t('继续提问内容');
    input.placeholder = t('输入你要继续追问的问题…');

    let wantSummarize = draft?.summarize ?? true;
    const summarizeRow = el('label', '', 'check-option');
    const summarizeBox = el('input');
    summarizeBox.type = 'checkbox';
    summarizeBox.checked = wantSummarize;
    summarizeRow.append(
      summarizeBox,
      el('span', t('附带前情总结存档（先简述核心问题与进展，方便继续接力）')),
    );

    const omittedChars = omittedHistoryChars(turns);
    let keepHistory = draft?.keepHistory ?? false;
    const historyRow = el('label', '', 'check-option');
    const historyBox = el('input');
    historyBox.type = 'checkbox';
    historyBox.checked = keepHistory;
    if (omittedChars > 0) {
      historyRow.append(
        historyBox,
        el('span', t('一并附带已省略的早期前情（约 {0} 字，适合上一跳未总结时使用）', omittedChars)),
      );
    } else {
      historyRow.hidden = true;
    }

    const preview = el('details'),
      body = el('pre');
    preview.append(el('summary', t('查看粘贴内容')), body);
    const note = el(
      'p',
      t('按原对话顺序拼装所选问答，在目标厂商的新会话粘贴并尝试发送一次，生成正式地址后自动收录。'),
    );
    const error = el('output');
    const currentOptions = (): ContinueOptions => ({
      summarize: activePreset !== '仅同步上下文待命' && wantSummarize,
      keepHistory: omittedChars > 0 && keepHistory,
    });
    const send = button(
      '',
      () => {
        send.disabled = true;
        input.disabled = true;
        summarizeBox.disabled = true;
        historyBox.disabled = true;
        submit(input.value.trim(), target(), locale, currentOptions()).then(
          () => box.close(),
          (e) => {
            send.disabled = false;
            input.disabled = false;
            historyBox.disabled = false;
            update();
            error.textContent = errorText(e) + t('。请核对目标页，勿重复发送。');
          },
        );
      },
      'primary',
    );

    const target = destination(site, route, send, input, draft?.target);
    let activePreset: keyof typeof presets | '' = '自由追问';
    const controls: [keyof typeof presets, HTMLButtonElement][] = [];
    function update() {
      for (const [key, b] of controls)
        b.setAttribute('aria-pressed', String(activePreset === key));
      const standby = activePreset === '仅同步上下文待命';
      summarizeBox.disabled = input.disabled || standby;
      summarizeBox.checked = !standby && wantSummarize;
      summarizeRow.classList.toggle('disabled', standby);
      const trimmed = input.value.trim();
      send.disabled = !trimmed;
      error.textContent = '';
      if (!trimmed) {
        body.textContent = t('请先填写继续提问内容，或选择上方快捷模板');
        preview.querySelector('summary')!.textContent = t('查看粘贴内容');
        return;
      }
      try {
        body.textContent = packContinue(turns, input.value, locale, currentOptions());
        preview.querySelector('summary')!.textContent =
          t('查看粘贴内容 · {0} 字符', body.textContent.length);
      } catch (e) {
        send.disabled = true;
        body.textContent = errorText(e);
      }
    }
    summarizeBox.onchange = () => {
      if (input.disabled || activePreset === '仅同步上下文待命') return;
      wantSummarize = summarizeBox.checked;
      update();
    };
    historyBox.onchange = () => {
      if (input.disabled) return;
      keepHistory = historyBox.checked;
      update();
    };
    for (const [name, value] of Object.entries(presets) as [
      keyof typeof presets,
      string,
    ][]) {
      const b = button(t(name), () => {
        if (input.disabled) return;
        activePreset = name;
        input.value = value;
        update();
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
      controls.push([name, b]);
      options.append(b);
    }
    function syncPreset() {
      const match = (Object.entries(presets) as [keyof typeof presets, string][]).find(
        ([k, v]) => k !== '自由追问' && v === input.value,
      );
      activePreset = match ? match[0] : input.value ? '' : '自由追问';
      update();
    }
    preview.open = draft?.preview ?? false;
    input.value = draft?.text ?? '';
    input.oninput = syncPreset;
    syncPreset();
    box.append(
      header,
      routeRow,
      info,
      el('h3', t('接下来想聊什么？')),
      options,
      input,
      summarizeRow,
      historyRow,
      preview,
      note,
      error,
      send,
    );
    attachDialog(box, () => {
      if (input.disabled) return;
      continueChat(site, turns, submit, cached, {
        text: activePreset ? continuePresets[language][activePreset] : input.value,
        target: target(),
        preview: preview.open,
        summarize: wantSummarize,
        keepHistory,
      });
    });
    input.focus();
  }
  return {
    notify,
    review,
    editBookmark,
    tray,
    hideTray,
    continueChat,
    refreshLanguage() {
      host.lang = language;
      trayBox.ariaLabel = t('换家接着聊选轮面板');
      redrawNotice?.();
      if (dialog?.open) redrawDialog?.();
    },
    hasDialog: () => !!dialog?.open,
    clear() {
      dismissNotice();
      hideTray();
      dialog?.close();
    },
    destroy() {
      host.remove();
      dismissNotice();
    },
  };
}
