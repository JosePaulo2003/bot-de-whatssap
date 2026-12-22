'use strict';
const { randomUUID } = require('node:crypto');
const MENU = '*CTIC-BOT*\nAssistência CTIC · CESIT/UEA\n\n1 — Abrir chamado\n2 — Acessar sistemas\n3 — Consultar meu atendimento\n4 — Deixar mensagem para a equipe\n0 — Voltar ao menu\n\nNão envie senhas, códigos de acesso ou documentos pessoais.';
function receive(store, config, { id, jid, message }) {
  if (!id || !/^[0-9]{5,20}@(s\.whatsapp\.net|lid)$/.test(jid)) return false;
  message = String(message || '').trim();
  if (!message) return false;
  return store.transaction(() => {
    const key = `${jid}:${id}`;
    if (!store.db.prepare('INSERT OR IGNORE INTO incoming(id,created_at) VALUES(?,?)').run(key, Date.now()).changes) return false;
    const previous = store.db.prepare('SELECT * FROM conversations WHERE jid=?').get(jid);
    const awaiting = previous?.awaiting && Date.now() - previous.updated_at < 1800000;
    let answer, next = 0;
    if (['0', 'menu', 'início', 'inicio', 'cancelar'].includes(message.toLowerCase())) answer = MENU;
    else if (awaiting) {
      if (message.length > 1200) { answer = 'Resuma sua solicitação em até 1.200 caracteres. Envie 0 para cancelar.'; next = 1; }
      else {
        const ticket = randomUUID().slice(0, 8).toUpperCase();
        store.db.prepare('INSERT INTO tickets(id,jid,message,created_at) VALUES(?,?,?,?)').run(ticket, jid, message, Date.now());
        answer = `Sua mensagem foi registrada no atendimento *${ticket}*. A equipe poderá responder por aqui.\nEste protocolo pertence ao CTIC-BOT; não abre automaticamente um chamado no GLPI.\n\nSuporte: ${config.supportUrl}`;
      }
    } else if (message === '1') answer = `*Abrir chamado*\n${config.supportUrl}\n\nInforme setor, equipamento e o problema observado. Nunca informe sua senha.\n\n0 — Menu`;
    else if (message === '2') answer = '*Sistemas do CTIC*\n' + (config.systems.filter(([, url]) => url).map(([name, url]) => `${name}: ${url}`).join('\n') || 'Os links dos sistemas serão disponibilizados pela equipe.') + '\n\nEndereços internos exigem conexão à rede institucional.\n0 — Menu';
    else if (message === '3') {
      const tickets = store.db.prepare('SELECT id,status FROM tickets WHERE jid=? ORDER BY created_at DESC LIMIT 5').all(jid);
      answer = '*Seus atendimentos no CTIC-BOT*\n' + (tickets.map(t => `${t.id}: ${t.status}`).join('\n') || 'Você ainda não possui atendimentos registrados aqui.') + '\n\n0 — Menu';
    } else if (message === '4') { next = 1; answer = 'Descreva o problema e o setor em uma mensagem de até 1.200 caracteres. Não inclua senhas.\n\n0 — Cancelar'; }
    else answer = MENU;
    store.db.prepare('INSERT INTO conversations(jid,awaiting,updated_at) VALUES(?,?,?) ON CONFLICT(jid) DO UPDATE SET awaiting=excluded.awaiting,updated_at=excluded.updated_at').run(jid, next, Date.now());
    store.enqueue('assistencia', key, jid, answer);
    return true;
  });
}
module.exports = { MENU, receive };
