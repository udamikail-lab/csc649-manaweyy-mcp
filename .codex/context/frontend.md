# Frontend Source Catalogue

Last verified: 2026-12-14. Confidence: HIGH for shell, API wrapper, assistant and law-firm metadata forms; MEDIUM for untouched legacy page handlers.

## `htdocs/index.php`

Role: single PHP-rendered HTML shell. It creates sidebar, main content, modal and toast containers, then loads `api.js`, `chatbot.js`, and `app.js` in that order. The assistant DOM (`#manaweyy-chatbot`, `#manaweyy-chat-panel`, `#manaweyy-chat-messages`, `#manaweyy-chat-form`, `#manaweyy-chat-toggle`) lives outside the app's scrolling main content so it can float above pages. Lucide icons/Tailwind/QR libraries and Tesseract.js OCR are CDN dependencies. Tesseract processes captured canvas frames in a browser worker; the app does not send the frame or OCR text to PHP/OpenAI and does not persist either.

## `htdocs/assets/css/style.css`

Role: global style tokens and app presentation. Existing brand tokens are `--primary: #0f766e`, `--secondary: #6d28d9`, and `--bg: #f8fafc`.

Assistant ownership: `.manaweyy-chatbot*` styles the fixed launcher, responsive panel, read-only state, messages, input and focus states. `.manaweyy-chat-panel.hidden` explicitly wins over the panel's flex layout. The 480px breakpoint adapts panel sizing; reduced-motion is respected. Do not add assistant-specific styles to unrelated page render functions.

## `htdocs/assets/js/api.js`

`api(path, options)` sends same-origin JSON using `credentials: 'same-origin'`, parses the standard success/data envelope, and throws on failures. All API objects below call this helper.

| Symbol | Purpose / effects |
| --- | --- |
| `AuthAPI.me/login/register/logout` | Session and account requests to `backend/auth/*.php`. |
| `WorkspaceAPI.list/create/update/remove/reopen` | Workspace and lifecycle calls to `backend/api/workspaces.php`. |
| `JoinAPI.request/list/decide` | Join-request calls to `join_requests.php`. |
| `UserAPI.list/update/remove` | Member administration calls to `users.php`. |
| `LocationAPI.list/create/update/remove` | Location metadata calls to `locations.php`. |
| `FileAPI.list/create/update/remove/action` | File metadata CRUD plus borrow/return/missing operations. |
| `MovementAPI.list/file` | Movement log and per-file movement reads. |
| `DashboardAPI.get` | Workspace summary request. |
| `ChatbotAPI.ask(workspace_id, message, history)` | POSTs only the user question, active workspace ID and bounded conversation history to `backend/api/chatbot.php`; no API keys are present in browser code. |

## `htdocs/assets/js/chatbot.js`

Purpose: owns the fixed widget interaction and ephemeral conversation. It depends on widget IDs from `index.php`, `ChatbotAPI.ask()`, and optional `window.lucide`.

### `resetConversation()`
Resets in-memory messages to the introductory prompt; called on initial load and when workspace ID changes. No persistence side effect.

### `renderMessages()`
Rebuilds message bubbles using DOM nodes and `textContent`, then scrolls to the latest entry. This is the safe rendering path for assistant text.

### `setOpen(open)`
Opens/closes the panel, updates toggle accessibility attributes and returns focus to the input when opened.

### `sendMessage(rawMessage)`
Validates non-empty input and workspace context, sends the prior eight non-pending messages plus the new question through `ChatbotAPI.ask()`, shows loading/error replies and restores input state. Network effect: same-origin PHP API call.

### `ManaweyyChatbot.setContext(nextContext)`
Browser bridge called by `app.js`. Shows the widget only when a user and workspace are present. A workspace change closes and resets the conversation. No browser storage.

## `htdocs/assets/js/app.js`

Role: legacy single-page application state and render/controller code. `state` owns logged-in user, workspace, role, selected page, current page records, QR scan state and return flow state. Separate module-level `documentCameraStream` and `documentOcrWorker` own the Add File OCR camera/worker lifecycle. API wrappers are global lexical objects from `api.js`.

### Core shared values

| Symbol | Purpose |
| --- | --- |
| `esc(value)` | Escapes `&`, `<`, `>`, and `\"` for existing HTML template interpolation. |
| `fmtDate(iso)` | Formats a stored timestamp for display; returns an em dash when absent. |
| `isAdmin()` | Checks whether active workspace role is Owner or Admin. |

### Assistant-specific symbols

| Symbol | Purpose / data flow |
| --- | --- |
| `syncChatbotContext()` | Passes only username and selected workspace identifier/name to `window.ManaweyyChatbot.setContext()`. Called by `updateUserCard()` on both guest and authenticated paths. |

### Shell, authentication, workspace and navigation

