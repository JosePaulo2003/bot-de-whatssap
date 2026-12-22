<?php
declare(strict_types=1);

// Eu publico depois do commit, porque o WhatsApp fora do ar não deveria virar plantão no sistema inteiro.
$arquivo = $argv[1] ?? '/etc/ctic-notificacoes/outbox.json';
$cfg = json_decode(file_get_contents($arquivo), true, 16, JSON_THROW_ON_ERROR);
$db = new PDO($cfg['dsn'], $cfg['usuario'], $cfg['senha'], [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES=>false]);
$db->exec("SET time_zone = '+00:00'");
$trava = 'ctic_bot_outbox_' . $cfg['origem'];
$consulta = $db->prepare('SELECT GET_LOCK(?,0)');
$consulta->execute([$trava]);
if ((int)$consulta->fetchColumn() !== 1) exit(0);
$publicados = $falhas = 0;
try {
    $lote = $db->query("SELECT id,event_id,titulo,mensagem,nivel,tentativas FROM ctic_bot_outbox WHERE estado='pendente' AND proxima_tentativa<=UTC_TIMESTAMP() ORDER BY id LIMIT 20")->fetchAll(PDO::FETCH_ASSOC);
    foreach ($lote as $evento) {
        $payload = json_encode(['eventId'=>$cfg['origem'].':'.$evento['event_id'], 'titulo'=>$evento['titulo'], 'mensagem'=>$evento['mensagem'], 'nivel'=>$evento['nivel'], 'destino'=>'equipe'], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $http = curl_init('http://127.0.0.1:18085/api/notificacoes');
        curl_setopt_array($http, [CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>$payload, CURLOPT_RETURNTRANSFER=>true,
            CURLOPT_HTTPHEADER=>['Content-Type: application/json','Authorization: Bearer '.$cfg['token']],
            CURLOPT_CONNECTTIMEOUT=>2, CURLOPT_TIMEOUT=>5, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTP]);
        $resposta = curl_exec($http);
        $codigo = (int)curl_getinfo($http, CURLINFO_RESPONSE_CODE);
        curl_close($http);
        $dados = is_string($resposta) ? json_decode($resposta, true) : null;
        $jobs = $dados['jobs'] ?? null;
        $validos = is_array($jobs) && array_reduce($jobs, static fn(bool $ok, mixed $job): bool => $ok && is_array($job) && is_string($job['id'] ?? null), true);
        if ($codigo === 202 && ($dados['ok'] ?? false) === true && $validos && (count($jobs) > 0 || ($dados['semDestinatarios'] ?? false) === true)) {
            $db->prepare("UPDATE ctic_bot_outbox SET estado='publicado',publicado_em=UTC_TIMESTAMP(),ultimo_erro=NULL WHERE id=?")->execute([$evento['id']]);
            $publicados++;
        } else {
            $tentativas = (int)$evento['tentativas'] + 1;
            $permanente = in_array($codigo, [400,401,403,404,413,415,422], true);
            $estado = $permanente || $tentativas >= 12 ? 'falhou' : 'pendente';
            $espera = min(3600, 15 * 2 ** min($tentativas, 8));
            $db->prepare('UPDATE ctic_bot_outbox SET estado=?,tentativas=?,proxima_tentativa=DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND),ultimo_erro=? WHERE id=?')
                ->execute([$estado,$tentativas,$espera,'HTTP '.$codigo,$evento['id']]);
            $falhas++;
        }
    }
    $db->exec("DELETE FROM ctic_bot_outbox WHERE estado='publicado' AND publicado_em < DATE_SUB(UTC_TIMESTAMP(),INTERVAL 30 DAY)");
    echo "CTIC-BOT: publicados=$publicados falhas=$falhas".PHP_EOL;
} finally {
    $db->prepare('SELECT RELEASE_LOCK(?)')->execute([$trava]);
}
