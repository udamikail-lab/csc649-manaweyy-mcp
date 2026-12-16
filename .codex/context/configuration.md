# Configuration and Non-runtime Files

Last verified: 2026-12-14. Confidence: HIGH for paths and documented settings.

## File catalogue

| File | Role |
| --- | --- |
| `htdocs/.htaccess` | Contains `Options -Indexes`; disables Apache directory listings. |
| `htdocs/README.md` | Project install notes plus assistant/MCP deployment configuration. It references `database/manaweyy_doc.sql`, which was not present in the supplied ZIP. |
| `database/migrations/001_add_case_metadata.sql` | One-time schema migration adding searchable case metadata columns to `files`; see `database.md`. |
| `database/migrations/002_add_law_firm_references.sql` | One-time schema migration separating firm client references and court docket numbers; see `database.md`. |
| `htdocs/.env.example` | PHP assistant variable names only; PHP/Apache does not load this file automatically. |
| `htdocs/backend/config/db.php.example` | Safe environment-based PDO template for a new clone; copy to ignored `db.php` and configure PHP environment. |
| `mcp_server/.env.example` | GCE MCP runtime variable names only. Copy values into a private environment outside the web root. |
| `mcp_server/requirements.txt` | Python dependencies: MCP SDK 2.x, PyMySQL and python-dotenv. |
| `.gitignore` | Keeps private DB/runtime credentials, Python caches and generated ZIPs out of Git. |
| `README.md` | Repository overview and local-only setup. |
| `CODEBASE_INDEX.md` | Master navigation index. |
| `.codex/context/*.md` | Detailed source catalogues. |

## Runtime settings

PHP runtime assistant settings: `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `MANAWEYY_MCP_URL`, `MANAWEYY_MCP_SHARED_SECRET`.

PHP database template settings: `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`. These are consumed by `htdocs/backend/config/db.php.example` after it is copied to the ignored `db.php`.

MCP VM: `MCP_HOST`, `MCP_PORT`, `MCP_SERVER_URL`, `MCP_AUTH_ISSUER_URL`, `MANAWEYY_MCP_SHARED_SECRET`, `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`.

Secret values are never stored in index or examples. The PHP and MCP shared-secret values must match; MCP URL/audience values must match the same public URL ending `/mcp`.

Browser OCR dependency: `app.js::loadTesseractLibrary()` loads Tesseract.js 5 from jsDelivr only when the user captures a page. Its worker/core and English trained data are fetched from the configured CDN on first use and cached by the library. The image is passed to the browser worker only. Recognized text is sent to the authenticated PHP extraction route and DeepSeek; the app does not persist the image or raw text.

## Local application runtime

The actual web app is `htdocs/index.php`. It needs a PHP web server and a configured MySQL/MariaDB database before page data and navigation actions work. The supplied ZIP did not include the SQL schema/data export. Do not substitute a static mock for the application when showing the project.

## Deployment routing and session storage

`api/index.php` dispatches `/` and existing `/backend/{auth,api}/*.php` requests to the PHP application. `vercel.json` routes `/assets/*` to static assets and other requests to this dispatcher. Deployment behavior has not yet been verified on Vercel.

`htdocs/backend/helpers/session.php::start_app_session(PDO)` starts the normal local PHP session unless `APP_DB_SESSIONS=1`, in which case it registers a database-backed session handler using `app_sessions` from `database/migrations/003_app_sessions.sql`. Its handler methods open/close/read/write/destroy/gc implement session storage, expiry and cleanup; cookies are secure, HttpOnly, SameSite=Lax. Called by `bootstrap.php`, `workspaces.php`, and `join_requests.php`. `login.php` regenerates the session identifier at authentication. Effects: database reads/writes; impacts every authenticated endpoint. Session concurrency has not yet been load tested.

`htdocs/backend/config/db.php` reads `DB_PORT` and optional `DB_SSL_CA` in addition to DB_HOST, DB_NAME, DB_USER and DB_PASS; supplying DB_SSL_CA enables certificate verification. It contains defaults and environment lookups only, no stored secrets. TiDB requires TLS.

The TLS option constants use `Pdo\\Mysql` on PHP 8.5 and fall back to `PDO::MYSQL_ATTR_*` on earlier PHP. This prevents deprecation output from breaking session headers. The database connection reached TiDB on the first Vercel deployment; session behavior still requires a live check after this change.

MCP serverless configuration: `mcp_server/api/index.py`, `mcp_server/vercel.json`; `DB_SSL_CA` supplies the trust bundle for PyMySQL. `.codex/mcp_runtime/` is an ignored local virtual environment used for ASGI checks.
