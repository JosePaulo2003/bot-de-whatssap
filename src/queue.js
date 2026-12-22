'use strict';
/** Worker sequencial: não sobrepõe envios e só consome a fila quando o transporte está pronto. */
function createWorker(store, transport, options = {}) {
  let running = false, stopped = false, timer;
  async function tick() {
    if (running || stopped || !transport.ready()) return;
    running = true;
    try {
      const job = store.next();
      if (!job) return;
      try { await transport.send(job.jid, job.message); store.sent(job.id); }
      catch { store.failed(job); }
    } finally { running = false; }
  }
  return { tick, start() { timer = setInterval(tick, options.interval || 1500); timer.unref(); },
    async stop() { stopped = true; clearInterval(timer); while (running) await new Promise(r => setTimeout(r, 25)); } };
}
module.exports = { createWorker };
