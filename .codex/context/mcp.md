# MCP and AI Integration Catalogue

Last verified: 2026-12-14. Confidence: HIGH for the two read-only tool definitions and workspace SQL paths; MEDIUM until real deployment values and an external end-to-end call are configured.

## Architecture and security boundary

Browser widget → same-origin PHP session endpoint → DeepSeek chat completions API (when configured), otherwise Gemini generateContent API → PHP tool bridge → two remote read-only MCP tools → MCP VM → read-only MySQL account. No Chatwoot. The chatbot/MCP never reads physical file bytes or OCR text. Add File camera OCR is browser-local; only user-reviewed metadata is sent to PHP and later searchable by MCP. Metadata and tool results are sent to the configured AI provider to formulate chatbot answers. Google AI Studio free-tier data terms apply; use synthetic records.

The PHP route checks current session and workspace membership, then signs `user_id`, `workspace_id`, audience URL and expiry. MCP verifies signature, expiry and audience. Neither MCP tool accepts a workspace argument; both use only `workspace_id` from verified token claims. Use a dedicated MySQL account restricted to SELECT on `files`, `locations` and `users`.

## `mcp_server/main.py`

Role: Streamable HTTP MCP service, expected behind HTTPS reverse proxy on Google Compute Engine. `MCPServer` runs stateless HTTP at `/mcp`. It exposes exactly two annotated read-only tools for a law-firm file workspace.

### `SignedWorkspaceTokenVerifier.verify_token(token)`

Validates PHP's `<base64url(payload)>.<base64url(HMAC-SHA256)>` token using `MANAWEYY_MCP_SHARED_SECRET`. Rejects bad signature, expired/malformed claims, missing positive user/workspace IDs, or audience mismatch. Returns `AccessToken` with `files:read`, `user_id`, `workspace_id`, subject and audience. No network or database effect. Server startup fails if the signing secret is missing.

### `_decode_base64url(value)`

Restores padding and decodes URL-safe token segment. Pure helper.

### `_required_env(name)`

Fetches required runtime setting or raises startup error; does not print values.

### `_authenticated_workspace_id()`

Reads the MCP request's verified `AccessToken` and returns its positive `workspace_id`. Raises when the request lacks a valid token or workspace claim. Called by both MCP tools; the caller cannot pass a workspace ID.

### `_search_files_sync(workspace_id, query, limit)`

Tokenizes query with `re.findall(r"[\w-]{2,}")`, removes conversational/metadata stop words (including `all`), deduplicates and caps at eight terms. Every remaining term must match at least one searchable field. Builds a parameterized SELECT across `files`, `locations` (three-level path), and `users`. Matches file name, description, status, recorded location, holder username, new firm matter ID, client reference, court case/docket number, legacy `matter_code`, case title, court, filing date, practice area/case type, document type and tags. Returns new matter fields plus `legacy_matter_code` with location/status/holder. Filters by the workspace ID passed from verified claims; no model/user-supplied workspace parameter. Normally starts `START TRANSACTION READ ONLY` (unless `DB_READ_ONLY_TRANSACTION=0`), fetches at most 25 rows, rolls back read transaction and closes connection. Uses `PyMySQL`, no INSERT/UPDATE/DELETE/DDL.

Recent targeted fix: added `all` as a stop word after the synthetic natural-language query `Show all files for matter SYN-MAT-...` revealed it was treated as a required metadata term and suppressed matches. The offline evaluator uses the same stop-word list and token matching semantics; rerun `python dataset/courtlistener/evaluate_search.py` after changing this logic.

Data-model limit: MCP can search only values stored in the metadata columns; it cannot inspect captured images, OCR text, physical file contents or unentered metadata.

### `search_file_metadata(query, limit=20)`

MCP tool for broad natural-language file discovery. Validates the verified workspace via `_authenticated_workspace_id()`, bounds the query and returns matching file metadata from `_search_files_sync()`. Read-only and does not accept workspace ID as an argument.

### `_get_file_status_sync(workspace_id, file_reference)`

Runs an exact-reference, parameterized SELECT for QR ID, firm matter ID, client reference, court docket number, legacy matter code or exact file name. Returns matching file identity, current recorded status, location hierarchy and holder for Borrowed records. Filters to the signed workspace, normally starts a read-only transaction (unless `DB_READ_ONLY_TRANSACTION=0`), limits to 10 rows and closes the connection. No write side effects.

