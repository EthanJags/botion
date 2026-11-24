// Electron main process for the Notion clone desktop app.
const { app, BrowserWindow, Menu, shell, protocol, net, ipcMain, nativeTheme, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const DEV_URL = process.env.VITE_DEV_SERVER_URL; // e.g. http://localhost:5173 when running `npm run desktop:dev`
const DIST = path.join(__dirname, '..', 'dist');
const ORIGIN = 'app://notion';
const isMac = process.platform === 'darwin';

// own data folder (never share one with the real Notion app)
app.setName('Botion');
{
  const dir = process.env.BOTION_DATA_DIR || path.join(app.getPath('appData'), 'Botion'); // override for testing
  const old = path.join(app.getPath('appData'), 'Notion Clone'); // the app's name before it became Botion
  try {
    if (!fs.existsSync(dir) && fs.existsSync(old)) fs.renameSync(old, dir);
  } catch {}
  app.setPath('userData', dir);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// ---------------------------------------------------------------- config / state
const userData = () => app.getPath('userData');
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(userData(), file), 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  try {
    fs.mkdirSync(userData(), { recursive: true });
    fs.writeFileSync(path.join(userData(), file), JSON.stringify(data, null, 1));
  } catch {}
}
/** Folder holding the Notion workspace snapshot (served at /__snapshot/ for the importer). */
function snapshotDir() {
  const cfg = readJson('config.json', {});
  const candidates = [process.env.NOTION_SNAPSHOT_DIR, cfg.snapshotDir, path.join(__dirname, '..', '..', 'notion-snapshot')];
  return candidates.find((d) => d && fs.existsSync(path.join(d, 'clone-import.json'))) || null;
}

// ---------------------------------------------------------------- app:// protocol
function registerProtocol() {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let rel = decodeURIComponent(u.pathname);
    if (rel.startsWith('/__snapshot/')) {
      const dir = snapshotDir();
      if (!dir) return new Response('No snapshot', { status: 404 });
      const file = path.normalize(path.join(dir, rel.slice('/__snapshot/'.length)));
      if (!file.startsWith(dir) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    }
    let file = path.normalize(path.join(DIST, rel));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
    return net.fetch(pathToFileURL(file).toString());
  });
}

// ---------------------------------------------------------------- windows
const baseUrl = () => (DEV_URL ? DEV_URL.replace(/\/$/, '') : ORIGIN);
const isAppUrl = (url) => url.startsWith(baseUrl());

function windowState() {
  return readJson('window-state.json', { width: 1320, height: 860 });
}

function createWindow(route, opts = {}) {
  const st = windowState();
  const offset = BrowserWindow.getAllWindows().length ? 28 : 0;
  const win = new BrowserWindow({
    width: opts.width || st.width,
    height: opts.height || st.height,
    x: st.x !== undefined ? st.x + offset : undefined,
    y: st.y !== undefined ? st.y + offset : undefined,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Notion',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 14, y: 11 },
    titleBarOverlay: isMac ? undefined : { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ffffffcf' : '#37352fcf', height: 36 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#191919' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
    },
  });
  if (st.maximized && !offset) win.maximize();
  const url = baseUrl() + '/' + (opts.newWindow ? '?newwindow=1' : '') + (route ? '#/' + route : '');
  win.loadURL(url);
  win.once('ready-to-show', () => !process.env.BOTION_BACKGROUND && win.show()); // BOTION_BACKGROUND: headless test runs

  // links: same-app popups become app windows, everything else opens in the default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      const hash = new URL(url).hash.replace(/^#\/?/, '');
      createWindow(hash, { newWindow: true });
      return { action: 'deny' };
    }
    if (/^(https?|mailto|tel):/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isAppUrl(url)) {
      e.preventDefault();
      if (/^(https?|mailto|tel):/.test(url)) shell.openExternal(url);
    }
  });
  const sendFullscreen = () => win.webContents.send('desktop:fullscreen', win.isFullScreen());
  win.on('enter-full-screen', sendFullscreen);
  win.on('leave-full-screen', sendFullscreen);
  const save = () => {
    if (win.isDestroyed() || win.isFullScreen()) return;
    const b = win.getNormalBounds();
    writeJson('window-state.json', { ...b, maximized: win.isMaximized() });
  };
  win.on('resize', save);
  win.on('move', save);
  win.on('close', save);
  return win;
}

const send = (cmd, arg) => {
  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  if (win) win.webContents.send('desktop:command', cmd, arg);
  else if (cmd === 'new-page') createWindow();
};

// ---------------------------------------------------------------- menu (mirrors the Notion desktop app)
function buildMenu() {
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { label: 'Settings…', accelerator: 'Cmd+,', click: () => send('settings') },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Page', accelerator: 'CmdOrCtrl+N', click: () => send('new-page') },
        { label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => send('new-tab') },
        { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow() },
        { type: 'separator' },
        { label: 'Search…', accelerator: 'CmdOrCtrl+K', click: () => send('search') },
        { label: 'Import…', click: () => send('import') },
        { type: 'separator' },
        { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => send('close-tab') },
        { label: 'Close Window', accelerator: 'CmdOrCtrl+Shift+W', role: 'close' },
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Settings', accelerator: 'Ctrl+,', click: () => send('settings') }, { role: 'quit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: (_, w) => w && w.webContents.send('desktop:command', 'undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: (_, w) => w && w.webContents.send('desktop:command', 'redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Page…', accelerator: 'CmdOrCtrl+F', click: (_, w) => w && w.webContents.send('desktop:command', 'find') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+\\', click: () => send('toggle-sidebar') },
        { label: 'Toggle Dark Mode', accelerator: 'CmdOrCtrl+Shift+L', click: () => send('toggle-theme') },
        { label: 'Comments', accelerator: 'CmdOrCtrl+Shift+M', click: () => send('comments') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'History',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => send('back') },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => send('forward') },
        { type: 'separator' },
        { label: 'Show Next Tab', accelerator: 'Ctrl+Tab', click: () => send('next-tab') },
        { label: 'Show Previous Tab', accelerator: 'Ctrl+Shift+Tab', click: () => send('prev-tab') },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: `Tab ${n === 9 ? 'Last' : n}`, accelerator: `CmdOrCtrl+${n}`, visible: false, click: () => send('select-tab', n) })),
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [{ label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: () => send('shortcuts') }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}


