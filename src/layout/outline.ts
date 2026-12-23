/* 每一段「直屬」的標題、圖說、目錄…。分頁、目錄、頁碼、附錄標記都要問同樣的問題，掃一次大家共用。 */
import { editor } from '../core/state.ts';

export interface Entry {
  el: HTMLElement;
  /** 第一個直屬的 h1～h3。 */
  heading: HTMLElement | null;
  /** 有編號的章（不是 .twthesis-fm）、前置或參考文獻的章、節。 */
  chapter: HTMLElement | null;
  front: HTMLElement | null;
  section: HTMLElement | null;
  /** 任何一個直屬的 h1，或 h2／h3。 */
  hasH1: boolean;
  hasSub: boolean;
  figure: HTMLElement | null;
  table: HTMLElement | null;
  contents: HTMLElement | null;
  /** 第一個直屬、不是空白的內文段落。 */
  paragraph: HTMLElement | null;
  keywords: boolean;
  appendix: boolean;
  /** 只有一個空段落。 */
  empty: boolean;
}

function scan(): Entry[] {
  const all: Entry[] = [];
  for (const el of editor.children as HTMLCollectionOf<HTMLElement>) {
    const e: Entry = { el, heading: null, chapter: null, front: null, section: null, hasH1: false, hasSub: false, figure: null, table: null, contents: null, paragraph: null, keywords: false, appendix: false, empty: false };
    all.push(e);
    let count = 0, blank = false;
    for (let child = el.firstElementChild as HTMLElement | null; child; child = child.nextElementSibling as HTMLElement | null) {
      count++;
      const tag = child.tagName, names = child.classList;
      if (tag === 'P') {
        const body = names.contains('md-p'), hollow = names.contains('md-empty');
        if (hollow) blank = true;
        else if (body) e.paragraph ??= child;
        if (names.length > 1 || !body) {
          if (names.contains('twthesis-cap-fig')) e.figure ??= child;
          if (names.contains('twthesis-cap-tab')) e.table ??= child;
        }
      } else if (tag === 'H1') {
        e.hasH1 = true; e.heading ??= child;
        if (names.contains('twthesis-fm')) e.front ??= child; else e.chapter ??= child;
      } else if (tag === 'H2') { e.hasSub = true; e.heading ??= child; e.section ??= child; }
      else if (tag === 'H3') { e.hasSub = true; e.heading ??= child; }
      if (names.length) {
        if (names.contains('twthesis-toc')) e.contents ??= child;
        if (names.contains('twthesis-keywords')) e.keywords = true;
        if (names.contains('twthesis-appendix-marker')) e.appendix = true;
      }
    }
    e.empty = blank && count === 1;
  }
  return all;
}

let shared: Entry[] | null = null;
let sharing = 0;

/** work 執行期間共用同一次掃描。期間不能增減段落，也不能改段落的第一層。 */
export function shareOutline<T>(work: () => T): T {
  sharing++;
  try { return work(); } finally { if (--sharing === 0) shared = null; }
}

export function outline(): Entry[] {
  return sharing ? (shared ??= scan()) : scan();
}

/** 目前有沒有被藏起來（空的圖目錄、純註解）。過程中會變，所以每次現查。 */
export const hidden = (e: Entry): boolean => e.el.style.display === 'none';
