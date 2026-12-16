const state = {
  user: null,
  workspaces: [],
  pendingRequests: [],
  workspaceMode: 'list',
  workspace: null,
  role: null,
  page: 'dashboard',
  files: [],
  locations: [],
  movements: [],
  users: [],
  requests: [],
  scanMode: null,
  returnFileId: null,
  html5QrCode: null
};

let documentCameraStream = null;
let documentOcrWorker = null;
let documentCameraRequestId = 0;
let documentOcrGeneration = 0;
let tesseractLoadPromise = null;

const esc = (s) => (s ?? '').toString().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fmtDate = (iso) => iso ? new Date(iso.replace(' ', 'T')).toLocaleString() : '—';
const isAdmin = () => ['Owner', 'Admin'].includes(state.role);

function syncChatbotContext() {
  if (!window.ManaweyyChatbot) return;
  window.ManaweyyChatbot.setContext({
    user: state.user ? state.user.username : null,
    workspaceId: state.workspace ? state.workspace.workspace_id : null,
    workspaceName: state.workspace ? (state.workspace.workspace_display_name || state.workspace.workspace_name) : null
  });
}

function showToast(msg) {
  const t = document.getElementById('toast');
  document.getElementById('toast-msg').textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timeout);
  t._timeout = setTimeout(() => t.classList.add('hidden'), 2600);
}

function setLoading(message = 'Loading...') {
  const isAuthLoading = !state.user || !state.workspace;

  if (isAuthLoading) {
    setShellMode('auth');

    document.getElementById('main-content').innerHTML = `
      <div class="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 flex items-center justify-center p-4">
        <div class="text-center">
          <div class="w-12 h-12 border-4 border-slate-700 border-t-teal-500 rounded-full animate-spin mx-auto mb-4"></div>
          <p class="text-sm text-slate-300">${esc(message)}</p>
        </div>
      </div>`;
  } else {
    setShellMode('app');

    document.getElementById('main-content').innerHTML = `
      <div class="h-full flex items-center justify-center text-slate-500">
        <div class="text-center">
          <div class="w-10 h-10 border-4 border-slate-200 border-t-teal-600 rounded-full animate-spin mx-auto mb-3"></div>
          <p class="text-sm">${esc(message)}</p>
        </div>
      </div>`;
  }
}
function setShellMode(mode) {
  const sidebar = document.getElementById('sidebar');
  const mobileToggle = document.getElementById('mobile-toggle');
  const mainContent = document.getElementById('main-content');

  if (!sidebar || !mainContent) return;

  if (mode === 'auth') {
    sidebar.classList.add('hidden');

    if (mobileToggle) {
      mobileToggle.classList.add('hidden');
      mobileToggle.classList.remove('flex');
    }

    mainContent.classList.add('w-full');
    mainContent.classList.remove('flex-1');
  } else {
    sidebar.classList.remove('hidden');

    if (mobileToggle) {
      mobileToggle.classList.remove('hidden');
      mobileToggle.classList.add('flex');
    }

    mainContent.classList.remove('w-full');
    mainContent.classList.add('flex-1');
  }
}
function updateUserCard() {
  const name = document.getElementById('current-user-name');
  const role = document.getElementById('current-user-role');
  const avatar = document.getElementById('user-avatar');
  const adminNav = document.getElementById('admin-nav');
  const logoutBtn = document.getElementById('logout-sidebar-btn');
  const switchWorkspaceBtn = document.getElementById('switch-workspace-btn');
  const historyNav = document.querySelector('[data-page="history"]');

  if (!state.user) {
    if (name) name.textContent = 'Guest';
    if (role) role.textContent = 'Not logged in';
    if (avatar) avatar.textContent = '?';

    if (adminNav) adminNav.style.display = 'none';
    if (logoutBtn) logoutBtn.classList.add('hidden');
    if (switchWorkspaceBtn) switchWorkspaceBtn.classList.add('hidden');
    if (historyNav) historyNav.style.display = 'none';

    syncChatbotContext();

    return;
  }

  if (name) name.textContent = state.user.username;
  if (role) role.textContent = state.workspace ? `${state.role} · ${state.workspace.workspace_name}` : 'Choose workspace';
  if (avatar) avatar.textContent = state.user.username.substring(0,1).toUpperCase();

  if (adminNav) adminNav.style.display = isAdmin() ? '' : 'none';
  if (historyNav) historyNav.style.display = isAdmin() ? '' : 'none';
  if (logoutBtn) logoutBtn.classList.remove('hidden');

  if (switchWorkspaceBtn) {
    if (state.workspace) {
      switchWorkspaceBtn.classList.remove('hidden');
    } else {
      switchWorkspaceBtn.classList.add('hidden');
    }
  }

  syncChatbotContext();
}

function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('-translate-x-full');
}

function setActiveNav(page) {
  document.querySelectorAll('.sidebar-link').forEach(el => el.classList.remove('active'));
  const active = document.querySelector(`[data-page="${page}"]`);
  if (active) active.classList.add('active');
}

async function navigate(page) {
  if (!state.user) {
    renderAuth();
    return;
  }

  if (!state.workspace) {
    renderWorkspaceSelection();
    return;
  }

  if (['users', 'requests'].includes(page) && !isAdmin()) {
    showToast('Admin access only');
    return;
  }

  if (page === 'history' && !isAdmin()) {
    showToast('Open a file to view its history');
    state.page = 'files';
    setActiveNav('files');
    await renderFiles();
    return;
  }

  state.page = page;
  setActiveNav(page);
  stopScanner();
  await renderCurrentPage();

  if (window.innerWidth < 1024) {
    document.getElementById('sidebar').classList.add('-translate-x-full');
  }
}

async function init() {
  configureResponsiveSidebar();
  setLoading();

  try {
    const data = await AuthAPI.me();
    state.user = data.user;
    updateUserCard();

    if (!state.user) {
      renderAuth();
    } else {
      await loadWorkspacesAndRender();
    }
  } catch (e) {
    renderAuth();
  }

  lucide.createIcons();
}

function renderAuth() {
  setShellMode('auth');
  updateUserCard();

  document.getElementById('main-content').innerHTML = `
    <div class="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 flex items-center justify-center p-4">
      <div class="w-full max-w-md">
        <div class="bg-white rounded-2xl shadow-2xl p-8 fade-in">
          <div class="flex items-center gap-3 mb-2 justify-center">
            <div class="w-12 h-12 rounded-lg flex items-center justify-center text-white" style="background:var(--primary)">
              <i data-lucide="archive" class="w-6 h-6"></i>
            </div>
            <h1 class="text-2xl font-bold" style="color:var(--primary)">Manaweyy DOC</h1>
          </div>

          <p class="text-slate-500 text-center text-sm mb-8">Physical File Management System</p>

          <div id="auth-box">${loginForm()}</div>
        </div>

        <p class="text-center text-xs text-slate-400 mt-4">
          Manaweyy DOC v1.0
        </p>
      </div>
    </div>`;

  lucide.createIcons();
}

function loginForm() {
  return `
    <div class="space-y-4">
      <h2 class="text-lg font-bold mb-5">Login</h2>

      <div>
        <label class="text-xs font-medium text-slate-600 mb-1 block">Username / Email</label>
        <input 
          type="text" 
          id="login-username" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-200"
        >
      </div>

      <div>
        <label class="text-xs font-medium text-slate-600 mb-1 block">Password</label>
        <input 
          type="password" 
          id="login-password" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-200"
        >
      </div>

      <button 
        onclick="handleLogin()" 
        id="login-btn" 
        class="w-full py-2.5 text-white rounded-lg text-sm font-semibold" 
        style="background:var(--primary)"
      >
        Login
      </button>

      <div class="relative my-4">
        <div class="absolute inset-0 flex items-center">
          <div class="w-full border-t border-slate-200"></div>
        </div>
        <div class="relative flex justify-center text-xs">
          <span class="px-2 bg-white text-slate-500">or</span>
        </div>
      </div>

      <button 
        onclick="showRegister()" 
        class="w-full py-2.5 border-2 border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50"
      >
        Create Account
      </button>
    </div>`;
}

function registerForm() {
  return `
    <div class="space-y-4">
      <h2 class="text-lg font-bold mb-5">Create Account</h2>

      <div>
        <label class="text-xs font-medium text-slate-600 mb-1 block">Username</label>
        <input 
          type="text" 
          id="reg-username" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-200"
        >
      </div>

      <div>
        <label class="text-xs font-medium text-slate-600 mb-1 block">Email</label>
        <input 
          type="email" 
          id="reg-email" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-200"
        >
      </div>

      <div>
        <label class="text-xs font-medium text-slate-600 mb-1 block">Password</label>
        <input 
          type="password" 
          id="reg-password" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-purple-200"
        >
      </div>

      <button 
        onclick="handleRegister()" 
        id="reg-btn" 
        class="w-full py-2.5 text-white rounded-lg text-sm font-semibold" 
        style="background:var(--primary)"
      >
        Create Account
      </button>

      <button 
        onclick="showLogin()" 
        class="w-full py-2.5 border-2 border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50"
      >
        Back to Login
      </button>
    </div>`;
}

function showRegister() {
  document.getElementById('auth-box').innerHTML = registerForm();
}

function showLogin() {
  document.getElementById('auth-box').innerHTML = loginForm();
}

async function handleLogin() {
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  if (!username || !password) {
    showToast('Fill username and password');
    return;
  }

  const btn = document.getElementById('login-btn');
  btn.disabled = true;
  btn.textContent = 'Logging in...';

  try {
    await AuthAPI.login(username, password);
    const me = await AuthAPI.me();
    state.user = me.user;
    showToast('Welcome back');
    await loadWorkspacesAndRender();
  } catch (e) {
    showToast(e.message);
    btn.disabled = false;
    btn.textContent = 'Login';
  }
}

async function handleRegister() {
  const username = document.getElementById('reg-username').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;

  if (!username || !email || !password) {
    showToast('Fill all fields');
    return;
  }

  const btn = document.getElementById('reg-btn');
  btn.disabled = true;
  btn.textContent = 'Creating...';

  try {
    await AuthAPI.register(username, email, password);
    showToast('Account created. Please login.');
    showLogin();
  } catch (e) {
    showToast(e.message);
    btn.disabled = false;
    btn.textContent = 'Create Account';
  }
}

async function logout() {
  try {
    await AuthAPI.logout();
  } catch (e) {}

  Object.assign(state, {
    user: null,
    workspace: null,
    role: null,
    page: 'dashboard',
    files: [],
    locations: [],
    movements: [],
    users: [],
    requests: []
  });

  showToast('Logged out');
  renderAuth();
}

async function switchWorkspace() {
  stopScanner();

  state.workspace = null;
  state.role = null;
  state.page = 'dashboard';
  state.files = [];
  state.locations = [];
  state.movements = [];
  state.users = [];
  state.requests = [];
  state.workspaceMode = 'list';

  setActiveNav('dashboard');
  updateUserCard();
  setLoading('Loading workspaces...');

  try {
    const data = await WorkspaceAPI.list();

    state.workspaces = (data && data.workspaces) ? data.workspaces : [];
    state.pendingRequests = (data && data.pending_requests) ? data.pending_requests : [];

    renderWorkspaceSelection('list');
    showToast('Choose workspace');
  } catch (e) {
    showToast(e.message || 'Unable to load workspaces');
    renderWorkspaceSelection('list');
  }
}

async function loadWorkspacesAndRender() {
  setLoading('Loading workspaces...');

  try {
    const data = await WorkspaceAPI.list();

    state.workspaces = (data && data.workspaces) ? data.workspaces : [];
    state.pendingRequests = (data && data.pending_requests) ? data.pending_requests : [];

    const activeWorkspaces = state.workspaces.filter(w => w.workspace_status !== 'PendingDeletion');

    if (activeWorkspaces.length === 1) {
      await selectWorkspace(activeWorkspaces[0].workspace_id, false);
    } else if (activeWorkspaces.length > 1) {
      renderWorkspaceSelection('list');
    } else {
      renderWorkspaceSelection('join');
    }
  } catch (e) {
    console.error('Workspace loading error:', e);

    document.getElementById('main-content').innerHTML = `
      <div class="min-h-screen w-full bg-slate-50 flex items-center justify-center p-4">
        <div class="bg-white border border-red-200 rounded-2xl shadow-xl p-6 max-w-lg w-full">
          <div class="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
            <i data-lucide="alert-triangle" class="w-6 h-6 text-red-600"></i>
          </div>

          <h2 class="text-lg font-bold text-center mb-2 text-red-700">
            Failed to load workspaces
          </h2>

          <p class="text-sm text-slate-600 text-center mb-4">
            ${esc(e.message || 'Unknown error')}
          </p>

          <button onclick="loadWorkspacesAndRender()" class="w-full py-2.5 text-white rounded-lg text-sm font-semibold mb-2" style="background:var(--primary)">
            Try Again
          </button>

          <button onclick="logout()" class="w-full py-2.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">
            Logout
          </button>
        </div>
      </div>
    `;

    lucide.createIcons();
  }
}

function showWorkspaceMode(mode) {
  state.workspaceMode = mode;
  renderWorkspaceSelection(mode);
}

