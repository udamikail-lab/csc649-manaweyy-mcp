# Manaweyy DOC — Codebase Index

Manaweyy DOC is a PHP/MySQL physical-file tracker with a JavaScript single-page UI. The MCP service is deployed separately from the web document root and reads metadata only.

## System Map

| System | Detailed context | Main ownership |
| --- | --- | --- |
| Frontend shell and pages | `.codex/context/frontend.md` | `htdocs/index.php`, `htdocs/assets/js/app.js`, `htdocs/assets/css/style.css` |
| Browser API wrappers | `.codex/context/frontend.md` | `htdocs/assets/js/api.js` |
| PHP APIs and authentication | `.codex/context/backend.md` | `htdocs/backend/api/*.php`, `htdocs/backend/auth/*.php` |
| MCP file search and AI boundary | `.codex/context/mcp.md` | `htdocs/backend/api/chatbot.php`, `mcp_server/main.py` |
| Database fields and migrations | `.codex/context/database.md` | `database/migrations/001_add_case_metadata.sql`, `files` table |
| Runtime/configuration | `.codex/context/configuration.md` | `htdocs/backend/config/db.php`, `htdocs/.env.example`, `mcp_server/.env.example` |

## Source of Truth and Ownership

- Court directory: `courts` owns official CourtListener names. `files.court_id` references it; legacy/manual `files.court_name` is the fallback when no directory entry is linked.
- File metadata, status and borrower: MySQL `files` row; the existing PHP file and action routes own writes.
- Search metadata suggested from a camera image: law-firm matter and document fields on the `files` row, including firm matter ID, synthetic client reference and separate court docket number; browser OCR and DeepSeek propose values, with user review before the PHP write.
- Recorded storage hierarchy: MySQL `locations` rows (`parent_location_id`); `locations.php` owns writes.
- Movement history: MySQL `movements`; `file_actions.php` and `files.php` create records.
- Current login: PHP session `$_SESSION['user_id']`.
- Workspace access: active `workspace_users` membership checked by `require_workspace_access()` in `htdocs/backend/helpers/bootstrap.php`.
- Current UI user/workspace/page and cached page data: `state` in `htdocs/assets/js/app.js`.
- Chat history: in-memory `messages` in `htdocs/assets/js/chatbot.js`; it resets when the workspace changes and is not persisted.
- MCP scope: short-lived signed token issued by `create_chatbot_mcp_token()` and verified by `SignedWorkspaceTokenVerifier.verify_token()`; the model cannot supply the workspace ID to the SQL tool.
- Chatbot has no write operations. Its two MCP tools are `search_file_metadata()` and `get_file_status()`; both are read-only and use the signed workspace scope.
- File queries expose file name/description, ten law-firm and court metadata fields, location, status and borrower. The legacy `matter_code` is preserved separately from the new firm matter ID, client reference and court docket fields. Client reference is an internal/synthetic code. OCR images and raw OCR text are not stored or searchable.

## Feature Lookup

