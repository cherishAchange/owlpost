import { sectionMarker } from './prompts.ts';
import { sites, sleep, type Site } from './model.ts';
import { deepEditor, deepSend } from './deepseek.ts';

const visible = (s: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(s)).filter(
    (n) => n.getClientRects().length > 0
  );
export const current = () => location.origin + location.pathname;
export function blank(site: Site) {
  if (site === 'deepseek')
    return (
      location.href === sites.deepseek.home &&
      !document.querySelector(
        '.ds-virtual-list-visible-items [data-virtual-list-item-key],.ds-message'
      ) &&
      !busyComposer(site)
    );
  if (site === 'chatgpt') {
    return (
      location.href === sites.chatgpt.home &&
      !document.querySelector(
        'main [data-turn-key],main [data-accepted-prompt-id],main [data-response-body]'
      ) &&
      !busyComposer(site)
    );
  }
  return (
    current() === sites[site].home &&
    !document.querySelector(
      'user-query,model-response,[data-testid="send_message"],[data-testid="receive_message"]'
    )
  );
}
// Compare the material in each section separately. Editors may turn Markdown
// into rich text, remove list prefixes or add line breaks.
export function matchesPrompt(actual: string, expected: string) {
  const compact = (s: string) => s.replace(/\s/gu, '');
  if (!actual.trim()) return false;
  if (compact(actual) === compact(expected)) return true;
  const split = (s: string) => s.split(sectionMarker);
  const parts = split(expected),
    seen = split(actual);
  if (parts.length < 7 || parts.length !== seen.length) return false;
  const normalize = (s: string) =>
    s
      .replace(/^#+[ \t]+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
      .replace(/^\s*```[^\n]*$/gm, '')
      .replace(/\[([^\]\n]+)\]\([^\n)]+\)/g, '$1')
      .replace(/^[ \t]*[-•][ \t]+/gm, '')
      .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, '')
      .replace(/[\s*_`~#>|]/gu, '');
  return parts.every((part, i) => {
    const value = seen[i]!;
    if (i % 2 || !part.trim()) return part.trim() === value.trim();
    if (!value.trim()) return false;
    if (compact(part) === compact(value)) return true;
    const wanted = normalize(part);
    return wanted.length > 0 && wanted === normalize(value);
  });
}
function draftText(editor: HTMLElement) {
  const copy = editor.cloneNode(true) as HTMLElement;
  for (const n of copy.querySelectorAll('[contenteditable=false]')) {
    if (
      !n.matches('[class^=header-],[class^=lineNumbers-]') ||
      (!n.parentElement?.querySelector('pre') && !n.closest('pre'))
    )
      throw Error('输入框中出现不可编辑内容，未发送。请检查目标页草稿');
    n.remove();
  }
  if (copy.querySelector('img,video,iframe')) throw Error('输入框中出现附件，未发送');
  for (const el of copy.querySelectorAll('br,p,li,tr,pre,h1,h2,h3,h4,h5,h6,div')) el.after('\n');
  return copy.textContent ?? '';
}
function editorSelector(site: Site) {
  if (site === 'deepseek') return deepEditor;
  if (site === 'chatgpt') return 'form div.ProseMirror[role=textbox][contenteditable=true]';
  return site === 'gemini'
    ? 'rich-textarea .ql-editor[contenteditable=true]'
    : 'div.ProseMirror[contenteditable=true],[data-testid="chat_input_input"] [contenteditable=true]';
}

function busyComposer(site: Site) {
  if (
    Array.from(document.querySelectorAll<HTMLInputElement>('input[type=file]')).some(
      (input) => input.files?.length
    )
  )
    return true;
  return (
    visible(
      [
        'button[aria-label*="停止"]',
        'button[aria-label*="stop" i]',
        '[data-testid*="stop" i]',
        '[data-testid="chat_input_local_break_button"]',
        '[data-testid*="break_button" i]',
        '[data-testid="message_loading"]',
        '.stop-button',
        '.stop-icon',
        '[data-is-streaming="true"]',
        '[data-testid*="attachment"]',
        'button[aria-label*="移除文件"]',
        'button[aria-label*="remove file" i]',
        ...(site === 'chatgpt' || site === 'deepseek'
          ? [
              '[role=dialog]',
              'dialog[open]',
              'form button[aria-label*="移除"]',
              'form button[aria-label*="remove" i]',
            ]
          : []),
      ].join(',')
    ).length > 0
  );
}

// 阅读页只在能确认编辑框为空且没有生成或上传迹象时允许切换。
export function canLeaveReader(site: Site) {
  const editors = visible(editorSelector(site));
  const editor = editors[0];
  if (
    editors.length !== 1 ||
    !editor ||
    (site === 'deepseek' && ((editor as HTMLTextAreaElement).value || !deepSend(editor))) ||
    editor.innerText.trim() ||
    editor.textContent.trim() ||
    editor.querySelector('img,video,iframe,[contenteditable=false]')
  )
    return false;
  return !busyComposer(site);
}
// 仅在本次投递还没有触发粘贴时允许用户处理旧稿后继续。
export class ExistingChatDraft extends Error {}

export async function sendOnce(site: Site, prompt: string, pause = sleep) {
  const gem = site === 'gemini';
  const input = editorSelector(site);
  const send =
    site === 'chatgpt'
      ? 'button[type=submit]:is([aria-label="发送"],[aria-label="Send" i],[aria-label="Send message" i],[aria-label="Send prompt" i])'
      : gem
      ? 'button.send-button,button[aria-label="发送"],button[aria-label="Send" i],button[aria-label="Send message" i]'
      : 'button[data-testid="chat_input_send_button"],button[data-testid="send_btn"],button[aria-label="发送"],button[aria-label="Send" i]';
  const unique = () => {
    const es = visible(input);
    return es.length === 1 ? es[0] : undefined;
  };
  function guard(e?: HTMLElement) {
    if (!blank(site)) throw Error('目标页不是空白新会话，未发送');
    if (
      site === 'chatgpt' &&
      e &&
      (e.innerText.trim() || e.textContent.trim()) &&
      !e.querySelector('img,video,iframe,[contenteditable=false]')
    )
      throw new ExistingChatDraft('ChatGPT 有草稿，未发送');
    if (
      e &&
      ((site === 'deepseek' && (e as HTMLTextAreaElement).value) ||
        e.innerText.trim() ||
        e.textContent.trim() ||
        e.querySelector('img,[contenteditable=false]'))
    )
      throw Error('已有草稿或附件，未发送。请保留原稿并另开会话');
  }
  let editor: HTMLElement | undefined;
  // 允许网页在初始化时替换空框。写入后遇到变化必须停止。
  for (let i = 0; i < 50; i++) {
    const e = unique();
    guard(e);
    if (!e) {
      await pause(400);
      continue;
    }
    await pause(1200);
    guard(e);
    if (e.isConnected && unique() === e) {
      editor = e;
      break;
    }
  }
  if (!editor) throw Error('找不到稳定的输入框，未发送。请确认已登录');
  const stable = () => editor.isConnected && unique() === editor && blank(site);
  editor.focus();
  guard(editor);
  if (!stable() || document.activeElement !== editor) throw Error('输入框已变化，未发送');
  if (site === 'deepseek' && !deepSend(editor)?.classList.contains('ds-button--disabled'))
    throw Error('无法确认 DeepSeek 空白输入状态，未发送');
  let interrupted = false;
  const stop = (ev: Event) => {
    if (ev.isTrusted) interrupted = true;
  };
  const events = ['beforeinput', 'keydown', 'paste', 'drop', 'pointerdown'];
  for (const event of events) document.addEventListener(event, stop, true);
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', prompt);
    const useDefault = editor.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    );
    if (site === 'deepseek' && editor instanceof HTMLTextAreaElement) {
      // 未受信任的 paste 不会触发 textarea 的浏览器默认输入。只在页面未接管时补一次输入。
      await pause(100);
      if (
        useDefault &&
        !editor.value &&
        stable() &&
        !interrupted &&
        document.activeElement === editor
      ) {
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (!set) throw Error('无法填写输入框，未发送');
        set.call(editor, prompt);
        editor.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertFromPaste',
            data: prompt,
          })
        );
      }
    }
    await pause(1400);
    if (interrupted || !stable() || document.activeElement !== editor)
      throw Error('输入框或草稿已变化，未发送');
    if (site === 'deepseek') {
      const button = deepSend(editor);
      if ((editor as HTMLTextAreaElement).value !== prompt.replace(/\r\n?/g, '\n'))
        throw Error('未确认草稿内容，未发送。请在目标页核对后手动发送');
      if (!button || button.matches('.ds-button--disabled,[aria-disabled=true],[disabled]'))
        throw Error('无法确认发送按钮，未发送。请检查草稿');
      button.click();
      return;
    }
    const draft = draftText(editor);
    // ChatGPT 编辑器保留纯文本。只有发送后的回显才允许折叠 Markdown 代码围栏。
    const matches =
      site === 'chatgpt'
        ? editor.innerText.replace(/\r\n?/g, '\n') === prompt.replace(/\r\n?/g, '\n')
        : matchesPrompt(draft, prompt) || matchesPrompt(editor.innerText, prompt);
    if (!matches) throw Error('未确认草稿内容，未发送。请在目标页核对后手动发送');
    const buttons = visible(send).filter(
      (n) =>
        !n.matches(':disabled,[aria-disabled=true]') &&
        (site !== 'chatgpt' || (n as HTMLButtonElement).form === editor.closest('form'))
    );
    if (buttons.length !== 1) throw Error('无法确认发送按钮，未发送。请检查草稿');
    buttons[0]!.click();
  } finally {
    for (const event of events) document.removeEventListener(event, stop, true);
  }
}