function renderWorkspaceSelection(mode = null) {
  setShellMode('auth');

  state.workspace = null;
  state.role = null;
  updateUserCard();

  const activeWorkspaces = state.workspaces.filter(w => w.workspace_status !== 'PendingDeletion');
  const hasWorkspaces = activeWorkspaces.length > 0;

  let currentMode = mode || state.workspaceMode || (hasWorkspaces ? 'list' : 'join');

  if (!hasWorkspaces && currentMode === 'list') {
    currentMode = 'join';
  }

  state.workspaceMode = currentMode;

  const pending = state.pendingRequests.length ? `
    <div class="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
      <p class="text-xs font-semibold text-blue-900 mb-2">Pending Requests</p>
      ${state.pendingRequests.map(r => {
        const displayName = r.workspace_display_name || `${r.workspace_name} #${r.workspace_code || '0000'}`;
        return `<p class="text-xs text-blue-800">${esc(displayName)} · awaiting approval</p>`;
      }).join('')}
    </div>` : '';

  const workspaceList = activeWorkspaces.map(w => {
    const displayName = w.workspace_display_name || `${w.workspace_name} #${w.workspace_code || '0000'}`;

    return `
      <button 
        onclick="selectWorkspace(${w.workspace_id})" 
        class="w-full p-3 text-left border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-teal-300 transition-colors"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-medium truncate">${esc(displayName)}</p>
            <p class="text-xs text-slate-400">${esc(w.role)} ${w.is_creator == 1 ? '· Owner-created' : ''}</p>
          </div>
          <i data-lucide="arrow-right" class="w-4 h-4 text-slate-400 shrink-0"></i>
        </div>
      </button>`;
  }).join('');

  const listPanel = `
    <div>
      <h2 class="text-lg font-bold mb-1">My Workspaces</h2>
      <p class="text-sm text-slate-500 mb-5">Choose one workspace to continue.</p>

      ${pending}

      <div class="space-y-2 mb-6 max-h-72 overflow-auto">
        ${workspaceList || '<p class="text-slate-400 text-xs text-center py-4">No active workspace found.</p>'}
      </div>

      <button 
        onclick="showWorkspaceMode('join')" 
        class="w-full py-2.5 text-white rounded-lg text-sm font-semibold mb-2" 
        style="background:var(--primary)"
      >
        Join Other Workspace
      </button>

      <button 
        onclick="showWorkspaceMode('create')" 
        class="w-full py-2.5 border-2 border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50"
      >
        Create New Workspace
      </button>
    </div>`;

  const joinPanel = `
    <div>
      <h2 class="text-lg font-bold mb-1">Join Workspace</h2>
      <p class="text-sm text-slate-500 mb-5">
        Enter the workspace name and 4-digit code given by the owner/admin.
      </p>

      ${pending}

      <div class="space-y-2 mb-5">
        <input 
          id="join-workspace-name" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm" 
          placeholder="Workspace name"
        >

        <input 
          id="join-workspace-code" 
          maxlength="4"
          inputmode="numeric"
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm font-mono tracking-widest" 
          placeholder="4-digit code e.g. 4821"
        >

        <button onclick="requestJoinWorkspace()" class="w-full py-2.5 text-white rounded-lg text-sm font-semibold" style="background:var(--primary)">
          Request to Join
        </button>
      </div>

      <button 
        onclick="showWorkspaceMode('create')" 
        class="w-full py-2.5 border-2 border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50 mb-2"
      >
        Create New Workspace
      </button>

      ${hasWorkspaces ? `
        <button onclick="showWorkspaceMode('list')" class="w-full py-2 text-sm text-slate-500 hover:text-slate-700">
          Back to My Workspaces
        </button>
      ` : ''}
    </div>`;

  const createPanel = `
    <div>
      <h2 class="text-lg font-bold mb-1">Create Workspace</h2>
      <p class="text-sm text-slate-500 mb-5">
        Create a new workspace. A unique 4-digit code will be generated automatically.
      </p>

      <div class="space-y-2 mb-5">
        <input 
          id="new-workspace-name" 
          class="w-full px-4 py-2.5 border border-slate-200 rounded-lg text-sm" 
          placeholder="Workspace name"
        >

        <button onclick="createWorkspace()" class="w-full py-2.5 text-white rounded-lg text-sm font-semibold" style="background:var(--primary)">
          Create Workspace
        </button>
      </div>

      <button 
        onclick="showWorkspaceMode('join')" 
        class="w-full py-2.5 border-2 border-slate-200 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-50 mb-2"
      >
        Join Other Workspace
      </button>

      ${hasWorkspaces ? `
        <button onclick="showWorkspaceMode('list')" class="w-full py-2 text-sm text-slate-500 hover:text-slate-700">
          Back to My Workspaces
        </button>
      ` : ''}
    </div>`;

  const panel = currentMode === 'create'
    ? createPanel
    : currentMode === 'list'
      ? listPanel
      : joinPanel;

  document.getElementById('main-content').innerHTML = `
    <div class="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 flex items-center justify-center p-4">
      <div class="w-full max-w-md">
        <div class="bg-white rounded-2xl shadow-2xl p-8 fade-in">
          <div class="flex items-center gap-3 mb-2 justify-center">
            <div class="w-12 h-12 rounded-lg flex items-center justify-center text-white" style="background:var(--primary)">
              <i data-lucide="briefcase" class="w-6 h-6"></i>
            </div>
            <h1 class="text-2xl font-bold" style="color:var(--primary)">Workspaces</h1>
          </div>

          <p class="text-slate-500 text-center text-sm mb-6">Welcome, <b>${esc(state.user.username)}</b></p>

          ${panel}

          <button onclick="logout()" class="mt-5 w-full py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50 flex items-center justify-center gap-2">
            <i data-lucide="log-out" class="w-4 h-4"></i> Logout
          </button>
        </div>

        <p class="text-center text-xs text-slate-400 mt-4">
          Manaweyy DOC v1.0
        </p>
      </div>
    </div>`;

  lucide.createIcons();
}

async function selectWorkspace(workspaceId, show = true) {
  const ws = state.workspaces.find(w => Number(w.workspace_id) === Number(workspaceId));

  if (!ws) return;

  if (ws.workspace_status === 'PendingDeletion') {
    showToast('This workspace is scheduled for deletion. Reopen it first.');
    return;
  }

  state.workspace = ws;
  state.role = ws.role;
  state.page = 'dashboard';

  setActiveNav('dashboard');
  updateUserCard();

  if (show) {
    const displayName = ws.workspace_display_name || `${ws.workspace_name} #${ws.workspace_code || '0000'}`;
    showToast(`Workspace: ${displayName}`);
  }

  await renderCurrentPage();
}

async function createWorkspace() {
  const name = document.getElementById('new-workspace-name').value.trim();

  if (!name) {
    showToast('Enter workspace name');
    return;
  }

  try {
    const result = await WorkspaceAPI.create(name);

    if (result.workspace && result.workspace.workspace_display_name) {
      showToast(`Workspace created: ${result.workspace.workspace_display_name}`);
    } else {
      showToast('Workspace created');
    }

    await loadWorkspacesAndRender();
  } catch (e) {
    showToast(e.message);
  }
}

async function requestJoinWorkspace() {
  const name = document.getElementById('join-workspace-name').value.trim();
  const code = document.getElementById('join-workspace-code').value.trim();

  if (!name) {
    showToast('Enter workspace name');
    return;
  }

  if (!code || code.length !== 4 || !/^\d{4}$/.test(code)) {
    showToast('Enter valid 4-digit workspace code');
    return;
  }

  try {
    await JoinAPI.request(name, code);
    showToast('Request sent');
    await loadWorkspacesAndRender();
  } catch (e) {
    showToast(e.message);
  }
}

async function renderCurrentPage() {
  setShellMode('app');
  updateUserCard();

  switch (state.page) {
    case 'dashboard':
      return renderDashboard();

    case 'files':
      return renderFiles();

    case 'locations':
      return renderLocations();

    case 'scan':
      return renderScan();

    case 'history':
      if (!isAdmin()) {
        showToast('Open a file to view its history');
        state.page = 'files';
        setActiveNav('files');
        return renderFiles();
      }
      return renderHistory();

    case 'users':
      return renderUsers();

    case 'requests':
      return renderJoinRequests();

    default:
      return renderDashboard();
  }
}

function pageHeader(title, actionHtml = '') {
  return `
    <div class="flex items-center justify-between mb-6 flex-wrap gap-3">
      <h2 class="text-xl font-bold">${esc(title)}</h2>
      ${actionHtml}
    </div>`;
}

function statCard(label, value, icon, color) {
  return `
    <div class="bg-white rounded-xl border border-slate-200 p-4 card-hover">
      <div class="w-9 h-9 rounded-lg flex items-center justify-center text-white mb-2" style="background:${color}">
        <i data-lucide="${icon}" class="w-4 h-4"></i>
      </div>
      <p class="text-2xl font-bold font-mono">${value ?? 0}</p>
      <p class="text-xs text-slate-500 mt-0.5">${label}</p>
    </div>`;
}

async function renderDashboard() {
  setLoading('Loading dashboard...');

  try {
    const data = await DashboardAPI.get(state.workspace.workspace_id);
    const c = data.counts || {};
    const recent = data.recent || [];

    const quickActions = `
      <div class="bg-white rounded-xl border border-slate-200 p-5">
        <h3 class="font-semibold mb-4 flex items-center gap-2">
          <i data-lucide="zap" class="w-4 h-4"></i> Quick Actions
        </h3>

        <div class="grid grid-cols-2 gap-3">
          <button onclick="navigate('files').then(()=>openAddFileModal())" class="text-white rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center" style="background:var(--primary)">
            <i data-lucide="plus" class="w-4 h-4"></i> Add File
          </button>

          <button onclick="navigate('scan')" class="text-white rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center" style="background:var(--secondary)">
            <i data-lucide="scan" class="w-4 h-4"></i> Scan QR
          </button>

          <button onclick="navigate('files')" class="bg-slate-100 hover:bg-slate-200 rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center">
            <i data-lucide="folder-open" class="w-4 h-4"></i> Files
          </button>

          <button onclick="switchWorkspace()" class="bg-slate-100 hover:bg-slate-200 rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center">
            <i data-lucide="briefcase" class="w-4 h-4"></i> Switch
          </button>

          ${isAdmin() ? `
            <button onclick="navigate('locations').then(()=>openAddLocationModal())" class="bg-slate-100 hover:bg-slate-200 rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center">
              <i data-lucide="map-pin" class="w-4 h-4"></i> Add Location
            </button>

            <button onclick="navigate('history')" class="bg-slate-100 hover:bg-slate-200 rounded-lg p-3 text-sm font-medium flex items-center gap-2 justify-center">
              <i data-lucide="clock" class="w-4 h-4"></i> View Log
            </button>
          ` : ''}
        </div>
      </div>`;

    if (!isAdmin()) {
      document.getElementById('main-content').innerHTML = `
        <div class="p-6 lg:p-8 fade-in">
          <div class="mb-6">
            <h2 class="text-2xl font-bold">Welcome, ${esc(state.user.username)}</h2>
            <p class="text-slate-500 text-sm mt-1">${esc(state.workspace.workspace_name)} quick actions</p>
          </div>

          <div class="max-w-2xl">
            ${quickActions}
          </div>
        </div>`;

      lucide.createIcons();
      return;
    }

    document.getElementById('main-content').innerHTML = `
      <div class="p-6 lg:p-8 fade-in">
        <div class="mb-6 flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 class="text-2xl font-bold">Welcome back, ${esc(state.user.username)}</h2>
            <p class="text-slate-500 text-sm mt-1">${esc(state.workspace.workspace_name)} overview</p>
          </div>

          <button onclick="switchWorkspace()" class="px-4 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50 flex items-center gap-2">
            <i data-lucide="briefcase" class="w-4 h-4"></i> Switch Workspace
          </button>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
          ${statCard('Total Files', c.total_files, 'file-text', 'var(--primary)')}
          ${statCard('Available', c.available, 'check-circle', '#059669')}
          ${statCard('Borrowed', c.borrowed, 'arrow-up-right', '#d97706')}
          ${statCard('Missing', c.missing, 'alert-triangle', '#dc2626')}
          ${statCard('Locations', c.locations, 'map-pin', 'var(--secondary)')}
        </div>

        <div class="grid lg:grid-cols-2 gap-6">
          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <h3 class="font-semibold mb-4 flex items-center gap-2">
              <i data-lucide="activity" class="w-4 h-4"></i> Recent Activity
            </h3>
            ${recent.length ? `<div class="space-y-3">${recent.map(m => activityRow(m)).join('')}</div>` : '<p class="text-slate-400 text-sm">No activity yet</p>'}
          </div>

          ${quickActions}
        </div>
      </div>`;
  } catch (e) {
    errorPage(e.message);
  }

  lucide.createIcons();
}

function activityRow(m) {
  const icon = m.action === 'Borrow' ? 'arrow-up-right' : m.action === 'Return' ? 'arrow-down-left' : 'move';
  const color = m.action === 'Borrow' ? '#d97706' : m.action === 'Return' ? '#059669' : '#0f766e';

  return `
    <div class="flex items-center gap-3 text-sm">
      <div class="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs" style="background:${color}">
        <i data-lucide="${icon}" class="w-3.5 h-3.5"></i>
      </div>
      <div class="flex-1 min-w-0">
        <p class="font-medium truncate">${esc(m.action)}: ${esc(m.file_name)}</p>
        <p class="text-slate-400 text-xs">${esc(m.action_by_username || 'Unknown')} · ${fmtDate(m.created_at)}</p>
      </div>
    </div>`;
}