| Behaviour | Owning entry points |
| --- | --- |
| Sign in / register / logout | `htdocs/backend/auth/login.php`, `register.php`, `logout.php`; UI handlers in `htdocs/assets/js/app.js` |
| Select workspace and enforce membership | `loadWorkspacesAndRender()`, `selectWorkspace()`; `WorkspaceAPI`; `require_workspace_access()` |
| Browse files / search visible list | `renderFiles()`, `filterFiles()`; `FileAPI.list()`; `GET htdocs/backend/api/files.php` |
| Create/edit/delete file | `addFile()`, `updateFile()`, `confirmDeleteFile()`; `POST/PUT/DELETE htdocs/backend/api/files.php` |
| Capture document text and suggest law-firm metadata | `openNativeDocumentCamera()`, `readDocumentPhoto()`, `processDocumentCanvas()`, `applyDocumentMetadata()` in `htdocs/assets/js/app.js` |
| Search law-firm file metadata in chatbot | `search_file_metadata()`, `_search_files_sync()`, `court_search_conditions()`, `get_file_status()` and `_get_file_status_sync()` in `mcp_server/main.py`; migrations `database/migrations/001_add_case_metadata.sql` and `002_add_law_firm_references.sql` |
| Borrow / return / mark missing | `quickBorrowFile()`, `quickReturnFile()`, `confirmReturnFile()` and scan handlers; `POST htdocs/backend/api/file_actions.php` |
| Browse/edit locations | `renderLocations()`, `addLocation()`, `updateLocation()`, `confirmDeleteLocation()`; `htdocs/backend/api/locations.php` |
| View movement history | `renderHistory()`, `openFileHistory()`; `htdocs/backend/api/movements.php` |
| File assistant widget | `htdocs/assets/js/chatbot.js`; workspace bridge `syncChatbotContext()` in `app.js` |
| Assistant HTTP request | `ChatbotAPI.ask()` in `htdocs/assets/js/api.js`; authenticated `POST htdocs/backend/api/chatbot.php` |
| Natural-language metadata search/status | Gemini function-calling bridge in `chatbot.php` → remote MCP `/mcp` → `search_file_metadata()` or `get_file_status()` in `mcp_server/main.py` |
| Admin users and join requests | `renderUsers()`, `renderJoinRequests()`; `users.php`, `join_requests.php` |

## Main Call Chains

```text
Assistant search
chatbot.js sendMessage()
→ ChatbotAPI.ask(workspaceId, message, history)
→ POST backend/api/chatbot.php
→ require_login() + require_workspace_access()
→ create_chatbot_mcp_token(userId, workspaceId, MCP URL, shared secret)
→ Gemini generateContent selects an allowlisted tool
→ chatbot_mcp_call() calls MCP with the signed token
→ SignedWorkspaceTokenVerifier.verify_token()
→ _authenticated_workspace_id() reads workspace_id from verified token claims
→ search_file_metadata() runs _search_files_sync() or get_file_status() runs _get_file_status_sync()
→ parameterized read-only metadata query, with court scope searches the joined court name or the manual fallback
Simple court-place questions use chatbot_court_query() → MCP court scope → chatbot_court_reply() directly.
→ assistant reply rendered as textContent in chatbot.js
```

```text
Document metadata suggestion
openAddFileModal()
→ openNativeDocumentCamera() → system camera or browser image picker
→ readDocumentPhoto() → processDocumentCanvas()
→ Tesseract.js browser worker on an in-memory canvas
→ applyDocumentMetadata() → MetadataAPI.suggest() → POST backend/api/extract_metadata.php → DeepSeek
→ user reviews/edits suggestions
→ addFile() → FileAPI.create() → POST backend/api/files.php
→ files row plus normal QR/Create movement
```

The captured frame stays in the browser. Recognized text is sent to the authenticated PHP extraction endpoint and DeepSeek; the app does not persist it. Searchable metadata saved by the user is available to the read-only MCP query.

```text
Login/workspace state
app.js init() → AuthAPI.me() → loadWorkspacesAndRender()
→ selectWorkspace() → updateUserCard() → syncChatbotContext()
→ chatbot.js setContext() shows widget for an authenticated active workspace
```

```text
Borrow or return
app.js scan/quick action → FileAPI.action()
→ POST backend/api/file_actions.php
→ update files row + insert movements row
```

## Symbol Directory

