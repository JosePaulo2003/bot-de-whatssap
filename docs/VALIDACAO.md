# Validação da implantação

Registro de 22/12/2026. Foram separados testes automatizados, verificações nos servidores e testes de envio reais.

| Verificação | Resultado e limite |
|---|---|
| Oito testes Node.js | Passaram em Windows e Linux: menu/privacidade, persistência e reinício, retentativas, deduplicação Grafana, geração de credenciais, HTTP/autorização/CSRF e adaptador da biblioteca |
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