// ---------------------------------------------------------------- Spotlight (macOS)
// Pages are put in the system Spotlight index (Core Spotlight); clicking a result opens the page here.
let spotlight = null;
if (isMac && !process.env.BOTION_DATA_DIR) { // test copies with their own data folder stay out of Spotlight
  try {
    spotlight = require('./spotlight.node');
  } catch (e) {
    console.warn('Spotlight unavailable:', e.message);
  }
}
const hashItem = (o) => {
  const s = JSON.stringify([o.title, o.icon, o.path, o.text]);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
};
/** Page list for launchers (the Raycast extension reads this file and opens botion://page/<id>). */
function writePageList(items) {
  const pages = items
    .filter((it) => it && typeof it.id === 'string')
    .map((it) => ({ id: it.id, title: it.title, icon: it.icon || '', path: it.path || '', text: (it.text || '').slice(0, 300) }));
  writeJson('pages.json', { updated: Date.now(), pages });
}
function syncSpotlight(items) {
  if (!Array.isArray(items)) return;
  writePageList(items);
  if (!spotlight) return;
  const prev = readJson('spotlight-index.json', {});
  const next = {};
  const changed = [];
  for (const it of items) {
    if (!it || typeof it.id !== 'string') continue;
    const h = hashItem(it);
    next[it.id] = h;
    if (prev[it.id] !== h) changed.push(it);
  }
  const gone = Object.keys(prev).filter((id) => !(id in next));
  for (let i = 0; i < changed.length; i += 500) spotlight.index(JSON.stringify(changed.slice(i, i + 500)));
  if (gone.length) spotlight.remove(JSON.stringify(gone));
  writeJson('spotlight-index.json', next);
}
let pendingRoute = null;
function openPage(id) {
  const w = BrowserWindow.getAllWindows()[0];
  if (!app.isReady() || !w) {
    if (app.isReady()) createWindow(id);
    else pendingRoute = id;
    return;
  }
  if (w.isMinimized()) w.restore();
  w.show();
  w.focus();
  w.webContents.send('desktop:command', 'open-page', id);
}
app.on('continue-activity', (e, type, info) => {
  const id = info && (info.kCSSearchableItemActivityIdentifier || info.identifier);
  if (type === 'com.apple.corespotlightitem' && typeof id === 'string') {
    e.preventDefault();
    openPage(id);
  }
});

// botion://page/<id> links (used by the Raycast extension and shareable between apps)
const PAGE_LINK = /^botion:\/\/(?:page|open)\/([A-Za-z0-9_-]+)/;
function handleLink(url) {
  const m = typeof url === 'string' && url.match(PAGE_LINK);
  if (m) openPage(m[1]);
  return !!m;
}
if (process.defaultApp) {
  if (process.argv.length >= 2) app.setAsDefaultProtocolClient('botion', process.execPath, [path.resolve(process.argv[1])]);
} else app.setAsDefaultProtocolClient('botion');
app.on('open-url', (e, url) => {
  e.preventDefault();
  handleLink(url);
});

// ---------------------------------------------------------------- lifecycle
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  if (argv.some(handleLink)) return;
  const w = BrowserWindow.getAllWindows()[0];
  if (w) {
    if (w.isMinimized()) w.restore();
    w.focus();
  } else createWindow();
});

app.whenReady().then(() => {
  registerProtocol();
  buildMenu();
  ipcMain.handle('desktop:info', () => ({ platform: process.platform, snapshot: !!snapshotDir(), version: app.getVersion() }));
  ipcMain.on('desktop:new-window', (_, route) => createWindow(route, { newWindow: true }));
  ipcMain.on('desktop:spotlight', (_, items) => syncSpotlight(items));
  ipcMain.handle('desktop:spotlight-count', (_, q) => (spotlight?.count ? spotlight.count(String(q)) : -1));
  ipcMain.handle('desktop:choose-snapshot', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'], message: 'Choose the notion-snapshot folder' });
    if (r.canceled || !r.filePaths[0]) return false;
    writeJson('config.json', { ...readJson('config.json', {}), snapshotDir: r.filePaths[0] });
    return !!snapshotDir();
  });
  if (isMac && process.env.BOTION_BACKGROUND) app.dock.hide();
  if (isMac) app.dock.setMenu(Menu.buildFromTemplate([{ label: 'New Window', click: () => createWindow() }, { label: 'New Page', click: () => send('new-page') }]));
  createWindow(pendingRoute || undefined);
  pendingRoute = null;
  // local MCP server for AI assistants (see desktop/mcp.cjs)
  try {
    require('./mcp.cjs').startMcp({ app, ipcMain, BrowserWindow, createWindow: () => createWindow(), userData });
  } catch (e) {
    console.warn('MCP server unavailable:', e.message);
  }
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => !isMac && app.quit());
