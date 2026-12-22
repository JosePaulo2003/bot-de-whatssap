<?php
declare(strict_types=1);

/** Chamar a partir de uma outbox do sistema; eventId deve ser estável nas tentativas. */
function notificarCticBot(string $eventId, string $titulo, string $mensagem, string $nivel = 'informacao'): array
{
    $base = rtrim((string) getenv('CTIC_BOT_URL'), '/');
    $token = (string) getenv('CTIC_BOT_TOKEN');
    $host = parse_url($base, PHP_URL_HOST);
    $scheme = parse_url($base, PHP_URL_SCHEME);
    if (!is_string($host) || !in_array($scheme, ['http', 'https'], true)
        || ($scheme !== 'https' && !in_array($host, ['127.0.0.1', 'localhost', '[::1]'], true))
        || strlen($token) < 40 || str_contains($token, "\r") || str_contains($token, "\n")) {
        throw new RuntimeException('Configure URL HTTPS e token exclusivo do CTIC-BOT.');
    }
    $payload = json_encode([
        'eventId' => $eventId, 'titulo' => $titulo, 'mensagem' => $mensagem, 'nivel' => $nivel,
    ], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    $curl = curl_init($base . '/api/notificacoes');
    curl_setopt_array($curl, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer ' . $token],
        CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2]);
    $response = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    if ($response === false || $status !== 202) {
        // Não registrar o token nem dados pessoais em logs de falha.
        throw new RuntimeException('CTIC-BOT não confirmou o recebimento. Manter o evento na outbox para nova tentativa.');
    }
    return json_decode($response, true, 512, JSON_THROW_ON_ERROR);
}
