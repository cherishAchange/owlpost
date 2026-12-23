export const sites = {
  doubao: { name: '豆包', home: 'https://www.doubao.com/chat/' },
  gemini: { name: 'Gemini', home: 'https://gemini.google.com/app' },
  chatgpt: { name: 'ChatGPT', home: 'https://chatgpt.com/' },
  deepseek: { name: 'DeepSeek', home: 'https://chat.deepseek.com/' },
} as const;
export type Site = keyof typeof sites;
export const activeSites = Object.keys(sites) as Site[];
export const hostMatches = activeSites.map((s) => new URL(sites[s].home).origin + '/*');
export const targets = (source: Site) => activeSites.filter((s) => s !== source);
export function targetHome(source: Site, target: Site) {
  if (!activeSites.includes(source) || !targets(source).includes(target))
    throw Error('请确认目标厂商');
  return sites[target].home;
}
export {
  cleanQuestion,
  continueTurnChars,
  omittedHistoryChars,
  original,
  pack,
  packContinue,
  type ContinueOptions,
} from './prompts.ts';
export type Pair = { question: string; answer: string };
export type Point = { url: string; id: string; hash: string; renderedHash?: string };
export type SourceTurn = {
  index: number;
  title: string;
  point: Point;
};
export type Review = {
  key: string;
  kind?: 'review' | 'continue';
  parent: string | null;
  group: string;
  title: string;
  label: string;
  time: number;
  from: Point;
  fromTurns?: SourceTurn[];
  target: string;
  promptHash: string;
  to?: Point;
  // 只有自动关联且未接续的版本允许继续更新。旧版手动记录默认固定。
  automatic?: boolean;
};
export type Bookmark = {
  key: string;
  point: Point;
  title: string;
  note?: string;
  pinned?: boolean;
  time: number;
};
export type History = {
  rows: Review[];
  bookmarks?: Bookmark[];
  pins: string[];
  motion: boolean;
};
export const emptyHistory = (): History => ({ rows: [], bookmarks: [], pins: [], motion: true });
export const historyKey = 'relay-history-v1';
export function siteOf(url: string): Site {
  const u = new URL(url);
  const site = activeSites.find(
    (s) => new URL(sites[s].home).origin === u.origin,
  );
  if (!site || u.username || u.password) throw Error('不支持的模型页面');
  return site;
}
export const temporary = (url: string) => url.startsWith(sites.doubao.home + 'local_');
export function conversation(url: string) {
  try {
    const site = siteOf(url);
    if (site === 'chatgpt' || site === 'deepseek') {
      const base = sites[site].home + (site === 'chatgpt' ? 'c/' : 'a/chat/s/');
      return url.startsWith(base) && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(url.slice(base.length));
    }
    const base = sites[site].home + (site === 'gemini' ? '/' : '');
    return !temporary(url) && url.startsWith(base) && /^[\w-]+$/.test(url.slice(base.length));
  } catch {
    return false;
  }
}
export async function digest(s: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function point(url: string, id: string, pair: Pair): Promise<Point> {
  if (!conversation(url) || !id) throw Error('请等待会话地址和回答加载');
  return {
    url,
    id: await digest(id),
    hash: await digest(JSON.stringify([pair.question, pair.answer])),
  };
}
export const same = (a: Point | undefined, b: Point) =>
  !!a && a.url === b.url && a.id === b.id && a.hash === b.hash;
export const rootKey = (p: Point) => [p.url, p.id, p.hash].join('|');
export function shortText(s: string, limit = 52) {
  return Array.from(s.replace(/\s+/g, ' ').trim()).slice(0, limit).join('');
}
export function groupForSource(rows: Review[], url: string, points: Point[]) {
  const roots = rows.filter((r) => !r.parent && r.from.url === url);
  const hit = roots.find(
    (r) => !points.some((p) => p.id === r.from.id && p.hash !== r.from.hash),
  );
  return hit?.group ?? rootKey(points.at(-1)!);
}
export function repairCandidate(rows: Review[], url: string, hash: string) {
  if (!conversation(url) || siteOf(url) !== 'doubao' || rows.some((r) => r.target === url)) return;
  const matches = rows.filter((r) => r.promptHash === hash);
  const r = matches[0];
  if (matches.length === 1 && r && temporary(r.target) && !r.to) return r;
}
export function add(history: History, row: Review, restoring = false) {
  if (
    !conversation(row.from.url) ||
    (!conversation(row.target) && !(restoring && temporary(row.target))) ||
    siteOf(row.target) === siteOf(row.from.url)
  )
    throw Error('检视地址不符');
  if (history.rows.some((r) => r.key === row.key || r.target === row.target))
    throw Error('该会话已记录');
  const parent = history.rows.find((r) => r.key === row.parent);
  if (row.parent) {
    if (!parent || parent.target !== row.from.url) throw Error('来源已移除或版本已变化');
    if (row.kind === 'continue') {
      const turn1 = row.fromTurns?.find((t) => t.point.id === parent.to?.id);
      if (turn1 && !same(parent.to, turn1.point)) throw Error('来源已移除或版本已变化');
    } else if (parent.kind !== 'continue' || row.from.id === parent.to?.id) {
      if (!same(parent.to, row.from)) throw Error('来源已移除或版本已变化');
    }
  }
  const expectedGroup = parent?.group ?? groupForSource(history.rows, row.from.url, row.fromTurns?.map((t) => t.point) ?? [row.from]);
  if (row.group !== expectedGroup && row.group !== (parent?.group ?? rootKey(row.from)))
    throw Error('来源分组不符');
  history.rows.push(row);
}
export function bind(
  history: History,
  key: string,
  to: Point,
  automatic = false,
  previous?: string,
) {
  const record = history.rows.find((r) => r.key === key);
  if (!record || record.target !== to.url) throw Error('检视记录不存在或会话已变化');
  if (record.to) {
    if (record.to.id !== to.id || (!record.automatic && !same(record.to, to)))
      throw Error('已记录其他版本');
    if (automatic && (!record.automatic || record.to.hash !== previous)) throw Error('记录已更新');
  }
  record.automatic = automatic;
  record.to = to;
}
export function groups(history: History) {
  const result = new Map<string, Review[]>();
  for (const row of history.rows) {
    const list = result.get(row.group) ?? [];
    list.push(row);
    result.set(row.group, list);
  }
  return [...result.values()].sort(
    (a, b) =>
      Number(history.pins.includes(b[0]!.group)) - Number(history.pins.includes(a[0]!.group)) ||
      b.at(-1)!.time - a.at(-1)!.time,
  );
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : '操作未确认，请检查目标页';
export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
