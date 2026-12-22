'use strict';
const { createHash } = require('node:crypto');
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function text(value, name, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new HttpError(400, `${name} inválido.`);
  return value.trim().replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
}
function destination(config, client, name) {
  name = name || client.destinos[0];
  if (!client.destinos.includes(name)) throw new HttpError(403, 'Destino não autorizado para esta integração.');
  if (!config.routes[name] && !(config.managedRoutes || []).includes(name)) throw new HttpError(503, 'Destino ainda não configurado no servidor.');
  return { name, jid: config.routes[name] };
}
function systemNotification(body, client, config) {
  const event = text(body.eventId, 'eventId', 160), title = text(body.titulo, 'Título', 160), message = text(body.mensagem, 'Mensagem', 2400);
  const level = body.nivel || 'informacao';
  if (!['informacao', 'aviso', 'critico', 'resolvido'].includes(level)) throw new HttpError(400, 'Nível inválido.');
  const dest = destination(config, client, body.destino);
  return [{ source: client.id, event, jid: dest.jid, level, route: dest.name, message: `*CTIC-BOT | ${client.id}*\n${level.toUpperCase()} · ${title}\n\n${message}` }];
}
function grafanaNotifications(body, client, config) {
  if (!Array.isArray(body.alerts) || !body.alerts.length || body.alerts.length > 50 || Number(body.truncatedAlerts || 0) > 0) throw new HttpError(400, 'Envie de 1 a 50 alertas, sem truncamento.');
  const dest = destination(config, client);
  return body.alerts.map(alert => {
    if (!alert || typeof alert !== 'object' || Array.isArray(alert)) throw new HttpError(400, 'Alerta inválido.');
    const status = text(alert.status, 'Status', 12), fingerprint = text(alert.fingerprint, 'Fingerprint', 160), starts = text(alert.startsAt, 'Início', 50);
    if (!['firing', 'resolved'].includes(status) || !Number.isFinite(Date.parse(starts))) throw new HttpError(400, 'Status ou início inválido.');
    const title = String(alert.labels?.alertname || 'Alerta Grafana').slice(0, 160);
    const summary = String(alert.annotations?.summary || '').slice(0, 500), description = String(alert.annotations?.description || '').slice(0, 1400);
    const event = createHash('sha256').update(JSON.stringify([fingerprint, starts, status])).digest('hex');
    const severity = String(alert.labels?.severity || '').toLowerCase();
    const level = status === 'resolved' ? 'resolvido' : ['critical','critico','high'].includes(severity) ? 'critico' : ['info','informacao'].includes(severity) ? 'informacao' : 'aviso';
    return { source: client.id, event, jid: dest.jid, level, route: dest.name, message: `*CTIC-BOT | Grafana*\n${status === 'firing' ? 'ALERTA' : 'RESOLVIDO'} · ${title}\n\n${summary}\n${description}`.trim() };
  });
}
module.exports = { HttpError, text, systemNotification, grafanaNotifications };
