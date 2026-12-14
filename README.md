# CSC649 — MCP Integrated QR Based Metadata Assistant

This repository contains the Manaweyy DOC physical file management web app and its read-only MCP file assistant. Its name follows the CSC649 proposal title, “MCP Integrated QR Based Metadata Assistant for Physical Case File Management.”

## Contents

- `htdocs/` — PHP web application and floating assistant UI.
- `mcp_server/` — separate MCP service intended to run behind HTTPS on Google Compute Engine.
- `database/migrations/` — SQL migrations for law-firm matter references and searchable case metadata.
- `CODEBASE_INDEX.md` and `.codex/context/` — source navigation catalogue.

See `htdocs/README.md` for application and assistant setup. The PHP web app and MCP VM need separate database accounts; the MCP account must have SELECT permission only.

After importing the base Manaweyy schema, run migrations `001_add_case_metadata.sql` and `002_add_law_firm_references.sql` once each. New fields distinguish a firm's matter ID and client reference from the court's docket number. Ambiguous values in the legacy `matter_code` column are preserved as legacy references. Document-camera OCR uses Tesseract.js in the browser and stores only fields confirmed by the user; it does not upload images or raw OCR text.

## Local database configuration

`htdocs/backend/config/db.php` is excluded from Git because the supplied source archive contains private connection settings. It remains in this local working copy so the original app files are preserved. For a new clone, copy `htdocs/backend/config/db.php.example` to `htdocs/backend/config/db.php` and configure the PHP runtime variables `DB_HOST`, `DB_NAME`, `DB_USER` and `DB_PASS`. Keep real values outside Git.

No Git remote is configured. The repository is local until a remote is explicitly chosen.
