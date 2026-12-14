# Manaweyy DOC

Manaweyy DOC is a web-based physical file management system using PHP, MySQL, HTML, Tailwind CSS, JavaScript, QR code generation and QR scanner.

## Main Features

- User registration and login
- Workspace creation and workspace selection
- Request to join workspace
- Admin approval for join requests
- Role-based access: Owner, Admin, Staff
- File CRUD
- Location CRUD: Room, Cabinet, Shelf
- QR code for file and location
- Borrow file using QR code or manual button
- Return file to selected/scanned location
- Movement log
- Dashboard summary
- Camera OCR that suggests law-firm matter and document metadata while adding a physical file; users review and edit suggestions before saving

## Technology Stack

- Frontend: HTML, Tailwind CSS, JavaScript
- Backend: PHP 8+
- Database: MySQL / MariaDB
- QR Generator: qrcodejs CDN
- QR Scanner: html5-qrcode CDN
- OCR: Tesseract.js 5 in a browser worker
- Icons: Lucide CDN

## Installation Using XAMPP

1. Extract this folder into:

```text
C:\xampp\htdocs\manaweyy-doc
```

2. Import the base Manaweyy schema from the original project. The archive used for this repository did not include the base SQL dump.

3. From the repository root, run `database/migrations/001_add_case_metadata.sql` and then `database/migrations/002_add_law_firm_references.sql` once each. They add nullable legal-case fields and new firm matter/client references alongside a separate court docket number. Existing `matter_code` values remain unchanged because their meaning may differ by row.

4. Check database connection here:

```text
backend/config/db.php
```

Default setting:

```php
$DB_HOST = 'localhost';
$DB_NAME = 'manaweyy_doc';
$DB_USER = 'root';
$DB_PASS = '';
```

5. Open browser:

```text
http://localhost/manaweyy-doc/
```

## Demo Login

```text
Username: admin
Password: admin123
```

## Document Camera Scan

In Add File, choose **Scan page**, allow camera access, capture a page and review suggestions for court case number, case title, court, case filing date, practice area, document type and tags. Enter the firm's internal matter ID and client reference when they are not printed on the page. These references should be codes; the prototype uses synthetic values. Extraction uses local browser OCR and simple field rules; suggestions need staff review before saving. The app does not save the captured image or raw OCR text and does not send either to PHP, OpenAI or MCP. The first scan downloads Tesseract.js worker/core and English language data from the configured CDN; camera access needs localhost or HTTPS.

## Important Notes

- Internet connection is required for CDN libraries: Tailwind, Lucide, QRCodeJS, HTML5 QRCode and Google Fonts.
- QR scanning and document capture require browser camera permission.
- On localhost, camera usually works. On live hosting, camera normally requires HTTPS.

## File Assistant (MCP)

Manaweyy DOC includes a floating assistant for read-only questions about law-firm physical file records. Its `search_file_metadata` tool finds relevant matters and files; `get_file_status` returns recorded status, location and holder for an identified file. Both search firm matter ID, synthetic client reference and court case/docket number separately, while preserving ambiguous legacy matter codes. They never open physical files or change records. The assistant uses the OpenAI Responses API and a separate MCP service; it does not use Chatwoot.

Run both metadata migrations before starting the updated app/MCP. Camera OCR only fills suggestions in the Add File form. MCP sees only metadata values the user saves; it never sees image frames or raw OCR text.

### Configuration

1. Deploy `htdocs` as the PHP web application and copy the sibling `mcp_server` folder to the Google Compute Engine VM. Keep the MCP service outside the public PHP document root.
2. Configure a separate MySQL/MariaDB account for MCP with `SELECT` permission only on the `files`, `locations` and `users` tables. Set its connection values in the VM environment.
3. Put the MCP service behind HTTPS and set `MCP_SERVER_URL` and `MANAWEYY_MCP_URL` to the same public address ending in `/mcp`.
4. Generate a long random value for `MANAWEYY_MCP_SHARED_SECRET` and set the same value in the PHP runtime and MCP VM. Do not commit real secrets or place them in the web document root.
5. Set the remaining PHP variables from `.env.example` in the Apache/PHP runtime. PHP does not load `.env.example` automatically. The server needs the PHP cURL extension.
6. In `mcp_server`, install `requirements.txt`, copy `.env.example` to a private environment file outside the public web root, fill in the VM values, and run `python main.py` behind the HTTPS proxy.

The PHP endpoint checks the user's login and workspace membership before making a request. It signs a short-lived token containing that workspace ID. Both MCP tools take the workspace only from this signed token and use read-only SQL transactions. The browser never receives the OpenAI key or MCP signing secret.

The metadata returned by MCP is sent to OpenAI to produce the answer. Requests set `store` to `false`; review the OpenAI API data controls before connecting real records. Use synthetic records for demonstrations.


## Suggested Assignment Explanation

The system manages physical files by assigning each file and storage location a unique QR code. When a staff borrows a file, the system changes its status to Borrowed and records the movement. When the file is returned, the staff scans or selects a location, and the system updates the file status to Available, updates its location, and records a return movement.
