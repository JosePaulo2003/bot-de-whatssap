# Integrações CTIC-BOT

POST com `Content-Type: application/json` e `Authorization: Bearer TOKEN_DA_INTEGRACAO`. Usar HTTPS confiável entre VMs. Não colocar segredos na URL. O token administrativo não serve para webhooks.

## Eventos dos sistemas

Endpoint `/api/notificacoes`:

```json
{
  "eventId": "transportes:solicitacao:42:aprovada:v1",
  "titulo": "Solicitação aprovada",
  "mensagem": "A solicitação 42 foi aprovada. Consulte o sistema.",
  "nivel": "informacao",
  "destino": "equipe"
}
```

eventId obrigatório e estável nas tentativas, até 160 caracteres. Título até 160, mensagem até 2.400. Níveis: informacao, aviso, critico, resolvido. A origem vem do token. Destino é um nome permitido para essa origem, configurado no servidor; se omitido, usa o primeiro permitido. Não aceita telefone livre.

Resposta 202: `{"ok":true,"jobs":[{"id":"...","duplicate":false}],"semDestinatarios":false}`. Pode conter vários jobs, um por WhatsApp elegível. Repetições retornam o mesmo ID por origem/evento/WhatsApp, com duplicate=true. Sem assinantes elegíveis, retorna `jobs:[]` e `semDestinatarios:true`: o evento foi aceito sem envio e não será recuperado ao cadastrar contatos depois. O publicador deve aceitar esse resultado e múltiplos IDs.

Erros: 400 (campos inválidos), 401 (token), 403 (origem/destino/endpoint), 413 (corpo acima de 64 KB), 415 (tipo de conteúdo), 429 (limite) e 503 (destino não configurado/fila cheia). Repetir falhas temporárias com espera progressiva e o mesmo eventId. Corrigir autenticação/validação antes de repetir erros permanentes.

### Cliente PHP

Definir CTIC_BOT_URL e CTIC_BOT_TOKEN por aplicação e utilizar `integracoes/cliente-php.php`. O cliente exige HTTPS fora de loopback, verifica certificado, limita tempos e não segue redirecionamentos com a credencial.

```php
require '/caminho/cliente-php.php';
notificarCticBot('portaria:reserva:42:confirmada:v1', 'Reserva confirmada', 'Consulte os detalhes no sistema.');
```

Gravar o evento em uma outbox do próprio sistema, na mesma transação da alteração de negócio, e publicar após o commit por worker. Não manter transação de negócio aberta durante HTTP. Na implantação atual, gatilhos MySQL gravam os eventos em `ctic_bot_outbox`, e `publicar-outbox.php` publica após o commit. O código de negócio dos três sistemas foi preservado.

Eventos possíveis: Transportes (solicitação/aprovação/cancelamento), Portaria (reserva/retirada/devolução), Gestão de Itens (solicitação/empréstimo/devolução), Sistema Interno (avisos). Não incluir senhas ou dados pessoais desnecessários.

## Grafana

1. Criar Contact point do tipo Webhook para `https://NOME_DO_BOT/webhooks/grafana`.
2. Método POST. Authentication Header Scheme: Bearer. Authentication Header Credentials: token da integração grafana.
3. Payload padrão, sem template personalizado. Manter mensagens de resolução habilitadas.
4. Max Alerts: 50. Ajustar agrupamento para não exceder esse limite: lotes com truncatedAlerts maior que zero são rejeitados, sem aceitar perda silenciosa de alertas.
5. Testar acompanhado e somente depois associar a política às regras CTIC. Na implantação atual, o contact point `CTIC-BOT WhatsApp` encaminha somente a política com `scope=ctic-central`; as demais rotas foram preservadas. O teste pelo contact point real passou.

Cada alerta deve conter fingerprint, status (firing/resolved) e startsAt válido. O receptor utiliza labels.alertname, annotations.summary e annotations.description com limites de tamanho. Lote inválido é rejeitado integralmente, antes de gravar notificações.

Incidente repetido é deduplicado; a resolução gera outra mensagem. Não há lembretes periódicos do mesmo incidente. Token Grafana não pode usar a API dos sistemas, nem o inverso.

## Administração

O token administrativo só é usado no login. Sessões de oito horas, cookie HttpOnly/SameSite=Strict, sem localStorage. Ações exigem CSRF e validam Origin quando presente. Com PUBLIC_URL HTTPS, cookie Secure.

O menu usa o remetente autenticado pelo WhatsApp. Consulta apenas protocolos daquele contato. A equipe responde ao remetente do protocolo, sem escolher telefone livre. Os protocolos locais não abrem chamados GLPI automaticamente. Grupos não recebem respostas ao menu.

APIs autenticadas de gestão:

| Método e caminho | Uso |
|---|---|
| `GET /api/admin/recipients` | Contatos e assinaturas |
| `POST /api/admin/recipients/save` | Cadastro, pausa e preferências; exige revisão ao editar |
| `GET /api/admin/tickets/PROTOCOLO` | Histórico privado do atendimento |
| `POST /api/admin/tickets/update` | Responsável, situação e número GLPI; exige revisão |
| `POST /api/admin/tickets/reply` | Resposta ao remetente; enviar respostaId estável por mensagem |
| `GET /api/admin/glpi/catalog` | Campos e opções observados no formulário institucional |
| `POST /api/admin/glpi/draft` | Sugestão local; salvar:true persiste no atendimento com revisão |

