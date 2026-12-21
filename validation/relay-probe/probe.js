(() => {
  const checks = window.__relayValidationChecks;
  delete window.__relayValidationChecks;
  if (!checks?.providers[location.hostname]) {
    console.warn('Relay B：请在扩展管理页重新加载验证扩展，再刷新测试页面。');
    return;
  }
  const { selector: answerSelector, hosts } = checks.providers[location.hostname];
  let session;
  let panel;
  const reloadKey = 'relay-probe-once';
  const targets = checks.cases.flatMap(item => [item.first, item.middle, item.last]);
  const elapsed = run => Math.round(performance.now() - run.start);
  function sampleDOM(run) {
    const nodes = document.querySelectorAll(answerSelector);
    const latest = nodes[nodes.length - 1]?.textContent || '';
    for (const target of targets) {
      if (latest.includes(target) && !run.dom.has(target)) run.dom.set(target, elapsed(run));
    }
  }

  function render(run) {
    if (!panel || session !== run) return;
    const lines = run.records.map(record => {
      const { kind, index, status, size, chunks, hits, state, first } = record;
      return `${kind}#${index} ${status} ${size}字 / ${chunks}段 ${hits.join(' ')} ${state} ${first ?? '-'}ms 始${record.start} 止${record.finish ?? '-'} ${record.format ?? ''}`;
    });
    panel.textContent = [
      ...Array.from(run.diagnostics, ([name, value]) => name + '=' + value),
      ...Array.from(run.matches, ([name, value]) => name + '=' + value),
      run.ended ? '已停止' : '采集中（90 秒）',
      `XHR ${run.xhr} · Fetch ${run.fetch} · 不可读 ${run.errors}`,
      ...lines, 'DOM ' + Array.from(run.dom, ([key, time]) => key + '@' + time).join(' ')
    ].join('\n');
  }

  function begin() {
    const run = { start: performance.now(), diagnostics: new Map(), matches: new Map(), dom: new Map(), records: [], xhr: 0, fetch: 0, errors: 0 };
    session = run;
    const timer = setInterval(() => {
      if (run !== session || performance.now() - run.start >= 90000) {
        clearInterval(timer);
        run.ended = true;
      } else sampleDOM(run);
      render(run);
    }, 100);
    render(run);
  }

  // 只输出测试答案所在字段的结构统计，避免记录原始报文。
  function inspectHistory(body, record) {
    function visit(value, depth) {
      if (depth > 20) return;
      if (Array.isArray(value)) {
        for (const child of value) visit(child, depth + 1);
      } else if (typeof value === 'string') {
        if (value.startsWith('[')) {
          try {
            visit(JSON.parse(value), depth + 1);
            return;
          } catch { /* 普通文本 */ }
        }
        for (let start = 0; start < targets.length; start += 3) {
          const group = targets.slice(start, start + 3);
          if (group.length !== 3 || !group.every(word => value.includes(word))) continue;
          const rows = value.split('\n').filter(line => line.trim().startsWith('|')).length;
          const code = value.includes('```') && value.includes('print("海棠")');
          record.hits.push(`字段${group[0]}:长${value.length}/表${rows}/代码${code}/末${value.trim().endsWith(group[2])}`);
        }
      }
    }
    for (const line of body.split('\n')) {
      if (!line.startsWith('[[')) continue;
      try { visit(JSON.parse(line), 0); } catch { /* 跳过不完整的帧 */ }
    }
  }

  function observe(kind, url) {
    const run = session;
    if (!run || run.ended) return;
    if (typeof url !== 'string' && !(url instanceof URL)) return;
    const { hostname, pathname } = new URL(url, location.href);
    if (!hosts.some(host => hostname === host || hostname.endsWith('.' + host))) return;
    const record = {
      kind: kind + '-' + (pathname.split('/').pop().match(/^[a-zA-Z_]{1,24}$/)?.[0] || 'other'),
      start: elapsed(run), index: ++run[kind], size: 0, chunks: 0, hits: [], state: '读取中'
    };
    function mark(label, value) {
      const key = kind + record.index + ':' + label;
      const old = run.matches.get(key);
      if (old === 'EXACT' || (old === 'SPACE' && value !== 'EXACT')) return;
      run.matches.set(key, value);
    }
    function note(key, value) {
      run.diagnostics.set(kind + record.index + ':' + key, value);
    }
    const ids = new Set();
    function correlate(text) {
      for (const match of text.matchAll(/\b(rc|r|c)_([0-9a-f]{12,24})\b/g)) {
        if (ids.size >= 12 || ids.has(match[0])) continue;
        ids.add(match[0]);
        const id = match[1];
        const order = ids.size;
        crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[0])).then(bytes => {
          const tag = new DataView(bytes).getUint32(0).toString(16);
          note(id + order, tag);
        }).catch(() => {});
      }
    }
    let history = '';
    const isChannel = pathname.endsWith('/processSession');
    let frame = '';
    function decodeFrames(text) {
      frame += text;
      const lines = frame.split('\n');
      frame = lines.pop().slice(-1048576);
      for (const line of lines) {
        for (const token of line.match(/[A-Za-z0-9+/_-]{24,}/g) || []) {
          if (token.length % 4 === 1) continue;
          const raw = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
          const utf8 = new TextDecoder().decode(Uint8Array.from(raw, ch => ch.charCodeAt(0)));
          correlate(utf8);
          checks.decoded(utf8, mark);
          if (targets.some(t => utf8.includes(t))) {
            const tail = utf8.slice(-24).replace(/[^,{}[\]":]/g, '.');
            note('tail', tail);
          }
        }
      }
    }
    let tail = '';
    let encodedTail = '';

    function inspectEncoding(text) {
      // 只统计本题答案，跨分段保留末尾未对齐的 Base64 字符。
      const input = encodedTail + text;
      const tokens = input.match(/[A-Za-z0-9+/_-]{12,}/g) || [];
      // 从末尾倒扫，避免长 Base64 后带分隔符时正则反复回溯。
      let start = input.length;
      while (start && /[A-Za-z0-9+/_-]/.test(input[start - 1])) start--;
      const trailing = input.slice(start);
      encodedTail = trailing.length > 128 ? trailing.slice(Math.floor(trailing.length / 4) * 4 - 64) : trailing;
      for (const token of tokens) {
        const aligned = token.slice(0, token.length - token.length % 4);
        const decoded = atob(aligned.replaceAll('-', '+').replaceAll('_', '/'));
        for (const target of targets) {
          const hit = 'b64:' + target;
          if (decoded.includes(target) && !record.hits.some(key => key.startsWith(hit + '@'))) {
            record.hits.push(hit + '@' + elapsed(run));
          }
        }
      }
      if (tokens.length && !record.hits.includes('长串')) record.hits.push('长串');
    }
    return {
      active: () => run === session && !run.ended,
      add(text, status) {
        if (!text || run !== session || run.ended) return;
        if (!isChannel && history.length < 262144) {
          history += text.slice(0, 262144 - history.length);
        }
        record.status = status;
        record.size += text.length;
        record.chunks++;
        const part = tail + text;
        tail = part.slice(-32);
        if (record.chunks === 1) {
          record.format = text.slice(0, 32).replace(/[a-zA-Z]/g, 'x').replace(/[0-9]/g, '0').replace(/[^x0,.:{}[\]"\s]/g,'?').replace(/\s/g,'_');
        }
        if (isChannel) {
          inspectEncoding(text);
          decodeFrames(text);
        }
        for (const word of [...targets, 'event:', 'data:']) {
          if (!record.hits.some(hit => hit.startsWith(word + '@')) && part.includes(word)) {
            record.hits.push(word + '@' + elapsed(run));
          }
        }
        if ((record.hits.length || pathname.endsWith('/processSession')) && record.first == null) {
          record.first = Math.round(performance.now() - run.start);
          run.records.push(record);
        }
      },
      end(state) {
        if (!this.active()) return;
        if (isChannel) decodeFrames('\n');
        frame = '';
        if (history && record.hits.length) {
          const sse = /^data:/m.test(history);
          checks.inspect(history, sse ? 'SSE' : 'JSON', mark);
          if (sse) {
            const events = Array.from(history.matchAll(/^event:\s*([a-zA-Z_]{1,40})/gm), match => match[1]);
            mark('events', [...new Set(events)].slice(-5).join(',') + ' last=' + events.at(-1));
          }
          if (pathname.endsWith('/batchexecute')) {
            inspectHistory(history, record);
            correlate(history);
          }
          if (sse) checks.traceFields(history, note);
        }
        history = '';
        record.finish = elapsed(run);
        record.state = state;
        if (state === '不可读') run.errors++;
        tail = '';
        encodedTail = '';
        render(run);
      }
    };
  }

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  const urls = new WeakMap();
  XMLHttpRequest.prototype.open = function (...args) {
    const result = originalOpen.apply(this, args);
    urls.set(this, args[1]);
    return result;
  };
  XMLHttpRequest.prototype.send = function (...args) {
    const reader = observe('xhr', urls.get(this));
    if (reader) {
      let offset = 0;
      const read = () => {
        if (!reader.active() || !['', 'text'].includes(this.responseType)) return;
        const text = this.responseText;
        reader.add(text.slice(offset), this.status);
        offset = text.length;
      };
      this.addEventListener('progress', read);
      let terminal = 'loadend';
      const events = ['load', 'error', 'abort', 'timeout'];
      const capture = event => { terminal = event.type; };
      for (const name of events) this.addEventListener(name, capture);
      this.addEventListener('loadend', () => {
        for (const name of events) this.removeEventListener(name, capture);
        this.removeEventListener('progress', read);
        read();
        if (['', 'text'].includes(this.responseType)) reader.end(terminal);
        else if (this.responseType === 'arraybuffer' && this.response) {
          reader.add(new TextDecoder().decode(this.response), this.status);
          reader.end('二进制结束');
        } else reader.end('不可读');
      }, { once: true });
    }
    return originalSend.apply(this, args);
  };

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const result = originalFetch.apply(this, args);
    const reader = observe('fetch', args[0]?.url ?? args[0]);
    if (reader) result.then(async response => {
      if (!reader.active() || !response.body) return;
      if (/^(image|audio|video|font)\/|javascript|text\/css/.test(response.headers.get('content-type') || '')) return;
      const stream = response.clone().body.getReader();
      const decoder = new TextDecoder();
      while (reader.active()) {
        const { done, value } = await stream.read();
        reader.add(decoder.decode(value, { stream: !done }), response.status);
        if (done) {
          reader.end('EOF');
          return;
        }
      }
      void stream.cancel().catch(() => {});
    }).catch(() => reader.end('不可读'));
    return result;
  };

  const armed = Number(sessionStorage.getItem(reloadKey));
  if (armed) {
    sessionStorage.removeItem(reloadKey);
    if (Date.now() - armed < 30000) begin();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const box = document.createElement('div');
    box.style.cssText = 'max-width:min(640px,85vw);position:fixed;right:12px;top:72px;z-index:2147483647;background:#172133;color:white;padding:10px;border-radius:8px;max-height:35vh;overflow:auto';
    const root = box.attachShadow({ mode: 'closed' });
    const button = document.createElement('button');
    button.textContent = '开始 90 秒验证';
    button.onclick = event => { if (event.isTrusted) begin(); };
    panel = document.createElement('pre');
    panel.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0;font:12px monospace';
    const reload = document.createElement('button');
    reload.textContent = '刷新并验证历史';
    reload.onclick = event => {
      if (!event.isTrusted) return;
      sessionStorage.setItem(reloadKey, String(Date.now()));
      location.reload();
    };
    root.append(button, reload, panel);
    document.body.append(box);
  }, { once: true });
})();
