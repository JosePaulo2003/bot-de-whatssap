'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
function generate(directory, dataDir) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const envFile = path.join(directory, 'ctic-bot.env'), clientsFile = path.join(directory, 'integracoes.json');
  if (fs.existsSync(envFile) || fs.existsSync(clientsFile)) throw new Error('Configuração já existe; nenhuma credencial foi sobrescrita.');
  const clients = ['grafana', 'transportes', 'sgrp', 'sas', 'sistema-interno'].map(id => ({ id, tipo: id === 'grafana' ? 'grafana' : 'sistema', destinos: ['equipe'], token: randomBytes(32).toString('hex') }));
  const env = `CTIC_HOST=127.0.0.1\nCTIC_PORT=8085\nCTIC_PUBLIC_URL=http://127.0.0.1:8085\nCTIC_TRANSPORT=whatsapp\nCTIC_ADMIN_TOKEN=${randomBytes(32).toString('hex')}\nCTIC_DATA_DIR=${dataDir}\nCTIC_CLIENTS_FILE=${clientsFile}\nCTIC_DESTINOS='{}'\nCTIC_CHAMADOS_URL=https://glpi.uea.edu.br/glpi/\nCTIC_TRANSPORTES_URL=\nCTIC_PORTARIA_URL=\nCTIC_ITENS_URL=\nCTIC_INTERNO_URL=\n`;
  fs.writeFileSync(clientsFile, JSON.stringify(clients, null, 2), { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(envFile, env, { flag: 'wx', mode: 0o600 });
  return { envFile, clientsFile };
}
if (require.main === module) {
  try {
    const directory = path.resolve(process.argv[2] || 'configuracao.local');
    const files = generate(directory, path.resolve(process.argv[3] || 'data'));
    console.log(`Configuração privada criada em ${directory}.\nTokens não são exibidos. Consulte os arquivos no servidor.\nDefina CTIC_DESTINOS antes de receber notificações.\nDesenvolvimento: copie ${files.envFile} para .env. Serviço: use EnvironmentFile.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { generate };
