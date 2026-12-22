-- Outbox CTIC-BOT: aplicar como administrador no banco correspondente.
CREATE TABLE IF NOT EXISTS `ctic_bot_outbox` (
  `id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  `event_id` char(36) NOT NULL,
  `titulo` varchar(160) NOT NULL,
  `mensagem` varchar(2400) NOT NULL,
  `nivel` varchar(20) NOT NULL DEFAULT 'informacao',
  `estado` enum('pendente','publicado','falhou') NOT NULL DEFAULT 'pendente',
  `tentativas` smallint(5) unsigned NOT NULL DEFAULT 0,
  `proxima_tentativa` datetime NOT NULL DEFAULT current_timestamp(),
  `criado_em` datetime NOT NULL DEFAULT current_timestamp(),
  `publicado_em` datetime DEFAULT NULL,
  `ultimo_erro` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `event_id` (`event_id`),
  KEY `ctic_bot_pendentes` (`estado`,`proxima_tentativa`,`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci;
DROP TRIGGER IF EXISTS `ctic_bot_reservas_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_reservas_insert` AFTER INSERT ON `reservas` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Nova reserva',CONCAT('Reserva #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_reservas_update`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_reservas_update` AFTER UPDATE ON `reservas` FOR EACH ROW BEGIN IF NOT (OLD.`situacao` <=> NEW.`situacao`) THEN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Situação de reserva',CONCAT('Reserva #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END IF; END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_reservas_aula_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_reservas_aula_insert` AFTER INSERT ON `reservas_aula` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Novo horário de aula',CONCAT('Reserva de aula #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_reservas_aula_update`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_reservas_aula_update` AFTER UPDATE ON `reservas_aula` FOR EACH ROW BEGIN IF NOT (OLD.`situacao` <=> NEW.`situacao`) THEN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Situação de horário de aula',CONCAT('Reserva de aula #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END IF; END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_movimentacoes_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_movimentacoes_insert` AFTER INSERT ON `movimentacoes` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Nova retirada ou movimentação',CONCAT('Movimentação de portaria #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_movimentacoes_update`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_movimentacoes_update` AFTER UPDATE ON `movimentacoes` FOR EACH ROW BEGIN IF NOT (OLD.`situacao` <=> NEW.`situacao`) THEN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Devolução ou encerramento de movimentação',CONCAT('Movimentação de portaria #',NEW.`id`,' — situação: ',COALESCE(NEW.`situacao`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END IF; END$$
DELIMITER ;
