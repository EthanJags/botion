// Local MCP server so AI assistants (Claude Code, Claude Desktop, …) can read and edit your Botion pages.
// Listens on 127.0.0.1 only and every request needs the secret token in mcp.json (in Botion's data folder).
// Tool calls are run by the app window, so edits appear live and can be undone with ⌘Z.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 39847;

const TOOLS = [
  {
    name: 'search_pages',
    description:
      'Search Botion pages by title and text. Returns page ids, titles, location (breadcrumb path) and a text snippet. With an empty query, returns the most recently edited pages.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Words to look for' }, limit: { type: 'number', description: 'Max results (default 20, max 100)' } },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'get_page',
    description: 'Read a page as Markdown (databases come back as a table), plus its sub-pages.',
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' } }, required: ['page_id'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'create_page',
    description: 'Create a new page, optionally inside another page, with Markdown content.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        content_markdown: { type: 'string', description: 'Page body in Markdown (headings, lists, to-dos "- [ ]", code, quotes, tables, links)' },
        parent_page_id: { type: 'string', description: 'Put the page inside this page. Omit for a top-level page.' },
        icon: { type: 'string', description: 'An emoji' },
      },
      required: ['title'],
    },
  },
  {
    name: 'append_to_page',
    description: 'Add Markdown content to the end of a page.',
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' }, content_markdown: { type: 'string' } }, required: ['page_id', 'content_markdown'] },
  },
  {
    name: 'replace_page_content',
    description: "Replace a page's content with new Markdown. Sub-pages and databases inside it are kept. The user can undo with ⌘Z.",
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' }, content_markdown: { type: 'string' } }, required: ['page_id', 'content_markdown'] },
    annotations: { destructiveHint: true },
  },
  {
    name: 'update_page',
    description: "Rename a page or change its emoji icon (icon: null removes it).",
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' }, title: { type: 'string' }, icon: { type: ['string', 'null'] } }, required: ['page_id'] },
  },
  {
    name: 'trash_page',
    description: 'Move a page to Trash (it can be restored).',
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' } }, required: ['page_id'] },
    annotations: { destructiveHint: true },
  },
  {
    name: 'restore_page',
    description: 'Restore a page from Trash.',
    inputSchema: { type: 'object', properties: { page_id: { type: 'string' } }, required: ['page_id'] },
  },
];

const INSTRUCTIONS =
  "Botion is the user's personal Notion-style workspace. Use search_pages to find pages and their ids, get_page to read one, and the other tools to write. Content is Markdown.";

function startMcp({ app, ipcMain, BrowserWindow, createWindow, userData }) {
  const cfgFile = path.join(userData(), 'mcp.json');
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  } catch {}
  if (cfg.enabled === false) return;
  if (typeof cfg.token !== 'string' || cfg.token.length < 32) cfg.token = crypto.randomBytes(32).toString('hex');

  // which window answers tool calls
  const ready = new Set();
  ipcMain.on('agent:ready', (e) => {
    ready.add(e.sender);
    e.sender.once('destroyed', () => ready.delete(e.sender));
  });
  const pending = new Map();
  ipcMain.on('agent:response', (_e, msg) => {
    const p = pending.get(msg && msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.result);
  });

  async function readyWindow() {
    const pick = () => {
      const focused = BrowserWindow.getFocusedWindow();
      if (focused && ready.has(focused.webContents)) return focused.webContents;
      return [...ready].find((wc) => !wc.isDestroyed());
    };
    let wc = pick();
    if (wc) return wc;
    if (!BrowserWindow.getAllWindows().length) createWindow();
    for (let i = 0; i < 100 && !wc; i++) {
      await new Promise((r) => setTimeout(r, 200));
      wc = pick();
    }
    if (!wc) throw new Error('Botion window is not ready');
    return wc;
  }

  async function callTool(name, args) {
    const wc = await readyWindow();
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Botion did not answer in time'));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      wc.send('agent:request', { id, tool: name, args: args || {} });
    });
  }

  async function handle(msg) {
    const { id, method, params } = msg || {};
    const reply = (result) => ({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
    if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Invalid request');
    if (id === undefined) return null; // notification
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: (params && params.protocolVersion) || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'botion', title: 'Botion', version: app.getVersion() },
          instructions: INSTRUCTIONS,
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: TOOLS });
      case 'tools/call': {
        const name = params && params.name;
        if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`);
        try {
          const result = await callTool(name, params.arguments);
          const text = name === 'get_page' && result && typeof result.markdown === 'string'
            ? `${JSON.stringify({ ...result, markdown: undefined }, null, 1)}\n\n${result.markdown}`
            : JSON.stringify(result, null, 1);
          return reply({ content: [{ type: 'text', text }], structuredContent: result && typeof result === 'object' && !Array.isArray(result) ? result : undefined });
        } catch (e) {
          return reply({ content: [{ type: 'text', text: e.message || String(e) }], isError: true });
        }
      }
      default:
        return fail(-32601, `Method not found: ${method}`);
    }
  }

  const tokenBuf = Buffer.from(cfg.token);
  const authed = (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const got = Buffer.from(m ? m[1] : '');
    return got.length === tokenBuf.length && crypto.timingSafeEqual(got, tokenBuf);
  };

  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, body === undefined ? {} : { 'content-type': 'application/json' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    // web pages must not reach this (no CORS, and browsers always send Origin)
    if (req.headers.origin) return send(403, { error: 'forbidden' });
    if (!authed(req)) return send(401, { error: 'unauthorized' });
    if (req.url.split('?')[0] !== '/mcp') return send(404, { error: 'not found' });
    if (req.method !== 'POST') return send(405, { error: 'method not allowed' });
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 8e6) req.destroy();
    });
    req.on('end', async () => {
      let msg;
      try {
        msg = JSON.parse(body);
      } catch {
        return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      }
      const out = Array.isArray(msg) ? (await Promise.all(msg.map(handle))).filter(Boolean) : await handle(msg);
      if (!out || (Array.isArray(out) && !out.length)) return send(202);
      send(200, out);
    });
  });

  const save = (port) => {
    cfg.port = port;
    cfg.url = `http://127.0.0.1:${port}/mcp`;
    try {
      fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
      fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 1), { mode: 0o600 });
      fs.chmodSync(cfgFile, 0o600);
    } catch {}
  };
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && server.__triedDefault !== true) {
      server.__triedDefault = true;
      server.listen(0, '127.0.0.1');
    } else console.warn('MCP server error:', e.message);
  });
  server.on('listening', () => save(server.address().port));
  server.listen(cfg.port || DEFAULT_PORT, '127.0.0.1');
  app.on('before-quit', () => server.close());
}

module.exports = { startMcp };
