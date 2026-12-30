<?php
// A stand-in push service for midva-controller.test.php. Writes down what it was
// sent and answers with the status in the path: /201/anything. For a message it
// also counts the moments already in the database, to prove saving comes first.
if (PHP_SAPI !== 'cli-server') exit;
$pdo = new PDO(getenv('STUB_DSN'), getenv('STUB_USER'), getenv('STUB_PASS'));
file_put_contents(getenv('STUB_LOG'), json_encode([
    'path'    => $_SERVER['REQUEST_URI'],
    'method'  => $_SERVER['REQUEST_METHOD'],
    'headers' => array_change_key_case(getallheaders()),
    'body'    => base64_encode((string) file_get_contents('php://input')),
    'saved'   => (int) $pdo->query('SELECT COUNT(*) FROM midva_moments')->fetchColumn(),
]) . "\n", FILE_APPEND);
http_response_code((int) explode('/', $_SERVER['REQUEST_URI'])[1]);
