'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Store } = require('../src/store');
const { receive } = require('../src/responses');
const { createWorker } = require('../src/queue');
const { grafanaNotifications } = require('../src/notifications');
const { generate } = require('../scripts/configurar');
const { loadConfig } = require('../src/config');
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ctic-bot-test-')), store = new Store(root);
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  return { store, root };
}
const cfg = { supportUrl: 'https://suporte.example', systems: [], routes: { equipe: '5592999999999@s.whatsapp.net' } };
test('menu, atendimento e deduplicação preservam a privacidade de cada contato', t => {
  const { store } = fixture(t), jid = '5592999999999@s.whatsapp.net';
  assert.equal(receive(store, cfg, { id: 'm1', jid, message: '4' }), true);
  assert.equal(receive(store, cfg, { id: 'm2', jid, message: 'Computador não liga' }), true);
  assert.equal(receive(store, cfg, { id: 'm2', jid, message: 'Computador não liga' }), false);
  assert.equal(store.snapshot().tickets.length, 1);
  receive(store, cfg, { id: 'm3', jid: '5592888888888@s.whatsapp.net', message: '3' });
  const last = store.db.prepare("SELECT message FROM jobs WHERE event LIKE '%:m3'").get();
  assert.match(last.message, /ainda não possui/);
  assert.equal(receive(store, cfg, { id: 'm4', jid: '123456789@g.us', message: 'menu' }), false);
});
test('fila não consome tentativas desconectada e persiste estados após reinício', async t => {
  const { store, root } = fixture(t), job = store.enqueue('sistema', 'evento1', '5592999999999@s.whatsapp.net', 'Aviso');
  const worker = createWorker(store, { ready: () => false });
  await worker.tick(); assert.equal(store.snapshot().jobs[0].attempts, 0);
  assert.equal(store.enqueue('sistema', 'evento1', '5592999999999@s.whatsapp.net', 'Duplicada').duplicate, true);
  store.next(); store.close();
  const recovered = new Store(root);
  try { assert.equal(recovered.snapshot().jobs[0].status, 'pending'); assert.equal(recovered.snapshot().jobs[0].id, job.id); }
  finally { recovered.close(); }
  // Reabrir a conexão original para a limpeza compartilhada da fixture.
  store.db = new Store(root).db;
});
test('falha de envio usa espera progressiva e chega à fila de falhas', async t => {
  const { store } = fixture(t), job = store.enqueue('sistema', 'evento1', '5592999999999@s.whatsapp.net', 'Aviso');
  const worker = createWorker(store, { ready: () => true, send: async () => { throw new Error('falha simulada'); } });
  await worker.tick(); let saved = store.snapshot().jobs[0];
  assert.equal(saved.attempts, 1); assert.equal(saved.status, 'pending');
  assert.ok(store.db.prepare('SELECT next_at FROM jobs WHERE id=?').get(job.id).next_at > Date.now());
  store.db.prepare('UPDATE jobs SET attempts=5,next_at=0 WHERE id=?').run(job.id);
  await worker.tick(); assert.equal(store.snapshot().jobs[0].status, 'failed');
  assert.equal(store.retry(job.id), true); assert.equal(store.snapshot().jobs[0].attempts, 0);
});
test('Grafana deduplica reentregas e distingue alerta de resolução', () => {
  const client = { id: 'grafana', destinos: ['equipe'] };
  const alert = { fingerprint: 'abc', startsAt: '2026-12-22T12:00:00Z', status: 'firing', labels: { alertname: 'Link indisponível' } };
  const a = grafanaNotifications({ alerts: [alert] }, client, cfg)[0];
  const b = grafanaNotifications({ alerts: [{ ...alert, status: 'resolved' }] }, client, cfg)[0];
  assert.notEqual(a.event, b.event); assert.match(b.message, /RESOLVIDO/);
  assert.throws(() => grafanaNotifications({ alerts: [alert], truncatedAlerts: 1 }, client, cfg), /truncamento/);
});
test('configurador gera segredos separados e recusa sobrescrever configuração', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ctic-setup-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = generate(dir, join(dir, 'data'));
  const clients = JSON.parse(readFileSync(files.clientsFile));
  assert.equal(new Set(clients.map(c => c.token)).size, 5);
  const admin = /CTIC_ADMIN_TOKEN=(.+)/.exec(readFileSync(files.envFile, 'utf8'))[1];
  assert.ok(!clients.some(c => c.token === admin));
  assert.throws(() => generate(dir, dir), /já existe/);
  const config = loadConfig({ CTIC_ADMIN_TOKEN: admin, CTIC_CLIENTS_FILE: files.clientsFile, CTIC_DATA_DIR: join(dir, 'data') });
  assert.equal(config.host, '127.0.0.1'); assert.equal(Object.keys(config.routes).length, 0);
});
