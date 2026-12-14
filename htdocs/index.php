<?php
// Manaweyy DOC - Main entry
?>
<!doctype html>
<html lang="en" class="h-full">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Manaweyy DOC</title>
  <script src="https://cdn.tailwindcss.com/3.4.17"></script>
  <script src="https://cdn.jsdelivr.net/npm/lucide@0.263.0/dist/umd/lucide.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"></script>
  <script src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"></script>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="assets/css/style.css">
  <script>
    tailwind.config = { theme: { extend: { fontFamily: { sans: ['DM Sans','sans-serif'], mono: ['Space Mono','monospace'] } } } }
  </script>
</head>
<body class="h-full font-sans text-slate-800 overflow-hidden">
  <div id="app" class="h-full flex">
    <aside id="sidebar" class="hidden w-64 bg-white border-r border-slate-200 flex flex-col h-full shrink-0 z-30">
      <div class="p-5 border-b border-slate-200">
        <div class="flex items-center gap-2">
          <div class="w-9 h-9 rounded-lg flex items-center justify-center" style="background:var(--primary)">
            <i data-lucide="archive" class="w-5 h-5 text-white"></i>
          </div>
          <div>
            <h1 class="text-base font-bold leading-tight" style="color:var(--primary)">Manaweyy DOC</h1>
            <p class="text-[10px] text-slate-400 uppercase tracking-widest">File Management</p>
          </div>
        </div>
      </div>

      <div class="p-3 border-b border-slate-200" id="user-card-wrap">
        <div class="px-3 py-2 bg-slate-50 rounded-lg">
          <div class="flex items-center gap-2">
            <div class="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold" style="background:var(--secondary)" id="user-avatar">?</div>
            <div class="flex-1 min-w-0">
              <p class="text-xs font-semibold truncate" id="current-user-name">Guest</p>
              <p class="text-[10px] text-slate-400 truncate" id="current-user-role">Not logged in</p>
            </div>
          </div>

          <button id="switch-workspace-btn" onclick="switchWorkspace()" class="hidden mt-2 w-full text-[11px] px-2 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-white flex items-center justify-center gap-1">
            <i data-lucide="repeat-2" class="w-3 h-3"></i>
            Switch Workspace
          </button>
        </div>
      </div>

      <nav class="flex-1 p-3 space-y-1 overflow-auto" id="nav-links">
        <button onclick="navigate('dashboard')" class="sidebar-link active w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="dashboard"><i data-lucide="layout-dashboard" class="w-4 h-4"></i> Dashboard</button>
        <button onclick="navigate('files')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="files"><i data-lucide="file-text" class="w-4 h-4"></i> Files</button>
        <button onclick="navigate('locations')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="locations"><i data-lucide="map-pin" class="w-4 h-4"></i> Locations</button>
        <button onclick="navigate('scan')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="scan"><i data-lucide="scan" class="w-4 h-4"></i> QR Scanner</button>
        <button onclick="navigate('history')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="history"><i data-lucide="clock" class="w-4 h-4"></i> Movement Log</button>
        <div id="admin-nav">
          <p class="text-[10px] uppercase tracking-wider text-slate-400 px-3 mt-4 mb-1">Admin</p>
          <button onclick="navigate('users')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="users"><i data-lucide="users" class="w-4 h-4"></i> Manage Users</button>
          <button onclick="navigate('requests')" class="sidebar-link w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm" data-page="requests"><i data-lucide="bell" class="w-4 h-4"></i> Join Requests</button>
        </div>
      </nav>

      <div class="p-3 border-t border-slate-200 space-y-2">
        <button id="logout-sidebar-btn" onclick="logout()" class="hidden w-full py-2 px-3 rounded-lg text-sm font-medium border border-red-200 text-red-600 hover:bg-red-50 flex items-center justify-center gap-2">
          <i data-lucide="log-out" class="w-4 h-4"></i> Logout
        </button>
        <div class="text-[10px] text-slate-400 text-center">Manaweyy DOC v1.0</div>
      </div>
    </aside>

    <button id="mobile-toggle" onclick="toggleSidebar()" class="hidden fixed top-3 left-3 z-40 lg:hidden w-10 h-10 bg-white rounded-lg shadow items-center justify-center border border-slate-200">
      <i data-lucide="menu" class="w-5 h-5"></i>
    </button>

    <main class="w-full h-full overflow-auto" id="main-content">
      <div class="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 flex items-center justify-center p-4">
        <div class="text-center">
          <div class="w-12 h-12 border-4 border-slate-700 border-t-teal-500 rounded-full animate-spin mx-auto mb-4"></div>
          <p class="text-sm text-slate-300">Loading Manaweyy DOC...</p>
        </div>
      </div>
    </main>
  </div>

  <div id="modal-container" class="fixed inset-0 z-50 hidden modal-backdrop flex items-center justify-center p-4">
    <div id="modal-content" class="bg-white rounded-xl shadow-2xl max-w-lg w-full max-h-[90%] overflow-auto fade-in"></div>
  </div>

  <div id="toast" class="fixed bottom-4 right-4 z-50 hidden">
    <div class="bg-slate-900 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm flex items-center gap-2 fade-in">
      <i data-lucide="check-circle" class="w-4 h-4 text-emerald-400"></i>
      <span id="toast-msg"></span>
    </div>
  </div>

  <section id="manaweyy-chatbot" class="manaweyy-chatbot hidden" aria-label="Manaweyy file assistant">
    <div id="manaweyy-chat-panel" class="manaweyy-chat-panel hidden" role="dialog" aria-labelledby="manaweyy-chat-title" aria-modal="false">
      <header class="manaweyy-chat-header">
        <div class="manaweyy-chat-mark" aria-hidden="true"><i data-lucide="archive"></i></div>
        <div class="manaweyy-chat-heading">
          <h2 id="manaweyy-chat-title">File Assistant</h2>
          <p><span class="manaweyy-readonly-dot"></span>Search file records · read-only</p>
        </div>
        <button id="manaweyy-chat-close" class="manaweyy-chat-close" type="button" aria-label="Close file assistant">
          <i data-lucide="x"></i>
        </button>
      </header>

      <div id="manaweyy-chat-messages" class="manaweyy-chat-messages" role="log" aria-live="polite" aria-relevant="additions text"></div>

      <form id="manaweyy-chat-form" class="manaweyy-chat-form">
        <label class="sr-only" for="manaweyy-chat-input">Ask about a file</label>
        <input id="manaweyy-chat-input" type="text" maxlength="500" autocomplete="off" placeholder="Ask about a file, case or location…" required>
        <button id="manaweyy-chat-send" type="submit" aria-label="Send message">
          <i data-lucide="arrow-up"></i>
        </button>
      </form>
      <p class="manaweyy-chat-note">File records only. This assistant cannot read physical documents.</p>
    </div>

    <button id="manaweyy-chat-toggle" class="manaweyy-chat-toggle" type="button" aria-expanded="false" aria-controls="manaweyy-chat-panel" aria-label="Open file assistant">
      <i data-lucide="message-circle"></i>
      <span>Assistant</span>
    </button>
  </section>

  <script src="assets/js/api.js"></script>
  <script src="assets/js/chatbot.js"></script>
  <script src="assets/js/app.js"></script>
</body>
</html>
