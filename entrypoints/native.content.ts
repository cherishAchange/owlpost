import { hostMatches } from '../src/model';
import { deepCopy, deepSources } from '../src/deepseek';
import { pairs } from '../src/read';

// Only the page world sees the writes made by the vendor's copy handlers.
export default defineContentScript({
  matches: hostMatches,
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const dou = location.hostname === 'www.doubao.com';
    const gpt = location.hostname === 'chatgpt.com';
    const deep = location.hostname === 'chat.deepseek.com';
    const questionCopy = dou
      ? 'button[data-testid=message_action_copy]'
      : gpt
      ? 'button:is([aria-label="复制消息"],[aria-label="Copy message" i])'
      : 'button:is([aria-label="复制提示"],[aria-label="Copy prompt" i])';
    const answerCopy = dou
      ? 'button[data-testid=message_action_copy]'
      : gpt
      ? '.turn-action-controls button:is([aria-label="复制"],[aria-label="Copy" i])'
      : 'button:is([aria-label="复制"],[aria-label="Copy" i])';
    let active: { click: Event; host: HTMLElement } | undefined;
    let batchUntil = 0;
    let batchRemaining = 0;
    let busy = false;
    const clearBatch = (event?: Event) => {
      if (!event || event.isTrusted) {
        batchUntil = 0;
        batchRemaining = 0;
      }
    };
    window.addEventListener(
      'click',
      (event) => {
        if (
          event.isTrusted &&
          event.target instanceof HTMLElement &&
          event.target.hasAttribute('data-relay-host')
        ) {
          active = { click: event, host: event.target };
          if (event.target.parentElement === document.body) {
            batchUntil = performance.now() + 2500;
            batchRemaining = 30;
          }
          setTimeout(() => {
            if (active?.click === event) active = undefined;
          }, 0);
        }
      },
      true,
    );
    for (const type of ['keydown', 'pagehide', 'blur'])
      window.addEventListener(type, clearBatch, type !== 'blur');
    document.addEventListener('relay-end-batch', () => clearBatch());

    // ChatGPT 在页面捕获阶段把按键和粘贴转给主编辑器。闭合的 Shadow DOM
    // 对页面只显示为 div，在这里隔开事件，同时保留浏览器对输入框的默认编辑。
    if (gpt) {
      const isolate = (e: Event) => {
        const host = e.target;
        if (
          host instanceof HTMLElement &&
          host === document.activeElement &&
          host.parentElement === document.body &&
          host.matches('[data-relay-host][data-relay-editing]')
        )
          e.stopImmediatePropagation();
      };
      for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput', 'paste'])
        window.addEventListener(type, isolate, true);
    }

    type Take = (text: Promise<string>) => void;
    // 页面可能在初始化时绑定 writeText。启动阶段只转发调用，不读取剪贴板。
    // 启动结束后恢复原方法，已经被缓存的引用也只在选中本轮时接收写入。
    let taking: Take | undefined;
    function interceptWrites(restore: (() => void)[]) {
      const cb = navigator.clipboard;
      if (!cb) return;
      for (const key of ['writeText', 'write'] as const) {
        const original = cb[key];
        if (typeof original !== 'function') continue;
        const prev = Object.getOwnPropertyDescriptor(cb, key);
        const fn = new Proxy(original, {
          apply(target, receiver, args) {
            if (!taking) return Reflect.apply(target, receiver, args);
            if (key === 'writeText') taking(Promise.resolve(args[0]));
            else {
              const items: ClipboardItem[] = args[0];
              const item = items.find((i) => i.types.includes('text/plain'));
              taking(item ? item.getType('text/plain').then((b) => b.text()) : Promise.resolve(''));
            }
            return Promise.resolve();
          },
        });
        Object.defineProperty(cb, key, { configurable: true, writable: true, value: fn });
        restore.push(() => {
          if (cb[key] !== fn) return;
          if (prev) Object.defineProperty(cb, key, prev);
          else Reflect.deleteProperty(cb, key);
        });
      }
    }
    if (gpt && document.readyState === 'loading') {
      const initial: (() => void)[] = [];
      const reset = () => initial.forEach((fn) => fn());
      try {
        interceptWrites(initial);
        window.addEventListener('load', reset, { once: true });
      } catch {
        reset();
      }
    }

    // 有些复制处理器异步创建选区，或者在 copy 事件中直接提供纯文本。
    // 不读取已有选区、输入框或用户草稿。事件使用独立的空 DataTransfer。
    function interceptCopy(take: Take, restore: (() => void)[]) {
      const original = document.execCommand;
      const descriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');
      const created = new WeakSet<Node>();
      function track(records: MutationRecord[]) {
        for (const record of records) for (const node of record.addedNodes) created.add(node);
      }
      const observer = new MutationObserver(track);
      observer.observe(document.body, { subtree: true, childList: true });
      const copy: Document['execCommand'] = (cmd, ...args) => {
        if (cmd.toLowerCase() !== 'copy') return original.call(document, cmd, ...args);
        track(observer.takeRecords());
        const field = document.activeElement;
        const selection = window.getSelection();
        const input = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement;
        const selected = input ? field : selection?.anchorNode;
        let staged = false;
        for (let n = selected; n && n !== document.body; n = n.parentNode) {
          if (created.has(n) && (input || n.contains(selection?.focusNode ?? null))) {
            staged = true;
            break;
          }
        }
        if (!staged && (input || !selection?.isCollapsed)) {
          take(Promise.resolve(''));
          return false;
        }
        const data = new DataTransfer();
        const event = new ClipboardEvent('copy', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        const receiver = staged && selected ? selected : document;
        const text = !receiver.dispatchEvent(event)
          ? data.getData('text/plain')
          : !staged
          ? ''
          : input
          ? field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)
          : String(selection);
        take(Promise.resolve(text));
        return !!text;
      };
      restore.push(() => {
        observer.disconnect();
        if (document.execCommand !== copy) return;
        if (descriptor) Object.defineProperty(document, 'execCommand', descriptor);
        else Reflect.deleteProperty(document, 'execCommand');
      });
      document.execCommand = copy;
    }

    function capture(button: HTMLElement, signal: AbortSignal, label: string): Promise<string> {
      const restore: (() => void)[] = [];
      const cleanup = () => {
        taking = undefined;
        while (restore.length) restore.pop()!();
      };
      return new Promise<string>((resolve, reject) => {
        const fail = () => {
          cleanup();
          reject(Error('未取得原生复制文本（' + label + '），请在原页核对'));
        };
        const timer = setTimeout(fail, 900);
        restore.push(
          () => clearTimeout(timer),
          () => signal.removeEventListener('abort', fail),
        );
        signal.addEventListener('abort', fail, { once: true });
        let taken = false;
        function take(text: Promise<string>) {
          if (taken) {
            fail();
            return;
          }
          taken = true;
          text.then(
            (value) => (typeof value === 'string' && value.trim() ? resolve(value) : fail()),
            fail,
          );
        }
        try {
          taking = take;
          interceptWrites(restore);
          if (gpt || deep) interceptCopy(take, restore);
          button.click();
        } catch {
          fail();
        }
      }).finally(cleanup);
    }
    function sources(target: HTMLElement) {
      if (deep) {
        const pair = pairs(document, 'deepseek').find((r) => r.a === target);
        if (!pair) throw Error('无法确认对应问题');
        return deepSources(target, pair.q);
      }
      if (gpt) {
        const turn = target.closest('[data-turn-key]');
        const pair = pairs(document, 'chatgpt').find((r) => r.a === target);
        if (!turn || !pair || !turn.contains(pair.q)) throw Error('无法确认对应问题');
        // 整条回答的复制按钮和正文在本轮的不同子树里。
        return { row: turn, prev: pair.q };
      }
      const q = dou ? '[data-testid=send_message]' : 'user-query';
      const a = dou ? '[data-testid=receive_message]' : 'model-response';
      const row = target.closest(a);
      const nodes = [...document.querySelectorAll(q + ',' + a)];
      const ix = row ? nodes.indexOf(row) : -1;
      const prev = nodes[ix - 1];
      if (
        !row ||
        !prev?.matches(q) ||
        (dou
          ? !pairs(document, 'doubao').some((r) => r.a === target && prev.contains(r.q))
          : nodes[ix + 1]?.matches(a)) ||
        (!dou && row.closest('.conversation-container') !== prev.closest('.conversation-container'))
      )
        throw Error('无法确认对应问题');
      return { row, prev };
    }
    document.addEventListener('relay-read-turn', async (event) => {
      const target = event.target;
      const direct =
        !!active?.click.eventPhase &&
        target instanceof HTMLElement &&
        active.host === target.nextElementSibling;
      const fromTray =
        !direct &&
        target instanceof HTMLElement &&
        target.nextElementSibling instanceof HTMLElement &&
        target.nextElementSibling.hasAttribute('data-relay-host') &&
        batchRemaining > 0 &&
        performance.now() < batchUntil;
      if (
        (!direct && !fromTray) ||
        busy ||
        !(target instanceof HTMLElement) ||
        !document.hasFocus()
      )
        return;
      active = undefined;
      if (fromTray) {
        batchRemaining--;
        batchUntil = performance.now() + 2500;
      }
      busy = true;
      const url = location.href;
      const abort = new AbortController();
      const stop = (e: Event) => {
        if (e.isTrusted) abort.abort();
      };
      const reply = (detail: object) =>
        target.dispatchEvent(
          new CustomEvent('relay-turn-result', { detail: JSON.stringify(detail) }),
        );
      try {
        const { row, prev } = sources(target);
        for (const type of ['keydown', 'pointerdown', 'pagehide', 'blur'])
          window.addEventListener(type, stop, { capture: type !== 'blur', signal: abort.signal });
        const check = () => {
          if (
            abort.signal.aborted ||
            !document.hasFocus() ||
            location.href !== url ||
            !target.isConnected ||
            !prev.isConnected ||
            (deep && (!row.contains(target) || row.previousElementSibling !== prev)) ||
            (gpt && (target.closest('[data-turn-key]') !== row || !row.contains(prev)))
          )
            throw Error('复制已中断，请重新选择');
        };
        async function copy(node: Element, label: string) {
          const selector = deep ? deepCopy : label === '问题' ? questionCopy : answerCopy;
          const find = () => node.querySelectorAll<HTMLElement>(selector);
          check();
          if (dou && !find().length) {
            node.dispatchEvent(
              new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }),
            );
            for (let i = 0; i < 12 && !find().length; i++)
              await new Promise((done) => setTimeout(done, 30));
          }
          check();
          const buttons = find();
          if (
            buttons.length !== 1 ||
            buttons[0]!.matches(':disabled,[aria-disabled=true],.ds-button--disabled')
          )
            throw Error('此条' + label + '暂不支持整条复制');
          return capture(buttons[0]!, abort.signal, label);
        }
        const question = await copy(prev, '问题');
        const answer = await copy(row, '回答');
        check();
        reply({ question, answer });
      } catch (err) {
        reply({ error: err instanceof Error ? err.message : '复制失败' });
      } finally {
        abort.abort();
        busy = false;
      }
    });
  },
});
