# CTIC-BOT

Assistência institucional e notificações WhatsApp para CTIC/CESIT/UEA. Base adaptada de `JosePaulo2003/bot-de-whatssap`, com identidade verde institucional e painel responsivo.

## Funcionalidades

- Menu privado: abrir chamado, acessar sistemas, consultar os próprios atendimentos e deixar mensagem para a equipe.
- Menu administrativo no WhatsApp para contatos individuais ativos da equipe: painel, protocolos ativos, resumo da fila e orientações GLPI. Identidade validada pelo remetente, inclusive LID.
- Painel autenticado com destinatários e assinaturas por sistema/nível, acompanhamento de responsáveis, histórico e respostas aos atendimentos.
- Assistente GLPI com sugestão de categoria, título e descrição, checklist e rascunho salvo para revisão e cópia manual.
- Tokens exclusivos por origem: Grafana, Transportes, SGRP e SAS; origem adicional opcional.
- Destinos autorizados no servidor; integrações não escolhem telefones arbitrários.
- Fila SQLite persistente, deduplicação, espera progressiva e até seis tentativas.
- Serviço systemd sem privilégios, configuração privada e exemplo de proxy HTTPS.

O modelo de publicação interna usa o endereço ilustrativo `https://192.0.2.14`, com HTTPS, autenticação administrativa e acesso restrito à rede interna. O certificado próprio precisa ser confiado uma vez em cada computador autorizado. Não é necessário iniciar canal SSH no computador. Detalhes em [Integrações](docs/INTEGRACOES.md#painel-direto-na-rede-interna).

Foram removidos modos pessoais, respostas românticas, piadas, figurinhas, imagem antiga e scripts Windows de limpeza de sessões. O menu ignora grupos, mensagens próprias, anexos, status e sincronizações antigas. Grupos podem ser destinatários de notificações autorizados na configuração.

A opção 1 fornece o link do GLPI. A opção 4 registra atendimento **local do CTIC-BOT**, sem abrir automaticamente chamado no GLPI. Não há consulta a informações privadas dos sistemas nem respostas de IA generativa: o atendimento utiliza menu e resposta humana pelo painel.

## Validação e limite desta entrega

Quinze testes automatizados passaram em Windows e Linux: autenticação e CSRF, isolamento de integrações e contatos, assinaturas, distribuição transacional, deduplicação, falhas/reenvios, histórico e respostas, sugestões GLPI, migração, menus por perfil, identidade LID e recuperação após reinício. Sintaxe JavaScript, cliente PHP e instalador Bash verificadas.

Em 22/12/2026, a instalação offline foi validada na VM Linux e uma conta foi vinculada pelo operador. Dois eventos controlados, um de sistema e outro no formato do Grafana, foram aceitos pelo transporte real e registrados como enviados. Isso não comprova leitura no celular nem ativação das integrações nos sistemas de origem. Dados de destinatários e credenciais ficam somente no servidor.

## Nova VM e instalação

Requisitos: Ubuntu/Debian, Node.js **24 LTS** em `/usr/bin/node`, npm, Git e certificados do sistema. Sugestão inicial: 2 vCPU, 2 GB RAM e disco de 20 GB. Definir IP/DNS, número institucional, destinatários e links dos sistemas. WhatsApp utiliza conexão de saída; não exige IP público do bot.

Baileys está fixado em 7.3.0. A versão 6.7.23 conectava, mas os envios eram rejeitados com bad-request. A atualização passou pelos oito testes e pelos dois envios reais. Baileys usa WhatsApp Web; o transporte permanece separado para futura substituição. Atualizações exigem validação e backup da sessão.

Transfira o pacote sem credenciais, sessões ou dados de outro ambiente. Instale Node.js 24 LTS e npm por distribuição oficial. Na pasta extraída:

```bash
node --version
npm --version
sudo bash instalacao/instalar.sh
sudoedit /etc/ctic-bot/ctic-bot.env
sudoedit /etc/ctic-bot/integracoes.json
```

O instalador cria `/opt/ctic-bot`, `/etc/ctic-bot`, `/var/lib/ctic-bot` e o usuário `ctic-bot`; gera tokens exclusivos e **não inicia o serviço**. Recusa sobrescrever instalações existentes. Não modifica firewall, DNS ou outros serviços. Se a instalação falhar, revisar o diretório parcial antes de repetir: ele não é apagado automaticamente.

Configuração:

- `CTIC_ADMIN_TOKEN`: token do painel, gerado automaticamente. Não compartilhar com aplicações.
- `integracoes.json`: tokens e destinos permitidos para cada origem.
- `CTIC_DESTINOS`: mapa de nomes para JIDs. Formato ilustrativo: `CTIC_DESTINOS='{"equipe":"NUMERO_COM_DDI@s.whatsapp.net"}'`. Substituir pelo número real, somente dígitos com DDI, ou pelo JID real do grupo terminado em `@g.us`.
- `CTIC_*_URL`: links dos sistemas no menu. Valores vazios não são anunciados como disponíveis.
- `CTIC_PUBLIC_URL`: origem exata usada no navegador, incluindo porta e sem caminho.

Sem destino configurado, o webhook retorna 503 em vez de aceitar e perder notificações.

```bash
sudo systemctl enable --now ctic-bot
sudo journalctl -u ctic-bot -f
```

Escanear o QR no WhatsApp institucional, em **Aparelhos conectados**. QR e sessões são credenciais: não anexar capturas ou logs de vinculação a chamados públicos. Após desvinculação, parar o serviço, preservar backup privado de `auth` e realizar nova vinculação supervisionada. O bot não apaga sessões automaticamente.

## Painel e integração entre VMs

Em produção, utilizar o painel HTTPS do ambiente. O acesso abaixo é apenas para uma instalação inicial que ainda mantém `CTIC_PUBLIC_URL` em HTTP local; ele não substitui a publicação HTTPS já configurada.

O serviço escuta em `127.0.0.1:8085` por padrão. Primeiro acesso por túnel SSH:

```bash
ssh -L 8085:127.0.0.1:8085 USUARIO@IP_DA_NOVA_VM
```

Abra `http://127.0.0.1:8085`, usando o token administrativo do arquivo privado. O token não é salvo no navegador. A sessão usa HttpOnly, SameSite=Strict, oito horas de validade e proteção CSRF.

Para receber eventos de outras VMs, configurar proxy HTTPS restrito aos servidores/equipe autorizados. O modelo `instalacao/nginx.exemplo.conf` bloqueia por padrão: definir nome, certificado e IPs permitidos antes de habilitar. Ajustar `CTIC_PUBLIC_URL=https://NOME_DO_BOT` e reiniciar somente o CTIC-BOT. O proxy deve encaminhar Authorization. Não desativar validação TLS para contornar problemas de certificados.

Leia [Integrações](docs/INTEGRACOES.md). A implantação atual conecta Grafana, Transportes, SAS e SGRP por canais SSH restritos. Os sistemas usam filas transacionais MySQL e publicação periódica; o contact point do Grafana encaminha os alertas com scope CTIC. Os SQLs sem credenciais ficam em `integracoes/mysql/`, e o publicador em `integracoes/publicar-outbox.php`.

## Desenvolvimento

```bash
npm ci
npm run configure
# Copiar configuracao.local/ctic-bot.env para .env e ajustar os caminhos.
# Para simulação, definir CTIC_TRANSPORT=mock no .env.
npm run check
npm test
npm start
```

Sem instalar dependências do transporte, os testes do núcleo podem rodar com `node --test testes/*.test.js`. O modo mock mostra aviso no painel e não envia mensagens. Os serviços systemd, o vínculo supervisionado e as integrações foram validados na VM da implantação; consulte [Validação](docs/VALIDACAO.md).

## Operação, dados e backup

- `/healthz` verifica HTTP; não comprova conexão WhatsApp. Consultar estado do transporte no painel.
- 202 significa gravação na fila, não entrega. “Enviada” significa aceita pelo transporte, não leitura ou entrega confirmada no aparelho.
- Limite de 5.000 pendências. Uma mensagem por vez, intervalo de 1,5 segundo. Após seis falhas, retomada pelo painel.
- eventId deduplica por origem e WhatsApp durante a retenção de 30 dias. Não reutilizar para fatos diferentes. Grafana deduplica fingerprint/início/estado; não gera lembretes periódicos do mesmo incidente, mas envia a resolução.
- Após queda ou tempo excedido entre envio e confirmação local pode haver duplicação. Não há garantia de entrega exatamente uma vez.
- Atendimentos, auditoria, deduplicação e histórico terminal da fila expiram em 30 dias. Pendências de envio não são apagadas por essa limpeza. O painel lista os 50 registros mais recentes.
- Credenciais de vinculação: `/var/lib/ctic-bot/auth`. Fila: `/var/lib/ctic-bot/ctic.sqlite`. Uma instância por diretório. Não importar sessões do bot pessoal.

Backup: parar o CTIC-BOT e copiar `/var/lib/ctic-bot` e `/etc/ctic-bot` para armazenamento privado, preservando permissões; reiniciar e verificar. Não copiar SQLite aberto sem backup consistente. Credenciais, QR, sessões, dados e backups ficam fora do Git.

Referências: [Baileys](https://baileys.wiki/introduction) e [webhook Grafana](https://grafana.com/docs/grafana/latest/alerting/configure-notifications/manage-contact-points/integrations/webhook-notifier/).
## Instalação offline

O pacote `CTIC-BOT-offline-linux-x64.tar.gz` inclui as dependências para Linux x64 com glibc e exige Node.js 24 previamente instalado. Confira o arquivo `.sha256` antes de extrair. Na pasta extraída, execute `sha256sum --check --quiet SHA256SUMS` e `sudo bash instalacao/instalar-offline.sh`.

O instalador não usa npm nem altera DNS, firewall ou pfSense. Ele preserva os dados e as credenciais, cria backup da instalação anterior e deixa o serviço parado para configuração dos destinatários e vínculo do WhatsApp. A relação de dependências e suas origens está em `DEPENDENCIAS.json`. Os tarballs do espelho HTTPS Yarn foram conferidos com a integridade do lockfile.

O pacote foi validado na VM Linux com os quinze testes automatizados e com a importação real do SDK. Uma nova instalação requer vínculo pelo operador antes de enviar mensagens.


## Documentação técnica

- [Guia do código e contratos dos módulos](docs/CODIGO.md).
- [Arquitetura e fluxos](docs/ARQUITETURA.md).
- [APIs e integrações](docs/INTEGRACOES.md).
- [Operação, backup e reversão](docs/OPERACAO.md).
- [Validação e limites](docs/VALIDACAO.md).

Endereços `192.0.2.x` são exemplos e precisam ser adaptados. O repositório privado `documentacao-ctic` mantém o catálogo e o repasse do ambiente real.
