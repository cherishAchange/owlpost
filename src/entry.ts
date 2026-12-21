import { t, language } from './language';
import { art, fly } from './flight';
import { button, mount } from './widgets';

type EntryHandlers = {
  onReveal: (open: boolean) => void;
  onReview: (anchor: HTMLButtonElement) => void;
  onContinue: () => void;
  onBookmark: (anchor: HTMLButtonElement) => void;
  onPickToggle: () => void;
};
type EntrySelectState = {
  active: boolean;
  index: number;
  selectedOrder?: number;
  totalSelected: number;
  chars?: number;
  loading: boolean;
};

// The site can override the OS theme. Use the conversation's actual backdrop.
export function darkBackdrop(node: HTMLElement) {
  for (let p: HTMLElement | null = node; p; p = p.parentElement) {
    const bg = getComputedStyle(p).backgroundColor;
    const [r, g, b, alpha = 1] = bg.match(/[\d.]+/g)?.map(Number) ?? [];
    if (alpha >= 0.6 && r != null && g != null && b != null)
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
  }
  const scheme = getComputedStyle(node).colorScheme;
  return (
    scheme === 'dark' ||
    (scheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches)
  );
}

export function entry(handlers: EntryHandlers, revealed: boolean) {
  const { host, shadow } = mount();
  host.style.cssText = 'display:block;text-align:left;';
  const stage = document.createElement('div');
  stage.className = 'stage';
  const perch = art('perch');
  const trigger = button('', (e) => reveal(e.detail === 0), 'roost');
  trigger.append(perch);
  const actions = document.createElement('div');
  actions.className = 'inks';
  actions.setAttribute('role', 'group');
  const pick = button('', handlers.onPickToggle, 'pick');
  const label = document.createElement('span');
  label.className = 'pick-label';
  const detail = document.createElement('span');
  detail.className = 'pick-detail';
  pick.append(label, detail);
  pick.hidden = true;
  stage.append(trigger, actions, pick);
  shadow.append(stage);

  let saved = false;
  let selecting = false;
  let leaving: ReturnType<typeof fly> | undefined;
  let recallTimer: number | undefined;
  let bookmark: HTMLButtonElement | undefined;
  function setBookmark(value: boolean) {
    if (host.lang !== language) {
      host.lang = language;
      endFlight();
      for (const b of actions.querySelectorAll('button')) {
        const icon = b.classList[1]!;
        b.replaceChildren(actionArt(icon));
        if (icon === 'review') b.ariaLabel = t('再看一眼');
        if (icon === 'chat-on') {
          b.ariaLabel = t('接着聊');
          b.title = t('挑选多轮问答带去另一家接着聊');
        }
      }
    }
    actions.ariaLabel = t('对话操作');
    saved = value;
    stage.classList.toggle('saved', saved);
    trigger.ariaLabel = saved ? t('展开回答操作，已加书签') : t('展开回答操作');
    trigger.title = saved ? t('展开操作 · 已加书签') : t('再看一眼、接着聊、书签');
    if (bookmark) {
      bookmark.setAttribute('aria-pressed', String(saved));
      bookmark.ariaLabel = saved ? t('已加书签') : t('书签');
      bookmark.title = saved ? t('点击编辑书签标题或备注') : t('收藏本轮问答');
    }
  }
  function actionArt(icon: string) {
    const svg = art(icon);
    if (language === 'en') {
      const word = art(icon + '-en');
      word.prepend(svg.querySelector('.symbol')!);
      return word;
    }
    return svg;
  }
  function addAction(icon: string, name: string, run: (anchor: HTMLButtonElement) => void) {
    const b = button('', () => run(b), 'ink ' + icon);
    b.ariaLabel = name;
    b.append(actionArt(icon));
    actions.append(b);
    return b;
  }
  function showActions() {
    if (!bookmark) {
      addAction('review', t('再看一眼'), handlers.onReview).setAttribute('aria-haspopup', 'dialog');
      addAction('chat-on', t('接着聊'), handlers.onContinue).title = t('挑选多轮问答带去另一家接着聊');
      bookmark = addAction('mark', t('书签'), handlers.onBookmark);
      setBookmark(saved);
    }
    actions.hidden = false;
  }
  function endFlight() {
    if (!leaving) return;
    leaving.flight.onfinish = null;
    leaving.flight.cancel();
    leaving.trail.remove();
    leaving = undefined;
    trigger.hidden = true;
    trigger.inert = false;
    for (const animation of actions.getAnimations({ subtree: true })) animation.cancel();
    stage.classList.remove('leaving');
  }
  function reveal(keyboard: boolean) {
    if (selecting || revealed) return;
    trigger.classList.remove('returning');
    revealed = true;
    handlers.onReveal(true);
    showActions();
    if (keyboard || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      trigger.hidden = true;
      if (keyboard) actions.querySelector('button')!.focus({ preventScroll: true });
      return;
    }
    trigger.inert = true;
    stage.classList.add('leaving');
    leaving = fly(stage, perch, actions);
    leaving.flight.onfinish = endFlight;
  }
  // pointerenter also fires when a scroll or mode change places an owl under a
  // stationary mouse. Only real pointer movement should leave an answer open.
  trigger.addEventListener('pointermove', (e) => {
    if (e.isTrusted && e.pointerType === 'mouse' && !e.buttons) reveal(false);
  });
  function recall() {
    if (selecting || !revealed) return;
    clearTimeout(recallTimer);
    endFlight();
    revealed = false;
    handlers.onReveal(false);
    actions.hidden = true;
    trigger.classList.add('returning');
    trigger.hidden = false;
  }
  function onAnswerClick(e: MouseEvent) {
    if (!revealed || selecting || !e.isTrusted) return;
    clearTimeout(recallTimer);
    if (
      e.defaultPrevented || e.button !== 0 || e.detail > 1 ||
      e.ctrlKey || e.metaKey || e.shiftKey || e.altKey ||
      !(e.target instanceof Element) || !(e.currentTarget instanceof Element) ||
      !document.getSelection()?.isCollapsed
    ) return;
    const control = e.target.closest(
      'a,button,input,select,textarea,label,summary,[contenteditable="true"],[role="button"],[role="link"],[tabindex]:not([tabindex="-1"]),img,video,audio,canvas,svg',
    );
    if (control && e.currentTarget.contains(control)) return;
    // Leave the site's own click handling intact and allow a double click to select a word.
    recallTimer = window.setTimeout(() => {
      if (!e.defaultPrevented && document.getSelection()?.isCollapsed) recall();
    }, 200);
  }
  actions.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || selecting) return;
    e.stopPropagation();
    recall();
    trigger.focus({ preventScroll: true });
  });
  trigger.hidden = revealed;
  actions.hidden = !revealed;
  if (revealed) showActions();

  // Selection overlays the per-answer reveal state. The bird and label share
  // one trusted click target, including on newly mounted virtual rows.
  function setSelect(state: EntrySelectState) {
    if (selecting !== state.active) {
      clearTimeout(recallTimer);
      trigger.classList.remove('returning');
      endFlight();
      selecting = state.active;
      if (!revealed) (selecting ? pick : trigger).prepend(perch);
      trigger.hidden = selecting || revealed;
      actions.hidden = selecting || !revealed;
      pick.hidden = !selecting;
    }
    if (!selecting) return;
    const picked = state.selectedOrder != null;
    pick.disabled = state.loading;
    pick.setAttribute('aria-pressed', String(picked));
    label.textContent = state.loading
      ? t('正在读取…')
      : picked
      ? t('已加入续聊（第 {0}/{1} 段）', state.selectedOrder!, state.totalSelected)
      : t('加入续聊');
    detail.textContent = t('原会话 #{0}', state.index) + (state.chars ? t(' · {0} 字', state.chars) : '');
  }
  function dispose() {
    clearTimeout(recallTimer);
    endFlight();
  }
  return { host, stage, setBookmark, setSelect, onAnswerClick, dispose };
}
