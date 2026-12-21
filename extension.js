const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const VIEW_ID = 'codeReader.view';
const MAX_BOOK_BYTES = 12 * 1024 * 1024; // 12MB 上限，防止超大文件卡死 webview

/** @type {vscode.ExtensionContext} */
let ctx = null;
/** @type {ReaderViewProvider} */
let provider = null;

function activate(context) {
  ctx = context;
  provider = new ReaderViewProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('codeReader.selectBook', async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        openLabel: '选择书籍',
        title: '选择一本 txt 书籍',
        filters: { 文本文件: ['txt', 'text'] },
      });
      if (!picked || !picked.length) return;
      await context.globalState.update('bookPath', picked[0].fsPath);
      await provider.pushBook();
      await provider.reveal();
    }),
    vscode.commands.registerCommand('codeReader.reloadBook', async () => {
      await provider.pushBook();
    }),
    vscode.commands.registerCommand('codeReader.fontIncrease', () => {
      bumpFont('bookFontSize', 1);
    }),
    vscode.commands.registerCommand('codeReader.fontDecrease', () => {
      bumpFont('bookFontSize', -1);
    }),
    vscode.commands.registerCommand('codeReader.codeFontIncrease', () => {
      bumpFont('codeFontSize', 1);
    }),
    vscode.commands.registerCommand('codeReader.codeFontDecrease', () => {
      bumpFont('codeFontSize', -1);
    }),
    vscode.commands.registerCommand('codeReader.appearance', () => openAppearancePicker()),
    vscode.window.onDidChangeActiveColorTheme(() => {
      provider?.pushSettings();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration('codeReader') ||
        e.affectsConfiguration('editor.fontSize')
      ) {
        provider?.pushSettings();
      }
    })
  );
}

function deactivate() {
  provider = null;
  ctx = null;
}

async function openAppearancePicker() {
  const s = readSettings();
  const pct = Math.round(s.panelRatio * 100);
  const items = [
    { label: '$(add) 源码字号 +1', desc: `当前 ${s.codeFontSize}px`, run: () => bumpFont('codeFontSize', 1) },
    { label: '$(remove) 源码字号 -1', desc: `当前 ${s.codeFontSize}px`, run: () => bumpFont('codeFontSize', -1) },
    { label: '$(add) 书籍字号 +1', desc: `当前 ${s.bookFontSize}px`, run: () => bumpFont('bookFontSize', 1) },
    { label: '$(remove) 书籍字号 -1', desc: `当前 ${s.bookFontSize}px`, run: () => bumpFont('bookFontSize', -1) },
    { label: '$(arrow-up) 阅读区高度 +5%', desc: `当前 ${pct}%`, run: () => bumpPanel(0.05) },
    { label: '$(arrow-down) 阅读区高度 -5%', desc: `当前 ${pct}%`, run: () => bumpPanel(-0.05) },
    { label: '$(discard) 阅读区高度复位 60%', desc: '', run: () => setPanelRatio(0.6) },
  ];
  const picked = await vscode.window.showQuickPick(
    items.map((it) => ({ label: it.label, description: it.desc })),
    { title: 'Code Reader · 外观', placeHolder: '调整字号或阅读区高度' }
  );
  if (!picked) return;
  const hit = items.find((it) => it.label === picked.label);
  if (hit) await hit.run();
}

async function setPanelRatio(ratio) {
  const r = Math.max(0.16, Math.min(0.9, ratio));
  await ctx.globalState.update('panelRatio', r);
  provider?.pushSettings();
}

function bumpPanel(delta) {
  return setPanelRatio(Number(ctx.globalState.get('panelRatio') ?? 0.6) + delta);
}

function bumpFont(key, delta) {
  if (key === 'codeFontSize') {
    // 源码字号默认跟随编辑器/书籍字号，这里只记一个相对偏移
    const cur = Number(ctx.globalState.get('codeFontOffset') ?? 0);
    ctx.globalState.update('codeFontOffset', Math.max(-20, Math.min(30, cur + delta)));
  } else {
    const cfg = vscode.workspace.getConfiguration('codeReader');
    const cur = Number(ctx.globalState.get(key) ?? cfg.get(key) ?? 14);
    ctx.globalState.update(key, Math.max(8, Math.min(48, cur + delta)));
  }
  provider?.pushSettings();
}

