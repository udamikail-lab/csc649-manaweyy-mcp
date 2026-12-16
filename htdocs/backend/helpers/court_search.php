<?php
/**
 * Recognize simple court-place searches that can be answered from recorded metadata.
 * Return null for questions with additional filters so the assistant can handle them.
 */
function chatbot_court_query(string $message): ?string {
    if (!preg_match('/\b(?:cases?|files?|documents?|kes|fail|dokumen|courts?|mahkamah|tribunal)\b/iu', $message)) return null;
    if (preg_match('/\b(?:borrowed|available|missing|status|holder|borrower|pinjam|dipinjam|pemegang|simpan|stored|location|lokasi|before|after|since|tahun|year|type|jenis|between|antara|previous|tadi)\b/iu', $message)) return null;
    if (!preg_match('/\b(?:(high|federal|sessions?|magistrates?|appeal|tinggi|persekutuan|sesyen|majistret|rayuan)\s+)?(?:courts?|mahkamah|tribunal)\s+(?:di|at|in|dekat|of|around|near)\s+(.+)$/iu', trim($message), $match)) return null;
    $place = trim($match[2], " \t\n\r\0\x0B?.!");
    if ($place === '' || preg_match('/\b(?:and|or|dan|atau|with|dengan|that|yang|for|untuk)\b/iu', $place)) return null;
    $level = trim($match[1] ?? '');
    return mb_substr(trim($level . ' ' . $place), 0, 180);
}

function chatbot_court_reply(array $rows, string $query, string $message): string {
    $malay = (bool)preg_match('/\b(?:kes|fail|mahkamah|dekat|di|cari|senarai|tunjuk)\b/iu', $message);
    if (!$rows) {
        return $malay
            ? "Tiada rekod dengan nama mahkamah yang sepadan untuk \"$query\". Fail tanpa metadata mahkamah tidak boleh dipadankan."
            : "No recorded court names matched \"$query\". Files without court metadata cannot be matched.";
    }
    $lines = [$malay ? "Rekod mahkamah yang sepadan dengan \"$query\":" : "Recorded courts matching \"$query\":"];
    foreach ($rows as $row) {
        if (!is_array($row) || empty($row['file_name'])) continue;
        $parts = [
            ($malay ? 'Mahkamah: ' : 'Court: ') . (($row['court_name'] ?? '') ?: ($malay ? 'Tiada rekod' : 'Not recorded')),
            ($malay ? 'Lokasi simpanan: ' : 'Storage location: ') . (($row['recorded_location'] ?? '') ?: ($malay ? 'Tiada rekod' : 'Not recorded')),
            'Status: ' . (($row['status'] ?? '') ?: ($malay ? 'Tiada rekod' : 'Not recorded'))
        ];
        if (!empty($row['current_holder'])) $parts[] = ($malay ? 'Pemegang: ' : 'Holder: ') . $row['current_holder'];
        $lines[] = '- ' . $row['file_name'] . ' | ' . implode(' | ', $parts);
    }
    $lines[] = $malay ? 'Carian berdasarkan metadata yang direkodkan. Paparan terhad kepada 25 fail.'
                      : 'Search uses recorded metadata. Results are limited to 25 files.';
    return implode("\n", $lines);
}