Todas as alterações exigem sessão e CSRF. Revisão desatualizada retorna 409. A credencial administrativa existente é compartilhada pela equipe; destinatários não são contas de acesso. O assistente não realiza chamadas externas ao GLPI. A resposta do solicitante usa `responder PROTOCOLO sua mensagem`, validada contra o WhatsApp proprietário do protocolo.

## Modelo de implantação (validado em 22/12/2026)

Endereços `192.0.2.x` são ilustrativos. Substituí-los pelos IPs autorizados do ambiente; não instalar os modelos sem adaptação.

Grafana (192.0.2.9), Transportes (192.0.2.13), SAS (192.0.2.39) e SGRP (192.0.2.7) utilizam canais SSH exclusivos para o CTIC-BOT (192.0.2.14). O endereço HTTP `127.0.0.1:18085` existe somente em cada servidor; o tráfego entre as VMs é autenticado e criptografado por SSH, com chave de host fixada. Não é uma porta pública nem HTTP aberto na rede. Não houve alteração no pfSense.

Cada servidor tem o serviço `ctic-bot-canal`. A conta de destino permite somente encaminhamento local para `127.0.0.1:8085`, sem shell, senha, terminal, agente ou X11. As chaves são exclusivas por servidor e limitadas ao IP de origem.

Os sistemas executam `ctic-bot-publicar.timer` a cada 30 segundos. Credenciais ficam em `/etc/ctic-notificacoes/outbox.json`; o usuário SQL tem somente SELECT/UPDATE/DELETE na outbox. Eventos são capturados somente a partir da ativação:

- Transportes: criação e alterações de situação do pedido, a partir do histórico.
- SAS: solicitação, retirada, devolução/cancelamento de empréstimo e movimentações de estoque.
- SGRP: reservas, retiradas/devoluções e reservas de aula.

Os avisos contêm apenas identificador, situação e quantidades pertinentes. Nomes, documentos, telefones, observações livres e dados de autenticação não são copiados. O destino interno `equipe` fica na configuração privada do bot e não é exposto aos solicitantes.

O estado `publicado` na outbox significa HTTP 202 aceito pelo bot, não confirmação de entrega ao celular. Falhas transitórias repetem o mesmo eventId com espera progressiva; após 12 falhas, ou erro HTTP permanente de validação/autorização, ficam em `falhou`. Retomar somente após corrigir a causa. Registros publicados são retidos por 30 dias. A fila do bot controla separadamente as tentativas no WhatsApp.

## Painel direto na rede interna

Esta seção descreve o modelo; os dados atuais do CTIC estão no repositório privado de documentação.

O painel está em `https://192.0.2.14`. O Nginx escuta nesse IP nas portas 80 e 443, redireciona HTTP para HTTPS e permite clientes da rede `192.0.2.0/24`. O Node permanece em `127.0.0.1:8085`. O login exige a mesma credencial administrativa e utiliza cookie Secure, HttpOnly e SameSite=Strict. Não exige canal SSH no computador do administrador.

Configuração Nginx: `/etc/nginx/sites-available/ctic-bot`, com modelo em `instalacao/nginx.rede-interna.conf`. URL da aplicação: `CTIC_PUBLIC_URL=https://192.0.2.14`. Nenhuma alteração de pfSense, NAT ou publicação externa foi feita. Os canais SSH entre os sistemas e o bot permanecem ativos para as notificações.

No modelo validado, emitir um certificado de servidor exclusivo para o IP do ambiente, com SAN correspondente (exemplo: `192.0.2.14`), uso serverAuth e CA:FALSE. Certificado: `/etc/ssl/ctic-bot/painel.crt`; chave privada: `/etc/ssl/ctic-bot/painel.key`, somente root. O arquivo público `CTIC-BOT-painel.cer` pode ser distribuído aos computadores autorizados para confiança explícita, uma única vez por computador. Não distribuir a chave nem ignorar avisos de certificado. Impressão digital e vencimento: conferir no certificado emitido para o ambiente; a renovação exige atualizar a confiança nos clientes.

Se a VM utiliza DHCP, preservar a concessão/reserva do IP autorizado na gestão da rede. O exemplo `192.0.2.14` deve ser substituído antes de instalar. A publicação do painel não configura IP/DHCP automaticamente. Se o endereço mudar, revisar o certificado, os listeners e os canais de integração.

Validação: HTTPS conferido com o certificado explícito, redirecionamento HTTP, login autenticado, cookie Secure e WhatsApp online. Os 30 registros existentes na fila estavam enviados, sem pendências. Backup privado anterior à publicação: `/var/backups/ctic-bot-painel-*`.

Verificações: `systemctl status ctic-bot-canal ctic-bot-publicar.timer`; `journalctl -u ctic-bot-publicar`; consultar estado/último erro de `ctic_bot_outbox`. Não colocar tokens em comandos de teste, URLs, chamados ou documentação. O painel de produção é acessado por HTTPS direto; os canais SSH locais são utilizados pelas integrações entre os servidores.