| Symbol | Type | Location | Context |
| --- | --- | --- | --- |
| `state` | object | `htdocs/assets/js/app.js` | frontend.md |
| `init()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `selectWorkspace()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `renderFiles()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `processScannedId()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `syncChatbotContext()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `ManaweyyChatbot.setContext()` | browser API | `htdocs/assets/js/chatbot.js` | frontend.md |
| `sendMessage()` | function | `htdocs/assets/js/chatbot.js` | frontend.md |
| `ChatbotAPI.ask()` | browser API | `htdocs/assets/js/api.js` | frontend.md |
| `openNativeDocumentCamera()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `readDocumentPhoto()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `processDocumentCanvas()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `applyDocumentMetadata()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `MetadataAPI.suggest()` | API wrapper | `htdocs/assets/js/api.js` | frontend.md |
| `fileMetadataFields()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `loadTesseractLibrary()` | function | `htdocs/assets/js/app.js` | frontend.md |
| `require_workspace_access()` | function | `htdocs/backend/helpers/court_search.php` | Recognize simple court searches and format recorded matches | backend.md |
| `tests/court_chatbot_test.php` | Court chatbot routing and reply tests | backend.md |
| `htdocs/backend/helpers/bootstrap.php` | backend.md |
| `create_chatbot_mcp_token()` | function | `htdocs/backend/api/chatbot.php` | backend.md / mcp.md |
| `chatbot_response_text()` | function | `htdocs/backend/api/chatbot.php` | backend.md |
| `SignedWorkspaceTokenVerifier.verify_token()` | method | `mcp_server/court_search.py` | Court-name query normalization and parameterized conditions | mcp.md |
| `tests/test_court_search.py` | Court search alias and arbitrary-place tests | mcp.md |
| `mcp_server/main.py` | mcp.md |
| `_authenticated_workspace_id()` | function | `mcp_server/main.py` | mcp.md |
| `chatbot_court_query()` | function | `htdocs/backend/helpers/court_search.php` | backend.md |
| `chatbot_court_reply()` | function | `htdocs/backend/helpers/court_search.php` | backend.md |
| `resolve_court_reference()` | function | `htdocs/backend/api/files.php` | database.md, backend.md |
| `court_search_conditions()` | function | `mcp_server/court_search.py` | mcp.md |
| `court_search_groups()` | function | `mcp_server/court_search.py` | mcp.md |
| `_search_files_sync()` | function | `mcp_server/main.py` | mcp.md |
| `_get_file_status_sync()` | function | `mcp_server/main.py` | mcp.md |
| `search_file_metadata()` | MCP tool | `mcp_server/main.py` | mcp.md |
| `get_file_status()` | MCP tool | `mcp_server/main.py` | mcp.md |

## File Directory

| File | Responsibility | Detailed context |
| --- | --- | --- |
| `tests/camera_flow.test.cjs` | Native photo scaling and cancellation tests | frontend.md |
| `tests/metadata_suggestions.test.cjs` | Node tests for AI suggestions, manual edits, workspace changes and failures | frontend.md, backend.md |
| `htdocs/index.php` | App shell, widget DOM, script/style loading | frontend.md |
| `htdocs/assets/css/style.css` | Existing styles and assistant widget/mobile states | frontend.md |
| `htdocs/assets/js/api.js` | Same-origin JSON fetch and API objects | frontend.md |
| `htdocs/assets/js/app.js` | Login/workspace/page state, file workflows and UI renderers | frontend.md |
| `htdocs/assets/js/chatbot.js` | Floating assistant presentation and in-memory conversation | frontend.md |
| `htdocs/backend/api/chatbot.php` | Session/workspace guard and Gemini generateContent API bridge | backend.md, mcp.md |
| `htdocs/backend/api/dashboard.php` | Workspace summary and five recent movements | backend.md |
| `htdocs/backend/api/file_actions.php` | Borrow, return and mark-missing writes | backend.md |
| `htdocs/backend/api/extract_metadata.php` | Authenticated DeepSeek OCR metadata suggestions | backend.md |
| `htdocs/backend/api/files.php` | File metadata CRUD and movement logging | backend.md |
| `htdocs/backend/api/join_requests.php` | Join request and admin decision API | backend.md |
| `htdocs/backend/api/locations.php` | Workspace location CRUD | backend.md |
| `htdocs/backend/api/movements.php` | Workspace/file movement reads | backend.md |
| `htdocs/backend/api/users.php` | Workspace member reads, role changes and removal | backend.md |
| `htdocs/backend/api/workspaces.php` | Workspace list/create/rename/deletion lifecycle | backend.md |
| `htdocs/backend/auth/login.php` | Login and PHP session assignment | backend.md |
| `htdocs/backend/auth/logout.php` | Session clear/destroy | backend.md |
| `htdocs/backend/auth/me.php` | Current-user session lookup | backend.md |
| `htdocs/backend/auth/register.php` | User registration | backend.md |
| `htdocs/backend/config/db.php` | PDO database connection configuration | configuration.md |
| `htdocs/backend/helpers/bootstrap.php` | Session, JSON responses, auth and workspace guards | backend.md |
| `htdocs/.htaccess` | Disables directory listing | configuration.md |
| `htdocs/README.md` | App setup and assistant deployment notes | configuration.md |
| `htdocs/.env.example` | Names of PHP-side assistant environment variables | configuration.md |
| `mcp_server/main.py` | Authenticated Streamable HTTP MCP service and SELECT-only search tool | mcp.md |
| `mcp_server/requirements.txt` | Python runtime dependencies | mcp.md |
| `mcp_server/.env.example` | MCP VM environment variable names | configuration.md |
| `htdocs/backend/config/db.php.example` | Safe environment-based PHP database template for fresh clones | configuration.md |
| `database/migrations/004_add_courts.sql` | Court directory and nullable file foreign key | database.md |
| `dataset/courtlistener/build_court_directory.py` | Join CourtListener court IDs to the sampled files | database.md |
| `dataset/courtlistener/courts_2000.csv` | Official court-name directory for the sample | database.md |
| `dataset/courtlistener/court_link_report.json` | Live link verification summary | database.md |
| `database/migrations/001_add_case_metadata.sql` | Adds searchable court and document fields to `files` | database.md |
| `database/migrations/002_add_law_firm_references.sql` | Adds firm matter ID, client reference and court docket number while preserving legacy codes | database.md |
| `.gitignore` | Excludes local DB credentials, runtime files, Python artifacts and generated archives | configuration.md |
| `README.md` | Repository overview, title source and local-only Git status | configuration.md |

