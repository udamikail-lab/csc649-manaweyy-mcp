<?php
require_once __DIR__ . '/../htdocs/backend/helpers/court_search.php';

$cases = [
    ['kes dekat court di kl', 'kl'],
    ['cases at courts in San Francisco', 'San Francisco'],
    ['files at High Court in Ipoh', 'High Ipoh'],
    ['files borrowed at court in London', null],
    ['cases at court in London and Tokyo', null],
    ['where is my file stored', null]
];
foreach ($cases as [$input, $expected]) {
    $actual = chatbot_court_query($input);
    if ($actual !== $expected) throw new RuntimeException("Unexpected query for $input");
}
$reply = chatbot_court_reply([
    ['file_name' => 'Example file', 'court_name' => 'Ipoh High Court', 'recorded_location' => 'Room A', 'status' => 'Available']
], 'Ipoh', 'kes di mahkamah di Ipoh');
if (!str_contains($reply, 'Ipoh High Court') || !str_contains($reply, 'Room A')) {
    throw new RuntimeException('Missing recorded metadata');
}
if (!str_contains(chatbot_court_reply([], 'Tokyo', 'cases at court in Tokyo'), 'No recorded court names')) {
    throw new RuntimeException('Missing empty result message');
}
echo "Court chatbot checks passed\n";
