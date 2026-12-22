#!/usr/bin/env bash
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo 'Execute com sudo na nova VM.' >&2; exit 1; fi
if [ ! -x /usr/bin/node ] || [ "$(/usr/bin/node -p 'Number(process.versions.node.split(".")[0])')" -lt 24 ]; then
  echo 'Instale Node.js 24 LTS em /usr/bin/node antes de continuar.' >&2; exit 1
fi
command -v npm >/dev/null || { echo 'Instale o npm junto do Node.js.' >&2; exit 1; }
source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -e /opt/ctic-bot ] || [ -e /etc/ctic-bot ]; then
  echo 'Instalação existente: faça backup e atualização controlada. Nada foi sobrescrito.' >&2; exit 1
fi
id ctic-bot >/dev/null 2>&1 || useradd --system --home-dir /var/lib/ctic-bot --shell /usr/sbin/nologin ctic-bot
install -d -o root -g ctic-bot -m 0750 /opt/ctic-bot /etc/ctic-bot
install -d -o ctic-bot -g ctic-bot -m 0700 /var/lib/ctic-bot
# Somente arquivos de distribuição; jamais copiar data/, auth/, .env ou o .git local.
for folder in src public scripts instalacao; do cp -R "$source_dir/$folder" /opt/ctic-bot/; done
install -m 0640 "$source_dir/package.json" "$source_dir/package-lock.json" /opt/ctic-bot/
cd /opt/ctic-bot
npm ci --omit=dev
node scripts/configurar.js /etc/ctic-bot /var/lib/ctic-bot
chown -R root:ctic-bot /opt/ctic-bot /etc/ctic-bot
chmod 0750 /etc/ctic-bot
chmod 0640 /etc/ctic-bot/*
find /opt/ctic-bot -type d -exec chmod 0750 {} +
find /opt/ctic-bot -type f -exec chmod 0640 {} +
install -m 0644 instalacao/ctic-bot.service /etc/systemd/system/ctic-bot.service
systemctl daemon-reload
echo 'CTIC-BOT instalado, mas ainda não iniciado.'
echo 'Configure /etc/ctic-bot/ctic-bot.env, destinatários e URLs.'
echo 'Inicie com systemctl enable --now ctic-bot; vincule o WhatsApp pelo QR no journal.'