### `get_file_status(file_reference)`

MCP tool for retrieving status/location/holder for an identified file. Calls `_authenticated_workspace_id()` and `_get_file_status_sync()`. When a name or identifier is unclear, the chatbot should call `search_file_metadata()` first, then use the exact reference returned. The tool reports last recorded metadata, not physical verification.

### `main()`

Runs `server.run_streamable_http_async()` on configured host/port and `/mcp`, JSON responses, stateless session.

### Server configuration symbols

`auth_settings` configures resource URL, issuer URL, required `files:read` scope and audience validation. `server` registers title, both read-only tools, signed token verifier and workspace/security instructions. These are module-level configuration objects.

## Data flow

```text
POST htdocs/backend/api/chatbot.php
→ PHP session + require_workspace_access()
→ signed token expires in 300 seconds
→ Gemini function call → PHP MCP bridge with signed Bearer token
→ MCP auth verifier
→ `search_file_metadata(query, limit)` for discovery or `get_file_status(file_reference)` for a specific file
→ `_authenticated_workspace_id()` reads workspace claim from AccessToken, never tool arguments
→ `_search_files_sync()` or `_get_file_status_sync()` parameterized SELECT-only transaction
→ JSON metadata rows → model answer → PHP `{reply}` → textContent bubble
```

## MCP configuration files

| File | Role |
| --- | --- |
| `mcp_server/requirements.txt` | Pins MCP SDK to `>=2.3,<3`, PyMySQL and python-dotenv. |
| `mcp_server/.env.example` | Names only; actual secrets belong in VM environment outside web root. |
| `htdocs/.env.example` | Names only for Gemini API key/model, MCP URL and shared HMAC key in PHP runtime. |

## Data handling

- Gemini model defaults to `gemini-flash-latest` in the PHP endpoint; it can be changed using `GEMINI_MODEL`.
- Remote MCP `allowed_tools` contains only `search_file_metadata` and `get_file_status`; approval is skipped because both tools are read-only and restricted server-side.
- API key is server-side only. PHP does not log provider response body or token values.
- Do not use production records until data-handling expectations and Google account controls have been reviewed.
- Production/external network, keys, database access and GCE hosting are unconfigured in this working copy, so the deployed assistant remains unverified.

## Vercel MCP entrypoint

`mcp_server/api/index.py` exports `app` from `server.streamable_http_app()` using JSON and stateless HTTP at `/mcp`; `mcp_server/vercel.json` forwards requests to it when `mcp_server/` is the separate project root. Vercel hosting is not yet verified. The existing `main()` still runs the standalone VM service. `main.py::_database_tls()` returns an SSL context with hostname/certificate verification when `DB_SSL_CA` is set, otherwise None; both `_search_files_sync()` and `_get_file_status_sync()` pass it to PyMySQL. Keep the MCP database account SELECT-only.

`mcp_server/api/index.py::app(scope, receive, send)` wraps `_mcp_app` and maps Vercel rewritten HTTP function paths `/api/index`, `/api/index.py`, and `/python` to `/mcp`. Other HTTP paths and lifespan scopes pass through unchanged. Purpose: preserve MCP routing when Vercel rewrites an incoming request to a Python function path. Runtime validation on Vercel required.

Local integration evidence (2026-12-14): `dataset/courtlistener/run_mcp_integration.py` launched the actual Streamable HTTP app and MCP client against an isolated MySQL 8 schema populated with 80 synthetic rows and a SELECT-only database user. Unauthenticated HTTP initialization returned 401; only the two expected tools were listed and both advertised read-only annotations; all 10 held-out matter searches matched; no-match returned empty; exact QR status returned holder and hierarchical location; a same-matter decoy in another workspace was excluded; row count remained 80. The test schema and SQL user were dropped afterward. This validates the MCP protocol/auth/tool/SQL path locally. It does not call the PHP bridge, Gemini API, browser widget or deployed VM/Vercel service.

TiDB Starter rejects `START TRANSACTION READ ONLY` as a noop (observed in SQL Editor). Set `DB_READ_ONLY_TRANSACTION=0` only with a dedicated account restricted by database grants to SELECT on the three required tables. Queries remain SELECT-only and workspace-scoped. No such account has yet been configured or tested for this deployment.

