# PHP Backend Catalogue

Last verified: 2026-12-14. Confidence: HIGH for file metadata writes, assistant endpoint and shared auth helpers; MEDIUM for unmodified legacy routes.

## Ownership and data flow

PHP routes own authentication/session and MySQL access. Standard routes include `backend/helpers/bootstrap.php`, which starts the session, sets JSON content type and includes the PDO connection. Workspace-scoped routes must call `require_workspace_access()` or the stricter `require_admin()` before reading/writing. File writes and movement-log writes belong to the legacy file routes; chatbot code does not call them.

File columns include `file_id`, `workspace_id`, `file_name`, `description`, legacy `matter_code` (meaning may be internal or docket), `firm_matter_id`, `client_reference` (internal/synthetic code), `court_case_number` (external docket number), `case_name`, `court_name`, `filing_date`, `nature_of_suit` (practice area/case type), `document_type`, `tags`, `location_id`, `status`, `borrowed_by`, `borrowed_at`, `qr_code`, `created_at`, `updated_at`. Migrations `001_add_case_metadata.sql` and `002_add_law_firm_references.sql` add nullable fields; existing rows stay valid. `locations` uses `location_id`, `workspace_id`, `location_name`, `location_type`, `parent_location_id`, `qr_code`.

## `htdocs/backend/helpers/bootstrap.php`

| Symbol | Purpose / effects |
| --- | --- |
| `json_response(data, status)` | Set HTTP status, encode JSON and exit. |
| `ok(data, message)` | Success JSON envelope. |
| `fail(message, status, extra)` | Error JSON envelope and exit. |
| `input_json()` | Reads/decodes request JSON; returns an empty array for invalid/empty input. |
| `current_user_id()` | Reads session user ID, nullable. |
| `require_login()` | Rejects missing session with HTTP 401; returns user ID. |
| `current_user(PDO)` | Reads current account fields by session ID. |
| `membership(PDO, workspace_id, user_id)` | Reads an active workspace membership. |
| `require_workspace_access(PDO, workspace_id)` | Enforces active membership or HTTP 403. Assistant boundary relies on this. |
| `require_admin(PDO, workspace_id)` | Requires workspace membership with Owner/Admin role. |
| `clean_str(value, max)` | Trim and length-bound user string. |
| `parse_id_from_qr(text, prefix)` | Extracts numeric ID from prefixed QR or numeric input. |

## `htdocs/backend/api/chatbot.php`

Role: authenticated POST JSON endpoint that validates current workspace membership and bridges to Gemini generateContent API with the Manaweyy remote MCP search/status tools. It reads no file rows directly and makes no database writes. It requires PHP cURL and server environment variables.

| Symbol / phase | Purpose, inputs, effects |
| --- | --- |
| Request setup | `require_login()`, `input_json()`, workspace ID and message length checks, then `require_workspace_access()`. |
| `chatbot_base64url(value)` | Encodes HMAC token parts using URL-safe Base64 without padding. |
| `create_chatbot_mcp_token(user_id, workspace_id, audience, secret)` | Signs user/workspace/audience/5-minute expiry claims with HMAC-SHA256; secret stays server-side. |
| `chatbot_post_json(url, body, headers, timeout)` | POST JSON to Gemini/MCP. Returns decoded response; failure logs service name, HTTP status and cURL error number only. PHP 8.5 avoids deprecated `curl_close()`. No secret values or provider response bodies are logged. |
| Gemini fallback | On initial Gemini HTTP 429, 500, 502, 503 or 504, retry with `gemini-flash-lite-latest` and keep that model for subsequent tool rounds. Other failures remain errors. Live availability depends on Google account quota and service status. |
| Gemini request | Sends bounded history with two function declarations; `chatbot_mcp_call()` enforces the allowlist and forwards the signed workspace token. |
| Response | Returns `{reply}` via `ok()`. Network/provider failures return generic message/status without forwarding provider response body. |

Failure paths: not logged-in (401); workspace denied (403); invalid message/workspace (422); missing environment/cURL (503); network/provider/empty response (502). External effect: HTTPS POST to `api.openai.com/v1/responses`; metadata results returned by MCP enter the model context.

Security invariants: never accept a workspace claim from the model; membership is checked in PHP; never send API key to browser; MCP token has five-minute expiry; no movement/action/write API is called. The request carries the active workspace ID from the UI, but PHP independently checks membership.

## `htdocs/backend/api/files.php`

Role: file metadata CRUD and movement history writes.

| Symbol | Purpose |
| --- | --- |
| `clean_location_id(value)` | Convert positive location ID or empty value to nullable ID. |
| `clean_file_metadata_date(value)` | Validate an optional `YYYY-MM-DD` date and reject impossible dates with HTTP 422. |
| `file_metadata_values(data)` | Trim and length-bound the nine law-firm searchable metadata fields and convert blank values to SQL NULL. |
| `get_file(PDO, workspace_id, file_id)` | Read one workspace file. |
| `log_file_event(PDO, ...)` | Insert one movement row for file event. |
| `build_file_change_remarks(old, new)` | Build movement remarks for physical-file and case-metadata edits. |

