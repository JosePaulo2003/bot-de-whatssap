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

Usar a aba **Destinatários** do painel. Cadastrar nome, WhatsApp, perfil e destino; para a equipe, selecionar sistemas e níveis de aviso. Salvar aplica imediatamente. O perfil solicitante não recebe avisos internos e o cadastro não cria acesso administrativo ao painel. Telefones reais ficam no SQLite privado.

Pausar um destinatário ou remover uma assinatura cancela os avisos incompatíveis ainda pendentes. Mensagens já em envio ou enviadas não podem ser recolhidas. Respostas diretas a atendimentos são independentes dessas assinaturas. Sem destinatários elegíveis, o evento é aceito sem envio; reativar depois não recupera os eventos descartados.

`CTIC_DESTINOS` é usado somente na primeira migração para preservar o cadastro anterior; editar essa variável depois não substitui os cadastros do painel. As origens e os destinos lógicos permitidos continuam em `integracoes.json`.

## Atendimentos e assistente GLPI

Na aba **Atendimentos**, escolher o protocolo, registrar responsável e situação e enviar respostas pelo WhatsApp. O histórico mostra mensagens e estado da fila. O solicitante responde com `responder PROTOCOLO sua mensagem`; somente o remetente original acessa esse atendimento. Um atendimento encerrado precisa ser reaberto antes de nova resposta. Alterações concorrentes exigem atualizar a tela antes de salvar.

**Preparar chamado GLPI** leva o relato ao assistente. Informar categoria, localização e contexto, gerar o texto, revisar e copiar título e descrição para o GLPI. É possível salvar o rascunho no atendimento e registrar o número do chamado criado. O assistente não envia chamados, anexos ou respostas ao GLPI, nem armazena credenciais desse serviço.

O catálogo reflete os campos e algumas opções observados no formulário institucional em 22/12/2026: título, descrição, categoria e localização obrigatórios; entidade UEA > CESIT; anexos de até 200 MB na tela observada. As regras e permissões vigentes no GLPI prevalecem. As sugestões são locais e determinísticas, sem IA externa. Cada operador revisa o conteúdo e escolhe os valores reais no GLPI.

O painel continua usando a credencial administrativa existente, compartilhada pela equipe autorizada. O campo responsável registra acompanhamento; não identifica uma conta individual autenticada.

## Menus por perfil no WhatsApp

Contatos individuais ativos com perfil **Equipe interna** recebem automaticamente o menu administrativo: opções 5 a 8 para painel, protocolos ativos, contagem da fila e orientações GLPI. As opções 1 a 4 continuam disponíveis; 9 mostra o menu padrão e 0 retorna ao menu administrativo. Para conceder esse menu a outro integrante, cadastrar seu telefone WhatsApp exato e perfil no painel. Para retirar o acesso, pausar o contato ou mudar para solicitante. O grupo de notificações não concede menu administrativo aos membros do grupo.

O remetente deve ser confirmado pelo WhatsApp; quando não houver associação entre LID e telefone, o bot apresenta somente o menu padrão. Conferir o número com uma mensagem recebida do contato, sem deduzir a remoção ou inclusão do nono dígito. A autenticação do painel web permanece independente.

## Backup, atualização e reversão

1. Parar `ctic-bot` e copiar `/var/lib/ctic-bot`, `/etc/ctic-bot`, certificado/chave, configuração Nginx e restrições/chaves SSH para armazenamento privado, preservando permissões. A cópia SQLite deve ser consistente.
2. Nos sistemas, preservar outbox, gatilhos, configuração do publicador e chaves dos canais. Não esvaziar a fila antes de uma atualização.
3. Conferir integridade e plataforma do pacote. O instalador offline recusa serviço ativo, cria backup da versão anterior e preserva configuração/dados. Não iniciar segunda instância para a mesma sessão.
4. Após instalar, conferir sintaxe, serviços, HTTPS, login, WhatsApp e um evento identificado como teste.
5. Na reversão, restaurar código/dependências e configurações da mesma versão; se a biblioteca modificou a sessão, restaurar a cópia compatível. Preservar a fila atual para evitar perda ou repetição indevida.

Backups nunca entram no Git. O instalador offline não publica automaticamente o Nginx nem os servidores externos. Os modelos, SQLs e serviços das integrações precisam ser aplicados por um administrador na implantação correspondente.

## Certificado interno

Conferir SAN/endereço, validade e impressão digital do certificado antes de distribuí-lo. Importar somente o certificado público nos computadores autorizados; a chave privada permanece na VM com permissão 600. Não ignorar avisos de certificado nem desativar a validação TLS. Uma renovação do certificado próprio exige atualizar a confiança dos clientes. Alteração do IP exige revisar listeners, certificado, URLs e canais.
