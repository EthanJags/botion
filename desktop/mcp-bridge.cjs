#!/usr/bin/env node
// stdio MCP launcher for Botion: AI apps start this, it forwards each message to the Botion app's local
// MCP server (starting Botion in the background if it isn't open).
// Run with Botion's own runtime:  ELECTRON_RUN_AS_NODE=1 "/Applications/Botion.app/Contents/MacOS/Botion" <this file>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const dataDir =
  process.env.BOTION_DATA_DIR ||
  (process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'Botion')
    : process.platform === 'win32'
      ? path.join(process.env.APPDATA || os.homedir(), 'Botion')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Botion'));
const cfgFile = path.join(dataDir, 'mcp.json');

const readCfg = () => {
  try {
    return JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  } catch {
    return null;
  }
};

let launched = false;
function launchBotion() {
  if (launched) return;
  launched = true;
  if (process.platform === 'darwin') spawn('open', ['-g', '-b', 'local.notionclone.desktop'], { stdio: 'ignore', detached: true }).unref();
  else if (process.env.ELECTRON_RUN_AS_NODE) spawn(process.execPath, [], { stdio: 'ignore', detached: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } }).unref();
}

async function post(body) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const cfg = readCfg();
    if (cfg && cfg.url && cfg.token) {
      try {
        const r = await fetch(cfg.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${cfg.token}` },
          body,
        });
        return r.status === 202 ? '' : await r.text();
      } catch {}
    }
    launchBotion(); // not running (or still starting): open it and wait
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Could not reach Botion. Is it installed and is AI access turned on?');
}

function errorFor(line, message) {
  try {
    const m = JSON.parse(line);
    if (m && m.id !== undefined) return JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message } });
  } catch {}
  return '';
}

let buf = '';
let chain = Promise.resolve();
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    // keep replies in order
    chain = chain.then(async () => {
      let out;
      try {
        out = await post(line);
      } catch (e) {
        out = errorFor(line, e.message);
      }
      if (out) process.stdout.write(out.replace(/\n/g, '') + '\n');
    });
  }
});
process.stdin.on('end', () => chain.then(() => process.exit(0)));
