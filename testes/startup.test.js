'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
test('processo completo inicia simulado, rejeita segunda instância e recupera eventos após reinício', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ctic-runtime-'));
  const probe = net.createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const token = 'sistema-teste-'.padEnd(64, 'S'), clientFile = path.join(root, 'clients.json');
  fs.writeFileSync(clientFile, JSON.stringify([{ id: 'sistema', tipo: 'sistema', token, destinos: ['equipe'] }]));
  const env = { ...process.env, CTIC_HOST: '127.0.0.1', CTIC_PORT: String(port), CTIC_PUBLIC_URL: `http://127.0.0.1:${port}`,
    CTIC_DATA_DIR: root, CTIC_CLIENTS_FILE: clientFile, CTIC_ADMIN_TOKEN: 'admin-teste-'.padEnd(64, 'A'), CTIC_TRANSPORT: 'mock', CTIC_DESTINOS: '{"equipe":"5592999999999@s.whatsapp.net"}' };
  const processes = [];
  function start(extra = {}) { const child = spawn(process.execPath, [path.join(__dirname, '../src/index.js')], { env: { ...env, ...extra }, stdio: 'pipe' }); child.stdout.resume(); child.stderr.resume(); processes.push(child); return child; }
  async function stop(child) { if (child.exitCode !== null || child.signalCode !== null) return; const exit = once(child, 'exit'); child.kill('SIGTERM'); await exit; }
  t.after(async () => { for (const child of processes) await stop(child); fs.rmSync(root, { recursive: true, force: true }); });
  async function ready() {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return; } catch {}
      await new Promise(r => setTimeout(r, 30));
    }
    throw new Error('Processo não iniciou.');
  }
  let child = start(); await ready();
  const duplicate = start({ CTIC_PORT: String(port === 65535 ? port - 1 : port + 1) }); const [code] = await once(duplicate, 'exit'); assert.equal(code, 1);
  const request = () => fetch(`http://127.0.0.1:${port}/api/notificacoes`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ eventId: 'evento-persistido', titulo: 'Teste', mensagem: 'Envio simulado.' }) });
  assert.equal((await request()).status, 202);
  await stop(child); child = start(); await ready();
  const response = await request(); assert.equal(response.status, 202); assert.equal((await response.json()).jobs[0].duplicate, true);
});