function readSettings() {
  const cfg = vscode.workspace.getConfiguration('codeReader');
  const gs = ctx.globalState;
  const bookFontSize = Number(gs.get('bookFontSize') ?? cfg.get('bookFontSize') ?? 14);
  const editorSize = Number(vscode.workspace.getConfiguration('editor').get('fontSize')) || 13;
  const sync = cfg.get('codeFontSync') || 'editor';
  let codeBase;
  if (sync === 'book') codeBase = bookFontSize;
  else if (sync === 'editor') codeBase = editorSize;
  else codeBase = Number(cfg.get('codeFontSize') ?? 11);
  const codeFontSize = Math.max(8, Math.min(48, codeBase + Number(gs.get('codeFontOffset') ?? 0)));
  return {
    codeFontSize: codeFontSize,
    bookFontSize: bookFontSize,
    scrollMode: cfg.get('scrollMode') === 'smooth' ? 'smooth' : 'step',
    scrollSpeed: Number(cfg.get('scrollSpeed') ?? 3),
    stepPixels: Number(cfg.get('stepPixels') ?? 6),
    stepInterval: Number(cfg.get('stepInterval') ?? 3000),
    fontFamily: cfg.get('bookFontFamily') || '',
    lineHeight: Number(cfg.get('bookLineHeight') ?? 1.8),
    panelRatio: Number(gs.get('panelRatio') ?? 0.6),
    theme: currentThemeKind(),
  };
}

function currentThemeKind() {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight
    ? 'light'
    : 'dark';
}

/** 读取 txt 并按 BOM / UTF-8 -> GB18030 的顺序探测编码 */
function readTextFile(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('不是文件');
  const length = Math.min(stat.size, MAX_BOOK_BYTES);
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(length);
  try {
    fs.readSync(fd, buf, 0, length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return decodeBuffer(buf);
}

function decodeBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    try {
      return new TextDecoder('utf-16le').decode(buf.slice(2));
    } catch (_) {
      /* fallthrough */
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    try {
      return new TextDecoder('gb18030').decode(buf);
    } catch (_e) {
      return buf.toString('utf8');
    }
  }
}

class ReaderViewProvider {
  constructor(context) {
    this.context = context;
    /** @type {vscode.WebviewView | undefined} */
    this.view = undefined;
    this.disposables = [];
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };
    view.webview.html = this.getHtml(view.webview);

    this.disposables.forEach((d) => d.dispose());
    this.disposables = [
      view.webview.onDidReceiveMessage((msg) => this.onMessage(msg)),
      view.onDidChangeVisibility(() => {
        if (view.visible) this.pushSettings();
      }),
      view.onDidDispose(() => {
        this.view = undefined;
      }),
    ];
  }

  reveal() {
    if (this.view) this.view.show(true);
    return Promise.resolve();
  }

  post(message) {
    return this.view ? this.view.webview.postMessage(message) : Promise.resolve(false);
  }

  pushSettings() {
    this.post({ type: 'settings', settings: readSettings() });
  }

  async pushBook() {
    const filePath = ctx.globalState.get('bookPath', '');
    if (!filePath) {
      await this.post({ type: 'book', title: '', text: '' });
      return;
    }
    try {
      const text = readTextFile(filePath);
      const title = path.basename(filePath).replace(/\.[^.]+$/, '');
      await this.post({ type: 'book', title, text });
    } catch (err) {
      await this.post({
        type: 'book',
        title: '',
        text: '',
        error: `无法读取书籍：${err && err.message ? err.message : err}`,
      });
    }
  }

  async onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'ready':
        this.pushSettings();
        await this.pushBook();
        break;
      case 'panelRatio': {
        const r = Math.max(0.16, Math.min(0.9, Number(msg.ratio) || 0.6));
        await ctx.globalState.update('panelRatio', r);
        break;
      }
      case 'font': {
        const key = msg.target === 'code' ? 'codeFontSize' : 'bookFontSize';
        bumpFont(key, Number(msg.delta) >= 0 ? 1 : -1);
        break;
      }
      case 'pickBook':
        await vscode.commands.executeCommand('codeReader.selectBook');
        break;
      case 'focus':
        // 悬浮到阅读区时把焦点交给 webview，保证 W/S 翻页可用（仅一次，避免抢焦点）
        vscode.commands.executeCommand(`${VIEW_ID}.focus`).then(undefined, () => {});
        break;
      default:
        break;
    }
  }

  getHtml(webview) {
    const nonce = makeNonce();
    const mediaUri = (file) =>
      webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', file));
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${mediaUri('style.css')}" />
  <title>Source</title>
</head>
<body data-theme="dark">
  <div id="app">
    <div id="code"><div id="codeInner"></div></div>
    <div id="panel">
      <div id="bookBody"></div>
      <div id="footer">
        <span id="footerTitle"></span>
        <span id="footerNum" title="点击页码输入，回车跳转（Esc 取消）"><input id="pageInput" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="6" aria-label="页码" /><span id="pageTotal"></span></span>
      </div>
    </div>
    <div id="splitter" title="拖动调整阅读区高度，双击复位"></div>
    <div id="measurer"></div>
  </div>
  <script nonce="${nonce}" src="${mediaUri('main.js')}"></script>
</body>
</html>`;
  }
}

function makeNonce() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) out += chars.charAt(Math.floor(Math.random() * chars.length));
  return out;
}

module.exports = { activate, deactivate };
