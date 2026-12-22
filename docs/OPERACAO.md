# Operação e manutenção

## Início do turno

Conferir o painel administrativo por HTTPS. A conexão deve indicar WhatsApp online; `/healthz` sozinho confirma somente o servidor HTTP. Observar falhas na fila e atendimentos pendentes.

```bash
sudo systemctl status ctic-bot nginx
sudo journalctl -u ctic-bot --since '-15 minutes'
```

Logs de vinculação podem conter QR. Consulte em terminal restrito e não os copie para chamados ou repositórios.

## Arquivos da VM do bot

| Caminho | Uso |
|---|---|
| `/opt/ctic-bot` | Código e dependências da versão instalada |
| `/etc/ctic-bot/ctic-bot.env` | Credencial administrativa e configuração privada |
| `/etc/ctic-bot/integracoes.json` | Tokens e destinos autorizados por origem |
| `/var/lib/ctic-bot/ctic.sqlite` | Fila, auditoria e atendimentos |
| `/var/lib/ctic-bot/auth` | Sessão WhatsApp; acesso restrito ao usuário do serviço |
| `/etc/ssl/ctic-bot` | Certificado e chave privada HTTPS |
| `/etc/nginx/sites-available/ctic-bot` | Publicação interna do painel |
| `/var/lib/ctic-webhooks/.ssh/authorized_keys` | Chaves restritas dos servidores de integração |
| `/etc/ssh/sshd_config.d/80-ctic-webhooks.conf` | Restrições da conta dos canais de envio |

O servidor Node escuta em loopback. O Nginx atende a rede interna por HTTPS; o firewall/NAT externo não faz parte dessa publicação. Em nova instalação, adaptar e validar os modelos antes de habilitá-los.

## Servidores dos sistemas

```bash
sudo systemctl status ctic-bot-canal ctic-bot-publicar.timer
sudo journalctl -u ctic-bot-publicar --since '-30 minutes'
```

O Grafana utiliza somente `ctic-bot-canal`. Transportes, SAS e SGRP utilizam também o publicador e o temporizador. Cada servidor possui chave SSH própria, arquivo de host conhecido e token próprio. O token de Grafana não pode publicar eventos pela API dos sistemas.

Configuração privada do publicador: `/etc/ctic-notificacoes/outbox.json`. Chave do canal: `/etc/ctic-notificacoes/id_ed25519`. O usuário SQL pode ler/atualizar/excluir somente a outbox; não administra as tabelas de negócio. O serviço executa como `ctic-notificacoes`.

## Diagnóstico

| Sintoma | Conferir |
|---|---|
| Painel não abre | Rede institucional/VPN, endereço da VM, Nginx e validade/confiança do certificado |
| 401 no painel | Sessão ausente ou expirada; entrar com a credencial administrativa |
| 403 em uma ação | Origem HTTPS e sessão/CSRF; atualizar a página e entrar novamente |
| 401/403 no webhook | Token da origem e destino autorizado; não utilizar token administrativo |
| Fila do sistema não publica | Canal SSH, temporizador, último erro da outbox e credencial da origem |
| Fila do bot não envia | Estado do WhatsApp, destino registrado, tentativas e conectividade de saída |
| Monitor mostra equipamento offline | Coleta recente no Zabbix, alcance a partir do servidor e intervalo/atualização do Grafana |

Não transformar falha de coleta em valor online nem tratar ausência de dados como equipamento desligado. Compare a origem e o painel antes de alterar regras.

A fila do bot tenta seis vezes e oferece retomada de falhas pelo painel. A outbox tenta até 12 vezes, com espera progressiva; erros HTTP permanentes ficam em `falhou`. Após corrigir a causa, um administrador do banco pode mudar somente os registros necessários para `pendente`, zerar as tentativas e definir a próxima tentativa para o instante atual. Preservar event_id, para manter deduplicação.

## Troca de destinatários

Alterar `CTIC_DESTINOS` no arquivo privado do bot e conferir os nomes em `integracoes.json`. Destinatários são definidos pelo administrador, nunca por números livres recebidos nos webhooks. Reiniciar somente `ctic-bot`, conferir online e executar teste controlado. A publicação pública do código não deve incluir telefones reais.

## Backup, atualização e reversão

1. Parar `ctic-bot` e copiar `/var/lib/ctic-bot`, `/etc/ctic-bot`, certificado/chave, configuração Nginx e restrições/chaves SSH para armazenamento privado, preservando permissões. A cópia SQLite deve ser consistente.
2. Nos sistemas, preservar outbox, gatilhos, configuração do publicador e chaves dos canais. Não esvaziar a fila antes de uma atualização.
3. Conferir integridade e plataforma do pacote. O instalador offline recusa serviço ativo, cria backup da versão anterior e preserva configuração/dados. Não iniciar segunda instância para a mesma sessão.
4. Após instalar, conferir sintaxe, serviços, HTTPS, login, WhatsApp e um evento identificado como teste.
5. Na reversão, restaurar código/dependências e configurações da mesma versão; se a biblioteca modificou a sessão, restaurar a cópia compatível. Preservar a fila atual para evitar perda ou repetição indevida.

Backups nunca entram no Git. O instalador offline não publica automaticamente o Nginx nem os servidores externos. Os modelos, SQLs e serviços das integrações precisam ser aplicados por um administrador na implantação correspondente.

## Certificado interno

Conferir SAN/endereço, validade e impressão digital do certificado antes de distribuí-lo. Importar somente o certificado público nos computadores autorizados; a chave privada permanece na VM com permissão 600. Não ignorar avisos de certificado nem desativar a validação TLS. Uma renovação do certificado próprio exige atualizar a confiança dos clientes. Alteração do IP exige revisar listeners, certificado, URLs e canais.
