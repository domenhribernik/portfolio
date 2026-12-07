<?php
declare(strict_types=1);

// Throwaway Tesla test (see ./index.php): an image stamped with the server
// time and a random tag, so every tap that really reloads shows a new one.
// JPEG when GD is present (the real frame page serves JPEG); SVG otherwise.

header('Cache-Control: no-store');

$stamp = date('H:i:s') . '  ' . bin2hex(random_bytes(3));

if (function_exists('imagecreatetruecolor')) {
    header('Content-Type: image/jpeg');
    header('X-Probe-Format: jpeg');
    $im = imagecreatetruecolor(640, 160);
    imagefill($im, 0, 0, imagecolorallocate($im, 20, 60, 40));
    imagestring($im, 5, 20, 60, 'JPEG ' . $stamp, imagecolorallocate($im, 255, 255, 255));
    imagejpeg($im, null, 80);
    exit;
}

header('Content-Type: image/svg+xml');
header('X-Probe-Format: svg');
echo '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160">'
   . '<rect width="640" height="160" fill="#3c1414"/>'
   . '<text x="20" y="90" font-family="monospace" font-size="32" fill="#fff">SVG '
   . htmlspecialchars($stamp, ENT_XML1) . '</text></svg>';
