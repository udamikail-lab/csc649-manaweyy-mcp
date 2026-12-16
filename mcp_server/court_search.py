"""Normalize court-place queries without restricting them to a list of cities."""
import re

# Common abbreviations supplement arbitrary place-name matching.
_ALIASES = (
    ("kuala lumpur", "kuala-lumpur", "kl", "k.l.", "k l"),
    ("johor bahru", "johor baru", "jb", "j.b."),
    ("penang", "pulau pinang"),
    ("kota kinabalu", "kk", "k.k."),
    ("high", "tinggi"),
    ("sessions", "session", "sesyen"),
    ("magistrates", "magistrate", "majistret"),
    ("appeal", "rayuan"),
    ("federal", "persekutuan"),
    ("criminal", "jenayah"),
    ("civil", "sivil"),
)
_STOP = {
    "court", "courts", "mahkamah", "tribunal", "kes", "case", "cases", "file", "files",
    "document", "documents", "fail", "dokumen", "di", "dekat", "dalam", "dari", "ke",
    "sekitar", "lokasi", "tempat", "yang", "berlaku", "ada", "mana", "terletak", "pada",
    "berkaitan", "senarai", "cari", "tunjuk", "semua", "at", "in", "near", "around",
    "the", "of", "for", "from", "to", "is", "are", "show", "find", "list", "all",
    "please", "what", "where", "which",
}


def court_search_groups(query: str) -> list[list[str]]:
    """Return AND groups of OR alternatives for any court or place name."""
    tokens = re.findall(r"[^\W_]+", query.casefold(), flags=re.UNICODE)
    aliases = {}
    for group in _ALIASES:
        for alias in group:
            key = tuple(re.findall(r"[^\W_]+", alias.casefold(), flags=re.UNICODE))
            aliases[key] = group
    widths = sorted({len(key) for key in aliases}, reverse=True)
    groups = []
    i = 0
    while i < len(tokens) and len(groups) < 8:
        matched = False
        for width in widths:
            key = tuple(tokens[i:i + width])
            if len(key) == width and key in aliases:
                group = list(aliases[key])
                if group not in groups:
                    groups.append(group)
                i += width
                matched = True
                break
        if matched:
            continue
        token = tokens[i]
        if token not in _STOP and [token] not in groups:
            groups.append([token])
        i += 1
    return groups


def court_search_conditions(query: str) -> tuple[list[str], list[str]]:
    """Build parameterized court-name conditions; short aliases require word boundaries."""
    conditions, parameters = [], []
    for group in court_search_groups(query):
        alternatives = []
        for term in group:
            if len(term) <= 2:
                alternatives.append("LOWER(COALESCE(c.court_name, f.court_name)) REGEXP %s")
                parameters.append("(^|[^a-z0-9])" + re.escape(term) + "([^a-z0-9]|$)")
            else:
                alternatives.append("LOWER(COALESCE(c.court_name, f.court_name)) LIKE %s")
                parameters.append("%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%")
        conditions.append("(" + " OR ".join(alternatives) + ")")
    return conditions, parameters
