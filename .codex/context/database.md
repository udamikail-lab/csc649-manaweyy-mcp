# Database and Migration Catalogue

Last verified: 2026-12-14. Confidence: MEDIUM; the supplied source archive did not include its original SQL dump and the configured local database was unavailable for applying the new migration.

## File: `database/migrations/001_add_case_metadata.sql`

Role: one-time forward migration for the existing Manaweyy `files` table. Apply after importing the base database schema and before deploying the updated PHP app or MCP service.

Adds nullable fields:

| Column | Meaning | Search/read owners |
| --- | --- | --- |
| `matter_code` | Legacy reference; historical meaning may be a local matter identifier or court docket | legacy file rows, MCP `search_file_metadata()` and `get_file_status()` |
| `case_name` | Case caption/name | `files.php`, MCP search/status tools |
| `court_name` | Recorded court name | `files.php`, MCP search/status tools |
| `filing_date` | Filing date as SQL `DATE` | `files.php`, MCP search/status tools |
| `nature_of_suit` | Practice area or case type | `files.php`, MCP search/status tools |
| `document_type` | Physical document category | `files.php`, MCP search/status tools |
| `tags` | Comma-separated searchable tags, max 500 characters in the API | `files.php`, MCP search tool |

Existing file rows remain valid with NULL case metadata. The migration does not add image/OCR-text storage. It is intentionally a single-run migration and does not use `IF NOT EXISTS`; do not re-run after the columns have been added.

## `database/migrations/002_add_law_firm_references.sql`

Role: one-time forward migration adding dedicated law-firm client and matter references while preserving the ambiguous legacy `matter_code` field.

Adds nullable `firm_matter_id VARCHAR(100)`, `client_reference VARCHAR(80)` and `court_case_number VARCHAR(120)` to `files`. No existing values are migrated because the old `matter_code` field could contain either an internal identifier or a docket number; leaving the new fields NULL avoids assigning uncertain data to the wrong concept.

## `files` metadata source of truth

Physical tracking state remains in the `files` row (`file_name`, location, status, borrower, QR). New legal metadata is stored in the same row: firm matter ID, internal/synthetic client reference, court case number, case title, court, filing date, case type, document type and tags. Legacy `matter_code` values remain searchable and appear as legacy values until staff classify them. `htdocs/backend/api/files.php` owns writes. `mcp_server/main.py::_search_files_sync()` reads the values under its workspace-filtered read-only transaction. Camera images and raw OCR text live only temporarily in browser memory and are discarded after local parsing; only user-reviewed field values are submitted to PHP.

## Update flow

`Add File scan page` → `Tesseract.js browser worker` → local `extractDocumentMetadata()` suggestions → user edits/checks fields → `addFile()` → `FileAPI.create()` → `POST htdocs/backend/api/files.php` → `files` row.

Manual edits use `updateFile()` → `FileAPI.update()` → `PUT htdocs/backend/api/files.php`. Chatbot discovery/status lookups use the stored fields through `search_file_metadata()` and `get_file_status()` and never process OCR images or text.

## File: `database/base_schema.sql`

Role: schema-only dump of local `manaweyy_doc_codex_local`, created for deployment preparation; no user rows. It includes the pre-existing 001 columns but not 002. MySQL-specific constructs and import ordering have not yet been verified against TiDB. Do not use as a destructive restore script.

## File: `database/migrations/003_app_sessions.sql`

Creates `app_sessions(id, data, expires_at)` with expiry index for `start_app_session()` in `htdocs/backend/helpers/session.php`. Session handler is its sole application reader/writer and garbage collector. Deployment and TiDB compatibility remain unverified.

## `database/migrations/004_add_courts.sql`

Creates the global `courts(court_id, court_name)` directory and nullable `files.court_id` foreign key. Apply once before deploying the joined PHP/MCP readers. The existing `files.court_name` remains the manual fallback. Linked names are read from the directory through `COALESCE(c.court_name, f.court_name)`. The MCP reader requires SELECT on `courts` in addition to its existing read-only grants.

`htdocs/backend/api/files.php::resolve_court_reference()` links a unique exact directory-name match on create/edit. Unmatched or ambiguous names remain in the manual field. Editing a linked file preserves its ID when the name is unchanged and resolves the new name otherwise.

For the live demo, 188 directory entries were imported from the official 2026-09-30 CourtListener courts snapshot and 2,000 verified source docket records linked by ID. Existing manual names were protected. The metadata migration left location, status and holder unchanged. `dataset/courtlistener/court_link_report.json` records the verification.

`dataset/courtlistener/build_court_directory.py::main()` reads the sampled `synthetic_files_2000.csv` and the official courts snapshot, downloading the snapshot if absent. It validates every ID and writes `courts_2000.csv`. This is a reproducible local data preparation step and does not write the application database.
