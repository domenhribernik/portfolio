<?php
declare(strict_types=1);

// The PHP lesson validator (app/services/language-lesson-service.php) against
// the same cases tests/language-logic.test.mjs runs on the JS one. If the two
// disagree on any case, a lesson the page accepts could be refused on save, or
// worse, one the server stores could fail to render.
//
// Pure: no server, no database. Run: /opt/lampp/bin/php tests/language-validator.test.php

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('CLI only');
}

define('SECURE_ACCESS', true);
require __DIR__ . '/../app/services/language-lesson-service.php';

$passed = 0;
$failed = 0;

function check(string $name, bool $cond, string $detail = ''): void
{
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo "  ok  $name\n";
    } else {
        $failed++;
        echo "FAIL  $name" . ($detail !== '' ? "  ($detail)" : '') . "\n";
    }
}

$manifest = LanguageLessons::manifest();
$cases = json_decode((string) file_get_contents(__DIR__ . '/fixtures/language-cases.json'), false)->cases;

echo "shared cases\n";
foreach ($cases as $c) {
    $paths = array_column(LanguageLessonValidator::validate($c->doc, $manifest), 'path');
    sort($paths);
    $expect = $c->expect;
    sort($expect);
    check($c->name, $paths === $expect, 'got ' . json_encode($paths) . ', want ' . json_encode($expect));
}

echo "\nreference documents\n";
$lesson1 = json_decode((string) file_get_contents(__DIR__ . '/../views/language/examples/sl-biti.json'), false);
$errors = LanguageLessonValidator::validate($lesson1, $manifest);
check('Lesson 1 is valid', $errors === [], json_encode($errors));

foreach ($manifest['blocks'] as $type => $def) {
    $example = json_decode(json_encode($def['example']), false);
    $errors = LanguageLessonValidator::validateBlock($example, $manifest, $def['kind']);
    check("$type example is valid", $errors === [], json_encode($errors));
}

echo "\nstorage checks\n";
try {
    LanguageLessons::check($lesson1);
    check('check() accepts Lesson 1', true);
} catch (LanguageLessonError $e) {
    check('check() accepts Lesson 1', false, $e->getMessage());
}

$bad = clone $lesson1;
$bad->level = 'Z9';
$bad->extra = true;
try {
    LanguageLessons::check($bad);
    check('check() refuses a bad lesson', false);
} catch (LanguageLessonError $e) {
    check('check() refuses a bad lesson with 422', $e->status === 422);
    check('and reports every error at once', count($e->errors) === 2, json_encode($e->errors));
}

$roundTrip = json_decode(LanguageLessons::check($lesson1), false);
check('storage keeps empty objects and lists distinct', json_encode($roundTrip) === json_encode($lesson1));

$fromString = LanguageLessons::coerceDoc(json_encode($lesson1));
check('a lesson sent as a JSON string decodes to the same lesson', json_encode($fromString) === json_encode($lesson1));
try {
    LanguageLessons::coerceDoc('{not json');
    check('a broken JSON string is refused', false);
} catch (LanguageLessonError $e) {
    check('a broken JSON string is refused with 400', $e->status === 400);
}

$guide = LanguageLessons::authoringGuide();
check('the authoring guide carries the manifest and the example', str_contains($guide, '"fill_blank"') && str_contains($guide, '"slug": "biti"'));

echo "\n$passed passed, $failed failed\n";
exit($failed === 0 ? 0 : 1);
