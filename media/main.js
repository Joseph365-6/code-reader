/* Code Reader —— 侧边栏 webview 逻辑
 * 1) 伪源码：语法着色 + 极慢向上滚动（无限循环）
 * 2) 悬浮下半区：浮出阅读面板，按窗口尺寸自动分页
 * 3) W/S 键 / 滚轮翻页；Alt+=/- 调正文字号，Alt+Shift+=/- 调源码字号
 */
(function () {
  'use strict';

  const vscode =
    typeof acquireVsCodeApi === 'function'
      ? acquireVsCodeApi()
      : { postMessage() {}, setState() {}, getState() { return null; } };

  const $ = (id) => document.getElementById(id);

  const root = $('app');
  const codeInner = $('codeInner');
  const panel = $('panel');
  const splitter = $('splitter');
  const bookBody = $('bookBody');
  const measurer = $('measurer');
  const footerTitle = $('footerTitle');
  const footerNum = $('footerNum');
  const pageInput = $('pageInput');
  const pageTotal = $('pageTotal');

  const state = {
    settings: {
      codeFontSize: 11,
      bookFontSize: 14,
      scrollMode: 'step',
      scrollSpeed: 3,
      stepPixels: 6,
      stepInterval: 3000,
      fontFamily: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, Georgia, serif',
      lineHeight: 1.8,
    },
    paras: [],
    pos: { p: 0, c: 0 },
    end: { p: 0, c: 0 },
    pages: [{ p: 0, c: 0 }],
    pageIndex: 0,
    total: 0,
    pendingPage: 0,
    paginating: false,
    layoutKey: '',
    panelRatio: 0.6,
    bookTitle: '',
    panelVisible: false,
    loopH: 1,
    offsetY: 0,
  };

  /* ============================================================
   *  一、伪源码
   * ============================================================ */

  const CODE_LINES = [
    'import {',
    '  useCallback,',
    '  useEffect,',
    '  useMemo,',
    '  useRef,',
    '  useState,',
    '} from "react";',
    'import { SearchIcon } from "./ui/icons";',
    'import { Listbox } from "./ui/listbox";',
    'import { Spinner } from "./ui/spinner";',
    'import { useDebounced } from "./hooks/use-debounced";',
    '',
    'export type CommandItem = {',
    '  id: string;',
    '  label: string;',
    '  hint?: string;',
    '  group?: string;',
    '};',
    '',
    'interface CommandPaletteProps {',
    '  open: boolean;',
    '  items: CommandItem[];',
    '  placeholder?: string;',
    '  onClose: () => void;',
    '  onPick: (item: CommandItem) => void;',
    '}',
    '',
    'const MAX_RESULTS = 12;',
    '',
    'export default function CommandPalette({',
    '  open,',
    '  items,',
    '  placeholder = "搜索命令…",',
    '  onClose,',
    '  onPick,',
    '}: CommandPaletteProps) {',
    '  const [query, setQuery] = useState("");',
    '  const [active, setActive] = useState(0);',
    '  const inputRef = useRef<HTMLInputElement>(null);',
    '  const debounced = useDebounced(query, 80);',
    '',
    '  // 打开时清空输入并聚焦',
    '  useEffect(() => {',
    '    if (!open) return;',
    '    setQuery("");',
    '    setActive(0);',
    '    inputRef.current?.focus();',
    '  }, [open]);',
    '',
    '  // 输入防抖后再过滤，避免每次按键都重排长列表',
    '  const results = useMemo(() => {',
    '    const keyword = debounced.trim().toLowerCase();',
    '    const pool = keyword',
    '      ? items.filter((it) => it.label.toLowerCase().includes(keyword))',
    '      : items;',
    '    return pool.slice(0, MAX_RESULTS);',
    '  }, [items, debounced]);',
    '',
    '  const commit = useCallback(',
    '    (index: number) => {',
    '      const hit = results[index];',
    '      if (!hit) return;',
    '      onPick(hit);',
    '      onClose();',
    '    },',
    '    [results, onPick, onClose]',
    '  );',
    '',
    '  // 键盘导航：上下移动、回车确认、Esc 关闭',
    '  useEffect(() => {',
    '    if (!open) return;',
    '    function handleKey(event: KeyboardEvent) {',
    '      const total = Math.max(1, results.length);',
    '      if (event.key === "ArrowDown") {',
    '        event.preventDefault();',
    '        setActive((i) => (i + 1) % total);',
    '      } else if (event.key === "ArrowUp") {',
    '        event.preventDefault();',
    '        setActive((i) => (i - 1 + total) % total);',
    '      } else if (event.key === "Enter") {',
    '        event.preventDefault();',
    '        commit(active);',
    '      } else if (event.key === "Escape") {',
    '        event.preventDefault();',
    '        onClose();',
    '      }',
    '    }',
    '    window.addEventListener("keydown", handleKey);',
    '    return () => window.removeEventListener("keydown", handleKey);',
    '  }, [open, active, results, commit, onClose]);',
    '',
    '  // 按 group 字段分组，未标记的归到「其他」',
    '  const groups = useMemo(() => {',
    '    const map = new Map<string, CommandItem[]>();',
    '    for (const item of results) {',
    '      const key = item.group ?? "其他";',
    '      const list = map.get(key) ?? [];',
    '      list.push(item);',
    '      map.set(key, list);',
    '    }',
    '    return Array.from(map.entries());',
    '  }, [results]);',
    '',
    '  if (!open) return null;',
    '',
    '  return (',
    '    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-[14vh]">',
    '      <div className="w-[560px] overflow-hidden rounded-xl bg-white shadow-xl">',
    '        <div className="flex items-center gap-[8px] border-b px-[12px] py-[10px]">',
    '          <SearchIcon className="size-[16px] opacity-60" />',
    '          <input',
    '            ref={inputRef}',
    '            value={query}',
    '            placeholder={placeholder}',
    '            onChange={(e) => setQuery(e.target.value)}',
    '            className="w-full bg-transparent text-[14px] outline-none"',
    '          />',
    '          {query !== debounced && <Spinner className="size-[14px]" />}',
    '        </div>',
    '',
    '        <Listbox className="max-h-[320px] overflow-y-auto py-[6px]">',
    '          {results.length === 0 && (',
    '            <p className="px-[14px] py-[10px] text-[13px] opacity-60">',
    '              没有匹配的结果',
    '            </p>',
    '          )}',
    '          {groups.map(([name, list]) => (',
    '            <section key={name} className="py-[4px]">',
    '              <h4 className="px-[14px] py-[4px] text-[11px] opacity-50">',
    '                {name}',
    '              </h4>',
    '              {list.map((item) => {',
    '                const index = results.indexOf(item);',
    '                return (',
    '                  <button',
    '                    key={item.id}',
    '                    onMouseEnter={() => setActive(index)}',
    '                    onClick={() => commit(index)}',
    '                    className="flex w-full items-center gap-[10px] px-[14px] py-[7px]"',
    '                  >',
    '                    <span className="flex-1 truncate text-[13px]">',
    '                      {item.label}',
    '                    </span>',
    '                    {item.hint && (',
    '                      <span className="text-[12px] opacity-50">{item.hint}</span>',
    '                    )}',
    '                  </button>',
    '                );',
    '              })}',
    '            </section>',
    '          ))}',
    '        </Listbox>',
    '      </div>',
    '    </div>',
    '  );',
    '}',
  ].join('\n');

  const TOKEN_RE =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(\b(?:import|export|from|default|const|let|var|function|return|if|else|for|while|switch|case|break|continue|new|class|extends|await|async|try|catch|finally|throw|typeof|instanceof|interface|type|as|void|this|null|undefined|true|false)\b)|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?\b)|(<\/?[A-Za-z][\w.:-]*|\/>)|([A-Za-z_$][\w$]*)(?=\s*\()/g;

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function highlight(line) {
    let out = '';
    let last = 0;
    let m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(line)) !== null) {
      if (m.index > last) out += esc(line.slice(last, m.index));
      const cls = m[1] ? 'cm' : m[2] ? 'str' : m[3] ? 'kw' : m[4] ? 'num' : m[5] ? 'tag' : 'fn';
      out += '<span class="t-' + cls + '">' + esc(m[0]) + '</span>';
      last = m.index + m[0].length;
      if (m[0].length === 0) TOKEN_RE.lastIndex += 1;
    }
    out += esc(line.slice(last));
    return out;
  }

  function buildCodeHtml() {
    return CODE_LINES.split('\n')
      .map((line, i) => {
        const num = String(i + 1);
        const body = line ? highlight(line) : '&nbsp;';
        return '<div class="cl"><span class="ln">' + num + '</span><span class="cd">' + body + '</span></div>';
      })
      .join('');
  }

  let stepTimer = 0;
  let rafId = 0;
  let lastTs = 0;

  // 步进间隔加一点随机抖动，看起来更像人手滚动，而不是节拍器
  function nextStepDelay() {
    const base = Math.max(200, Number(state.settings.stepInterval) || 3000);
    return base * (0.7 + Math.random() * 0.7);
  }

  function syncTransition() {
    if (state.settings.scrollMode !== 'step') {
      codeInner.style.transition = 'none';
      return;
    }
    const interval = Math.max(200, Number(state.settings.stepInterval) || 3000);
    const dur = Math.min(360, Math.max(90, Math.round(interval * 0.4)));
    codeInner.style.transition = 'transform ' + dur + 'ms cubic-bezier(.25,.8,.35,1)';
  }

  function paint() {
    codeInner.style.transform = 'translate3d(0,' + -state.offsetY + 'px,0)';
  }

  // 回卷 / 重排时瞬移，避免整屏倒着滑回去
  function paintInstant() {
    codeInner.style.transition = 'none';
    paint();
    void codeInner.offsetHeight;
    syncTransition();
  }

  function doStep() {
    if (state.loopH <= 1) return;
    const step = Math.max(1, Number(state.settings.stepPixels) || 6);
    const next = state.offsetY + step;
    if (next >= state.loopH) {
      state.offsetY = next % state.loopH;
      paintInstant();
    } else {
      state.offsetY = next;
      paint();
    }
  }

  function scheduleStep() {
    stepTimer = setTimeout(() => {
      stepTimer = 0;
      doStep();
      if (state.settings.scrollMode === 'step') scheduleStep();
    }, nextStepDelay());
  }

  function smoothTick(ts) {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(200, ts - lastTs);
    lastTs = ts;
    if (state.loopH > 1) {
      const speed = Number(state.settings.scrollSpeed) || 0;
      if (speed !== 0) {
        state.offsetY = (state.offsetY + (speed * dt) / 1000) % state.loopH;
        paint();
      }
    }
    rafId = requestAnimationFrame(smoothTick);
  }

  function stopMotion() {
    if (stepTimer) {
      clearTimeout(stepTimer);
      stepTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function startMotion() {
    stopMotion();
    lastTs = 0;
    if (state.settings.scrollMode === 'step') scheduleStep();
    else rafId = requestAnimationFrame(smoothTick);
  }

  function renderCode() {
    codeInner.style.fontSize = state.settings.codeFontSize + 'px';
    const oneCopy = buildCodeHtml();
    codeInner.innerHTML = '<div class="code-copy">' + oneCopy + '</div>';
    const first = codeInner.firstChild;
    const copyH = Math.max(1, first.getBoundingClientRect().height);
    const need = Math.max(2, Math.ceil((root.clientHeight * 2) / copyH) + 1);
    for (let i = 1; i < need; i++) {
      const copy = document.createElement('div');
      copy.className = 'code-copy';
      copy.innerHTML = oneCopy;
      codeInner.appendChild(copy);
    }
    state.loopH = copyH;
    state.offsetY = state.offsetY % copyH;
    paintInstant();
    startMotion();
  }

  /* ============================================================
   *  二、书籍解析（按原书段落切分）
   * ============================================================ */

  const HEADING_RE = /^(?:(?:第[0-9零一二三四五六七八九十百千万两]+[章节回卷部篇集])(?:[\s\u3000·:：、.]*.{0,30})?|Chapter\s+\d+.*|序章|楔子|前言|序言|引子|后记|尾声|附录|《[^》]{1,30}》)$/;

  function parseBook(text) {
    const src = String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u3000/g, '  ')
      .replace(/[ \t]+\n/g, '\n');

    const hasBlankLine = /\n[ \t]*\n/.test(src);
    let blocks;
    if (hasBlankLine) {
      blocks = src.split(/\n[ \t]*\n+/);
    } else {
      blocks = src.split('\n');
    }

    const paras = [];
    for (const block of blocks) {
      if (!block) continue;
      let t = hasBlankLine ? joinWrappedLines(block) : block.trim();
      t = t.replace(/\s+$/g, '');
      if (!t.trim()) continue;
      const heading = t.length <= 40 && HEADING_RE.test(t.trim());
      paras.push({ text: t, heading });
    }
    return paras;
  }

  // 空行分段时，块内被硬换行折断的中文行需要拼回去，避免出现半句成段
  function joinWrappedLines(block) {
    const lines = block.split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length <= 1) return lines[0] || '';
    let out = '';
    for (const ln of lines) {
      if (!out) {
        out = ln;
        continue;
      }
      const cjkEnd = /[\u4e00-\u9fff，。、；：！？”’）》]$/.test(out);
      const cjkStart = /^[\u4e00-\u9fff（“《]/.test(ln);
      out += cjkEnd && cjkStart ? ln : ' ' + ln;
    }
    return out;
  }

  /* ============================================================
   *  三、分页（按当前面板宽高动态量测）
   * ============================================================ */

  const BREAK_CHARS = '，。！？；：、）》”』】…—,.!?;:)]}" ';

  const DEFAULT_BOOK_FONT = '"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, Georgia, serif';

  function applyBookStyle(node) {
    const s = state.settings;
    node.style.fontSize = s.bookFontSize + 'px';
    node.style.lineHeight = String(s.lineHeight);
    node.style.fontFamily = s.fontFamily || DEFAULT_BOOK_FONT;
  }

  function mkPara(text, heading, cont) {
    const p = document.createElement('p');
    if (heading) p.className = 'h';
    else if (cont) p.className = 'cont';
    p.textContent = text;
    return p;
  }

  function measurePara(text, heading, cont) {
    const p = mkPara(text || '\u00A0', heading, cont);
    measurer.appendChild(p);
    const h = p.getBoundingClientRect().height;
    measurer.removeChild(p);
    return h;
  }

  function fitChars(text, avail, heading, cont) {
    if (avail <= 0) return 0;
    if (measurePara(text, heading, cont) <= avail) return text.length;
    let lo = 1;
    let hi = text.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (measurePara(text.slice(0, mid), heading, cont) <= avail) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best <= 0) return 0;
    // 尽量在标点/空格处断行，读起来更自然
    const floor = Math.max(1, best - 18);
    for (let i = best; i > floor; i--) {
      if (BREAK_CHARS.indexOf(text.charAt(i - 1)) >= 0) return i;
    }
    return best;
  }

  function buildPage(start) {
    const W = bookBody.clientWidth;
    const H = bookBody.clientHeight;
    if (W <= 0 || H <= 0) return null;

    measurer.style.width = W + 'px';
    measurer.innerHTML = '';

    const nodes = [];
    let p = start.p;
    let c = start.c;
    let used = 0;
    let guard = 0;

    while (p < state.paras.length && guard++ < 4000) {
      const para = state.paras[p];
      const cont = c > 0;
      const rest = cont ? para.text.slice(c) : para.text;
      if (!rest.trim()) {
        p += 1;
        c = 0;
        continue;
      }
      const avail = H - used;
      if (avail <= 2) break;

      const node = mkPara(rest, para.heading, cont);
      measurer.appendChild(node);
      const h = node.getBoundingClientRect().height;

      if (h <= avail + 0.5) {
        nodes.push(node);
        used += h;
        p += 1;
        c = 0;
        continue;
      }

      const k = fitChars(rest, avail, para.heading, cont);
      measurer.removeChild(node);
      if (k <= 0) break;

      nodes.push(mkPara(rest.slice(0, k), para.heading, cont));
      return { nodes, end: { p, c: c + k } };
    }

    return { nodes, end: { p, c } };
  }

  function hasContent(pos) {
    for (let i = pos.p; i < state.paras.length; i++) {
      const t = i === pos.p ? state.paras[i].text.slice(pos.c) : state.paras[i].text;
      if (t && t.trim()) return true;
    }
    return false;
  }

  function renderPage(page, start) {
    bookBody.innerHTML = '';
    for (const n of page.nodes) bookBody.appendChild(n);
    state.pos = { p: start.p, c: start.c };
    state.end = page.end;
    updateFooter();
  }

  /* ---- 全书分页：分批量测 + 分批打包，右下角因此能显示总页数 ---- */

  let paginateSeq = 0;

  function cmpPos(a, b) {
    return a.p - b.p || a.c - b.c;
  }

  function layoutKey() {
    const s = state.settings;
    return [bookBody.clientWidth, bookBody.clientHeight, s.bookFontSize, s.lineHeight, s.fontFamily].join('|');
  }

  function indexOfPos(pos) {
    let lo = 0;
    let hi = state.pages.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cmpPos(state.pages[mid], pos) <= 0) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  }

  function gotoIndex(i) {
    const start = state.pages[i];
    if (!start) return;
    const page = buildPage(start);
    if (!page || !page.nodes.length) return;
    state.pageIndex = i;
    renderPage(page, start);
  }

  function renderAt(pos) {
    const page = buildPage(pos);
    if (!page || !page.nodes.length) {
      showPlaceholder();
      return false;
    }
    renderPage(page, pos);
    return true;
  }

  function paginate(anchor) {
    const seq = ++paginateSeq;
    const N = state.paras.length;
    const H = bookBody.clientHeight;
    const W = bookBody.clientWidth;

    state.paginating = N > 0 && H > 0 && W > 0;
    state.pages = [{ p: 0, c: 0 }];
    state.total = 0;
    state.layoutKey = layoutKey();
    updateFooter();
    if (!state.paginating) return;

    measurer.style.width = W + 'px';
    const heights = new Array(N);
    let mi = 0;

    function measureStep() {
      if (seq !== paginateSeq) return;
      const t0 = performance.now();
      while (mi < N && performance.now() - t0 < 9) {
        const end = Math.min(N, mi + 80);
        measurer.innerHTML = '';
        const nodes = [];
        for (let i = mi; i < end; i++) {
          const el = mkPara(state.paras[i].text, state.paras[i].heading, false);
          measurer.appendChild(el);
          nodes.push(el);
        }
        for (let i = mi; i < end; i++) heights[i] = nodes[i - mi].getBoundingClientRect().height;
        mi = end;
      }
      measurer.innerHTML = '';
      if (mi < N) {
        setTimeout(measureStep, 0);
        return;
      }
      packStep();
    }

    let guard = 0;

    function packStep() {
      if (seq !== paginateSeq) return;
      const t0 = performance.now();

      while (performance.now() - t0 < 9) {
        if (guard++ > 200000) {
          finish();
          return;
        }
        const start = state.pages[state.pages.length - 1];
        let np = start.p;
        let nc = start.c;
        let used = 0;
        let moved = false;

        while (np < N) {
          const para = state.paras[np];
          const cont = nc > 0;
          const rest = cont ? para.text.slice(nc) : para.text;
          if (!rest.trim()) {
            np += 1;
            nc = 0;
            moved = true;
            continue;
          }

          const avail = H - used;
          if (avail <= 2) break;

          if (!cont) {
            const h = heights[np];
            if (h <= avail + 0.5) {
              used += h;
              np += 1;
              nc = 0;
              moved = true;
              continue;
            }
          }

          const k = fitChars(rest, avail, para.heading, cont);
          if (k <= 0) break;
          nc = (cont ? nc : 0) + k;
          moved = true;
          break;
        }

        const next = { p: np, c: nc };
        if (!hasContent(next)) {
          finish();
          return;
        }
        if (!moved || cmpPos(next, start) === 0) {
          // 极端尺寸下兜底，保证至少前进一个字符，避免死循环
          if (next.p < N) next.c += 1;
          else {
            finish();
            return;
          }
        }
        state.pages.push(next);
      }

      updateFooter();
      setTimeout(packStep, 0);
    }

    function finish() {
      if (seq !== paginateSeq) return;
      state.paginating = false;
      state.total = state.pages.length;
      if (state.pendingPage) {
        const want = Math.min(state.pendingPage, state.pages.length || 1);
        state.pendingPage = 0;
        gotoIndex(want - 1);
        return;
      }
      // 用当前位置重新定位：分页过程中用户可能已经手动跳到别的页
      const idx = indexOfPos(state.pos);
      state.pageIndex = idx;
      if (state.panelVisible && state.pages[idx] && cmpPos(state.pages[idx], state.pos) !== 0) {
        gotoIndex(idx);
      } else {
        updateFooter();
      }
    }

    measureStep();
  }

  function showPlaceholder() {
    bookBody.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'ph';
    p.textContent = state.paras.length
      ? '（当前窗口太小，无法排版）'
      : '未选择书籍 · 点击标题栏的书籍按钮，或执行命令「Code Reader: 选择书籍 (txt)」';
    bookBody.appendChild(p);
    updateFooter();
  }

  function updateFooter() {
    footerTitle.textContent = state.bookTitle || '';
    if (!state.paras.length) {
      pageInput.value = '';
      pageTotal.textContent = '';
      footerNum.title = '未选择书籍';
      return;
    }
    const known = state.pages.length || 1;
    const cur = Math.min(state.pageIndex + 1, known);
    const total = state.paginating ? '…' : String(known);
    // 用户正在输入时不要覆盖输入框内容
    if (document.activeElement !== pageInput && !state.pendingPage) pageInput.value = String(cur);
    pageTotal.textContent = '/ ' + total;
    footerNum.title = state.paginating ? '正在分页…' : '点击页码输入，回车跳转（Esc 取消）';
    const digits = Math.max(String(known).length, 2);
    pageInput.style.width = 'calc(' + digits + 'ch + 6px)';
  }

  /* ---- 页码输入跳转 ---- */

  function isPageInputFocused() {
    return document.activeElement === pageInput;
  }

  function commitPageInput() {
    const raw = String(pageInput.value || '').replace(/[^\d]/g, '');
    const known = state.pages.length || 1;
    const want = raw ? parseInt(raw, 10) : state.pageIndex + 1;
    if (state.paginating && want > known) {
      // 整本还没排完，先记下来，排完自动跳过去
      state.pendingPage = Math.max(1, want);
      pageInput.value = String(want);
      return;
    }
    const target = Math.min(known, Math.max(1, want));
    pageInput.value = String(target);
    if (target - 1 !== state.pageIndex) gotoIndex(target - 1);
    else updateFooter();
  }

  function stepPageInput(delta) {
    const known = state.pages.length || 1;
    const cur = parseInt(String(pageInput.value || '').replace(/[^\d]/g, ''), 10) || state.pageIndex + 1;
    const next = Math.min(known, Math.max(1, cur + delta));
    pageInput.value = String(next);
    commitPageInput();
  }

  function endPageInput() {
    pageInput.blur();
    updateFooter();
  }

  if (pageInput) {
    pageInput.addEventListener('focus', () => {
      pageInput.select();
    });

    pageInput.addEventListener('input', () => {
      const cleaned = String(pageInput.value || '').replace(/[^\d]/g, '').slice(0, 6);
      if (cleaned !== pageInput.value) pageInput.value = cleaned;
    });

    pageInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commitPageInput();
        endPageInput();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        endPageInput();
        return;
      }
      if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'w' || e.key === 'W' || e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        e.stopPropagation();
        stepPageInput(e.key === 'w' || e.key === 'W' ? -1 : 1);
        return;
      }
      // 输入框里的其他按键不要触发全局翻页/调字号
      e.stopPropagation();
    });

    pageInput.addEventListener('blur', () => {
      commitPageInput();
    });

    // 点到页码区域任意位置都聚焦输入框
    footerNum.addEventListener('mousedown', (e) => {
      if (e.target !== pageInput) {
        e.preventDefault();
        pageInput.focus();
        pageInput.select();
      }
    });
  }

  function nextPage() {
    if (!state.paras.length || state.paginating) return;
    if (state.pageIndex + 1 >= state.pages.length) return;
    gotoIndex(state.pageIndex + 1);
  }

  function prevPage() {
    if (!state.paras.length || state.paginating) return;
    if (state.pageIndex <= 0) return;
    gotoIndex(state.pageIndex - 1);
  }

  function rebuild() {
    if (!state.paras.length) {
      showPlaceholder();
      return false;
    }
    return renderAt(state.pos);
  }

  function reflow() {
    if (!state.paras.length) return;
    rebuild();
    paginate(state.pos);
  }

  function setBook(title, text) {
    state.bookTitle = title || '';
    state.paras = parseBook(text);
    state.pos = { p: 0, c: 0 };
    state.end = { p: 0, c: 0 };
    state.pageIndex = 0;
    state.pendingPage = 0;
    state.pages = [{ p: 0, c: 0 }];
    state.total = 0;
    bookBody.innerHTML = '';
    updateFooter();
    if (state.panelVisible) renderAt({ p: 0, c: 0 });
    paginate({ p: 0, c: 0 });
  }

  /* ============================================================
   *  四、悬浮 / 交互
   * ============================================================ */

  let showTimer = 0;
  let hideTimer = 0;
  let lastFocusAsk = 0;

  function showPanel() {
    if (state.panelVisible) return;
    state.panelVisible = true;
    panel.classList.add('show');
    root.classList.add('reading');
    rebuild();
    if (!state.pages.length || layoutKey() !== state.layoutKey || !state.total) {
      paginate(state.pos);
    }
    // 悬浮到阅读区时把键盘焦点交给 webview，保证 W/S 翻页可用（节流，避免反复抢焦点）
    const now = Date.now();
    if (!document.hasFocus() && now - lastFocusAsk > 1500) {
      lastFocusAsk = now;
      vscode.postMessage({ type: 'focus' });
    }
  }

  function hidePanel() {
    if (!state.panelVisible) return;
    state.panelVisible = false;
    panel.classList.remove('show');
    root.classList.remove('reading');
  }

  document.addEventListener('mousemove', (e) => {
    const rect = root.getBoundingClientRect();
    if (rect.height <= 0) return;

    const inside =
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (!inside) {
      clearTimeout(showTimer);
      showTimer = 0;
      hidePanel();
      return;
    }

    if (dragState) return; // 拖动分割线时不响应悬浮展开/收起

    const ratio = (e.clientY - rect.top) / rect.height;
    const showAt = 1 - state.panelRatio + 0.03;
    const hideAt = 1 - state.panelRatio - 0.04;

    if (!state.panelVisible) {
      if (ratio > showAt) {
        if (hideTimer) {
          clearTimeout(hideTimer);
          hideTimer = 0;
        }
        if (!showTimer) {
          showTimer = setTimeout(() => {
            showTimer = 0;
            showPanel();
          }, 110);
        }
      } else if (showTimer) {
        clearTimeout(showTimer);
        showTimer = 0;
      }
    } else if (ratio < hideAt) {
      if (showTimer) {
        clearTimeout(showTimer);
        showTimer = 0;
      }
      if (!hideTimer) {
        hideTimer = setTimeout(() => {
          hideTimer = 0;
          hidePanel();
        }, 140);
      }
    } else if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = 0;
    }
  });

  document.addEventListener('mouseleave', () => {
    if (dragState) return; // 拖分割线时指针可能移出 webview，别把面板收掉
    clearTimeout(showTimer);
    showTimer = 0;
    hidePanel();
  });

  panel.addEventListener('mousedown', () => {
    window.focus();
  });

  /* ---- 分割线：拖动改变阅读区高度 ---- */

  let dragState = null;
  let dragRaf = 0;

  function setPanelRatio(ratio) {
    const r = Math.max(0.16, Math.min(0.9, ratio));
    state.panelRatio = r;
    root.style.setProperty('--panel-h', (r * 100).toFixed(2) + '%');
    return r;
  }

  function syncPageToHeight() {
    // 拖动过程中只重排当前这一页，保持阅读位置不跳
    if (!state.paras.length) return;
    const page = buildPage(state.pos);
    if (page && page.nodes.length) {
      bookBody.innerHTML = '';
      for (const n of page.nodes) bookBody.appendChild(n);
      state.end = page.end;
    }
  }

  if (splitter) {
    splitter.addEventListener('pointerdown', (e) => {
      if (!state.panelVisible) return;
      e.preventDefault();
      dragState = {
        id: e.pointerId,
        startY: e.clientY,
        startRatio: state.panelRatio,
      };
      try {
        splitter.setPointerCapture(e.pointerId);
      } catch (_) {
        /* ignore */
      }
      document.body.classList.add('resizing');
      window.focus();
    });

    splitter.addEventListener('pointermove', (e) => {
      if (!dragState || e.pointerId !== dragState.id) return;
      const h = root.getBoundingClientRect().height;
      if (h <= 0) return;
      const dy = e.clientY - dragState.startY;
      setPanelRatio(dragState.startRatio - dy / h);
      if (!dragRaf) {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = 0;
          syncPageToHeight();
        });
      }
    });

    const endDrag = (e) => {
      if (!dragState) return;
      const id = dragState.id;
      dragState = null;
      document.body.classList.remove('resizing');
      try {
        splitter.releasePointerCapture(id);
      } catch (_) {
        /* ignore */
      }
      if (e && e.type === 'pointerup') {
        vscode.postMessage({ type: 'panelRatio', ratio: state.panelRatio });
      }
      reflow();
    };

    splitter.addEventListener('pointerup', endDrag);
    splitter.addEventListener('pointercancel', endDrag);

    splitter.addEventListener('dblclick', () => {
      setPanelRatio(0.6);
      vscode.postMessage({ type: 'panelRatio', ratio: state.panelRatio });
      reflow();
    });
  }

  window.addEventListener('keydown', (e) => {
    if (!state.panelVisible) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const key = e.key;

    // 直接敲数字 = 开始输入页码
    if (/^[0-9]$/.test(key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (!state.paras.length || !pageInput) return;
      e.preventDefault();
      pageInput.focus();
      pageInput.value = key;
      return;
    }

    if (!e.altKey && !e.ctrlKey && !e.metaKey) {
      if (key === 's' || key === 'S') {
        e.preventDefault();
        nextPage();
        return;
      }
      if (key === 'w' || key === 'W') {
        e.preventDefault();
        prevPage();
        return;
      }
    }
    if (key === 'PageDown' || key === 'j') {
      e.preventDefault();
      nextPage();
      return;
    }
    if (key === 'PageUp' || key === 'k') {
      e.preventDefault();
      prevPage();
      return;
    }
    if (key === ' ' && !e.shiftKey) {
      e.preventDefault();
      nextPage();
      return;
    }
    if (key === '=' || key === '+' || key === '-') {
      if (!e.altKey) return;
      e.preventDefault();
      const dir = key === '-' ? -1 : 1;
      changeFont(e.shiftKey ? 'code' : 'book', dir);
    }
  });

  function changeFont(target, delta) {
    const key = target === 'code' ? 'codeFontSize' : 'bookFontSize';
    const cur = Number(state.settings[key]) || (target === 'code' ? 11 : 14);
    const next = Math.max(8, Math.min(48, cur + delta));
    if (next === cur) return;
    state.settings[key] = next;
    if (target === 'code') {
      renderCode();
    } else {
      applyBookStyle(bookBody);
      applyBookStyle(measurer);
      rebuild();
    }
    vscode.postMessage({ type: 'font', target: target, delta: delta });
  }

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      renderCode();
      if (state.paras.length) reflow();
      else rebuild();
    }, 130);
  });

  /* ============================================================
   *  五、与扩展通信 / 启动
   * ============================================================ */

  function applySettings(s) {
    if (!s) return;
    if (s.codeFontSize) state.settings.codeFontSize = Number(s.codeFontSize);
    if (s.bookFontSize) state.settings.bookFontSize = Number(s.bookFontSize);
    if (s.scrollMode === 'step' || s.scrollMode === 'smooth') state.settings.scrollMode = s.scrollMode;
    if (typeof s.scrollSpeed === 'number') state.settings.scrollSpeed = s.scrollSpeed;
    if (s.stepPixels) state.settings.stepPixels = Number(s.stepPixels);
    if (s.stepInterval) state.settings.stepInterval = Number(s.stepInterval);
    if (s.lineHeight) state.settings.lineHeight = Number(s.lineHeight);
    if (s.fontFamily) state.settings.fontFamily = s.fontFamily;
    if (typeof s.panelRatio === 'number') setPanelRatio(s.panelRatio);
    if (s.theme) document.body.dataset.theme = s.theme === 'light' ? 'light' : 'dark';

    document.documentElement.style.setProperty('--code-font-size', state.settings.codeFontSize + 'px');
    applyBookStyle(bookBody);
    applyBookStyle(measurer);
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'settings') {
      applySettings(msg.settings);
      renderCode();
      rebuild();
    } else if (msg.type === 'book') {
      setBook(msg.title, msg.text);
      if (msg.error) {
        bookBody.innerHTML = '';
        const p = document.createElement('p');
        p.className = 'ph';
        p.textContent = msg.error;
        bookBody.appendChild(p);
      }
    }
  });

  // 初始化（含浏览器预览模式）
  applySettings(window.__CODE_READER_INIT__ && window.__CODE_READER_INIT__.settings);
  // 调试用：预览页 / 开发者工具里可以直接查 state
  window.__CR = state;
  document.body.dataset.theme = (window.__CODE_READER_INIT__ && window.__CODE_READER_INIT__.theme) || 'dark';
  applyBookStyle(bookBody);
  applyBookStyle(measurer);
  renderCode();

  if (window.__CODE_READER_INIT__) {
    const init = window.__CODE_READER_INIT__;
    setBook(init.title, init.text);
    if (init.visible) showPanel();
  }

  vscode.postMessage({ type: 'ready' });
})();
