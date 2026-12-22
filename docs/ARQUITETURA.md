# Arquitetura do CTIC-BOT

O CTIC-BOT reúne atendimento por menu e notificações internas. Solicitantes podem conversar com o bot e consultar somente seus próprios protocolos. A equipe usa o painel administrativo para responder atendimentos, acompanhar envios e retomar falhas. A credencial administrativa é distinta dos tokens das integrações.

```mermaid
flowchart LR
    U[Equipe na rede interna] -->|HTTPS| N[Nginx]
    N -->|loopback| B[CTIC-BOT / Node.js 24]
    G[Grafana / política CTIC] -->|webhook por SSH| B
    S[Transportes / SAS / SGRP] --> Q[Outbox MySQL por sistema]
    Q -->|publicador e canal SSH| B
    B --> D[(SQLite / fila e atendimentos)]
    B -->|Baileys| W[WhatsApp]
    W --> R[Destinatário interno autorizado]
```

## Componentes

| Arquivo | Responsabilidade |
|---|---|
| `src/index.js` | Inicialização, trava de instância e encerramento controlado |
| `src/config.js` | Validação dos tokens, destinos, URLs e modo de transporte |
| `src/panel.js` | Servidor HTTP, autenticação, sessões, CSRF e APIs |
| `src/notifications.js` | Validação de eventos dos sistemas e alertas Grafana |
| `src/store.js` | Persistência SQLite, transações, deduplicação e retenção |
| `src/queue.js` | Publicação sequencial e novas tentativas |
| `src/transport.js` | Integração com a biblioteca WhatsApp e reconexão |
| `src/responses.js` | Menu e atendimento privado por remetente |
| `public/` | Interface responsiva e mascote |
| `integracoes/publicar-outbox.php` | Publicação das filas MySQL dos sistemas |
| `integracoes/mysql/` | Esquema da outbox e gatilhos, sem credenciais |
| `instalacao/` | Instaladores, serviços systemd e modelos Nginx |

## Fluxo das notificações

1. Um sistema altera um registro de negócio. O gatilho grava a notificação na mesma transação MySQL.
2. Um rollback também desfaz o evento. Não há chamada HTTP dentro da transação de negócio.
3. O temporizador executa o publicador a cada 30 segundos. Ele envia eventId estável pelo canal SSH.
4. A API do bot autentica a origem, limita o destino e grava a mensagem na fila SQLite antes de responder 202.
5. O worker envia pelo WhatsApp. A falha de uma integração não interrompe as demais operações do sistema.

O Grafana publica diretamente no webhook, sem passar pela outbox MySQL. A política encaminha somente as regras CTIC. Cada alerta e sua resolução têm identificadores distintos; a repetição do mesmo incidente é deduplicada.

## Limites

O envio é do tipo pelo menos uma vez: uma queda entre a aceitação pelo WhatsApp e a confirmação local pode produzir duplicação. O estado `sent` indica aceitação pelo transporte, não leitura no aparelho. A outbox usa `publicado` para indicar aceitação HTTP pelo bot, não entrega no WhatsApp.

O protocolo local de atendimento não é um chamado GLPI. A opção de abertura de chamado encaminha o usuário ao serviço de chamados. Não há consulta automática a dados pessoais de outros sistemas nem resposta por IA generativa.

Os modelos de implantação usam endereços ilustrativos. Endereços, certificados e acessos do ambiente CTIC ficam no repositório privado de documentação operacional.
