-- Outbox CTIC-BOT: aplicar como administrador no banco correspondente.
CREATE TABLE IF NOT EXISTS `ctic_bot_outbox` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `event_id` char(36) NOT NULL,
  `titulo` varchar(160) NOT NULL,
  `mensagem` varchar(2400) NOT NULL,
  `nivel` varchar(20) NOT NULL DEFAULT 'informacao',
  `estado` enum('pendente','publicado','falhou') NOT NULL DEFAULT 'pendente',
  `tentativas` smallint unsigned NOT NULL DEFAULT '0',
  `proxima_tentativa` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `criado_em` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `publicado_em` datetime DEFAULT NULL,
  `ultimo_erro` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `event_id` (`event_id`),
  KEY `ctic_bot_pendentes` (`estado`,`proxima_tentativa`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
DROP TRIGGER IF EXISTS `ctic_bot_historico_solicitacoes_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_historico_solicitacoes_insert` AFTER INSERT ON `historico_solicitacoes` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Atualização de solicitação de transporte',CONCAT('Solicitação de transporte #',NEW.`solicitacao_id`,' — situação: ',COALESCE(NEW.`status_novo`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END$$
DELIMITER ;
