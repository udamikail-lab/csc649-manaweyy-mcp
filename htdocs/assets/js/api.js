const API_BASE = 'backend';

async function api(path, options = {}) {
  const init = {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    credentials: 'same-origin'
  };

  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }

  const res = await fetch(`${API_BASE}${path}`, init);

  let json;

  try {
    json = await res.json();
  } catch (e) {
    json = {
      success: false,
      message: 'Invalid server response'
    };
  }

  if (!json.success) {
    throw new Error(json.message || 'Request failed');
  }

  if (json.data !== undefined) {
    return json.data;
  }

  const { success, ...payload } = json;
  return payload;
}

const AuthAPI = {
  me: () => api('/auth/me.php'),

  login: (username, password) => api('/auth/login.php', {
    method: 'POST',
    body: {
      username,
      password
    }
  }),

  register: (username, email, password) => api('/auth/register.php', {
    method: 'POST',
    body: {
      username,
      email,
      password
    }
  }),

  logout: () => api('/auth/logout.php')
};

const WorkspaceAPI = {
  list: () => api('/api/workspaces.php'),

  create: (workspace_name) => api('/api/workspaces.php', {
    method: 'POST',
    body: {
      workspace_name
    }
  }),

  update: (workspace_id, workspace_name) => api('/api/workspaces.php', {
    method: 'PUT',
    body: {
      workspace_id,
      workspace_name
    }
  }),

  remove: (workspace_id) => api('/api/workspaces.php', {
    method: 'DELETE',
    body: {
      workspace_id
    }
  }),

  reopen: (workspace_id) => api('/api/workspaces.php', {
    method: 'PUT',
    body: {
      workspace_id,
      action: 'reopen'
    }
  })
};

const JoinAPI = {
  request: (workspaceName, workspaceCode) => api('/api/join_requests.php', {
    method: 'POST',
    body: {
      workspace_name: workspaceName,
      workspace_code: workspaceCode
    }
  }),

  list: (workspace_id) => api(`/api/join_requests.php?workspace_id=${encodeURIComponent(workspace_id)}`),

  decide: (request_id, decision) => api('/api/join_requests.php', {
    method: 'PUT',
    body: {
      request_id,
      decision
    }
  })
};

const UserAPI = {
  list: (workspace_id) => api(`/api/users.php?workspace_id=${encodeURIComponent(workspace_id)}`),

  update: (workspace_id, user_id, changes) => api('/api/users.php', {
    method: 'PUT',
    body: {
      workspace_id,
      user_id,
      ...changes
    }
  }),

  remove: (workspace_id, user_id) => api('/api/users.php', {
    method: 'DELETE',
    body: {
      workspace_id,
      user_id
    }
  })
};

const LocationAPI = {
  list: (workspace_id) => api(`/api/locations.php?workspace_id=${encodeURIComponent(workspace_id)}`),

  create: (data) => api('/api/locations.php', {
    method: 'POST',
    body: data
  }),

  update: (data) => api('/api/locations.php', {
    method: 'PUT',
    body: data
  }),

  remove: (workspace_id, location_id) => api('/api/locations.php', {
    method: 'DELETE',
    body: {
      workspace_id,
      location_id
    }
  })
};

const FileAPI = {
  list: (workspace_id) => api(`/api/files.php?workspace_id=${encodeURIComponent(workspace_id)}`),

  create: (data) => api('/api/files.php', {
    method: 'POST',
    body: data
  }),

  update: (data) => api('/api/files.php', {
    method: 'PUT',
    body: data
  }),

  remove: (workspace_id, file_id) => api('/api/files.php', {
    method: 'DELETE',
    body: {
      workspace_id,
      file_id
    }
  }),

  action: (data) => api('/api/file_actions.php', {
    method: 'POST',
    body: data
  })
};

const MovementAPI = {
  list: (workspace_id) => api(`/api/movements.php?workspace_id=${encodeURIComponent(workspace_id)}`),

  file: (workspace_id, file_id) => api(`/api/movements.php?workspace_id=${encodeURIComponent(workspace_id)}&file_id=${encodeURIComponent(file_id)}`)
};

const DashboardAPI = {
  get: (workspace_id) => api(`/api/dashboard.php?workspace_id=${encodeURIComponent(workspace_id)}`)
};

const ChatbotAPI = {
  ask: (workspace_id, message, history = []) => api('/api/chatbot.php', {
    method: 'POST',
    body: { workspace_id, message, history }
  })
};

const MetadataAPI = {
  suggest: (workspace_id, text) => api('/api/extract_metadata.php', {
    method: 'POST', body: { workspace_id, text }
  })
};
