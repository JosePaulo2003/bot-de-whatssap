#!/usr/bin/env bash
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo 'Execute com sudo.' >&2; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo 'Este pacote exige Linux x64.' >&2; exit 1; }
[ -x /usr/bin/node ] && [ "$(/usr/bin/node -p 'process.versions.node.split(".")[0]')" = 24 ] || { echo 'Instale Node.js 24 antes de continuar.' >&2; exit 1; }
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$source_dir"
sha256sum --check --quiet SHA256SUMS
if systemctl is-active --quiet ctic-bot; then echo 'Pare o serviço antes da atualização.' >&2; exit 1; fi
/usr/bin/node --input-type=module -e "await import('@whiskeysockets/baileys'); await import('pino'); await import('qrcode-terminal'); console.log('Dependências carregadas sem conexão ao WhatsApp.')"
id ctic-bot >/dev/null 2>&1 || useradd --system --home-dir /var/lib/ctic-bot --shell /usr/sbin/nologin ctic-bot
backup="/var/backups/ctic-bot-offline-$(date +%Y%m%d-%H%M%S)-$$"
install -d -m 0700 "$backup"
if [ -d /opt/ctic-bot ]; then cp -a /opt/ctic-bot "$backup/aplicacao"; fi
if [ -d /etc/ctic-bot ]; then cp -a /etc/ctic-bot "$backup/configuracao"; fi
install -d -o root -g ctic-bot -m 0750 /opt/ctic-bot /etc/ctic-bot
install -d -o ctic-bot -g ctic-bot -m 0700 /var/lib/ctic-bot
for folder in src public scripts instalacao node_modules; do
  if [ -e "/opt/ctic-bot/$folder" ]; then mv "/opt/ctic-bot/$folder" "$backup/$folder"; fi
  cp -a "$source_dir/$folder" /opt/ctic-bot/
done
install -m 0640 package.json package-lock.json DEPENDENCIAS.json /opt/ctic-bot/
if [ ! -e /etc/ctic-bot/ctic-bot.env ] && [ ! -e /etc/ctic-bot/integracoes.json ]; then
  /usr/bin/node /opt/ctic-bot/scripts/configurar.js /etc/ctic-bot /var/lib/ctic-bot
elif [ ! -f /etc/ctic-bot/ctic-bot.env ] || [ ! -f /etc/ctic-bot/integracoes.json ]; then
  echo 'Configuração incompleta: revise /etc/ctic-bot antes de iniciar.' >&2; exit 1
fi
chown -R root:ctic-bot /opt/ctic-bot /etc/ctic-bot
find /opt/ctic-bot -type d -exec chmod 0750 {} +
find /opt/ctic-bot -type f -exec chmod 0640 {} +
chmod 0750 /etc/ctic-bot
find /etc/ctic-bot -type f -exec chmod 0640 {} +
install -m 0644 /opt/ctic-bot/instalacao/ctic-bot.service /etc/systemd/system/ctic-bot.service
systemctl daemon-reload
echo "Instalação offline concluída. Backup: $backup"
echo 'Serviço não iniciado. Configure os destinatários e depois vincule o WhatsApp.'
