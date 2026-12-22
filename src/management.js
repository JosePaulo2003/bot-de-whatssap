'use strict';
const { randomUUID } = require('node:crypto');
const { HttpError, text } = require('./notifications');
const LEVELS = ['informacao', 'aviso', 'critico', 'resolvido'];
const STATUSES = ['aberto', 'em atendimento', 'aguardando retorno', 'resolvido', 'encerrado'];
function optional(value, label, max) { return value == null || value === '' ? '' : text(value, label, max); }
function jidFromPhone(value) {
  value = text(value, 'WhatsApp', 80);
  if (/^[0-9]{5,25}(?:-[0-9]{5,20})?@g\.us$/.test(value)) return value;
  if (!/^[+\d\s().-]+$/.test(value)) throw new HttpError(400, 'Informe um telefone com DDI ou um identificador de grupo válido.');
  let digits = value.replace(/\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  if (!/^[1-9][0-9]{9,14}$/.test(digits)) throw new HttpError(400, 'Telefone inválido. Informe DDI, DDD e número.');
  return digits + '@s.whatsapp.net';
}
/** Gestão persistente da equipe. Usa a conexão e as transações fornecidas por Store. */
class Management {
  constructor(store) {
    this.store = store; this.db = store.db;
    const old = this.db.prepare("SELECT sql FROM sqlite_master WHERE name='jobs'").get().sql;
    if (/UNIQUE\s*\(\s*source\s*,\s*event\s*\)/i.test(old)) store.transaction(() => {
      this.db.exec(`ALTER TABLE jobs RENAME TO jobs_legacy_v1;
        CREATE TABLE jobs(id TEXT PRIMARY KEY,source TEXT NOT NULL,event TEXT NOT NULL,jid TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,error TEXT,UNIQUE(source,event,jid));
        INSERT INTO jobs SELECT * FROM jobs_legacy_v1;
        DROP TABLE jobs_legacy_v1;
        CREATE INDEX jobs_due ON jobs(status,next_at);`);
    });
    this.db.exec(`CREATE TABLE IF NOT EXISTS panel_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS recipients(id TEXT PRIMARY KEY,name TEXT NOT NULL,jid TEXT NOT NULL,role TEXT NOT NULL,active INTEGER NOT NULL,route TEXT NOT NULL,preferences TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL,UNIQUE(jid,route));
      CREATE TABLE IF NOT EXISTS notification_targets(job_id TEXT PRIMARY KEY,recipient_id TEXT NOT NULL,source TEXT NOT NULL,level TEXT NOT NULL,route TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ticket_messages(id TEXT PRIMARY KEY,ticket_id TEXT NOT NULL,direction TEXT NOT NULL,message TEXT NOT NULL,job_id TEXT,created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS ticket_messages_ticket ON ticket_messages(ticket_id,created_at);`);
    const columns = new Set(this.db.prepare('PRAGMA table_info(tickets)').all().map(c => c.name));
    for (const [name, definition] of Object.entries({ responsible: "TEXT NOT NULL DEFAULT ''", glpi_id: "TEXT NOT NULL DEFAULT ''", glpi_draft: "TEXT NOT NULL DEFAULT ''", revision: 'INTEGER NOT NULL DEFAULT 0', updated_at: 'INTEGER' })) {
      if (!columns.has(name)) this.db.exec(`ALTER TABLE tickets ADD COLUMN ${name} ${definition}`);
    }
  }
  /** Importa destinos legados uma única vez; alterações posteriores pertencem ao painel. */
  initialize(config) {
    this.config = config;
    if (this.db.prepare("SELECT 1 FROM panel_settings WHERE key='recipients_initialized'").get()) return;
    this.store.transaction(() => {
      for (const [route, jid] of Object.entries(config.routes)) {
        const preferences = Object.fromEntries(config.clients.filter(c => c.destinos.includes(route)).map(c => [c.id, LEVELS]));
        preferences.atendimentos = LEVELS;
        this.db.prepare('INSERT OR IGNORE INTO recipients(id,name,jid,role,active,route,preferences,updated_at) VALUES(?,?,?,?,?,?,?,?)')
          .run(randomUUID(), 'Equipe inicial · ' + route, jid, 'equipe', 1, route, JSON.stringify(preferences), Date.now());
      }
      for (const recipient of this.db.prepare('SELECT * FROM recipients').all()) {
        for (const job of this.db.prepare('SELECT id,source,message FROM jobs WHERE jid=?').all(recipient.jid)) {
          if (!config.clients.some(c => c.id === job.source && c.destinos.includes(recipient.route))) continue;
          const prefix = /\n(INFORMACAO|AVISO|CRITICO|RESOLVIDO)\b/.exec(job.message)?.[1];
          const level = prefix ? prefix.toLowerCase() : /\nRESOLVIDO\b/.test(job.message) ? 'resolvido' : 'aviso';
          this.db.prepare('INSERT OR IGNORE INTO notification_targets(job_id,recipient_id,source,level,route) VALUES(?,?,?,?,?)').run(job.id, recipient.id, job.source, level, recipient.route);
        }
      }
      this.db.prepare("INSERT INTO panel_settings(key,value) VALUES('recipients_initialized','1')").run();
    });
  }
  sources() { return [...this.config.clients.map(c => c.id), 'atendimentos']; }
  routes() { return [...new Set(this.config.clients.flatMap(c => c.destinos).concat(Object.keys(this.config.routes)))]; }
  knownRoutes() { return this.db.prepare('SELECT DISTINCT route FROM recipients').all().map(r => r.route); }
  recipients() {
    return this.db.prepare('SELECT * FROM recipients ORDER BY name COLLATE NOCASE').all().map(r => ({ id: r.id, nome: r.name, telefone: r.jid.endsWith('@g.us') ? r.jid : '+' + r.jid.split('@')[0], perfil: r.role, ativo: Boolean(r.active), destino: r.route, preferencias: JSON.parse(r.preferences), revisao: r.revision }));
  }
  /** Valida revisão e assinaturas; cancela apenas notificações incompatíveis ainda pendentes. */
  saveRecipient(input) {
    const name = text(input.nome, 'Nome', 100), jid = jidFromPhone(input.telefone), role = input.perfil;
    if (!['equipe', 'solicitante'].includes(role) || typeof input.ativo !== 'boolean') throw new HttpError(400, 'Perfil ou estado inválido.');
    const route = input.destino || 'equipe';
    if (!this.routes().includes(route)) throw new HttpError(400, 'Destino não cadastrado para as integrações.');
    const preferences = input.preferencias;
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) throw new HttpError(400, 'Selecione as preferências de recebimento.');
    for (const [source, levels] of Object.entries(preferences)) {
      if (!this.sources().includes(source) || !Array.isArray(levels) || levels.some(x => !LEVELS.includes(x)) || new Set(levels).size !== levels.length) throw new HttpError(400, 'Origem ou nível de aviso inválido.');
      if (source !== 'atendimentos' && !this.config.clients.find(c => c.id === source).destinos.includes(route)) throw new HttpError(400, 'Origem não autorizada para esse destino.');
    }
    if (role === 'solicitante' && Object.values(preferences).some(v => v.length)) throw new HttpError(400, 'Solicitantes não recebem avisos internos da equipe.');
    return this.store.transaction(() => {
      const existing = input.id ? this.db.prepare('SELECT * FROM recipients WHERE id=?').get(text(input.id, 'Destinatário', 80)) : null;
      if (input.id && !existing) throw new HttpError(404, 'Destinatário não encontrado.');
      if (existing && input.revisao !== existing.revision) throw new HttpError(409, 'Outro atendente alterou este cadastro. Atualize antes de salvar.');
      if (!existing && this.db.prepare('SELECT COUNT(*) AS n FROM recipients').get().n >= 100) throw new HttpError(409, 'Limite de 100 destinatários atingido.');
      const duplicate = this.db.prepare('SELECT id FROM recipients WHERE jid=? AND route=?').get(jid, route);
      if (duplicate && duplicate.id !== existing?.id) throw new HttpError(409, 'Este WhatsApp já está cadastrado nesse destino.');
      const id = existing?.id || randomUUID();
      this.db.prepare('INSERT INTO recipients(id,name,jid,role,active,route,preferences,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,jid=excluded.jid,role=excluded.role,active=excluded.active,route=excluded.route,preferences=excluded.preferences,updated_at=excluded.updated_at,revision=recipients.revision+1')
        .run(id, name, jid, role, Number(input.ativo), route, JSON.stringify(preferences), Date.now());
      const row = this.db.prepare('SELECT * FROM recipients WHERE id=?').get(id);
      let cancelled = 0;
      for (const job of this.db.prepare("SELECT j.id,j.jid,n.source,n.level,n.route FROM jobs j JOIN notification_targets n ON n.job_id=j.id WHERE n.recipient_id=? AND j.status='pending'").all(id)) {
        if (job.jid !== jid || !this.allowed(row, job.source, job.level, job.route)) cancelled += Number(this.db.prepare("UPDATE jobs SET status='cancelled',error='Preferências de recebimento alteradas.' WHERE id=? AND status='pending'").run(job.id).changes);
      }
      this.store.audit('destinatario-atualizado:' + id, 'administrador');
      return { id, cancelados: cancelled };
    });
  }
  allowed(row, source, level, route) { return row.active === 1 && row.role === 'equipe' && row.route === route && (JSON.parse(row.preferences)[source] || []).includes(level); }
  /** Expande eventos em jobs por destinatário. O chamador garante atomicidade do lote. */
  notifications(jobs) {
    const recipients = this.db.prepare("SELECT * FROM recipients WHERE active=1 AND role='equipe'").all();
    return jobs.flatMap(job => recipients.filter(r => this.allowed(r, job.source, job.level || 'informacao', job.route || 'equipe')).map(r => {
      const result = this.store.enqueue(job.source, job.event, r.jid, job.message);
      this.db.prepare('INSERT OR IGNORE INTO notification_targets(job_id,recipient_id,source,level,route) VALUES(?,?,?,?,?)').run(result.id, r.id, job.source, job.level || 'informacao', job.route || 'equipe');
      return result;
    }));
  }
  notifySupport(ticketId, eventId) {
    if (!this.config) return;
    this.notifications([{ source: 'atendimentos', event: eventId, level: 'informacao', route: 'equipe', message: `*CTIC-BOT | Atendimento ${ticketId}*\nNova mensagem recebida. Consulte o painel da equipe para responder.\n${this.config.publicUrl}` }]);
  }
  /** Materializa o histórico legado de modo idempotente e inclui o estado de cada envio. */
  detail(id) {
    const ticket = this.db.prepare('SELECT * FROM tickets WHERE id=?').get(id);
    if (!ticket) throw new HttpError(404, 'Atendimento não encontrado.');
    this.db.prepare("INSERT OR IGNORE INTO ticket_messages(id,ticket_id,direction,message,created_at) VALUES(?,?,'recebida',?,?)").run(id + ':inicial', id, ticket.message, ticket.created_at);
    if (ticket.reply) this.db.prepare("INSERT OR IGNORE INTO ticket_messages(id,ticket_id,direction,message,job_id,created_at) SELECT ?,?,'enviada',?,?,? WHERE NOT EXISTS(SELECT 1 FROM ticket_messages WHERE job_id=?)").run(id + ':legado', id, ticket.reply, ticket.reply_job, ticket.updated_at || ticket.created_at, ticket.reply_job);
    return { ...ticket, messages: this.db.prepare('SELECT m.*,j.status AS delivery FROM ticket_messages m LEFT JOIN jobs j ON j.id=m.job_id WHERE m.ticket_id=? ORDER BY m.created_at,m.rowid').all(id) };
  }
  updateTicket(input) {
    const ticket = this.detail(text(input.id, 'Protocolo', 16));
    if (!STATUSES.includes(input.status)) throw new HttpError(400, 'Situação inválida.');
    if (input.revisao !== ticket.revision) throw new HttpError(409, 'O atendimento mudou. Atualize antes de salvar.');
    const responsible = optional(input.responsavel, 'Responsável', 100), glpi = optional(input.glpi, 'Número GLPI', 16);
    if (glpi && !/^[1-9][0-9]{0,11}$/.test(glpi)) throw new HttpError(400, 'Informe somente o número do chamado GLPI.');
    this.db.prepare('UPDATE tickets SET status=?,responsible=?,glpi_id=?,updated_at=?,revision=revision+1 WHERE id=?').run(input.status, responsible, glpi, Date.now(), ticket.id);
    this.store.audit('atendimento-atualizado:' + ticket.id, 'administrador');
  }
  /** Enfileira resposta ao remetente original; respostaId distingue novas mensagens de retentativas. */
  reply(input) {
    const ticket = this.detail(text(input.id, 'Protocolo', 16)), message = text(input.mensagem, 'Resposta', 2400);
    const responseId = input.respostaId || 'legado';
    if (responseId !== 'legado' && !/^[a-f0-9-]{36}$/i.test(responseId)) throw new HttpError(400, 'Identificador de resposta inválido.');
    if (responseId === 'legado' && ticket.status !== 'aberto') throw new HttpError(409, 'Atendimento já respondido ou na fila.');
    const key = `ticket:${ticket.id}:resposta:${responseId}`;
    return this.store.transaction(() => {
      const previous = this.db.prepare('SELECT id,message FROM jobs WHERE source=? AND event=? AND jid=?').get('equipe', key, ticket.jid);
      const payload = `*CTIC-BOT | Atendimento ${ticket.id}*\n\n${message}\n\nPara responder, envie: responder ${ticket.id} sua mensagem`;
      if (previous) {
        if (previous.message !== payload) throw new HttpError(409, 'Identificador de resposta já utilizado com outro texto.');
        return { id: previous.id, duplicate: true };
      }
      if (ticket.status === 'encerrado') throw new HttpError(409, 'Reabra o atendimento antes de responder.');
      const job = this.store.enqueue('equipe', key, ticket.jid, payload);
      this.db.prepare("INSERT INTO ticket_messages(id,ticket_id,direction,message,job_id,created_at) VALUES(?,?,'enviada',?,?,?)").run(key, ticket.id, message, job.id, Date.now());
      this.db.prepare("UPDATE tickets SET status='resposta na fila',reply=?,reply_job=?,updated_at=?,revision=revision+1 WHERE id=?").run(message, job.id, Date.now(), ticket.id);
      this.store.audit('resposta-atendimento:' + ticket.id, 'administrador');
      return job;
    });
  }
  incomingReply(ticketId, jid, message, event) {
    const ticket = this.db.prepare('SELECT * FROM tickets WHERE id=? AND jid=?').get(ticketId, jid);
    if (!ticket || ticket.status === 'encerrado') return false;
    this.detail(ticketId);
    this.db.prepare("INSERT OR IGNORE INTO ticket_messages(id,ticket_id,direction,message,created_at) VALUES(?,?,'recebida',?,?)").run('entrada:' + event, ticketId, message, Date.now());
    this.db.prepare("UPDATE tickets SET status='aberto',updated_at=?,revision=revision+1 WHERE id=?").run(Date.now(), ticketId);
    this.notifySupport(ticketId, 'retorno:' + event);
    return true;
  }
}
module.exports = { Management, LEVELS, STATUSES, jidFromPhone };