async function loadFilesAndLocations() {
  const [files, locations] = await Promise.all([
    FileAPI.list(state.workspace.workspace_id),
    LocationAPI.list(state.workspace.workspace_id)
  ]);

  state.files = files.files || [];
  state.locations = locations.locations || [];
}

window.openAssistantFile = async function (fileId, workspaceId) {
  if (!state.workspace || String(state.workspace.workspace_id) !== String(workspaceId)) {
    showToast('Select the original workspace to open this file');
    return false;
  }
  try {
    await loadFilesAndLocations();
    if (!state.workspace || String(state.workspace.workspace_id) !== String(workspaceId)) return false;
    if (!state.files.some((file) => Number(file.file_id) === Number(fileId))) {
      showToast('File not found in this workspace');
      return false;
    }
    await openFileInfo(fileId);
    return true;
  } catch (_) {
    showToast('Could not load file details');
    return false;
  }
};

async function renderFiles() {
  setLoading('Loading files...');

  try {
    await loadFilesAndLocations();

    const action = `
      <button onclick="openAddFileModal()" class="text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2" style="background:var(--primary)">
        <i data-lucide="plus" class="w-4 h-4"></i> Add File
      </button>`;

    document.getElementById('main-content').innerHTML = `
      <div class="p-6 lg:p-8 fade-in">
        ${pageHeader('Files', action)}

        <div class="flex gap-3 mb-5 flex-wrap">
          <div class="flex-1 min-w-[200px] relative">
            <i data-lucide="search" class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
            <input id="file-search" oninput="filterFiles()" placeholder="Search file, matter, client ref or case no..." class="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-200">
          </div>

          <select id="file-status-filter" onchange="filterFiles()" class="border border-slate-200 rounded-lg px-3 py-2 text-sm">
            <option value="">All Status</option>
            <option>Available</option>
            <option>Borrowed</option>
            <option>Missing</option>
          </select>

          <select id="file-location-filter" onchange="filterFiles()" class="border border-slate-200 rounded-lg px-3 py-2 text-sm">
            <option value="">All Locations</option>
            ${state.locations.map(l => `<option value="${l.location_id}">${esc(l.location_name)}</option>`).join('')}
          </select>
        </div>

        <div id="files-grid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          ${state.files.length ? state.files.map(fileCard).join('') : emptyBox('inbox', 'No files yet. Add your first file!')}
        </div>
      </div>`;
  } catch (e) {
    errorPage(e.message);
  }

  lucide.createIcons();
}

function fileCard(f) {
  const emoji = ['📁','📂','📄','📋','📑','🗂️'][Math.abs(hashCode(f.file_name || '')) % 6];
  const searchable = [
    f.file_name, f.description, f.firm_matter_id, f.matter_code, f.client_reference, f.court_case_number, f.case_name, f.court_name,
    f.filing_date, f.nature_of_suit, f.document_type, f.tags, f.status,
    f.location_name, f.borrowed_by_username
  ].filter(Boolean).join(' ').toLowerCase();

  return `
    <div class="bg-white rounded-xl border border-slate-200 card-hover overflow-hidden file-card" data-name="${esc((f.file_name || '').toLowerCase())}" data-search="${esc(searchable)}" data-status="${esc(f.status)}" data-location="${esc(f.location_id || '')}">
      <div class="h-28 bg-gradient-to-br from-slate-100 to-slate-50 flex items-center justify-center text-4xl">${emoji}</div>

      <div class="p-4">
        <div class="flex items-start justify-between gap-2 mb-1">
          <h4 class="font-semibold text-sm truncate flex-1">${esc(f.file_name)}</h4>
          <span class="badge status-${esc(f.status)}">${esc(f.status)}</span>
        </div>

        <p class="text-xs text-slate-500 truncate mb-1">${esc(f.description || 'No description')}</p>

        ${f.case_name ? `<p class="text-xs text-slate-600 truncate mb-1">${esc(f.case_name)}</p>` : ''}
        ${(f.firm_matter_id || f.matter_code || f.document_type) ? `<p class="text-[10px] text-slate-500 truncate mb-1">${f.firm_matter_id ? `Firm matter: ${esc(f.firm_matter_id)}` : (f.matter_code ? `Recorded ref: ${esc(f.matter_code)}` : '')}${(f.firm_matter_id || f.matter_code) && f.document_type ? ' · ' : ''}${f.document_type ? esc(f.document_type) : ''}</p>` : ''}

        ${f.status === 'Borrowed' ? `<p class="text-xs text-amber-600 font-medium mb-1">📌 ${esc(f.borrowed_by_username || 'Unknown')}</p>` : ''}

        <p class="text-[10px] text-slate-400 flex items-center gap-1 mb-3">
          <i data-lucide="map-pin" class="w-3 h-3"></i> ${esc(f.location_name || 'Unassigned')}
        </p>

        <div class="grid grid-cols-3 gap-1.5">
          <button onclick="openFileInfo(${f.file_id})" class="text-xs py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-1">
            <i data-lucide="info" class="w-3 h-3"></i> Info
          </button>

          <button onclick="showFileQR(${f.file_id})" class="text-xs py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-1">
            <i data-lucide="printer" class="w-3 h-3"></i> Print QR
          </button>

          <button onclick="openEditFileModal(${f.file_id})" class="text-xs py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center gap-1">
            <i data-lucide="edit" class="w-3 h-3"></i> Edit
          </button>
        </div>

        ${isAdmin() ? `
          <button onclick="confirmDeleteFile(${f.file_id})" class="mt-2 w-full text-xs py-1.5 rounded-lg border border-red-200 text-red-500 hover:bg-red-50 flex items-center justify-center gap-1">
            <i data-lucide="trash-2" class="w-3 h-3"></i> Delete
          </button>
        ` : ''}
      </div>
    </div>`;
}

function filterFiles() {
  const search = (document.getElementById('file-search')?.value || '').toLowerCase();
  const status = document.getElementById('file-status-filter')?.value || '';
  const location = document.getElementById('file-location-filter')?.value || '';

  document.querySelectorAll('.file-card').forEach(card => {
    const show =
      (!search || (card.dataset.search || card.dataset.name || '').includes(search)) &&
      (!status || card.dataset.status === status) &&
      (!location || card.dataset.location === location);

    card.style.display = show ? '' : 'none';
  });
}

function fileMetadataFields(prefix, file = {}) {
  const fields = [
    ['firm-matter-id', 'Firm matter ID', file.firm_matter_id || '', 'e.g. MAT-2026-014'],
    ['client-reference', 'Client reference', file.client_reference || '', 'e.g. CL-0068'],
    ['court-case-number', 'Court case / docket no.', file.court_case_number || '', 'e.g. 1:24-cv-00123'],
    ['case-name', 'Matter / case title', file.case_name || '', 'Case title or party names'],
    ['court-name', 'Court / tribunal', file.court_name || '', 'Court or tribunal name'],
    ['filing-date', 'Case filing date', file.filing_date || '', ''],
    ['nature-of-suit', 'Practice area / case type', file.nature_of_suit || '', 'e.g. Civil, Employment, Family'],
    ['document-type', 'Document type', file.document_type || '', 'e.g. Affidavit, Pleading, Court Order'],
    ['tags', 'Search tags', file.tags || '', 'Separate tags with commas']
  ];

  return `
    <section class="border-t border-slate-200 pt-4">
      <div class="mb-3">
        <h4 class="text-sm font-semibold text-slate-800">Law firm matter details</h4>
        <p class="text-xs text-slate-500 mt-1">Scan a page for case and document details. Add the firm's client and matter references, then review all suggestions.</p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${fields.map(([key, label, value, placeholder]) => {
          const inputType = key === 'filing-date' ? 'date' : 'text';
          const fullWidth = key === 'tags' ? 'sm:col-span-2' : '';
          return `
            <label class="block ${fullWidth}">
              <span class="text-xs font-medium text-slate-600 mb-1 block">${label}</span>
              <input id="${prefix}-${key}" type="${inputType}" value="${esc(value)}" placeholder="${esc(placeholder)}" class="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-200">
            </label>`;
        }).join('')}
      </div>
    </section>`;
}

function fileMetadataFormValues(prefix) {
  const values = {};
  const fields = {
    firm_matter_id: 'firm-matter-id',
    client_reference: 'client-reference',
    court_case_number: 'court-case-number',
    case_name: 'case-name',
    court_name: 'court-name',
    filing_date: 'filing-date',
    nature_of_suit: 'nature-of-suit',
    document_type: 'document-type',
    tags: 'tags'
  };

  for (const [key, suffix] of Object.entries(fields)) {
    values[key] = document.getElementById(`${prefix}-${suffix}`)?.value.trim() || '';
  }

  return values;
}

function stopDocumentCamera() {
  documentCameraRequestId++;
  stopCameraStreamOnly();
  const dialog = document.getElementById('af-camera-panel');
  if (dialog?.open) dialog.close();
}

function stopDocumentOcrWorker() {
  documentOcrGeneration++;
  if (!documentOcrWorker) return;
  const worker = documentOcrWorker;
  documentOcrWorker = null;
  worker.terminate().catch(() => {});
}

function loadTesseractLibrary() {
  if (window.Tesseract?.createWorker) return Promise.resolve();
  if (tesseractLoadPromise) return tesseractLoadPromise;

  tesseractLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.async = true;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      tesseractLoadPromise = null;
      reject(new Error('Could not load OCR support. Check the internet connection and retry.'));
    };
    document.head.appendChild(script);
  });

  return tesseractLoadPromise;
}

async function startDocumentCamera() {
  const dialog = document.getElementById('af-camera-panel');
  const video = document.getElementById('af-camera-video');
  const status = document.getElementById('af-camera-status');
  const captureButton = document.getElementById('af-capture-document');
  if (!dialog || !video || !status || !captureButton) return;

  stopDocumentCamera();
  if (!dialog.open) dialog.showModal();
  status.textContent = 'Connecting to the camera...';
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Camera access needs HTTPS or localhost in a supported browser.';
    return;
  }

  const requestId = ++documentCameraRequestId;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } }, audio: false
    });
    if (requestId !== documentCameraRequestId || !dialog.open || !document.body.contains(video)) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    documentCameraStream = stream;
    video.srcObject = stream;
    await video.play();
    if (requestId !== documentCameraRequestId || !dialog.open) return;
    captureButton.disabled = false;
    status.textContent = 'Fit the page in the camera view, then tap Snap.';
  } catch (error) {
    if (requestId !== documentCameraRequestId || !dialog.open) return;
    stopCameraStreamOnly();
    const denied = error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError';
    status.textContent = denied
      ? 'Camera permission was denied. Allow camera access in browser settings, then retry.'
      : 'Could not open the camera. Check that a camera is connected and retry.';
  }
}

function stopCameraStreamOnly() {
  if (documentCameraStream) {
    documentCameraStream.getTracks().forEach(track => track.stop());
    documentCameraStream = null;
  }
  const video = document.getElementById('af-camera-video');
  if (video) video.srcObject = null;
  const button = document.getElementById('af-capture-document');
  if (button) button.disabled = true;
}

function openNativeDocumentCamera() {
  document.getElementById('af-native-camera')?.click();
}

function beginDocumentOcr() {
  const status = document.getElementById('af-ocr-status');
  if (!status) return null;
  document.getElementById('af-scan-feedback')?.classList.remove('hidden');
  document.getElementById('af-ocr-review')?.classList.add('hidden');
  status.dataset.requestId = String(Number(status.dataset.requestId || 0) + 1);
  const applyButton = document.getElementById('af-apply-ocr');
  if (applyButton) applyButton.disabled = false;
  stopDocumentOcrWorker();
  return { status, generation: documentOcrGeneration };
}