## Gemini PHP bridge (pending live verification)
`htdocs/backend/api/chatbot.php` authenticates user and workspace, signs the workspace token, sends bounded history and function declarations to Gemini `generateContent`, then executes only allowlisted `search_file_metadata` and `get_file_status` through MCP JSON-RPC. `chatbot_post_json()` performs bounded JSON POSTs to configured services; errors return a generic 502. `chatbot_mcp_call()` sends a signed bearer token and protocol header, rejects unknown tool names and tool errors, returns text content. The function-calling loop preserves Gemini model content (including thought signatures), sends function responses, and limits rounds and tool count. Network effects: Gemini and MCP requests. Inputs: GEMINI_API_KEY, GEMINI_MODEL (default gemini-flash-latest), MANAWEYY_MCP_URL, MANAWEYY_MCP_SHARED_SECRET. Live Gemini/PHP/browser and deployed MCP calls remain unverified.

Runtime update 2026-12-16: each Gemini request has a 20-second timeout. The bridge retries using `gemini-flash-lite-latest` on connection/timeout errors (HTTP 0) as well as HTTP 429, 500, 502, 503 or 504; subsequent rounds use that fallback. Both models can still be unavailable. Live authenticated testing returned case metadata through Gemini and MCP, while concurrent requests exposed Gemini timeouts; the updated fallback requires deployment verification.

Exploratory broad questions exposed repeated tool calls exhausting the four-round limit. The PHP bridge now allows four tool rounds plus a fifth Gemini round with function calling set to NONE, so it can summarize accumulated results without another tool call. The last round remains subject to provider timeout/error and does not guarantee search relevance.

The system instruction explains that MCP search is literal AND matching, encourages short English legal-category terms and alternative keywords for broad or Malay questions, and tells the model to use locations/statuses already returned by search rather than calling status for every row. These are model instructions, not semantic retrieval or a guarantee of correct recommendations.

Exploratory immigration-detention question returned no matches for only "removal" despite imported records labelled immigration or habeas. The prompt now requests a distinct alternate category after an empty broad-topic search and cautions against declaring the entire database empty. This remains non-deterministic and needs live retesting. Concurrent live tests also observed Gemini HTTP 429 after several successful requests; model fallback cannot guarantee availability when both provider quotas are limited.

Root cause found in live tests: lowercase `habeas` yielded no results while capitalized `Habeas` returned matching cases. `_search_files_sync()` now wraps each searchable field in SQL `LOWER()` and lowercases its bound LIKE pattern to avoid relying on the database's case-sensitive collation. Queries remain parameterized and workspace-scoped. This may reduce index use; the existing leading wildcard already prevents ordinary prefix-index lookup. Live MCP deployment and regression checks required.

Live regression on 2026-12-16 after deployment: lowercase `habeas` returned matching records and the broader immigration-detention question returned candidate records; some matched general immigration rather than specifically detention, so relevance needs review. A separate vague question about a company "last year" received a mistaken year of 2023. The PHP system instruction now supplies the server's current UTC date with `gmdate()` and requests clarification before guessing when identifying details are missing. Model compliance and provider availability remain non-deterministic.

Post-date-fix live retest correctly used 2025 for "last year" on 2026-12-16 and asked for identification, but responded in Portuguese to an English question and included replacement characters. Language/encoding reliability remains unverified. Exploratory test details are stored locally in `dataset/courtlistener/LIVE_TEST_REPORT.md`.

2026-12-16 relevance change: `search_file_metadata(query, limit, scope)` and `_search_files_sync(workspace_id, query, limit, scope)` accept `scope=all` (default, backward-compatible), `court` or `case_type` (searches `files.nature_of_suit` only); invalid scope is rejected. PHP declares the enum to Gemini and directs broad topical recommendations to `case_type`, avoiding party-name substring matches such as Labor in Laboratories. Topic fields can be absent and relevance still needs human review; this is not semantic retrieval. The bridge retries a primary Gemini 429 or 503 once after two seconds, then falls back as before; a final 429 is returned as HTTP 429 rather than misclassified as 502. Both models can still exhaust provider quota. Tests and deployment verification required.

