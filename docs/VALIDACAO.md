# Validação da implantação

Registro de 22/12/2026. Foram separados testes automatizados, verificações nos servidores e testes de envio reais.

| Verificação | Resultado e limite |
|---|---|
| Treze testes Node.js | Passaram em Windows e Linux: os oito testes originais mais destinatários/assinaturas, distribuição transacional, histórico/respostas, rascunho GLPI e migração do banco anterior |
| Sintaxe | JavaScript, cliente/publicador PHP e instaladores Bash conferidos |
| Dependências offline | Pacotes conferidos com a integridade do lockfile; importação real do SDK em Linux x64 |
| WhatsApp | Vínculo realizado pelo operador; transporte online e testes controlados aceitos para envio |
| Grafana | Teste feito pelo contact point real, com resposta de sucesso; política limitada aos alertas CTIC |
| Transportes, SAS e SGRP | Eventos de teste publicados pelos workers das próprias VMs e enviados pelo bot |
| Dez gatilhos MySQL | Validados em tabelas auxiliares isoladas: evento capturado e desfeito em rollback, sem envio desses eventos auxiliares |
| Publicação interna | Redirecionamento HTTP para HTTPS, validação do certificado, login autenticado e cookie Secure |
| Serviços | Bot, Nginx, quatro canais SSH e três temporizadores ativos na conferência |
| Impressoras | Secretaria e laboratório de Designer responderam ao ping do servidor; consultas recentes do Grafana indicaram online; usuário confirmou recuperação na tela |

Os envios não comprovam leitura no celular. O estado operacional pode mudar após esta conferência; consultar painel e serviços. Não foram publicadas portas na internet nem modificadas regras do pfSense nesta implantação.

O pacote offline contém código, dependências e manifestos. Credenciais, destinos reais, sessão WhatsApp, bancos, chaves privadas, logs e backups foram excluídos da publicação do repositório.

## Atualização do painel de equipe

Na implantação de 22/12/2026, o banco anterior foi migrado preservando IDs e estados de 31 envios, um atendimento e o destinatário configurado. O histórico anterior foi recuperado. Os três publicadores PHP foram atualizados para aceitar distribuição a vários contatos ou nenhum contato elegível. Verificação HTTPS autenticada confirmou as novas APIs, quatro campos obrigatórios no catálogo e WhatsApp online. Os testes dessa atualização não enviaram novas mensagens reais nem abriram chamados GLPI.

Backups de código, configuração e dados foram mantidos somente nas VMs. Uma reversão para o código anterior exige banco compatível, preservando primeiro os dados produzidos após a atualização. Não restaurar uma fila antiga sem conciliar envios, pois isso pode repetir notificações.

## Menus por perfil

A suíte foi ampliada para 15 testes, aprovados em Windows e Linux. Os novos casos validam o menu da equipe por cadastro ativo, bloqueio de solicitantes/pausados/grupos, ausência de associação LID e resolução pelo envelope ou SDK. Conferência na VM confirmou autorização do contato cuja mensagem foi recebida, serviço ativo e WhatsApp online após a atualização. A exibição no celular pode ser conferida enviando `menu` novamente.

Na bateria real anterior, o destinatário foi corrigido após confirmação pelo operador e associação à mensagem recebida. Os testes de Transportes, SAS, SGRP e Grafana foram repetidos e o operador confirmou a chegada dos quatro avisos. O valor do telefone permanece somente no cadastro privado.