async function readDocumentPhoto(input, prefix = 'af') {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const job = beginDocumentOcr();
  if (!job) return;
  job.status.textContent = 'Opening the full-resolution photo...';
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Could not open this image. Try a JPEG or PNG photo.'));
      image.src = url;
    });
    if (job.generation !== documentOcrGeneration || !document.body.contains(job.status)) return;
    const scale = Math.min(1, 3600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not prepare the photo for text recognition.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    await processDocumentCanvas(canvas, prefix, job);
  } catch (error) {
    if (job.generation === documentOcrGeneration && document.body.contains(job.status)) {
      job.status.textContent = error.message || 'Could not read this photo.';
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function captureDocumentAndSuggestMetadata(prefix = 'af') {
  const video = document.getElementById('af-camera-video');
  const status = document.getElementById('af-ocr-status');
  if (!video?.videoWidth || !documentCameraStream || !status) return;
  const canvas = document.createElement('canvas');
  const scale = Math.min(2, 2000 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  stopDocumentCamera();
  const job = beginDocumentOcr();
  if (job) await processDocumentCanvas(canvas, prefix, job);
}

async function processDocumentCanvas(canvas, prefix, job) {
  const { status, generation: ocrGeneration } = job;
  try {
    status.textContent = 'Loading local text recognition…';
    await loadTesseractLibrary();
    if (ocrGeneration !== documentOcrGeneration || !document.body.contains(status)) return;
    if (!window.Tesseract?.createWorker) throw new Error('OCR support did not start correctly. Retry the scan.');
    if (!documentOcrWorker) {
      const worker = await window.Tesseract.createWorker('eng', 1, {
        logger: message => {
          if (ocrGeneration !== documentOcrGeneration || !document.body.contains(status)) return;
          if (message.status === 'recognizing text') {
            status.textContent = `Reading page… ${Math.round(message.progress * 100)}%`;
          } else if (message.status) {
            status.textContent = 'Preparing local text recognition…';
          }
        }
      });
      if (ocrGeneration !== documentOcrGeneration || !document.body.contains(status)) {
        await worker.terminate();
        return;
      }
      documentOcrWorker = worker;
    }

    const result = await documentOcrWorker.recognize(canvas);
    if (ocrGeneration !== documentOcrGeneration || !document.body.contains(status)) return;
    const recognizedText = result.data.text || '';
    if (recognizedText.trim().length < 12) {
      status.textContent = 'Not enough text was clear to read. Retake the page with better light and focus.';
      return;
    }

    const review = document.getElementById('af-ocr-review');
    const recognizedInput = document.getElementById('af-ocr-text');
    if (review && recognizedInput) {
      recognizedInput.value = recognizedText;
      review.classList.remove('hidden');
    }
    await applyDocumentMetadata(recognizedText, prefix);
  } catch (error) {
    if (ocrGeneration === documentOcrGeneration && document.body.contains(status)) {
      status.textContent = error.message || 'Could not read text from this image.';
    }
  }
}

async function applyDocumentMetadata(rawText, prefix = 'af') {
  const status = document.getElementById('af-ocr-status');
  if (!status) return;
  const text = rawText.trim();
  if (!text || new TextEncoder().encode(text).length > 16000) {
    status.textContent = 'Enter recognized text under 16,000 bytes and try again.';
    return;
  }
  const workspaceId = Number(state.workspace?.workspace_id);
  if (!workspaceId) {
    status.textContent = 'Choose a workspace before scanning.';
    return;
  }
  const requestId = String(Number(status.dataset.requestId || 0) + 1);
  status.dataset.requestId = requestId;
  const button = document.getElementById('af-apply-ocr');
  if (button) button.disabled = true;
  status.textContent = 'Sending recognized text to DeepSeek for metadata suggestions...';

  try {
    const result = await MetadataAPI.suggest(workspaceId, text);
    if (!document.body.contains(status) || status.dataset.requestId !== requestId ||
        Number(state.workspace?.workspace_id) !== workspaceId) return;
    const metadata = result.metadata || {};
    const fields = {
      firm_matter_id: 'firm-matter-id', client_reference: 'client-reference',
      court_case_number: 'court-case-number', case_name: 'case-name', court_name: 'court-name',
      filing_date: 'filing-date', nature_of_suit: 'nature-of-suit', document_type: 'document-type', tags: 'tags'
    };
    let filled = 0;
    const setSuggestion = (input, value) => {
      if (!input) return;
      if (input.value.trim() && input.value !== input.dataset.aiSuggestion) return;
      if (typeof value !== 'string' || !value.trim()) {
        if (input.dataset.aiSuggestion === input.value) {
          input.value = '';
          delete input.dataset.aiSuggestion;
        }
        return;
      }
      input.value = value;
      input.dataset.aiSuggestion = input.value;
      filled++;
    };
    for (const [key, suffix] of Object.entries(fields)) {
      setSuggestion(document.getElementById(prefix + '-' + suffix), metadata[key]);
    }
    const baseName = [metadata.firm_matter_id || metadata.court_case_number || metadata.case_name, metadata.document_type]
      .filter(Boolean).join('_').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 190);
    setSuggestion(document.getElementById(prefix + '-name'), baseName);
    status.textContent = filled
      ? 'AI suggestions added. Review the fields before saving. Your own edits were kept.'
      : 'AI found no new fields to fill. Review the recognized text or enter details manually.';
  } catch (error) {
    if (document.body.contains(status) && status.dataset.requestId === requestId) {
      status.textContent = (error.message || 'AI metadata extraction failed.') + ' Review the text and retry.';
    }
  } finally {
    if (button && status.dataset.requestId === requestId) button.disabled = false;
  }
}

function fileMetadataScanPanel() {
  return `
    <input type="file" id="af-native-camera" accept="image/*" capture="environment" class="hidden"
      onchange="readDocumentPhoto(this, 'af')">
    <input type="file" id="af-photo-picker" accept="image/*" class="hidden"
      onchange="readDocumentPhoto(this, 'af')">
    <dialog id="af-camera-panel" class="document-camera" aria-labelledby="af-camera-title"
      oncancel="event.preventDefault(); stopDocumentCamera()">
      <div class="document-camera__header">
        <h3 id="af-camera-title">Scan document</h3>
        <button type="button" onclick="stopDocumentCamera()">Cancel</button>
      </div>
      <div class="document-camera__view">
        <video id="af-camera-video" autoplay muted playsinline aria-label="Document camera preview"></video>
      </div>
      <div class="document-camera__controls">
        <p id="af-camera-status" role="status" aria-live="polite"></p>
        <p class="document-camera__notice">The image stays in this browser. Recognized text is sent to DeepSeek for metadata suggestions.</p>
        <div class="document-camera__buttons">
          <button type="button" onclick="startDocumentCamera()">Retry camera</button>
          <button type="button" id="af-capture-document" class="document-camera__snap"
            onclick="captureDocumentAndSuggestMetadata('af')" disabled>Snap</button>
        </div>
      </div>
    </dialog>
    <section id="af-scan-feedback" class="hidden border border-slate-200 rounded-xl p-3 bg-slate-50">
      <p id="af-ocr-status" class="min-h-5 text-xs text-slate-600" role="status" aria-live="polite"></p>
      <div id="af-ocr-review" class="hidden mt-3">
        <label for="af-ocr-text" class="block text-xs font-medium text-slate-700 mb-1">Recognized text (review and correct if needed)</label>
        <textarea id="af-ocr-text" rows="6" class="w-full rounded-lg border border-slate-300 p-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-200"></textarea>
        <button type="button" id="af-apply-ocr" onclick="applyDocumentMetadata(document.getElementById('af-ocr-text').value, 'af')" class="mt-2 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-medium hover:bg-slate-100">Send corrected text to AI</button>
      </div>
    </section>`;
}

async function openAddFileModal() {
  if (!state.locations.length) {
    try {
      const l = await LocationAPI.list(state.workspace.workspace_id);
      state.locations = l.locations || [];
    } catch (e) {}
  }

  openModal(`
    <div class="p-6">
      <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-bold">Add New File</h3>
          <p class="text-xs text-slate-500 mt-1">Record firm references, court details and the physical file location.</p>
        </div>
        <button type="button" onclick="openNativeDocumentCamera()" class="min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50 flex items-center gap-2">
          <i data-lucide="camera" class="w-4 h-4"></i> Scan page
        </button>
      </div>

      <div class="flex flex-wrap gap-2 mb-2">
        <button type="button" onclick="document.getElementById('af-photo-picker').click()"
          class="min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white text-sm hover:bg-slate-50">Choose photo</button>
        <button type="button" onclick="startDocumentCamera()"
          class="min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white text-sm hover:bg-slate-50">Live preview</button>
      </div>
      <p class="mb-3 text-xs text-slate-600">The photo stays in this browser. Recognized text is sent to DeepSeek.</p>
      ${fileMetadataScanPanel()}

      <form class="space-y-3" onsubmit="return false;">
        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">File Name *</label>
          <input id="af-name" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" placeholder="Enter file name">
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Description</label>
          <textarea id="af-desc" rows="2" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"></textarea>
        </div>

        ${fileMetadataFields('af')}

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Location</label>
          <select id="af-loc" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option value="">Unassigned</option>
            ${state.locations.map(l => `<option value="${l.location_id}">${esc(l.location_name)} (${esc(l.location_type)})</option>`).join('')}
          </select>
        </div>

        ${isAdmin() ? `
          <div>
            <label class="text-xs font-medium text-slate-600 mb-1 block">Status</label>
            <select id="af-status" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
              <option>Available</option>
              <option>Borrowed</option>
              <option>Missing</option>
            </select>
          </div>
        ` : `
          <div class="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-500">
            New files added by staff will be saved as <b>Available</b>. Only admin can manually change status.
          </div>
        `}

        <div class="flex gap-3 pt-2">
          <button onclick="closeModal()" class="flex-1 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">Cancel</button>
          <button onclick="addFile()" class="flex-1 py-2 text-white rounded-lg text-sm font-medium" style="background:var(--primary)">Add File</button>
        </div>
      </form>
    </div>`, { size: 'lg' });
}

async function addFile() {
  const file_name = document.getElementById('af-name').value.trim();

  if (!file_name) {
    showToast('File name required');
    return;
  }

  try {
    await FileAPI.create({
      workspace_id: state.workspace.workspace_id,
      file_name,
      description: document.getElementById('af-desc').value,
      location_id: document.getElementById('af-loc').value,
      status: isAdmin() ? document.getElementById('af-status').value : 'Available',
      ...fileMetadataFormValues('af')
    });

    closeModal();
    showToast('File added');
    await renderFiles();
  } catch (e) {
    showToast(e.message);
  }
}

function openEditFileModal(fileId) {
  const f = state.files.find(x => Number(x.file_id) === Number(fileId));

  if (!f) return;

  openModal(`
    <div class="p-6">
      <h3 class="text-lg font-bold mb-4">Edit File</h3>

      <form class="space-y-3" onsubmit="return false;">
        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">File Name *</label>
          <input id="ef-name" value="${esc(f.file_name)}" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Description</label>
          <textarea id="ef-desc" rows="2" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">${esc(f.description || '')}</textarea>
        </div>

        ${fileMetadataFields('ef', f)}

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Location</label>
          <select id="ef-loc" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option value="">Unassigned</option>
            ${state.locations.map(l => `<option value="${l.location_id}" ${Number(f.location_id) === Number(l.location_id) ? 'selected' : ''}>${esc(l.location_name)}</option>`).join('')}
          </select>
        </div>

        ${isAdmin() ? `
          <div>
            <label class="text-xs font-medium text-slate-600 mb-1 block">Status</label>
            <select id="ef-status" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
              ${['Available','Borrowed','Missing'].map(s => `<option ${f.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        ` : `
          <div>
            <label class="text-xs font-medium text-slate-600 mb-1 block">Status</label>
            <div class="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-500">
              ${esc(f.status)} — only admin can manually change status.
            </div>
          </div>
        `}

        <div class="flex gap-3 pt-2">
          <button onclick="closeModal()" class="flex-1 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">Cancel</button>
          <button onclick="updateFile(${f.file_id})" class="flex-1 py-2 text-white rounded-lg text-sm font-medium" style="background:var(--primary)">Save</button>
        </div>
      </form>
    </div>`);
}

async function updateFile(fileId) {
  const f = state.files.find(x => Number(x.file_id) === Number(fileId));

  if (!f) {
    showToast('File not found');
    return;
  }

  try {
    await FileAPI.update({
      workspace_id: state.workspace.workspace_id,
      file_id: fileId,
      file_name: document.getElementById('ef-name').value.trim(),
      description: document.getElementById('ef-desc').value,
      location_id: document.getElementById('ef-loc').value,
      status: isAdmin() && document.getElementById('ef-status') ? document.getElementById('ef-status').value : f.status,
      ...fileMetadataFormValues('ef')
    });

    closeModal();
    showToast('File updated');
    await renderFiles();
  } catch (e) {
    showToast(e.message);
  }
}

function confirmDeleteFile(fileId) {
  confirmBox('Delete file?', 'This action cannot be undone.', async () => {
    try {
      await FileAPI.remove(state.workspace.workspace_id, fileId);
      closeModal();
      showToast('File deleted');
      await renderFiles();
    } catch (e) {
      showToast(e.message);
    }
  });
}

function movementBadgeClass(action) {
  if (action === 'Borrow') return 'status-Borrowed';
  if (action === 'Return') return 'status-Available';
  if (action === 'Update') return 'bg-indigo-100 text-indigo-700';
  if (action === 'Create') return 'bg-emerald-100 text-emerald-700';
  if (action === 'Move') return 'bg-blue-100 text-blue-700';
  if (action === 'Mark Missing') return 'status-Missing';
  if (action === 'Delete') return 'bg-red-100 text-red-700';

  return 'bg-slate-100 text-slate-700';
}

async function openFileInfo(fileId) {
  const file = state.files.find(f => Number(f.file_id) === Number(fileId));

  if (!file) {
    showToast('File not found');
    return;
  }

  openModal(`
    <div class="p-6">
      <div class="flex items-start justify-between gap-3 mb-5">
        <div>
          <h3 class="text-lg font-bold">File Information</h3>
          <p class="text-sm text-slate-500">${esc(file.file_name)}</p>
        </div>

        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>

      <div class="border border-slate-200 rounded-xl p-5 mb-5 bg-white">
        <div class="flex items-start justify-between gap-3 mb-4">
          <div>
            <p class="text-xs text-slate-400 mb-1">File Name</p>
            <p class="font-semibold text-base">${esc(file.file_name)}</p>
          </div>

          <span class="badge status-${esc(file.status)} shrink-0">${esc(file.status)}</span>
        </div>

        <div class="grid md:grid-cols-2 gap-4 text-sm">
          <div>
            <p class="text-xs text-slate-400 mb-1">Description</p>
            <p class="text-slate-700">${esc(file.description || 'No description')}</p>
          </div>

          <div>
            <p class="text-xs text-slate-400 mb-1">Location</p>
            <p class="text-slate-700">${esc(file.location_name || 'Unassigned')}</p>
          </div>

          <div>
            <p class="text-xs text-slate-400 mb-1">Borrowed By</p>
            <p class="text-slate-700">${esc(file.borrowed_by_username || '—')}</p>
          </div>

          <div>
            <p class="text-xs text-slate-400 mb-1">Borrowed At</p>
            <p class="text-slate-700">${file.borrowed_at ? fmtDate(file.borrowed_at) : '—'}</p>
          </div>
        </div>

        <div class="border-t border-slate-200 mt-4 pt-4">
          <h4 class="font-semibold text-sm mb-3">Law firm matter details</h4>
          <div class="grid sm:grid-cols-2 gap-3 text-sm">
            <div><p class="text-xs text-slate-400 mb-1">Firm matter ID</p><p class="text-slate-700 break-words">${esc(file.firm_matter_id || '—')}</p></div>
            ${file.matter_code ? `<div><p class="text-xs text-slate-400 mb-1">Legacy matter code</p><p class="text-slate-700 break-words">${esc(file.matter_code)}</p></div>` : ''}
            <div><p class="text-xs text-slate-400 mb-1">Client reference</p><p class="text-slate-700 break-words">${esc(file.client_reference || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Court case / docket no.</p><p class="text-slate-700 break-words">${esc(file.court_case_number || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Matter / case title</p><p class="text-slate-700 break-words">${esc(file.case_name || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Court / tribunal</p><p class="text-slate-700 break-words">${esc(file.court_name || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Case filing date</p><p class="text-slate-700">${esc(file.filing_date || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Practice area / case type</p><p class="text-slate-700 break-words">${esc(file.nature_of_suit || '—')}</p></div>
            <div><p class="text-xs text-slate-400 mb-1">Document type</p><p class="text-slate-700">${esc(file.document_type || '—')}</p></div>
            <div class="sm:col-span-2"><p class="text-xs text-slate-400 mb-1">Tags</p><p class="text-slate-700 break-words">${esc(file.tags || '—')}</p></div>
          </div>
        </div>
      </div>

      <div class="border border-slate-200 rounded-xl p-5 bg-white">
        <div class="flex items-center justify-between mb-4">
          <div>
            <h4 class="font-semibold text-sm">File History</h4>
            <p class="text-xs text-slate-400">Movement and update records for this file only</p>
          </div>
        </div>

        <div id="file-history-box" class="max-h-[430px] overflow-auto">
          <div class="py-10 text-center text-slate-400">
            <div class="w-9 h-9 border-4 border-slate-200 border-t-teal-600 rounded-full animate-spin mx-auto mb-3"></div>
            <p class="text-sm">Loading history...</p>
          </div>
        </div>
      </div>
    </div>
  `);

  try {
    const data = await MovementAPI.file(state.workspace.workspace_id, fileId);
    const movements = data.movements || [];
    const box = document.getElementById('file-history-box');

    if (!box) return;

    box.innerHTML = movements.length ? `
      <div class="space-y-3">
        ${movements.map(m => `
          <div class="border border-slate-200 rounded-xl p-4 hover:bg-slate-50">
            <div class="flex items-start justify-between gap-2 mb-2">
              <span class="badge ${movementBadgeClass(m.action)}">${esc(m.action)}</span>
              <span class="text-[11px] text-slate-400 whitespace-nowrap">${fmtDate(m.created_at)}</span>
            </div>

            <div class="grid md:grid-cols-2 gap-3 text-xs text-slate-500">
              <div>
                <p class="text-slate-400">Action By</p>
                <p class="text-sm font-medium text-slate-700">${esc(m.action_by_username || 'Unknown user')}</p>
              </div>

              <div>
                <p class="text-slate-400">Borrower</p>
                <p class="text-sm font-medium text-slate-700">${esc(m.borrowed_by_username || '—')}</p>
              </div>

              <div>
                <p class="text-slate-400">From Location</p>
                <p class="text-sm font-medium text-slate-700">${esc(m.from_location_name || '—')}</p>
              </div>

              <div>
                <p class="text-slate-400">To Location</p>
                <p class="text-sm font-medium text-slate-700">${esc(m.to_location_name || '—')}</p>
              </div>
            </div>

            ${m.remarks ? `
              <div class="mt-3 bg-slate-100 rounded-lg p-3 text-xs text-slate-600">
                ${esc(m.remarks)}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </div>
    ` : `
      <div class="text-center py-12 text-slate-400">
        <i data-lucide="clock" class="w-12 h-12 mx-auto mb-3 opacity-50"></i>
        <p class="text-sm">No history found for this file.</p>
      </div>
    `;

    lucide.createIcons();

  } catch (e) {
    const box = document.getElementById('file-history-box');

    if (box) {
      box.innerHTML = `
        <div class="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
          ${esc(e.message || 'Unable to load file history')}
        </div>
      `;
    }

    lucide.createIcons();
  }

  lucide.createIcons();
}

function movementBadgeClass(action) {
  if (action === 'Borrow') return 'status-Borrowed';
  if (action === 'Return') return 'status-Available';
  if (action === 'Update') return 'bg-indigo-100 text-indigo-700';
  if (action === 'Create') return 'bg-emerald-100 text-emerald-700';
  if (action === 'Move') return 'bg-blue-100 text-blue-700';
  if (action === 'Mark Missing') return 'status-Missing';
  if (action === 'Delete') return 'bg-red-100 text-red-700';

  return 'bg-slate-100 text-slate-700';
}

async function openFileHistory(fileId) {
  if (!isAdmin()) {
    showToast('Admin access only');
    return;
  }

  const file = state.files.find(f => Number(f.file_id) === Number(fileId));

  if (!file) {
    showToast('File not found');
    return;
  }

  openModal(`
    <div class="p-6">
      <div class="flex items-start justify-between gap-3 mb-5">
        <div>
          <h3 class="text-lg font-bold">File History Log</h3>
          <p class="text-sm text-slate-500">${esc(file.file_name)}</p>
        </div>

        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>

      <div class="py-10 text-center text-slate-400">
        <div class="w-10 h-10 border-4 border-slate-200 border-t-teal-600 rounded-full animate-spin mx-auto mb-3"></div>
        <p class="text-sm">Loading file history...</p>
      </div>
    </div>
  `);

  try {
    const data = await MovementAPI.file(state.workspace.workspace_id, fileId);
    const movements = data.movements || [];

    document.getElementById('modal-content').innerHTML = `
      <div class="p-6">
        <div class="flex items-start justify-between gap-3 mb-5">
          <div>
            <h3 class="text-lg font-bold">File History Log</h3>
            <p class="text-sm text-slate-500">${esc(file.file_name)}</p>
          </div>

          <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700">
            <i data-lucide="x" class="w-5 h-5"></i>
          </button>
        </div>

        ${movements.length ? `
          <div class="space-y-3 max-h-[480px] overflow-auto">
            ${movements.map(m => `
              <div class="border border-slate-200 rounded-xl p-4 hover:bg-slate-50">
                <div class="flex items-start justify-between gap-3 mb-2">
                  <span class="badge ${movementBadgeClass(m.action)}">
                    ${esc(m.action)}
                  </span>

                  <span class="text-[11px] text-slate-400 whitespace-nowrap">
                    ${fmtDate(m.created_at)}
                  </span>
                </div>

                <div class="text-sm font-medium text-slate-700 mb-1">
                  ${esc(m.action_by_username || 'Unknown user')}
                </div>

                <div class="text-xs text-slate-500 space-y-1">
                  <p>
                    From: <b>${esc(m.from_location_name || '—')}</b>
                    → To: <b>${esc(m.to_location_name || '—')}</b>
                  </p>

                  ${m.borrowed_by_username ? `
                    <p>Borrower: <b>${esc(m.borrowed_by_username)}</b></p>
                  ` : ''}

                  ${m.remarks ? `
                    <p class="mt-2 bg-slate-100 rounded-lg p-2 text-slate-600">
                      ${esc(m.remarks)}
                    </p>
                  ` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="text-center py-12 text-slate-400">
            <i data-lucide="clock" class="w-12 h-12 mx-auto mb-3 opacity-50"></i>
            <p class="text-sm">No history found for this file.</p>
          </div>
        `}

        <button onclick="closeModal()" class="mt-5 w-full py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">
          Close
        </button>
      </div>
    `;

    lucide.createIcons();

  } catch (e) {
    document.getElementById('modal-content').innerHTML = `
      <div class="p-6">
        <h3 class="text-lg font-bold mb-3">File History Log</h3>

        <div class="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
          ${esc(e.message || 'Unable to load file history')}
        </div>

        <button onclick="closeModal()" class="mt-5 w-full py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">
          Close
        </button>
      </div>
    `;

    lucide.createIcons();
  }
}

async function renderLocations() {
  setLoading('Loading locations...');

  try {
    const data = await LocationAPI.list(state.workspace.workspace_id);
    state.locations = data.locations || [];

    const action = isAdmin() ? `
      <button onclick="openAddLocationModal()" class="text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2" style="background:var(--primary)">
        <i data-lucide="plus" class="w-4 h-4"></i> Add Location
      </button>` : '';

    const roots = state.locations.filter(l => !l.parent_location_id);
    const orphans = state.locations.filter(l => l.parent_location_id && !state.locations.find(p => Number(p.location_id) === Number(l.parent_location_id)));

    document.getElementById('main-content').innerHTML = `
      <div class="p-6 lg:p-8 fade-in">
        ${pageHeader('Locations', action)}
        ${state.locations.length ? `<div class="space-y-3">${roots.map(r => locationNode(r, 0)).join('')}${orphans.map(r => locationNode(r, 0)).join('')}</div>` : emptyBox('map', 'No locations yet.')}
      </div>`;
  } catch (e) {
    errorPage(e.message);
  }

  lucide.createIcons();
}

function locationNode(loc, depth) {
  const kids = state.locations.filter(l => Number(l.parent_location_id) === Number(loc.location_id));
  const icon = { Room: 'home', Cabinet: 'box', Shelf: 'layers' }[loc.location_type] || 'map-pin';

  return `
    <div class="bg-white rounded-xl border border-slate-200 card-hover" style="margin-left:${depth * 22}px">
      <div class="p-4 flex items-center gap-3">
        <div class="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0" style="background:var(--primary)">
          <i data-lucide="${icon}" class="w-5 h-5"></i>
        </div>

        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <h4 class="font-semibold text-sm">${esc(loc.location_name)}</h4>
            <span class="text-[10px] px-1.5 py-0.5 bg-slate-100 rounded text-slate-500">${esc(loc.location_type)}</span>
          </div>
          <p class="text-xs text-slate-400">${loc.file_count || 0} file(s) stored here</p>
        </div>

        <div class="flex gap-1.5 shrink-0">
          <button onclick="showLocationQR(${loc.location_id})" class="text-xs p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
            <i data-lucide="qr-code" class="w-3.5 h-3.5"></i>
          </button>

          ${isAdmin() ? `
            <button onclick="openEditLocationModal(${loc.location_id})" class="text-xs p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
              <i data-lucide="edit" class="w-3.5 h-3.5"></i>
            </button>

            <button onclick="confirmDeleteLocation(${loc.location_id})" class="text-xs p-1.5 rounded-lg border border-red-200 text-red-500 hover:bg-red-50">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>` : ''}
        </div>
      </div>

      ${kids.length ? `<div class="border-t border-slate-100 px-4 pb-3 pt-1 space-y-2">${kids.map(k => locationNode(k, depth + 1)).join('')}</div>` : ''}
    </div>`;
}

function openAddLocationModal() {
  openModal(`
    <div class="p-6">
      <h3 class="text-lg font-bold mb-4">Add Location</h3>

      <form class="space-y-3" onsubmit="return false;">
        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Name *</label>
          <input id="al-name" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" placeholder="e.g. Record Room">
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Type</label>
          <select id="al-type" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option>Room</option>
            <option>Cabinet</option>
            <option>Shelf</option>
          </select>
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Parent Location</label>
          <select id="al-parent" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option value="">None</option>
            ${state.locations.map(l => `<option value="${l.location_id}">${esc(l.location_name)} (${esc(l.location_type)})</option>`).join('')}
          </select>
        </div>

        <div class="flex gap-3 pt-2">
          <button onclick="closeModal()" class="flex-1 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">Cancel</button>
          <button onclick="addLocation()" class="flex-1 py-2 text-white rounded-lg text-sm font-medium" style="background:var(--primary)">Add</button>
        </div>
      </form>
    </div>`);
}

async function addLocation() {
  const name = document.getElementById('al-name').value.trim();

  if (!name) {
    showToast('Location name required');
    return;
  }

  try {
    await LocationAPI.create({
      workspace_id: state.workspace.workspace_id,
      location_name: name,
      location_type: document.getElementById('al-type').value,
      parent_location_id: document.getElementById('al-parent').value
    });

    closeModal();
    showToast('Location added');
    await renderLocations();
  } catch (e) {
    showToast(e.message);
  }
}

function openEditLocationModal(id) {
  const l = state.locations.find(x => Number(x.location_id) === Number(id));

  if (!l) return;

  openModal(`
    <div class="p-6">
      <h3 class="text-lg font-bold mb-4">Edit Location</h3>

      <form class="space-y-3" onsubmit="return false;">
        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Name *</label>
          <input id="el-name" value="${esc(l.location_name)}" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Type</label>
          <select id="el-type" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            ${['Room','Cabinet','Shelf'].map(t => `<option ${l.location_type === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>

        <div>
          <label class="text-xs font-medium text-slate-600 mb-1 block">Parent</label>
          <select id="el-parent" class="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm">
            <option value="">None</option>
            ${state.locations.filter(x => Number(x.location_id) !== Number(id)).map(x => `<option value="${x.location_id}" ${Number(l.parent_location_id) === Number(x.location_id) ? 'selected' : ''}>${esc(x.location_name)}</option>`).join('')}
          </select>
        </div>

        <div class="flex gap-3 pt-2">
          <button onclick="closeModal()" class="flex-1 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">Cancel</button>
          <button onclick="updateLocation(${id})" class="flex-1 py-2 text-white rounded-lg text-sm font-medium" style="background:var(--primary)">Save</button>
        </div>
      </form>
    </div>`);
}

async function updateLocation(id) {
  try {
    await LocationAPI.update({
      workspace_id: state.workspace.workspace_id,
      location_id: id,
      location_name: document.getElementById('el-name').value.trim(),
      location_type: document.getElementById('el-type').value,
      parent_location_id: document.getElementById('el-parent').value
    });

    closeModal();
    showToast('Location updated');
    await renderLocations();
  } catch (e) {
    showToast(e.message);
  }
}

function confirmDeleteLocation(id) {
  confirmBox('Delete location?', 'Files in this location will become unassigned.', async () => {
    try {
      await LocationAPI.remove(state.workspace.workspace_id, id);
      closeModal();
      showToast('Location deleted');
      await renderLocations();
    } catch (e) {
      showToast(e.message);
    }
  });
}

async function renderScan() {
  setLoading('Opening camera...');

  try {
    await loadFilesAndLocations();
  } catch (e) {
    errorPage(e.message);
    return;
  }

  document.getElementById('main-content').innerHTML = `
    <div class="p-6 lg:p-8 fade-in">
      <div class="max-w-5xl mx-auto">
        <div class="mb-6">
          <h2 class="text-xl font-bold">QR Scanner</h2>
          <p class="text-sm text-slate-500 mt-1">
            Camera will open automatically. Scan a file QR to view information and choose an action.
          </p>
        </div>

        <div class="grid lg:grid-cols-2 gap-6">
          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <div id="scan-status" class="mb-4 p-3 bg-slate-100 rounded-lg text-sm text-slate-500 text-center">
              Opening camera...
            </div>

            <div class="w-full max-w-[420px] mx-auto">
              <div 
                id="qr-reader" 
                class="rounded-xl overflow-hidden bg-slate-900 aspect-square relative flex items-center justify-center text-slate-400 text-sm"
              >
                Camera preview
              </div>
            </div>

            <div class="mt-3">
              <button 
                onclick="stopScanner()" 
                class="w-full py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50"
              >
                Stop Camera
              </button>
            </div>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5">
            <div id="scanned-file-panel">
              <div class="text-center py-16 text-slate-400">
                <i data-lucide="file-search" class="w-12 h-12 mx-auto mb-3 opacity-50"></i>
                <p class="text-sm">Waiting for file QR...</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  lucide.createIcons();

  setTimeout(() => {
    startScan('file_lookup');
  }, 300);
}

function scanFileRow(f) {
  return `
    <div class="p-2.5 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors">
      <div class="flex items-start gap-2">
        <span class="badge status-${esc(f.status)} whitespace-nowrap mt-0.5">${esc(f.status)}</span>

        <div class="flex-1 min-w-0">
          <p class="text-xs font-medium truncate">${esc(f.file_name)}</p>
          <p class="text-[10px] text-slate-400 truncate">${esc(f.location_name || 'Unassigned')}</p>

          ${f.status === 'Borrowed' ? `
            <p class="text-[10px] text-amber-600 font-medium">
              👤 ${esc(f.borrowed_by_username || 'Unknown')}
            </p>
          ` : ''}
        </div>
      </div>

      <div class="flex gap-1 mt-2">
        ${f.status !== 'Borrowed' ? `
          <button 
            onclick="quickBorrowFile(${f.file_id})" 
            class="flex-1 text-[10px] py-1 bg-teal-100 text-teal-700 rounded hover:bg-teal-200 font-medium"
          >
            Borrow
          </button>
        ` : `
          <button 
            onclick="quickReturnFile(${f.file_id})" 
            class="flex-1 text-[10px] py-1 bg-purple-100 text-purple-700 rounded hover:bg-purple-200 font-medium"
          >
            Return via QR
          </button>
        `}

        <button 
          onclick="showFileQR(${f.file_id})" 
          class="flex-1 text-[10px] py-1 border border-slate-200 rounded hover:bg-slate-100 font-medium"
        >
          QR
        </button>
      </div>
    </div>`;
}

function parseQrId(qr, prefix) {
  const raw = (qr || '').toString().trim();

  if (!raw.startsWith(prefix)) {
    return 0;
  }

  const id = Number(raw.substring(prefix.length));
  return Number.isFinite(id) ? id : 0;
}

function findFileByQr(qr) {
  const raw = (qr || '').toString().trim();
  const fileId = parseQrId(raw, 'MNDOC-FILE-');

  return state.files.find(f => {
    return (
      String(f.qr_code || '') === raw ||
      Number(f.file_id) === Number(fileId)
    );
  });
}

function removeScannerGuideBox() {
  setTimeout(() => {
    const reader = document.getElementById('qr-reader');

    if (!reader) return;

    reader.querySelectorAll('div').forEach(el => {
      const style = el.getAttribute('style') || '';

      if (style.includes('border')) {
        el.style.border = '0';
        el.style.boxShadow = 'none';
      }
    });
  }, 300);
}

async function startScan(mode = 'file_lookup') {
  state.scanMode = mode;

  if (mode !== 'return_location') {
    state.returnFileId = null;
  }

  stopScanner(false);

  const status = document.getElementById('scan-status');
  const reader = document.getElementById('qr-reader');

  if (!status || !reader) {
    showToast('Scanner area not found');
    return;
  }

  reader.innerHTML = '';

  if (mode === 'return_location') {
    status.innerHTML = '<span class="text-purple-600 font-medium">📷 Scan LOCATION QR to return this file</span>';
  } else {
    status.innerHTML = '<span class="text-teal-600 font-medium">📷 Scan FILE QR</span>';
  }

  if (!window.isSecureContext) {
    status.innerHTML = `
      <div class="text-red-600 font-medium">Camera blocked: site is not secure</div>
      <div class="text-xs text-slate-500 mt-1">Please open this system using HTTPS, not HTTP.</div>
    `;
    showToast('Use HTTPS to access camera');
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    status.innerHTML = `
      <div class="text-red-600 font-medium">Camera not supported by this browser</div>
      <div class="text-xs text-slate-500 mt-1">Try Chrome, Edge, or Safari on mobile.</div>
    `;
    showToast('Camera not supported');
    return;
  }

  if (typeof Html5Qrcode === 'undefined') {
    status.innerHTML = `
      <div class="text-red-600 font-medium">QR scanner library failed to load</div>
      <div class="text-xs text-slate-500 mt-1">Check internet/CDN connection for html5-qrcode.</div>
    `;
    showToast('QR library not loaded');
    return;
  }

  try {
    state.html5QrCode = new Html5Qrcode('qr-reader');

    const cameras = await Html5Qrcode.getCameras();

    if (!cameras || cameras.length === 0) {
      status.innerHTML = `
        <div class="text-red-600 font-medium">No camera found</div>
        <div class="text-xs text-slate-500 mt-1">Please check camera permission.</div>
      `;
      showToast('No camera found');
      return;
    }

    let selectedCamera = cameras[0];

    const rearCamera = cameras.find(cam => {
      const label = (cam.label || '').toLowerCase();

      return (
        label.includes('back') ||
        label.includes('rear') ||
        label.includes('environment') ||
        label.includes('belakang')
      );
    });

    if (rearCamera) {
      selectedCamera = rearCamera;
    }

    await state.html5QrCode.start(
      selectedCamera.id,
      {
        fps: 10,
        aspectRatio: 1.0
      },
      onScanSuccess,
      () => {}
    );

    removeScannerGuideBox();

    status.innerHTML = mode === 'return_location'
      ? '<span class="text-purple-600 font-medium">📷 Camera active. Scan LOCATION QR.</span>'
      : '<span class="text-teal-600 font-medium">📷 Camera active. Scan FILE QR.</span>';

  } catch (e) {
    console.error('QR scanner error:', e);

    let message = 'Camera unavailable.';

    if (e && e.name === 'NotAllowedError') {
      message = 'Camera permission denied. Please allow camera access.';
    } else if (e && e.name === 'NotFoundError') {
      message = 'No camera device found.';
    } else if (e && e.name === 'NotReadableError') {
      message = 'Camera is already being used by another app.';
    } else if (e && e.message) {
      message = e.message;
    }

    status.innerHTML = `
      <div class="text-red-600 font-medium">Camera failed to start</div>
      <div class="text-xs text-slate-500 mt-1">${esc(message)}</div>
    `;

    showToast('Camera failed');
  }
}

function stopScanner(clearMode = true) {
  if (state.html5QrCode) {
    try {
      state.html5QrCode.stop().catch(() => {});
    } catch (e) {}

    state.html5QrCode = null;
  }

  if (clearMode) {
    state.scanMode = null;
    state.returnFileId = null;
  }
}

function onScanSuccess(decoded) {
  stopScanner(false);
  processScannedId(decoded);
}

function handleManualScan() {
  const v = document.getElementById('manual-scan').value.trim();

  if (!v) return;

  if (!state.scanMode) {
    showToast('Choose Borrow or Return first');
    return;
  }

  processScannedId(v);
}

async function processScannedId(qr) {
  const status = document.getElementById('scan-status');

  try {
    if (state.scanMode === 'file_lookup') {
      const file = findFileByQr(qr);

      if (!file) {
        if (status) {
          status.innerHTML = '<span class="text-red-500">Invalid file QR. Please scan a valid FILE QR.</span>';
        }

        showToast('File QR not found');

        setTimeout(() => {
          startScan('file_lookup');
        }, 900);

        return;
      }

      if (status) {
        status.innerHTML = '<span class="text-emerald-600">✅ File QR scanned</span>';
      }

      showScannedFileInfo(file);
      return;
    }

    if (state.scanMode === 'return_location') {
      if (!state.returnFileId) {
        showToast('Return file missing. Scan file QR again.');
        state.scanMode = 'file_lookup';
        startScan('file_lookup');
        return;
      }

      const returningFileId = state.returnFileId;

      await FileAPI.action({
        workspace_id: state.workspace.workspace_id,
        action: 'return',
        file_id: returningFileId,
        location_qr: qr
      });

      await loadFilesAndLocations();

      const updatedFile = state.files.find(f => Number(f.file_id) === Number(returningFileId));

      state.scanMode = 'file_lookup';
      state.returnFileId = null;

      if (status) {
        status.innerHTML = '<span class="text-emerald-600">✅ File returned successfully</span>';
      }

      showToast('File returned');

      if (updatedFile) {
        showScannedFileInfo(updatedFile);
      }

      return;
    }

    showToast('Scanner not ready');

  } catch (e) {
    if (status) {
      status.innerHTML = `<span class="text-red-500">${esc(e.message)}</span>`;
    }

    showToast(e.message);
  }
}

function showScannedFileInfo(file) {
  const panel = document.getElementById('scanned-file-panel');

  if (!panel) return;

  const isBorrowedByCurrentUser =
    Number(file.borrowed_by) === Number(state.user.user_id) ||
    (
      file.borrowed_by_username &&
      file.borrowed_by_username.toLowerCase() === state.user.username.toLowerCase()
    );

  let actionHtml = '';

  if (file.status === 'Available') {
    actionHtml = `
      <button 
        onclick="borrowScannedFile(${file.file_id})" 
        class="w-full py-2.5 text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-2" 
        style="background:var(--primary)"
      >
        <i data-lucide="arrow-up-right" class="w-4 h-4"></i>
        Borrow This File
      </button>
    `;
  } else if (file.status === 'Borrowed') {
    if (isBorrowedByCurrentUser) {
      actionHtml = `
        <button 
          onclick="beginReturnScannedFile(${file.file_id})" 
          class="w-full py-2.5 text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-2" 
          style="background:var(--secondary)"
        >
          <i data-lucide="arrow-down-left" class="w-4 h-4"></i>
          Return This File
        </button>
      `;
    } else {
      actionHtml = `
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
          This file is currently borrowed by <b>${esc(file.borrowed_by_username || 'another user')}</b>.
        </div>
      `;
    }
  } else if (file.status === 'Missing') {
    actionHtml = `
      <div class="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
        This file is marked as missing. Please contact admin.
      </div>
    `;
  }

  panel.innerHTML = `
    <div>
      <div class="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 class="text-lg font-bold">Scanned File</h3>
          <p class="text-sm text-slate-500">Review the file before taking action.</p>
        </div>

        <span class="badge status-${esc(file.status)}">${esc(file.status)}</span>
      </div>

      <div class="border border-slate-200 rounded-xl p-4 mb-4">
        <p class="text-xs text-slate-400 mb-1">File Name</p>
        <p class="font-semibold text-sm mb-3">${esc(file.file_name)}</p>

        <div class="space-y-2 text-sm">
          <p>
            <span class="text-slate-400">Description:</span>
            ${esc(file.description || 'No description')}
          </p>

          <p>
            <span class="text-slate-400">Location:</span>
            ${esc(file.location_name || 'Unassigned')}
          </p>

          ${file.borrowed_by_username ? `
            <p>
              <span class="text-slate-400">Borrowed By:</span>
              ${esc(file.borrowed_by_username)}
            </p>
          ` : ''}

          ${file.borrowed_at ? `
            <p>
              <span class="text-slate-400">Borrowed At:</span>
              ${fmtDate(file.borrowed_at)}
            </p>
          ` : ''}
        </div>
      </div>

      <div class="space-y-2">
        ${actionHtml}

        <button 
          onclick="openFileInfo(${file.file_id})" 
          class="w-full py-2.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50 flex items-center justify-center gap-2"
        >
          <i data-lucide="info" class="w-4 h-4"></i>
          View File Details & History
        </button>

        <button 
          onclick="showFileQR(${file.file_id})" 
          class="w-full py-2.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50 flex items-center justify-center gap-2"
        >
          <i data-lucide="printer" class="w-4 h-4"></i>
          Print QR
        </button>
      </div>
    </div>
  `;

  lucide.createIcons();
}

async function borrowScannedFile(fileId) {
  try {
    await FileAPI.action({
      workspace_id: state.workspace.workspace_id,
      action: 'borrow',
      file_id: fileId
    });

    await loadFilesAndLocations();

    const updatedFile = state.files.find(f => Number(f.file_id) === Number(fileId));

    showToast('File borrowed');

    if (updatedFile) {
      showScannedFileInfo(updatedFile);
    }

    const status = document.getElementById('scan-status');

    if (status) {
      status.innerHTML = '<span class="text-emerald-600">✅ File borrowed successfully</span>';
    }

  } catch (e) {
    showToast(e.message);
  }
}

function beginReturnScannedFile(fileId) {
  state.returnFileId = fileId;
  state.scanMode = 'return_location';

  const panel = document.getElementById('scanned-file-panel');

  if (panel) {
    panel.innerHTML = `
      <div class="text-center py-16">
        <div class="w-14 h-14 rounded-full bg-purple-100 flex items-center justify-center mx-auto mb-4">
          <i data-lucide="map-pin" class="w-7 h-7 text-purple-600"></i>
        </div>

        <h3 class="text-lg font-bold mb-2">Scan Return Location</h3>
        <p class="text-sm text-slate-500">
          Please scan the LOCATION QR where this file is being returned.
        </p>
      </div>
    `;

    lucide.createIcons();
  }

  const status = document.getElementById('scan-status');

  if (status) {
    status.innerHTML = `
      <div class="text-purple-700 font-medium">
        📷 Opening camera for LOCATION QR
      </div>
      <div class="text-xs text-slate-500 mt-1">
        Scan the location where this file is being returned.
      </div>
    `;
  }

  showToast('Scan return location QR');

  setTimeout(() => {
    startScan('return_location');
  }, 300);
}
async function quickBorrowFile(fileId) {
  try {
    await FileAPI.action({
      workspace_id: state.workspace.workspace_id,
      action: 'borrow',
      file_id: fileId
    });

    showToast('File borrowed');
    await renderScan();
  } catch (e) {
    showToast(e.message);
  }
}

function quickReturnFile(fileId) {
  const file = state.files.find(f => Number(f.file_id) === Number(fileId));

  if (!file) {
    showToast('File not found');
    return;
  }

  state.scanMode = 'return_file';
  state.returnFileId = null;

  const status = document.getElementById('scan-status');

  if (status) {
    status.innerHTML = `
      <div class="text-purple-700 font-medium">
        📷 Return process started
      </div>
      <div class="text-xs text-slate-500 mt-1">
        Please scan the FILE QR first, then scan the LOCATION QR where you want to return it.
      </div>
    `;
  }

  showToast('Scan file QR first');

  startScan('return_file');
}

async function confirmReturnFile(fileId, locationId) {
  showToast('Return must be done by scanning FILE QR and LOCATION QR');

  const status = document.getElementById('scan-status');

  if (status) {
    status.innerHTML = `
      <div class="text-red-600 font-medium">
        Manual return is disabled
      </div>
      <div class="text-xs text-slate-500 mt-1">
        Please use Return File scanner: scan the file QR first, then scan the return location QR.
      </div>
    `;
  }

  startScan('return_file');
}

async function renderHistory() {
  setLoading('Loading movement log...');

  try {
    const data = await MovementAPI.list(state.workspace.workspace_id);
    state.movements = data.movements || [];

    if (!state.historySort) {
      state.historySort = {
        field: 'created_at',
        dir: 'desc'
      };
    }

    renderHistoryTable();

  } catch (e) {
    errorPage(e.message);
  }
}

function historySortHeader(field, label) {
  const active = state.historySort && state.historySort.field === field;
  const icon = active
    ? (state.historySort.dir === 'asc' ? 'arrow-up' : 'arrow-down')
    : 'chevrons-up-down';

  const activeClass = active ? 'text-teal-700 font-bold' : 'text-slate-500';

  return `
    <th class="px-4 py-3 text-left">
      <button 
        onclick="sortHistory('${field}')" 
        class="inline-flex items-center gap-1 hover:text-teal-700 ${activeClass}"
      >
        ${esc(label)}
        <i data-lucide="${icon}" class="w-3.5 h-3.5"></i>
      </button>
    </th>`;
}

function sortHistory(field) {
  if (!state.historySort) {
    state.historySort = {
      field: 'created_at',
      dir: 'desc'
    };
  }

  if (state.historySort.field === field) {
    state.historySort.dir = state.historySort.dir === 'asc' ? 'desc' : 'asc';
  } else {
    state.historySort.field = field;

    // Date default latest first, others A-Z first
    state.historySort.dir = field === 'created_at' ? 'desc' : 'asc';
  }

  renderHistoryTable();
}

function getMovementSortValue(m, field) {
  switch (field) {
    case 'action':
      return m.action || '';

    case 'file':
      return m.file_name || '';

    case 'from_location':
      return m.from_location_name || '';

    case 'to_location':
      return m.to_location_name || '';

    case 'user':
      return m.action_by_username || '';

    case 'borrower':
      return m.borrowed_by_username || '';

    case 'created_at':
      return m.created_at || '';

    default:
      return '';
  }
}

function getSortedMovements() {
  const sort = state.historySort || {
    field: 'created_at',
    dir: 'desc'
  };

  const direction = sort.dir === 'asc' ? 1 : -1;

  return [...state.movements].sort((a, b) => {
    if (sort.field === 'created_at') {
      const da = a.created_at ? new Date(a.created_at.replace(' ', 'T')).getTime() : 0;
      const db = b.created_at ? new Date(b.created_at.replace(' ', 'T')).getTime() : 0;

      return (da - db) * direction;
    }

    const va = getMovementSortValue(a, sort.field).toString().toLowerCase();
    const vb = getMovementSortValue(b, sort.field).toString().toLowerCase();

    return va.localeCompare(vb, undefined, {
      numeric: true,
      sensitivity: 'base'
    }) * direction;
  });
}

function renderHistoryTable() {
  const movements = getSortedMovements();

  const currentSort = state.historySort || {
    field: 'created_at',
    dir: 'desc'
  };

  const sortNames = {
    action: 'Action',
    file: 'File',
    from_location: 'From Location',
    to_location: 'To Location',
    user: 'User',
    borrower: 'Borrower',
    created_at: 'Date/Time'
  };

  document.getElementById('main-content').innerHTML = `
    <div class="p-6 lg:p-8 fade-in">
      <div class="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h2 class="text-xl font-bold">Movement Log</h2>
          <p class="text-xs text-slate-400 mt-1">
            Sorted by ${esc(sortNames[currentSort.field] || currentSort.field)} 
            (${currentSort.dir === 'asc' ? 'A-Z / Oldest First' : 'Z-A / Latest First'})
          </p>
        </div>

        <div class="flex gap-2 flex-wrap">
          <button onclick="sortHistory('action')" class="px-3 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50">
            Sort Action
          </button>

          <button onclick="sortHistory('file')" class="px-3 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50">
            Sort File
          </button>

          <button onclick="sortHistory('from_location')" class="px-3 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50">
            Sort Location
          </button>

          <button onclick="sortHistory('user')" class="px-3 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50">
            Sort User
          </button>
        </div>
      </div>

      ${movements.length ? `
        <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-slate-50 text-slate-500 text-xs uppercase">
                <tr>
                  ${historySortHeader('action', 'Action')}
                  ${historySortHeader('file', 'File')}
                  ${historySortHeader('from_location', 'From')}
                  ${historySortHeader('to_location', 'To')}
                  ${historySortHeader('user', 'User')}
                  ${historySortHeader('created_at', 'Date/Time')}
                </tr>
              </thead>

              <tbody class="divide-y divide-slate-100">
                ${movements.map(m => `
                  <tr class="hover:bg-slate-50">
                    <td class="px-4 py-3">
                      <span class="badge ${m.action === 'Borrow' ? 'status-Borrowed' : m.action === 'Return' ? 'status-Available' : 'bg-blue-100 text-blue-700'}">
                        ${esc(m.action)}
                      </span>
                    </td>

                    <td class="px-4 py-3 font-medium">
                      <button type="button" onclick="openAssistantFile(${Number(m.file_id)}, ${Number(state.workspace.workspace_id)})" class="text-left text-teal-700 hover:text-teal-900 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700 rounded">
                        ${esc(m.file_name)}
                      </button>
                    </td>

                    <td class="px-4 py-3 text-slate-500">
                      ${esc(m.from_location_name || '—')}
                    </td>

                    <td class="px-4 py-3 text-slate-500">
                      ${esc(m.to_location_name || '—')}
                    </td>

                    <td class="px-4 py-3">
                      <div class="font-medium">${esc(m.action_by_username || '—')}</div>
                      ${m.borrowed_by_username ? `
                        <div class="text-xs text-slate-400">
                          Borrower: ${esc(m.borrowed_by_username)}
                        </div>` : ''}
                    </td>

                    <td class="px-4 py-3 text-slate-400">
                      ${fmtDate(m.created_at)}
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : emptyBox('clock', 'No movement history yet')}
    </div>`;

  lucide.createIcons();
}

async function renderUsers() {
  setLoading('Loading users...');

  try {
    const [userData, fileData] = await Promise.all([
      UserAPI.list(state.workspace.workspace_id),
      FileAPI.list(state.workspace.workspace_id)
    ]);

    state.users = userData.users || [];
    state.files = fileData.files || [];

    document.getElementById('main-content').innerHTML = `
      <div class="p-6 lg:p-8 fade-in">
        ${pageHeader('Manage Users')}

        <div class="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          ${state.users.map(u => {
            const borrowedFiles = getBorrowedFilesByUser(u.user_id);
            const borrowedCount = borrowedFiles.length;
            const isSelf = Number(u.user_id) === Number(state.user.user_id);

            let roleAction = '';

            if (u.role === 'Staff') {
              roleAction = `
                <button 
                  onclick="confirmPromoteUser(${u.user_id})" 
                  class="text-xs px-3 py-1.5 border border-purple-200 text-purple-700 bg-purple-50 rounded-lg hover:bg-purple-100 flex items-center gap-1"
                >
                  <i data-lucide="shield-plus" class="w-3.5 h-3.5"></i>
                  Promote to Admin
                </button>
              `;
            } else if (u.role === 'Admin') {
              if (isSelf) {
                roleAction = `
                  <button 
                    disabled
                    class="text-xs px-3 py-1.5 border border-slate-200 text-slate-400 bg-slate-50 rounded-lg cursor-not-allowed flex items-center gap-1"
                    title="You cannot dismiss yourself as admin"
                  >
                    <i data-lucide="lock" class="w-3.5 h-3.5"></i>
                    Current Admin
                  </button>
                `;
              } else {
                roleAction = `
                  <button 
                    onclick="confirmDismissAdmin(${u.user_id})" 
                    class="text-xs px-3 py-1.5 border border-orange-200 text-orange-700 bg-orange-50 rounded-lg hover:bg-orange-100 flex items-center gap-1"
                  >
                    <i data-lucide="shield-minus" class="w-3.5 h-3.5"></i>
                    Dismiss as Admin
                  </button>
                `;
              }
            } else if (u.role === 'Owner') {
              roleAction = `
                <span class="text-xs px-3 py-1.5 border border-slate-200 text-slate-500 bg-slate-50 rounded-lg flex items-center gap-1">
                  <i data-lucide="crown" class="w-3.5 h-3.5"></i>
                  Owner Fixed
                </span>
              `;
            }

            return `
              <div class="p-4 flex items-center gap-3 justify-between flex-wrap">
                <div class="flex items-center gap-3 flex-1 min-w-[220px]">
                  <div class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold" style="background:var(--primary)">
                    ${esc(u.username.substring(0,1).toUpperCase())}
                  </div>

                  <div>
                    <p class="font-semibold text-sm">
                      ${esc(u.username)}
                      ${isSelf ? '<span class="text-[10px] text-slate-400 ml-1">(You)</span>' : ''}
                    </p>
                    <p class="text-xs text-slate-400">${esc(u.email)}</p>
                  </div>
                </div>

                <div class="flex items-center gap-2 flex-wrap justify-end">
                  <span class="badge role-${esc(u.role)}">${esc(u.role)}</span>

                  <button 
                    onclick="openUserBorrowedItems(${u.user_id})" 
                    class="text-xs px-3 py-1.5 border border-amber-200 text-amber-700 bg-amber-50 rounded-lg hover:bg-amber-100 flex items-center gap-1"
                  >
                    <i data-lucide="folder-open" class="w-3.5 h-3.5"></i>
                    Borrowed Items (${borrowedCount})
                  </button>

                  ${roleAction}

                  ${u.role !== 'Owner' && !isSelf ? `
                    <button 
                      onclick="removeUser(${u.user_id})" 
                      class="text-xs px-3 py-1.5 border border-red-200 text-red-500 rounded-lg hover:bg-red-50 flex items-center gap-1"
                    >
                      <i data-lucide="user-minus" class="w-3.5 h-3.5"></i>
                      Remove
                    </button>
                  ` : ''}
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>`;
  } catch (e) {
    errorPage(e.message);
  }

  lucide.createIcons();
}

function getBorrowedFilesByUser(userId) {
  const user = state.users.find(u => Number(u.user_id) === Number(userId));

  return state.files.filter(f => {
    const isBorrowed = f.status === 'Borrowed';

    const matchByUserId =
      Number(f.borrowed_by) === Number(userId) ||
      Number(f.borrowed_by_user_id) === Number(userId);

    const matchByUsername =
      user &&
      f.borrowed_by_username &&
      f.borrowed_by_username.toLowerCase() === user.username.toLowerCase();

    return isBorrowed && (matchByUserId || matchByUsername);
  });
}

function openUserBorrowedItems(userId) {
  const user = state.users.find(u => Number(u.user_id) === Number(userId));

  if (!user) {
    showToast('User not found');
    return;
  }

  const borrowedFiles = getBorrowedFilesByUser(userId);

  openModal(`
    <div class="p-6">
      <div class="flex items-start justify-between gap-3 mb-5">
        <div>
          <h3 class="text-lg font-bold">Borrowed Items</h3>
          <p class="text-sm text-slate-500">
            ${esc(user.username)} currently borrowed ${borrowedFiles.length} item${borrowedFiles.length === 1 ? '' : 's'}.
          </p>
        </div>

        <button onclick="closeModal()" class="text-slate-400 hover:text-slate-700">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>

      ${borrowedFiles.length ? `
        <div class="space-y-3 max-h-[420px] overflow-auto">
          ${borrowedFiles.map(f => `
            <div class="border border-slate-200 rounded-xl p-4 hover:bg-slate-50">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <p class="font-semibold text-sm truncate">${esc(f.file_name)}</p>
                  <p class="text-xs text-slate-500 mt-1">${esc(f.description || 'No description')}</p>

                  <div class="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span class="px-2 py-1 bg-slate-100 rounded-md">
                      Location: ${esc(f.location_name || 'Unassigned')}
                    </span>

                    <span class="px-2 py-1 bg-amber-100 text-amber-700 rounded-md">
                      Borrowed
                    </span>

                    ${f.borrowed_at ? `
                      <span class="px-2 py-1 bg-slate-100 rounded-md">
                        Since: ${fmtDate(f.borrowed_at)}
                      </span>` : ''}
                  </div>
                </div>

                <button 
                  onclick="showFileQR(${f.file_id})" 
                  class="shrink-0 text-xs px-3 py-1.5 border border-slate-200 rounded-lg hover:bg-white flex items-center gap-1"
                >
                  <i data-lucide="qr-code" class="w-3.5 h-3.5"></i>
                  QR
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="text-center py-12 text-slate-400">
          <i data-lucide="folder-check" class="w-12 h-12 mx-auto mb-3 opacity-50"></i>
          <p class="text-sm">No borrowed items for this user.</p>
        </div>
      `}

      <button onclick="closeModal()" class="mt-5 w-full py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">
        Close
      </button>
    </div>
  `);

  lucide.createIcons();
}

function confirmPromoteUser(userId) {
  const user = state.users.find(u => Number(u.user_id) === Number(userId));

  if (!user) {
    showToast('User not found');
    return;
  }

  confirmBox(
    'Promote to Admin?',
    `${user.username} will be able to manage users, locations, join requests, and admin actions.`,
    async () => {
      try {
        await UserAPI.update(state.workspace.workspace_id, userId, { role: 'Admin' });
        closeModal();
        showToast(`${user.username} promoted to Admin`);
        await renderUsers();
      } catch (e) {
        showToast(e.message);
      }
    },
    {
      icon: 'shield-plus',
      iconBg: 'bg-purple-100',
      iconColor: 'text-purple-600',
      showIcon: false,
      confirmText: 'Promote',
      confirmClass: 'bg-purple-600 hover:bg-purple-700'
    }
  );
}
function confirmDismissAdmin(userId) {
  const user = state.users.find(u => Number(u.user_id) === Number(userId));

  if (!user) {
    showToast('User not found');
    return;
  }

  if (Number(user.user_id) === Number(state.user.user_id)) {
    showToast('You cannot dismiss yourself as admin');
    return;
  }

  confirmBox(
    'Dismiss as Admin?',
    `${user.username} will be changed back to Staff and lose admin permissions.`,
    async () => {
      try {
        await UserAPI.update(state.workspace.workspace_id, userId, { role: 'Staff' });
        closeModal();
        showToast(`${user.username} dismissed as Admin`);
        await renderUsers();
      } catch (e) {
        showToast(e.message);
      }
    },
    {
      icon: 'shield-minus',
      iconBg: 'bg-orange-100',
      iconColor: 'text-orange-600',
      showIcon: false,
      confirmText: 'Dismiss',
      confirmClass: 'bg-orange-500 hover:bg-orange-600'
    }
  );
}

async function changeUserRole(userId, role) {
  try {
    await UserAPI.update(state.workspace.workspace_id, userId, { role });
    showToast('Role updated');
    await renderUsers();
  } catch (e) {
    showToast(e.message);
  }
}

function removeUser(userId) {
  confirmBox('Remove user?', 'This user will lose access to current workspace.', async () => {
    try {
      await UserAPI.remove(state.workspace.workspace_id, userId);
      closeModal();
      showToast('User removed');
      await renderUsers();
    } catch (e) {
      showToast(e.message);
    }
  });
}

async function renderJoinRequests() {
  setLoading('Loading join requests...');

  try {
    const data = await JoinAPI.list(state.workspace.workspace_id);
    state.requests = data.requests || [];

    document.getElementById('main-content').innerHTML = `
      <div class="p-6 lg:p-8 fade-in">
        <h2 class="text-xl font-bold mb-6">Join Requests</h2>

        ${state.requests.length ? `
          <div class="space-y-3">
            ${state.requests.map(r => `
              <div class="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
                <div>
                  <p class="font-semibold text-sm">${esc(r.username)}</p>
                  <p class="text-xs text-slate-400">${esc(r.email)} · requested ${fmtDate(r.requested_at)}</p>
                </div>

                <div class="flex gap-2">
                  <button onclick="decideJoin(${r.request_id}, 'Approved')" class="px-4 py-2 bg-emerald-100 text-emerald-700 rounded-lg text-sm font-medium hover:bg-emerald-200 flex items-center gap-2">
                    <i data-lucide="check" class="w-4 h-4"></i> Approve
                  </button>

                  <button onclick="decideJoin(${r.request_id}, 'Rejected')" class="px-4 py-2 bg-red-100 text-red-700 rounded-lg text-sm font-medium hover:bg-red-200 flex items-center gap-2">
                    <i data-lucide="x" class="w-4 h-4"></i> Reject
                  </button>
                </div>
              </div>`).join('')}
          </div>` : emptyBox('inbox', 'No pending requests')}
      </div>`;
  } catch (e) {
    errorPage(e.message);
  }

  lucide.createIcons();
}

async function decideJoin(requestId, decision) {
  try {
    await JoinAPI.decide(requestId, decision);
    showToast(`Request ${decision}`);
    await renderJoinRequests();
  } catch (e) {
    showToast(e.message);
  }
}

function showFileQR(id) {
  const f = state.files.find(x => Number(x.file_id) === Number(id));
  if (!f) return;

  showQrModal(
    f.file_name,
    f.qr_code || `MNDOC-FILE-${id}`,
    'Print or scan this QR code to track this file'
  );
}

function showLocationQR(id) {
  const l = state.locations.find(x => Number(x.location_id) === Number(id));
  if (!l) return;

  showQrModal(
    l.location_name,
    l.qr_code || `MNDOC-LOC-${id}`,
    'Print or scan this QR code for this location'
  );
}

function showQrModal(title, qrText, hint) {
  openModal(`
    <div class="p-6 text-center">
      <h3 class="text-lg font-bold mb-1">${esc(title)}</h3>
      <p class="text-xs text-slate-400 mb-4 font-mono">${esc(qrText)}</p>

      <div id="qr-display" class="inline-block bg-white p-4 rounded-xl border border-slate-200 mb-4"></div>

      <p class="text-xs text-slate-500">${esc(hint)}</p>

      <div class="mt-4 flex justify-center gap-2 no-print">
        <button onclick="window.print()" class="px-6 py-2 text-white rounded-lg text-sm" style="background:var(--primary)">Print</button>
        <button onclick="closeModal()" class="px-6 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">Close</button>
      </div>
    </div>`);

  setTimeout(() => {
    const el = document.getElementById('qr-display');
    if (el) {
      new QRCode(el, {
        text: qrText,
        width: 180,
        height: 180,
        correctLevel: QRCode.CorrectLevel.M
      });
    }
  }, 50);
}

function openModal(html, options = {}) {
  stopDocumentCamera();
  stopDocumentOcrWorker();

  const container = document.getElementById('modal-container');
  const content = document.getElementById('modal-content');

  content.innerHTML = html;

  const size = options.size || 'md';

  const sizeClass = {
    sm: 'max-w-sm',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    full: 'max-w-[95vw]'
  }[size] || 'max-w-lg';

  content.className = `
    bg-white rounded-2xl shadow-2xl 
    w-[calc(100vw-2rem)] ${sizeClass}
    max-h-[90vh] overflow-y-auto
  `;

  container.classList.remove('hidden');

  lucide.createIcons();
}

function closeModal() {
  stopDocumentCamera();
  stopDocumentOcrWorker();

  document.getElementById('modal-container').classList.add('hidden');

  const content = document.getElementById('modal-content');

  if (content) {
    content.innerHTML = '';
    content.className = 'bg-white rounded-2xl shadow-2xl w-[calc(100vw-2rem)] max-w-lg max-h-[90vh] overflow-y-auto';
  }
}

function confirmBox(title, message, onConfirm, options = {}) {
  window._confirmAction = onConfirm;

  const showIcon = options.showIcon !== false;

  const icon = options.icon || 'alert-triangle';
  const iconBg = options.iconBg || 'bg-slate-100';
  const iconColor = options.iconColor || 'text-slate-600';
  const confirmText = options.confirmText || 'Confirm';
  const confirmClass = options.confirmClass || 'bg-slate-800 hover:bg-slate-900';

  const iconHtml = showIcon ? `
    <div class="w-14 h-14 rounded-full ${iconBg} flex items-center justify-center mx-auto mb-4">
      <i data-lucide="${icon}" class="w-6 h-6 ${iconColor}"></i>
    </div>
  ` : '';

  openModal(`
    <div class="p-6 text-center">
      ${iconHtml}

      <h3 class="text-lg font-bold mb-2">${esc(title)}</h3>
      <p class="text-sm text-slate-500 mb-5">${esc(message)}</p>

      <div class="flex gap-3">
        <button onclick="closeModal()" class="flex-1 py-2 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">
          Cancel
        </button>

        <button onclick="window._confirmAction()" class="flex-1 py-2 text-white rounded-lg text-sm font-medium ${confirmClass}">
          ${esc(confirmText)}
        </button>
      </div>
    </div>
  `);

  lucide.createIcons();
}

function emptyBox(icon, text) {
  return `
    <div class="text-center py-16 text-slate-400">
      <i data-lucide="${icon}" class="w-12 h-12 mx-auto mb-3 opacity-50"></i>
      <p>${esc(text)}</p>
    </div>`;
}

function errorPage(message) {
  document.getElementById('main-content').innerHTML = `
    <div class="p-8">
      <div class="bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl">
        <b>Error:</b> ${esc(message)}
      </div>
    </div>`;

  lucide.createIcons();
}

function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return h;
}

function configureResponsiveSidebar() {
  const apply = () => {
    const sb = document.getElementById('sidebar');

    if (window.innerWidth < 1024) {
      sb.classList.add('fixed', 'top-0', 'left-0', 'h-full', '-translate-x-full', 'transition-transform');
    } else {
      sb.classList.remove('fixed', 'top-0', 'left-0', '-translate-x-full', 'transition-transform');
    }
  };

  apply();
  window.addEventListener('resize', apply);
}

init();