The sequential 50-question live pass received 50 responses but exposed false negatives for disability/disabilities, an unrelated-room result when filtering a prior list, and a Portuguese reply to a Malay question. `case_type` maps those two English disability variants to the shared `disabilit` stem. The PHP bridge preserves up to 10,000 bytes of each history entry instead of 1,200 and asks the model to filter previous results, acknowledge incomplete history, and respond in the user's language; provider JSON encoding substitutes invalid UTF-8 if byte truncation splits a character. History is still limited to eight entries and 10,000 bytes each; model compliance is not guaranteed. Validate both scope handling and follow-up behavior after deployment.

The follow-up 50-question evaluation is in `dataset/courtlistener/retest_50_after_fix/REPORT.md`. It recorded 29 pass, 14 partial and 7 fail by exploratory manual criteria before the subsequent history and disability fixes; all 50 got a response. A targeted retest after those fixes returned all five previously listed Borrowed files, limited Room A results to the prior list, matched disability cases and refused a move request in Malay. The full suite was not rerun after the additional fix. The prompt now distinguishes requests for broad topic examples from attempts to identify one specific case, since an insurance question was incorrectly blocked by a request for an ID.

Runtime repair: live Gemini 503 errors reached the user when the fallback model failed once. The Gemini loop now retries the fallback once after two seconds for transport errors and HTTP 429/500/502/503/504, then reports failure if the retry also fails. The existing primary retry and allowlisted MCP boundary remain unchanged. Retries are bounded and do not guarantee service availability or expand Gemini quota.

## DeepSeek provider (2026-12-16)

`htdocs/backend/api/chatbot.php` selects DeepSeek when `DEEPSEEK_API_KEY` is set; otherwise the existing Gemini path remains active. The server-side key is never sent to the browser. The DeepSeek route adds the `X-Manaweyy-AI-Provider: DeepSeek` response header to verify the active provider without exposing the key. Provider availability and account balance must be verified separately.

### `chatbot_deepseek_answer()`

Inputs: API key, system instructions, recent history, message, MCP URL and signed workspace token. Returns assistant reply text. Calls DeepSeek chat completions with `deepseek-flash` and thinking disabled. Converts model tool calls for `search_file_metadata` and `get_file_status` into `chatbot_mcp_call()` requests and appends tool results before requesting an answer. Allows four tool rounds and at most four calls per round; rejects malformed calls and empty replies. Side effects: NETWORK to DeepSeek and signed read-only MCP endpoint. Called by the session-protected chatbot route. Failures result in the route's generic 502 or 429. Changes affect chatbot answers and workspace metadata sent to the provider. Coverage: local mocked tool round-trip and PHP lint; production DeepSeek integration requires a configured key and live verification.

### `chatbot_post_json()` and `chatbot_mcp_call()`

`chatbot_post_json()` makes JSON POST requests and identifies provider in sanitized errors; `chatbot_mcp_call()` allowlists the two read-only MCP tools and uses the signed workspace token. Both are called by `chatbot_deepseek_answer()` and the existing Gemini flow.

The chatbot system instructions require topic recommendations to copy each file’s own recorded case type and distinguish Fair Standards/FLSA from broader Labor categories. Model compliance remains probabilistic; verify against MCP data.

## `mcp_server/court_search.py`

`court_search_groups(query)` removes common Malay/English question words and groups common aliases and court levels. Arbitrary place names remain searchable as individual terms, with all groups required. The alias table supplements general matching and does not restrict valid places.

`court_search_conditions(query)` returns parameterized SQL conditions and values for the joined court name only. Short aliases use word-boundary regex to avoid matching inside other names. Called by `_search_files_sync(scope="court")`, which retains the signed workspace filter and read-only transaction. The search uses `COALESCE(c.court_name, f.court_name)` after joining `courts` via `files.court_id`. No storage-location field participates. Missing court metadata cannot match, and proximity is not calculated.

Tests in `tests/test_court_search.py` cover Malay phrasing, aliases, unlisted cities and field isolation. PHP chatbot instructions and tool schemas request court scope for court-place questions.

The read-only MCP account needs SELECT on `courts`. Search and status lookups return the joined court name and court ID, falling back to a manually entered name for unlinked files.
