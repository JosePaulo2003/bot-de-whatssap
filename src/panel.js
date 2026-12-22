'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');
const { HttpError, text, systemNotification, grafanaNotifications } = require('./notifications');
function equal(a, b) { return timingSafeEqual(createHash('sha256').update(String(a)).digest(), createHash('sha256').update(String(b)).digest()); }
function createServer(config, store, transport) {
  const sessions = new Map(), limits = new Map();
  function limit(key, maximum, window = 60000) {
    const now = Date.now();
    if (limits.size > 10000) for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
    if (limits.size > 10000 && !limits.has(key)) throw new HttpError(429, 'Servidor ocupado. Tente novamente.');
    let entry = limits.get(key);
    if (!entry || entry.until <= now) { entry = { count: 0, until: now + window }; limits.set(key, entry); }
    if (++entry.count > maximum) throw new HttpError(429, 'Limite de requisições atingido. Aguarde.');
  }
  async function body(req) {
    if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Envie application/json.');
    return new Promise((resolve, reject) => {
      let chunks = [], length = 0, overflow = false;
      req.on('data', chunk => {
        if (overflow) return;
        length += chunk.length;
        if (length > 65536) { overflow = true; chunks = []; reject(new HttpError(413, 'Corpo excede 64 KB.')); return; }
        chunks.push(chunk);
      });
      req.once('end', () => {
        if (overflow) return;
        try {
          const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!value || Array.isArray(value) || typeof value !== 'object') return reject(new HttpError(400, 'Objeto JSON esperado.'));
          resolve(value);
        } catch { reject(new HttpError(400, 'JSON inválido.')); }
      });
      req.once('error', () => reject(new HttpError(400, 'Requisição interrompida.')));
      req.once('aborted', () => reject(new HttpError(400, 'Requisição interrompida.')));
    });
  }
  function session(req) {
    const id = /(?:^|;\s*)ctic_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const value = sessions.get(id);
    if (!value || value.until < Date.now()) { sessions.delete(id); throw new HttpError(401, 'Entre no painel.'); }
    return { ...value, id };
  }
  function origin(req) { if (req.headers.origin && req.headers.origin !== config.publicUrl) throw new HttpError(403, 'Origem não autorizada.'); }
  function json(res, status, value, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(value)); }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const route = new URL(req.url, config.publicUrl).pathname;
      const ip = req.socket.remoteAddress || 'unknown';
      if (req.method === 'GET' && route === '/healthz') return json(res, 200, { ok: true, service: 'CTIC-BOT' });
      const assets = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/mascote.png': ['mascote.png', 'image/png'] };
      if (req.method === 'GET' && assets[route]) { const [file, type] = assets[route]; res.writeHead(200, { 'Content-Type': type }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'public', file))); }
      if (req.method === 'POST' && route === '/api/admin/login') {
        origin(req); limit('login:' + ip, 8, 900000);
        const input = await body(req);
        if (!equal(input.token || '', config.adminToken)) throw new HttpError(401, 'Credencial inválida.');
        for (const [id, entry] of sessions) if (entry.until < Date.now()) sessions.delete(id);
        if (sessions.size >= 100) throw new HttpError(429, 'Limite de sessões atingido.');
        const id = randomBytes(32).toString('hex'), csrf = randomBytes(24).toString('hex');
        sessions.set(id, { csrf, until: Date.now() + 8 * 3600000 }); store.audit('login', 'administrador');
        return json(res, 200, { ok: true, csrf }, { 'Set-Cookie': `ctic_session=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${config.secureCookie ? '; Secure' : ''}` });
      }
      if (req.method === 'POST' && ['/api/notificacoes', '/webhooks/grafana'].includes(route)) {
        limit('webhook:' + ip, 120);
        const bearer = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '')?.[1] || '';
        const client = config.clients.find(c => equal(c.token, bearer));
        if (!client) throw new HttpError(401, 'Token de integração inválido.');
        if ((route === '/webhooks/grafana') !== (client.tipo === 'grafana')) throw new HttpError(403, 'Token não autorizado neste endpoint.');
        limit('client:' + client.id, 60);
        const input = await body(req);
        const jobs = route === '/webhooks/grafana' ? grafanaNotifications(input, client, config) : systemNotification(input, client, config);
        const result = store.transaction(() => jobs.map(j => store.enqueue(j.source, j.event, j.jid, j.message)));
        store.audit('notificacao-aceita', client.id);
        return json(res, 202, { ok: true, jobs: result });
      }
      if (!route.startsWith('/api/admin/')) throw new HttpError(404, 'Recurso não encontrado.');
      const auth = session(req);
      if (req.method === 'GET' && route === '/api/admin/state') return json(res, 200, { ...store.snapshot(), runtime: transport.status(), destinations: Object.keys(config.routes), sources: config.clients.map(c => c.id), csrf: auth.csrf });
      if (req.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
      origin(req);
      if (!equal(req.headers['x-csrf-token'] || '', auth.csrf)) throw new HttpError(403, 'Proteção CSRF: atualize o painel.');
      limit('admin:' + auth.id, 30);
      const input = await body(req);
      if (route === '/api/admin/logout') { sessions.delete(auth.id); return json(res, 200, { ok: true }, { 'Set-Cookie': 'ctic_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); }
      if (route === '/api/admin/retry') {
        if (!store.retry(text(input.id, 'ID', 80))) throw new HttpError(409, 'Somente envios com falha podem ser retomados.');
        store.audit('reenvio', 'administrador'); return json(res, 200, { ok: true });
      }
      if (route === '/api/admin/tickets/reply') {
        const id = text(input.id, 'Protocolo', 16), message = text(input.mensagem, 'Resposta', 2400);
        const ticket = store.db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
        if (!ticket) throw new HttpError(404, 'Atendimento não encontrado.');
        if (ticket.status !== 'aberto') throw new HttpError(409, 'Atendimento já respondido ou na fila.');
        const job = store.transaction(() => {
          const result = store.enqueue('equipe', `ticket:${id}:resposta`, ticket.jid, `*CTIC-BOT | Atendimento ${id}*\n\n${message}`);
          store.db.prepare("UPDATE tickets SET status='resposta na fila',reply=?,reply_job=? WHERE id=?").run(message, result.id, id);
          return result;
        });
        store.audit('resposta-atendimento', 'administrador'); return json(res, 202, { ok: true, job });
      }
      throw new HttpError(404, 'Recurso não encontrado.');
    } catch (error) {
      if (!res.headersSent) json(res, error.status || 500, { ok: false, error: error.status ? error.message : 'Falha interna. Consulte o serviço.' });
      else res.end();
      if (!error.status) console.error('Falha interna no servidor HTTP.');
    }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000; server.maxHeadersCount = 50;
  return server;
}
module.exports = { createServer };
