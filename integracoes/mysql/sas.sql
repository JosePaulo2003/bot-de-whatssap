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
DROP TRIGGER IF EXISTS `ctic_bot_item_movements_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_item_movements_insert` AFTER INSERT ON `item_movements` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Movimentação de estoque',CONCAT('Movimentação #',NEW.id,' — ',NEW.movement_type,'. Estoque: ',NEW.old_quantity,' para ',NEW.new_quantity,'. Consulte o SAS.'),'informacao'); END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_material_loans_insert`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_material_loans_insert` AFTER INSERT ON `material_loans` FOR EACH ROW BEGIN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Nova solicitação de material',CONCAT('Empréstimo de material #',NEW.`id`,' — situação: ',COALESCE(NEW.`status`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END$$
DELIMITER ;
DROP TRIGGER IF EXISTS `ctic_bot_material_loans_update`;
DELIMITER $$
CREATE TRIGGER `ctic_bot_material_loans_update` AFTER UPDATE ON `material_loans` FOR EACH ROW BEGIN IF NOT (OLD.`status` <=> NEW.`status`) THEN INSERT INTO ctic_bot_outbox(event_id,titulo,mensagem,nivel) VALUES(UUID(),'Situação de empréstimo de material',CONCAT('Empréstimo de material #',NEW.`id`,' — situação: ',COALESCE(NEW.`status`,'não informada'),'. Consulte o sistema para detalhes.'),'informacao'); END IF; END$$
DELIMITER ;
