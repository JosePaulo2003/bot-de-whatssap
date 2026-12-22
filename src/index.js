'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { loadConfig } = require('./config');
const { Store } = require('./store');
const { receive } = require('./responses');
const { createServer } = require('./panel');
const { createTransport } = require('./transport');
const { createWorker } = require('./queue');
/** Inicializa configuração, trava exclusiva, banco, HTTP e transporte; encerra os recursos em ordem. */
async function main() {
  process.umask(0o077);
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const config = loadConfig();
  fs.mkdirSync(config.root, { recursive: true, mode: 0o700 });
  // O kernel libera a trava ao encerrar. Uma segunda instância não pode abrir a mesma fila/sessão.
  const lock = net.createServer();
  const lockPath = process.platform === 'win32' ? '\\\\.\\pipe\\ctic-bot-' + require('node:crypto').createHash('sha256').update(config.root).digest('hex').slice(0, 20) : path.join(config.root, 'instance.sock');
  if (process.platform !== 'win32' && fs.existsSync(lockPath)) {
    const occupied = await new Promise(resolve => { const client = net.connect(lockPath); client.once('connect', () => { client.destroy(); resolve(true); }); client.once('error', e => resolve(e.code !== 'ECONNREFUSED' && e.code !== 'ENOENT')); });
    if (occupied) throw new Error('Outra instância já está ativa.');
    fs.unlinkSync(lockPath);
  }
  await new Promise((resolve, reject) => { lock.once('error', reject); lock.listen(lockPath, resolve); });
  const store = new Store(config.root);
  const transport = createTransport(config, incoming => receive(store, config, incoming));
  const worker = createWorker(store, transport);
  const server = createServer(config, store, transport);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(config.port, config.host, resolve); });
  store.prune(config.retentionDays);
  const cleanup = setInterval(() => store.prune(config.retentionDays), 3600000); cleanup.unref();
  worker.start(); await transport.start();
  console.log(`CTIC-BOT | Painel: ${config.publicUrl} | Transporte: ${config.mode}`);
  let closing = false;
  const stop = async () => {
    if (closing) return; closing = true; clearInterval(cleanup);
    server.close(); await worker.stop(); await transport.stop(); store.close(); lock.close();
  };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
if (require.main === module) main().catch(error => { console.error('Falha ao iniciar CTIC-BOT:', error.code || 'configuração, dependências ou porta indisponíveis.'); process.exit(1); });
module.exports = { main };
