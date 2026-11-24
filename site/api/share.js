// Share service: stores a shared page (JSON) in Vercel Blob and hands it back by id.
import { put, head } from '@vercel/blob';
import { randomBytes } from 'node:crypto';

const MAX_BYTES = 4 * 1024 * 1024; // Vercel functions accept ~4.5MB request bodies
const ID = /^[A-Za-z0-9_-]{6,64}$/;

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type');
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  if (typeof req.body === 'string') return req.body;
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > MAX_BYTES) throw Object.assign(new Error('This page is too big to share (max 4 MB, including images).'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'POST') {
      const raw = await readBody(req);
      if (raw.length > MAX_BYTES) return res.status(413).send('This page is too big to share (max 4 MB, including images).');
      const data = JSON.parse(raw);
      if (data?.v !== 1 || !Array.isArray(data.blocks) || !data.blocks.length || typeof data.rootId !== 'string')
        return res.status(400).send('Not a shareable page.');
      const id = randomBytes(9).toString('base64url');
      await put(`shares/${id}.json`, raw, { access: 'public', contentType: 'application/json', addRandomSuffix: false });
      return res.status(200).json({ id });
    }
    if (req.method === 'GET') {
      const id = String(req.query?.id || '');
      if (!ID.test(id)) return res.status(400).send('Bad id');
      let meta;
      try {
        meta = await head(`shares/${id}.json`);
      } catch {
        return res.status(404).send('Not found');
      }
      const r = await fetch(meta.url);
      if (!r.ok) return res.status(404).send('Not found');
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'public, max-age=60');
      return res.status(200).send(await r.text());
    }
    return res.status(405).send('Method not allowed');
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).send(e.status ? e.message : 'Share service error');
  }
}