| Symbol | Purpose |
| --- | --- |
| `showToast(msg)` | Displays a timed status message. |
| `setLoading(message)` | Replaces main content with an auth or page loading state and configures shell mode. |
| `setShellMode(mode)` | Shows/hides sidebar and mobile navigation according to auth/app mode. |
| `updateUserCard()` | Renders identity, role, admin links and workspace-switch control; syncs chatbot context. |
| `toggleSidebar()` | Toggles mobile sidebar visibility. |
| `setActiveNav(page)` | Marks matching page button active. |
| `navigate(page)` | Checks login/workspace/role, stops scanner, selects and renders a page. |
| `init()` | Configures responsive sidebar, loads current session, then routes to auth or workspace selection. |
| `renderAuth()` | Renders login UI for guest session. |
| `loginForm()` | Returns login form markup. |
| `registerForm()` | Returns registration form markup. |
| `showRegister()` / `showLogin()` | Swap auth form markup. |
| `handleLogin()` / `handleRegister()` | Read form values, call auth API and update/render session state. |
| `logout()` | Ends session and clears in-memory user/workspace/page caches before rendering auth. |
| `switchWorkspace()` | Clears active workspace caches and loads workspace selection. |
| `loadWorkspacesAndRender()` | Loads membership list and selects/render list/join state. |
| `showWorkspaceMode(mode)` / `renderWorkspaceSelection(mode)` | Set and render workspace list, create or join choices. |
| `selectWorkspace(workspaceId, show)` | Sets active workspace/role and renders dashboard. |
| `createWorkspace()` / `requestJoinWorkspace()` | Validate form input and call workspace/join APIs. |
| `renderCurrentPage()` | Dispatches current `state.page` to the page renderer. |
| `pageHeader(title, actionHtml)` / `statCard(label, value, icon, color)` | Shared page presentation markup. |

### Dashboard and file records

| Symbol | Purpose |
| --- | --- |
| `renderDashboard()` | Loads and renders workspace counts and recent movement summary. |
| `activityRow(m)` | Formats one dashboard movement row. |
| `loadFilesAndLocations()` | Loads file and location arrays into `state`. |
| `renderFiles()` | Renders current workspace file list and controls. |
| `fileCard(f)` | Builds one file card. |
| `filterFiles()` | Filters visible file cards by name, description, firm matter/client references, court docket number, case metadata, status and location. |
| `fileMetadataFields(prefix, file)` | Builds the editable firm matter ID, synthetic client reference, court case number, matter title, court, case filing date, case type, document type and tags fields for Add/Edit File. |
| `fileMetadataFormValues(prefix)` | Reads the nine law-firm metadata fields for the existing `FileAPI` create/update calls. |
| `fileMetadataScanPanel()` | Returns the hidden camera preview, capture/stop controls and privacy/status text for Add File. |
| `startDocumentCamera()` / `stopDocumentCamera(hidePanel)` | Request and stop the separate document camera stream; do not call the QR scanner. |
| `loadTesseractLibrary()` | Loads the Tesseract.js CDN script only when the user captures a document; no image/text is passed to the script request. |
| `captureDocumentAndSuggestMetadata(prefix)` | Captures one video frame to an in-memory canvas, runs Tesseract locally, recognizes an in-memory frame locally with Tesseract; displays recognized text for user review in the Add File modal and calls applyDocumentMetadata(). No network request contains image/text; closing the modal removes the review text. |
| `extractDocumentMetadata(rawText)` | Rule-based parser for firm/client references, court docket, case title, court, date, practice area and document type. Normalizes some joined labels and pairs consecutive standalone labels with a following value column; explicit document type is preserved. Docket numbers never populate the internal firm matter ID. Returns suggestions only; OCR errors require user review. |
| `parseOcrDate(value)` | Converts OCR date text into validated `YYYY-MM-DD` for the date input; returns empty string when uncertain. |
| `stopDocumentOcrWorker()` | Terminates and clears the local OCR worker when modals are opened/closed. |
| `openAddFileModal()` / `addFile()` | Render form and create a file record. |
| `openEditFileModal(fileId)` / `updateFile(fileId)` | Render and submit edits for the nine searchable law-firm/court metadata fields. |
| `confirmDeleteFile(fileId)` | Confirms then deletes a file through `FileAPI`. |
| `movementBadgeClass(action)` | Maps movement action to CSS badge. **Defined twice** (around the file detail and history code); verify both declarations before changing this symbol because the later global function declaration wins. |
| `openFileInfo(fileId)` | Renders physical-file details, firm matter/client references, court/case metadata and movement history. |
| `openFileHistory(fileId)` | Loads and renders movement history for one file. |

### Locations and QR scanning