## External Boundaries

| Variable | Used by | Purpose |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | `htdocs/backend/api/extract_metadata.php` | Server-side DeepSeek metadata extraction and assistant authentication |
| `GEMINI_API_KEY` | `htdocs/backend/api/chatbot.php` | Server-side Gemini API authentication |
| `GEMINI_MODEL` | `htdocs/backend/api/chatbot.php` | Gemini model; sample default is `gemini-flash-latest` |
| `MANAWEYY_MCP_URL` | `htdocs/backend/api/chatbot.php` | Public MCP URL ending in `/mcp` |
| `MANAWEYY_MCP_SHARED_SECRET` | PHP endpoint and MCP verifier | HMAC-signs short-lived workspace tokens |
| `MCP_SERVER_URL` | `mcp_server/main.py` | MCP public URL/audience |
| `MCP_AUTH_ISSUER_URL` | `mcp_server/main.py` | Protected-resource issuer metadata URL |
| `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS` | `htdocs/backend/config/db.php.example` | PHP application's database connection for a fresh clone |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `mcp_server/main.py` | MCP's separate read-only database account |

## Validation and Confidence

- Supplied archive had no test directory or SQL dump. `htdocs/README.md` references a `database/manaweyy_doc.sql` import path, but that file was not included in the supplied ZIP.
- Original archive remains untouched; implementation is in a separate extracted working copy.
- Last indexed: 2026-12-14. Confidence: HIGH for law-firm metadata and MCP tool paths; MEDIUM for unmodified legacy page helpers and external deployment state.

Deployment preparation: `database/base_schema.sql` is a schema-only dump of the isolated local database, pending TiDB compatibility verification; see `.codex/context/database.md`.

Vercel routing: `vercel.json` → `api/index.php`; session persistence: `start_app_session()` in `htdocs/backend/helpers/session.php` → `app_sessions` (migration `003_app_sessions.sql`). See `.codex/context/configuration.md` and `backend.md`. Cloud behavior pending verification.

MCP serverless entry: `mcp_server/api/index.py` exports `app`; `mcp_server/vercel.json` routes requests when deployed as a separate Vercel project rooted at `mcp_server/`. `_database_tls()` in `mcp_server/main.py` configures certificate verification when `DB_SSL_CA` is set. See `.codex/context/mcp.md`.

Gemini bridge: `chatbot_post_json()` and `chatbot_mcp_call()` in `htdocs/backend/api/chatbot.php`; function-calling and live integration remain unverified. See `.codex/context/mcp.md`.
