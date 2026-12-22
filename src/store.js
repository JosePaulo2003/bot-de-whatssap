'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { Management } = require('./management');
/** Repositório SQLite: fila durável, conversas e auditoria; Management aplica a migração de gestão. */
class Store {
  constructor(root) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path.join(root, 'ctic.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, source TEXT NOT NULL, event TEXT NOT NULL,
        jid TEXT NOT NULL, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
        next_at INTEGER NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER, error TEXT, UNIQUE(source,event,jid));
      CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status,next_at);
      CREATE TABLE IF NOT EXISTS incoming(id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS conversations(jid TEXT PRIMARY KEY, awaiting INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, jid TEXT NOT NULL, message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'aberto', reply TEXT, reply_job TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, action TEXT NOT NULL, actor TEXT NOT NULL, created_at INTEGER NOT NULL);`);
    this.management = new Management(this);
    // Uma queda após o envio pode exigir reentrega. Não prometo entrega exatamente uma vez.
    this.db.exec("UPDATE jobs SET status='pending' WHERE status='sending'");
  }
  transaction(fn) { this.db.exec('BEGIN IMMEDIATE'); try { const r = fn(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  /** Deduplica pela combinação origem/evento/destinatário, preservando o ID nas retentativas. */
  enqueue(source, event, jid, message) {
    const existing = this.db.prepare('SELECT id FROM jobs WHERE source=? AND event=? AND jid=?').get(source, event, jid);
    if (existing) return { id: existing.id, duplicate: true };
    if (this.db.prepare("SELECT count(*) AS n FROM jobs WHERE status IN ('pending','sending')").get().n >= 5000) throw Object.assign(new Error('Fila cheia. Tente novamente mais tarde.'), { status: 503 });
    const now = Date.now(), id = randomUUID();
    const r = this.db.prepare('INSERT OR IGNORE INTO jobs(id,source,event,jid,message,next_at,created_at) VALUES(?,?,?,?,?,?,?)').run(id, source, event, jid, message, now, now);
    return { id: this.db.prepare('SELECT id FROM jobs WHERE source=? AND event=? AND jid=?').get(source, event, jid).id, duplicate: r.changes === 0 };
  }
  /** Reserva um job elegível antes de o worker iniciar a chamada de rede. */
  next() {
    return this.transaction(() => {
      const row = this.db.prepare("SELECT * FROM jobs WHERE status='pending' AND next_at<=? ORDER BY created_at LIMIT 1").get(Date.now());
      if (row) this.db.prepare("UPDATE jobs SET status='sending' WHERE id=?").run(row.id);
      return row;
    });
  }
  sent(id) { this.transaction(() => { this.db.prepare("UPDATE jobs SET status='sent',sent_at=?,error=NULL WHERE id=?").run(Date.now(), id); this.db.prepare("UPDATE tickets SET status='respondido' WHERE reply_job=? AND status='resposta na fila'").run(id); }); }
  failed(job) {
    const n = job.attempts + 1;
    this.db.prepare('UPDATE jobs SET attempts=?,status=?,next_at=?,error=? WHERE id=?').run(n, n >= 6 ? 'failed' : 'pending', Date.now() + Math.min(300000, 5000 * 2 ** n), 'Falha no envio; verificar conexão e destino.', job.id);
  }
  retry(id) { return this.db.prepare("UPDATE jobs SET status='pending',attempts=0,next_at=?,error=NULL WHERE id=? AND status='failed'").run(Date.now(), id).changes > 0; }
  audit(action, actor) { this.db.prepare('INSERT INTO audit(action,actor,created_at) VALUES(?,?,?)').run(action, actor, Date.now()); }
  snapshot() {
    return { counts: this.db.prepare('SELECT status,count(*) AS total FROM jobs GROUP BY status').all(),
      jobs: this.db.prepare('SELECT id,source,status,attempts,created_at,sent_at,error FROM jobs ORDER BY created_at DESC LIMIT 50').all(),
      tickets: this.db.prepare('SELECT * FROM tickets ORDER BY created_at DESC LIMIT 50').all() };
  }
  prune(days) {
    const cutoff = Date.now() - days * 86400000;
    this.transaction(() => {
      this.db.prepare("DELETE FROM jobs WHERE status IN ('sent','failed','cancelled') AND created_at<?").run(cutoff);
      this.db.prepare('DELETE FROM ticket_messages WHERE ticket_id IN (SELECT id FROM tickets WHERE COALESCE(updated_at,created_at)<?)').run(cutoff);
      this.db.prepare('DELETE FROM tickets WHERE COALESCE(updated_at,created_at)<?').run(cutoff);
      for (const table of ['incoming', 'audit']) this.db.prepare(`DELETE FROM ${table} WHERE created_at<?`).run(cutoff);
      this.db.exec('DELETE FROM notification_targets WHERE job_id NOT IN (SELECT id FROM jobs)');
      this.db.prepare('DELETE FROM conversations WHERE updated_at<?').run(cutoff);
    });
  }
  close() { this.db.close(); }
}
module.exports = { Store };