| Symbol | Purpose |
| --- | --- |
| `renderLocations()` / `locationNode(loc, depth)` | Render location hierarchy. |
| `openAddLocationModal()` / `addLocation()` | Render and create a location. |
| `openEditLocationModal(id)` / `updateLocation(id)` | Render and update a location. |
| `confirmDeleteLocation(id)` | Confirms location deletion and calls API. |
| `renderScan()` / `scanFileRow(f)` | Render scanner and matching file rows. |
| `parseQrId(qr, prefix)` / `findFileByQr(qr)` | Parse QR identifier and find cached file. |
| `removeScannerGuideBox()` | Removes scanner overlay guidance. |
| `startScan(mode)` / `stopScanner(clearMode)` | Start/stop `html5-qrcode` and update scan state. |
| `onScanSuccess(decoded)` / `handleManualScan()` / `processScannedId(qr)` | Handle camera/manual scan and route to file/location result. |
| `showScannedFileInfo(file)` | Show scanned file metadata/actions. |
| `borrowScannedFile(fileId)` / `beginReturnScannedFile()` | Route scanner flow to borrow or return. |
| `quickBorrowFile(fileId)` / `quickReturnFile(fileId)` / `confirmReturnFile(fileId, locationId)` | Submit direct file actions and update current view. |

### Movement history, users, join requests and shared dialogs

| Symbol | Purpose |
| --- | --- |
| `renderHistory()` / `historySortHeader(field, label)` | Render sortable movement history. |
| `sortHistory(field)` / `getMovementSortValue(m, field)` / `getSortedMovements()` | Select and order the movement rows. |
| `renderHistoryTable()` | Render sorted movement rows; each file name invokes `openAssistantFile(fileId, workspaceId)` to reload the current workspace files and open the existing `openFileInfo()` modal. |
| `renderUsers()` / `getBorrowedFilesByUser(userId)` / `openUserBorrowedItems(userId)` | Render workspace members and their borrowed files. |
| `confirmPromoteUser(userId)` / `confirmDismissAdmin(userId)` / `changeUserRole(userId, role)` / `removeUser(userId)` | Confirm and submit member role/removal actions. |
| `renderJoinRequests()` / `decideJoin(requestId, decision)` | Render and decide join requests. |
| `showFileQR(id)` / `showLocationQR(id)` / `showQrModal(title, qrText, hint)` | Build and display QR codes. |
| `openModal(html, options)` / `closeModal()` / `confirmBox(title, message, onConfirm, options)` | Shared modal and confirmation ownership. |
| `emptyBox(icon, text)` / `errorPage(message)` | Shared empty/error states. |
| `hashCode(s)` | Legacy helper; callers and purpose need direct verification before modification. |
| `configureResponsiveSidebar()` | Sets viewport-specific sidebar behavior. |

### Global effects and dependencies

`app.js` reads/writes `state`, DOM, browser camera and API wrappers. File actions call `FileAPI`, locations call `LocationAPI`, movement/history call `MovementAPI`, workspace/auth/admin views call their matching API objects. `init()` is the app entry point. Document OCR is a separate camera stream from `html5-qrcode`; `closeModal()` and `openModal()` stop its stream and terminate its worker. Chat widget visibility remains delegated to `syncChatbotContext()`; do not infer workspace access from DOM alone.

## Assistant result navigation (2026-12-16)

`mentionedFiles(reply, files)` in `htdocs/assets/js/chatbot.js` matches unique firm matter IDs, docket numbers or exact file names in assistant text against the current workspace file list. Duplicate references and unrecognized AI text do not become links. `renderMessages()` displays verified matches as keyboard-accessible file buttons with recorded location, status and borrower; the original answer remains in a collapsible explanation. Button text uses DOM `textContent`. `sendMessage()` loads the workspace list after an answer, retains plain text on failure and guards workspace changes.

`window.openAssistantFile(fileId, workspaceId)` in `htdocs/assets/js/app.js` verifies active workspace, reloads files and locations, verifies the file still belongs to the selected workspace, then opens the existing `openFileInfo()` modal. Also called by file-name buttons in `renderHistoryTable()`. A workspace switch or missing file prevents navigation. Effects: authenticated network reads and modal UI only. Styles belong to `htdocs/assets/css/style.css` `.manaweyy-chat-*`. Exact answer-to-record matching can omit shortened or paraphrased names; it never creates links from guessed identifiers.

### `applyDocumentMetadata(rawText, prefix)`

Parses captured or user-corrected OCR text, fills only blank Add File fields, and reports whether suggestions were added or existing values retained. Called by `captureDocumentAndSuggestMetadata()` and the Use corrected text button. Reads/writes form DOM only; no network. The text review field exists in `fileMetadataScanPanel()` and disappears on modal close. Validation: PDF text and separate-label-column parser checks, plus rendered PDF OCR from RapidOCR (not the browser Tesseract camera path).
