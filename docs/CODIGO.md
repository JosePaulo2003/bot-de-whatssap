# Guia do código

## Por onde começar

`src/index.js` coordena o processo. Carrega a configuração, obtém uma trava exclusiva por diretório de dados, abre o SQLite, cria transporte, worker e servidor HTTP. O encerramento interrompe o worker antes de fechar o banco. Uma única instância deve utilizar a sessão WhatsApp.

## Módulos e contratos

| Módulo | Entrada e resultado | Efeitos |
|---|---|---|
| `config.js` / `loadConfig` | Ambiente e arquivo de integrações → configuração validada | Lê configuração privada; rejeita valores inválidos |
| `transport.js` / `createTransport` | Configuração e callback de entrada → adaptador | Conexão, sessão e reconexão WhatsApp; mock em testes |
| `responses.js` / `receive` | ID, remetente e texto → indicação de processamento | Deduplica entrada, atualiza conversa e enfileira resposta em transação |
| `store.js` / `Store` | Diretório de dados → repositório | Banco, fila, auditoria, retentativas e retenção |
| `management.js` / `Management` | Store e configuração → gestão | Migração, destinatários, assinaturas e histórico de atendimentos |
| `notifications.js` | Payload e origem autorizada → eventos normalizados | Validação; a persistência cabe ao chamador |
| `queue.js` / `createWorker` | Store e transporte → worker | Um envio por vez; sucesso ou retentativa no banco |
| `panel.js` / `createServer` | Configuração, Store e transporte → servidor HTTP | Login, sessão, CSRF, administração e recepção de webhooks |
| `glpi.js` / `catalog`, `draft` | URL ou campos de preenchimento → catálogo/rascunho | Sem chamadas externas; sugestão por termos e checklist |
| `public/app.js` | Interação da equipe e APIs autenticadas | Atualiza telas, mantém rascunhos temporários e envia revisões |
| `integracoes/publicar-outbox.php` | Eventos MySQL confirmados → API do bot | Publica por canal autorizado e registra aceitação/erro na outbox |

## Conversa e boas-vindas

A constante `MENU` em `src/responses.js` reúne saudação institucional e opções. É exibida quando o contato inicia uma conversa sem comando reconhecido ou envia `menu`, `0`, `início` ou `cancelar`. Não é uma mensagem disparada proativamente.

A opção 4 marca a conversa como aguardando o relato; a próxima mensagem válida gera um protocolo local. A etapa expira após 30 minutos. A opção 3 consulta apenas protocolos do remetente. `responder PROTOCOLO mensagem` continua o histórico somente quando o remetente é proprietário e o protocolo não está encerrado. A opção 1 fornece o link do GLPI.

### Menu da equipe

`isStaff` consulta os destinatários a cada mensagem: somente cadastro individual ativo com perfil `equipe` recebe `ADMIN_MENU`. Assinaturas de notificação não são necessárias para esse menu. Grupos, solicitantes, contatos pausados e telefones sem associação confirmada continuam sem opções administrativas. O cadastro concede o menu de equipe no WhatsApp; o painel web mantém sua autenticação própria.

As opções 1 a 4 permanecem iguais. A equipe possui também: 5 (link do painel, sem credencial), 6 (até dez protocolos ativos, sem copiar relatos), 7 (contagem da fila) e 8 (orientações GLPI). A opção 9 exibe o menu padrão, e 0 retorna ao administrativo. Enquanto o bot espera um relato após a opção 4, a próxima mensagem é interpretada como relato; usar 0 para cancelar essa etapa.

O WhatsApp pode entregar o remetente como LID. `senderPhone` utiliza `remoteJidAlt` do envelope ou `signalRepository.lidMapping.getPNForLID` do SDK para resolver o telefone. Nunca usa números escritos no texto da conversa para conceder acesso e não adiciona/remove dígitos para comparar permissões. Falha de associação resulta no menu padrão. As entradas são processadas em sequência para preservar as etapas do atendimento durante a resolução assíncrona.

## Persistência e consistência

- `jobs`: envios e estados pending, sending, sent, failed e cancelled. Deduplicação por origem, evento e destinatário.
- `incoming` e `conversations`: deduplicação e etapa do menu por remetente.
- `tickets` e `ticket_messages`: protocolo, acompanhamento, rascunho GLPI e mensagens vinculadas aos jobs.
- `recipients` e `notification_targets`: assinaturas e vínculo para cancelar notificações ainda pendentes quando as preferências mudam.
- `panel_settings`: marcador da importação inicial dos destinos legados; não reimportar o ambiente a cada reinício.
- `audit`: ações administrativas. O acesso atual utiliza credencial compartilhada, sem autoria individual autenticada.

As transações SQLite são síncronas: não fazer chamadas de rede dentro delas. O webhook expande os destinatários em uma única transação; fila cheia desfaz o lote. Revisões detectam alterações concorrentes de destinatários e acompanhamento. `respostaId` deve permanecer igual ao repetir a mesma resposta após erro de rede.

HTTP 202 confirma aceitação local. Sem assinantes, o evento pode ser aceito sem envio e não fica guardado para novos destinatários. `sent` confirma aceitação pelo transporte, sem comprovar leitura. Falha entre aceitação remota e confirmação local pode causar repetição.

## Interface e manutenção

O cliente usa `textContent` para apresentar conteúdo. A sessão usa cookie HttpOnly/SameSite e Secure em HTTPS; ações exigem CSRF. O polling não deve sobrescrever formulários em edição. Textos visíveis ficam em `responses.js`, `public/index.html` e `public/app.js`; regras de classificação GLPI ficam em `glpi.js`.

Para alterar o menu, manter os comandos numéricos coerentes com `receive`. Para criar uma origem, validar autorização, destino e níveis antes de persistir. Para alterar o banco, preservar IDs e testar a migração de uma base anterior. Não editar bases reais para fabricar resultados de teste.

## Verificação

Executar `npm run check` e `npm test` com Node.js 24. A suíte verifica isolamento de remetentes/origens, fila, retentativas, autenticação/CSRF, assinaturas, distribuição transacional, histórico, rascunho e migração. O transporte mock não envia WhatsApp. Conferir também [Arquitetura](ARQUITETURA.md), [Integrações](INTEGRACOES.md) e [Operação](OPERACAO.md).