GET lists workspace files (including firm references, court case metadata and file tracking state) joined to location and borrower username. POST creates record and `MNDOC-FILE-<id>` QR plus `Create` movement. PUT updates file/legal metadata and status and inserts `Move` or `Update`. DELETE removes movement rows then file row. All behavior is write-capable; do not call from assistant search. The route receives suggested values only after the user submits Add File/Save; captured images and raw OCR text never reach this file-write endpoint.

Existing DELETE branch contains a status comparison that references `$status` before it is assigned in that branch; review it before changing delete/status behavior. It is outside the chatbot path and is preserved.

## `htdocs/backend/api/file_actions.php`

| Symbol | Purpose |
| --- | --- |
| `file_by_id_or_qr(PDO, workspace_id, file_key)` | Reads workspace file by numeric ID, supported QR prefix or QR field. |
| `location_by_id_or_qr(PDO, workspace_id, loc_key)` | Reads workspace location by ID/QR. |

POST action dispatcher: `borrow` sets borrower/status and logs `Borrow`; `return` requires the current borrower, sets chosen location/status and logs `Return`; `missing` requires admin and logs `Mark Missing`. This route mutates file and movement state; assistant must not call it.

## Other API files

| File | Route behavior / ownership |
| --- | --- |
| `htdocs/backend/api/dashboard.php` | GET only; checks workspace membership, counts files by status and locations/pending requests, returns five newest movement rows. |
| `htdocs/backend/api/locations.php` | GET workspace locations with parent/count; POST/PUT/DELETE manage location hierarchy and detach affected files/children on delete. Admin required for writes. |
| `htdocs/backend/api/movements.php` | GET workspace movements; global log requires admin, specific file history allowed to workspace member. Read-only. |
| `htdocs/backend/api/users.php` | `get_workspace_user(PDO, workspace_id, user_id)` reads active membership; GET member list and PUT role/DELETE membership require admin. Owner cannot be changed/removed; self-demotion/removal blocked. |
| `htdocs/backend/api/workspaces.php` | Own `response_json`, `input_json`, `require_login_user_id`, `get_workspace_role`, `require_owner`, `generate_workspace_code`, `permanently_delete_workspace`, `purge_expired_deleted_workspaces`; routes list/create/rename/reopen/request or execute scheduled deletion. Workspace lifecycle and cascade writes live here. |
| `htdocs/backend/api/join_requests.php` | Own duplicate JSON/auth helpers `response_json`, `input_json`, `require_login_user_id`, `get_workspace_role`, `require_admin_or_owner`; request submission and admin approval/rejection. Approval changes workspace membership. |

## Authentication routes

| File | Behavior |
| --- | --- |
| `htdocs/backend/auth/login.php` | POST username/email and password; verifies `password_hash`; writes `$_SESSION['user_id']`. |
| `htdocs/backend/auth/logout.php` | Clears/destroys PHP session. |
| `htdocs/backend/auth/me.php` | Returns current user via `current_user()` or guest. |
| `htdocs/backend/auth/register.php` | POST validates username/email/password, checks duplicate, stores password hash. |

## `htdocs/backend/config/db.php`

Role: creates `$pdo` for PHP route handlers. Supplied source includes database connection settings directly; do not repeat them in documentation/output or copy them to MCP VM. New MCP connection uses separate environment values and a dedicated SELECT-only account.

Session ownership: `htdocs/backend/helpers/session.php::start_app_session()` is shared by `bootstrap.php`, `workspaces.php`, and `join_requests.php`; when `APP_DB_SESSIONS=1`, it stores sessions in `app_sessions` (migration 003). `login.php` regenerates the session ID. Do not rely on serverless filesystem sessions.

Gemini update: `chatbot.php::chatbot_post_json()` performs JSON POST with bounded timeouts; `chatbot_mcp_call()` invokes only two allowlisted MCP tools with signed workspace token; the main loop forwards Gemini function calls and tool results, up to four rounds. Requires GEMINI_API_KEY, GEMINI_MODEL, MANAWEYY_MCP_URL and MANAWEYY_MCP_SHARED_SECRET. Live verification pending. See mcp.md for ownership and data handling.

## `htdocs/backend/api/extract_metadata.php`

Authenticated POST route for OCR metadata suggestions. Checks workspace membership, bounds text to 16,000 bytes and sends it to DeepSeek using DEEPSEEK_API_KEY. The prompt treats document text as untrusted, requests a fixed JSON field set and leaves uncertain values blank. The response is limited to known fields and lengths, with filing date validation. No file or movement writes occur. Provider failures return an error for retry; raw text and keys are not logged. Called by MetadataAPI.suggest() from applyDocumentMetadata().

Validation: PHP syntax check and authenticated live extraction request after deployment. Frontend behavior tests are in tests/metadata_suggestions.test.cjs.

## `htdocs/backend/helpers/court_search.php`

`chatbot_court_query(message)` recognizes simple court-place searches in Malay or English and returns the place and any specified court level. Questions with extra filters return null for the normal AI flow.

`chatbot_court_reply(rows, query, message)` formats only MCP-returned court records and their recorded storage/status, or explains an empty result. The chatbot route calls this path before model generation for recognized searches, preventing unrelated model-added results. The signed workspace scope still applies. Tests: `tests/court_chatbot_test.php`.

Court directory integration: `files.php::resolve_court_reference()` resolves unique exact court names on create/edit. GET and `get_file()` join `courts` and return the linked name with the manual field as fallback. Changes to a linked name resolve a new ID or retain the new manual text.
