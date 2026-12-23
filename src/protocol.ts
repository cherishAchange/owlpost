import type { Language } from './i18n.ts';
import { browser } from 'wxt/browser';
import {
  emptyHistory,
  historyKey,
  type Bookmark,
  type Pair,
  type Point,
  type Review,
  type History,
  type Site,
} from './model.ts';
export type SelectedTurn = { index: number; pair: Pair; from: Point };
// 后台写入完成后给已打开的侧栏发送失效通知，不附带会话数据。
export const historyUpdated = 'relay:history-updated';
export type Job =
  | { type: 'deliver'; prompt: string; record: Omit<Review, 'target' | 'to'> }
  | { type: 'locate'; record: Review; side: 'from' | 'to'; turnIndex?: number; reader?: boolean }
  | { type: 'locateBookmark'; bookmark: Bookmark; reader?: boolean };
export type Request =
  | { type: 'launch'; site: Site }
  | {
      type: 'review';
      pair: Pair;
      from: Point;
      focus: string;
      parent: string | null;
      targetSite: Site;
      language: Language;
    }
  | {
      type: 'continue';
      turns: SelectedTurn[];
      focus: string;
      parent: string | null;
      targetSite: Site;
      language: Language;
      summarize?: boolean;
      keepHistory?: boolean;
    }
  | { type: 'repair'; key: string; target: string; promptHash: string }
  | { type: 'record'; row: Review }
  | {
      type: 'bind';
      key: string;
      point: Point;
      promptHash: string;
      automatic?: boolean;
      previous?: string;
    }
  | {
      type: 'jump';
      key: string;
      side: 'from' | 'to';
      turnIndex?: number;
      windowId?: number;
      newTab?: boolean;
    }
  | { type: 'pin' | 'delete'; group: string }
  | { type: 'bookmarkAdd'; point: Point; title: string; note?: string }
  | { type: 'bookmarkUpdate'; key: string; title: string; note?: string }
  | { type: 'bookmarkPin'; key: string }
  | { type: 'bookmarkDelete'; key: string }
  | { type: 'bookmarkJump'; key: string; windowId?: number; newTab?: boolean }
  | { type: 'undo'; token: string }
  | { type: 'motion' };
export type Command =
  | Job
  | { type: 'ready'; url: string; deliver: boolean }
  | { type: 'navigateReader'; url: string }
  | { type: 'current' };
export async function request(data: Request) {
  const result = await browser.runtime.sendMessage(data);
  if (!result?.ok) throw Error(result?.error ?? '未收到确认，请查看目标页面');
  return result.value as string | undefined;
}
export async function history(): Promise<History> {
  const result = await browser.storage.local.get(historyKey);
  const raw = result[historyKey] as History | undefined;
  return raw ? { ...emptyHistory(), ...raw, bookmarks: raw.bookmarks ?? [] } : emptyHistory();
}
