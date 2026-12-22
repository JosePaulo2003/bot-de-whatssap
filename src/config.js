'use strict';
const fs = require('node:fs');
const path = require('node:path');
/** Carrega e valida a configuração privada antes de abrir conexões ou iniciar o servidor. */
function loadConfig(env = process.env) {
  const root = path.resolve(env.CTIC_DATA_DIR || path.join(__dirname, '..', 'data'));
  const clients = JSON.parse(fs.readFileSync(env.CTIC_CLIENTS_FILE || path.join(root, 'integracoes.json'), 'utf8'));
  const adminToken = env.CTIC_ADMIN_TOKEN || '';
  if (adminToken.length < 40 || adminToken.includes('SUBSTITUA')) throw new Error('Configure um token administrativo exclusivo, com pelo menos 40 caracteres.');
  const url = new URL(env.CTIC_PUBLIC_URL || 'http://127.0.0.1:8085');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/') throw new Error('CTIC_PUBLIC_URL deve conter somente a origem HTTP/HTTPS.');
  const seen = new Set([adminToken]);
  if (!Array.isArray(clients) || !clients.length) throw new Error('Cadastre as integrações.');
  for (const c of clients) {
    if (!/^[a-z0-9-]{2,40}$/.test(c.id) || !['sistema', 'grafana'].includes(c.tipo) || !Array.isArray(c.destinos) || !c.destinos.length || typeof c.token !== 'string' || c.token.length < 40 || seen.has(c.token) || c.token.includes('SUBSTITUA')) throw new Error('Integração inválida ou token repetido.');
    seen.add(c.token);
  }
  if (new Set(clients.map(c => c.id)).size !== clients.length) throw new Error('Identificadores de integração repetidos.');
  const routes = JSON.parse(env.CTIC_DESTINOS || '{}');
  for (const [name, jid] of Object.entries(routes)) {
    if (!/^[a-z0-9-]{2,40}$/.test(name) || !/^(?:[1-9][0-9]{9,14}@s\.whatsapp\.net|[0-9]{5,25}(?:-[0-9]{5,20})?@g\.us)$/.test(jid)) throw new Error('Destino inválido.');
  }
  const mode = env.CTIC_TRANSPORT || 'whatsapp', port = Number(env.CTIC_PORT || 8085);
  if (!['whatsapp', 'mock'].includes(mode) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Transporte ou porta inválidos.');
  return { root, clients, routes, adminToken, publicUrl: url.origin, secureCookie: url.protocol === 'https:',
    host: env.CTIC_HOST || '127.0.0.1', port, mode, retentionDays: 30,
    supportUrl: env.CTIC_CHAMADOS_URL || 'https://glpi.uea.edu.br/glpi/',
    systems: [['Transportes', env.CTIC_TRANSPORTES_URL || ''], ['Portaria', env.CTIC_PORTARIA_URL || ''],
      ['Gestão de itens', env.CTIC_ITENS_URL || ''], ['Sistema interno', env.CTIC_INTERNO_URL || '']] };
}
module.exports = { loadConfig };
