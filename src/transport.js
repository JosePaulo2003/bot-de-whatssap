'use strict';
const fs = require('node:fs');
const path = require('node:path');
function baileysExports(imported) {
  const main = imported.default;
  const lib = typeof main === 'object' ? { ...main, ...imported } : imported;
  const makeWASocket = typeof main === 'function' ? main : typeof main?.default === 'function' ? main.default : lib.makeWASocket;
  if (typeof makeWASocket !== 'function' || typeof lib.useMultiFileAuthState !== 'function') throw new Error('Exportações Baileys incompatíveis.');
  return { lib, makeWASocket };
}
/** Adaptador WhatsApp/mock: gerencia sessão e reconexão, entregando mensagens aceitas a onMessage. */
function createTransport(config, onMessage) {
  let socket, timer, closing = false, connected = false, state = 'iniciando', retries = 0;
  let generation = 0;
  const started = Date.now(), incoming = new Map();
  function incomingAllowed(jid) {
    const now = Date.now(), old = incoming.get(jid);
    if (incoming.size > 10000) for (const [id, entry] of incoming) if (now - entry.at > 60000) incoming.delete(id);
    if (!old || now - old.at > 60000) { if (incoming.size >= 10000) return false; incoming.set(jid, { at: now, count: 1 }); return true; }
    return ++old.count <= 12;
  }
  async function connect() {
    if (closing) return;
    const current = ++generation;
    const imported = await import('@whiskeysockets/baileys');
    const { lib, makeWASocket } = baileysExports(imported);
    const pino = require('pino'), qr = require('qrcode-terminal');
    const authDir = path.join(config.root, 'auth'); fs.mkdirSync(authDir, { recursive: true, mode: 0o700 });
    const { state: auth, saveCreds } = await lib.useMultiFileAuthState(authDir);
    let version;
    try {
      const latest = await lib.fetchLatestWaWebVersion({ timeout: 15000 });
      if (latest.isLatest && Array.isArray(latest.version) && latest.version.length === 3 && latest.version.every(Number.isSafeInteger)) version = latest.version;
    } catch { /* Eu só queria um QR, mas até a versão muda enquanto trabalho. */ }
    if (closing || current !== generation) return;
    state = 'conectando';
    socket = makeWASocket({ auth, ...(version ? { version } : {}), logger: pino({ level: 'silent' }), printQRInTerminal: false,
      browser: ['CTIC-BOT', 'Chrome', '1.0.0'], markOnlineOnConnect: false, syncFullHistory: false,
      shouldIgnoreJid: jid => jid.endsWith('@g.us') || jid === 'status@broadcast' });
    socket.ev.on('creds.update', saveCreds);
    socket.ev.on('connection.update', update => {
      if (current !== generation || closing) return;
      if (update.qr) { state = 'aguardando QR'; console.log('CTIC-BOT: escaneie o QR no terminal seguro.'); qr.generate(update.qr, { small: true }); }
      if (update.connection === 'open') { connected = true; retries = 0; state = 'online'; console.log('CTIC-BOT conectado.'); }
      if (update.connection === 'close') {
        connected = false;
        const code = update.lastDisconnect?.error?.output?.statusCode;
        console.log(`CTIC-BOT: conexão encerrada (código ${Number.isInteger(code) ? code : 'indisponível'}).`);
        const loggedOut = update.lastDisconnect?.error?.output?.statusCode === lib.DisconnectReason.loggedOut;
        state = loggedOut ? 'sessão encerrada; vincular novamente' : 'reconectando';
        if (!loggedOut) schedule();
      }
    });
    socket.ev.on('messages.upsert', ({ type, messages }) => {
      if (type !== 'notify' || closing || current !== generation) return;
      for (const msg of messages) {
        const jid = msg.key?.remoteJid || '';
        if (msg.key?.fromMe || !/^[0-9]{5,20}@(s\.whatsapp\.net|lid)$/.test(jid) || Number(msg.messageTimestamp || 0) * 1000 < started - 30000 || !incomingAllowed(jid)) continue;
        const raw = msg.message?.ephemeralMessage?.message || msg.message;
        const message = raw?.conversation || raw?.extendedTextMessage?.text;
        if (!message) continue;
        try { onMessage({ id: msg.key.id, jid, message }); } catch { console.error('Falha ao registrar atendimento recebido.'); }
      }
    });
  }
  function schedule() {
    clearTimeout(timer);
    if (!closing) timer = setTimeout(() => connect().catch(() => { state = 'falha de conexão'; schedule(); }), Math.min(60000, 2000 * 2 ** Math.min(retries++, 5)));
  }
  return { async start() {
    if (config.mode === 'mock') { connected = true; state = 'simulado'; return; }
    try { await connect(); } catch { state = 'falha de conexão'; console.error('Não foi possível iniciar o WhatsApp; nova tentativa agendada.'); schedule(); }
  }, ready: () => connected && !closing,
  status: () => ({ connected, state, mode: config.mode }),
  async send(jid, message) {
    if (!connected || closing) throw new Error('Desconectado');
    if (config.mode === 'mock') return;
    let timeout;
    try { await Promise.race([(async () => {
      if (jid.endsWith('@s.whatsapp.net')) {
        const registered = (await socket.onWhatsApp(jid)).find(entry => entry.exists);
        if (!registered?.jid) throw new Error('Destinatário não registrado no WhatsApp.');
        jid = registered.jid;
      }
      await socket.sendMessage(jid, { text: message });
    })(), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Tempo de envio excedido')), 30000); timeout.unref(); })]); }
    catch (error) {
      const code = error.output?.statusCode || error.code || 'sem código';
      console.error('Falha no transporte WhatsApp:', code, String(error.message || '').replace(/[0-9]{5,}/g, '[identificador]').slice(0, 160));
      throw error;
    }
    finally { clearTimeout(timeout); }
  }, async stop() { closing = true; connected = false; clearTimeout(timer); ++generation; socket?.end(new Error('Serviço encerrado')); } };
}
module.exports = { createTransport, baileysExports };
