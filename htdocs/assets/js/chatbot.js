(function () {
  const root = document.getElementById('manaweyy-chatbot');
  if (!root) return;

  const panel = document.getElementById('manaweyy-chat-panel');
  const toggle = document.getElementById('manaweyy-chat-toggle');
  const closeButton = document.getElementById('manaweyy-chat-close');
  const form = document.getElementById('manaweyy-chat-form');
  const input = document.getElementById('manaweyy-chat-input');
  const sendButton = document.getElementById('manaweyy-chat-send');
  const messageList = document.getElementById('manaweyy-chat-messages');

  let context = { user: null, workspaceId: null, workspaceName: null };
  let messages = [];
  let isPending = false;

  function resetConversation() {
    messages = [{ role: 'assistant', content: 'Tell me which matter or document you need. I can search firm matter IDs, client references, court case numbers, document types, recorded locations and current holders.' }];
    renderMessages();
  }

  function renderMessages() {
    messageList.replaceChildren();
    messages.forEach((message) => {
      const bubble = document.createElement('div');
      bubble.className = `manaweyy-chat-message${message.role === 'user' ? ' is-user' : ''}${message.pending ? ' is-pending' : ''}`;
      if (message.files && message.files.length) {
        const details = document.createElement('details');
        details.className = 'manaweyy-chat-explanation';
        const summary = document.createElement('summary');
        summary.textContent = 'Show assistant explanation';
        const explanation = document.createElement('div');
        explanation.textContent = message.content;
        details.append(summary, explanation);
        bubble.appendChild(details);
        const list = document.createElement('div');
        list.className = 'manaweyy-chat-results';
        message.files.forEach((file) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'manaweyy-chat-file';
          const name = document.createElement('strong');
          name.textContent = file.file_name;
          const metadata = document.createElement('span');
          metadata.textContent = [file.location_name || 'Location not recorded', file.status || 'Status not recorded', file.borrowed_by_username ? `Held by ${file.borrowed_by_username}` : null].filter(Boolean).join(' · ');
          const action = document.createElement('span');
          action.className = 'manaweyy-chat-file-action';
          action.textContent = 'Open file details';
          button.append(name, metadata, action);
          button.addEventListener('click', async () => {
            if (typeof window.openAssistantFile !== 'function') return;
            const opened = await window.openAssistantFile(file.file_id, message.workspaceId);
            if (opened) setOpen(false);
          });
          list.appendChild(button);
        });
        bubble.appendChild(list);
      } else {
        bubble.textContent = message.content;
      }
      messageList.appendChild(bubble);
    });
    messageList.scrollTop = messageList.scrollHeight;
  }

  function mentionedFiles(reply, files) {
    const text = reply.toLocaleLowerCase();
    const hasReference = (value) => {
      if (!value || String(value).length < 4) return false;
      const needle = String(value).toLocaleLowerCase();
      let index = text.indexOf(needle);
      while (index !== -1) {
        const before = text[index - 1] || '';
        const after = text[index + needle.length] || '';
        if (!/[a-z0-9]/i.test(before) && !/[a-z0-9]/i.test(after)) return true;
        index = text.indexOf(needle, index + 1);
      }
      return false;
    };
    const counts = new Map();
    files.forEach((file) => [file.firm_matter_id, file.court_case_number, file.file_name].forEach((value) => {
      if (value) { const key = String(value).toLocaleLowerCase(); counts.set(key, (counts.get(key) || 0) + 1); }
    }));
    return files.filter((file) => [file.firm_matter_id, file.court_case_number, file.file_name].some((value) => value && counts.get(String(value).toLocaleLowerCase()) === 1 && hasReference(value)));
  }

  function setOpen(open) {
    panel.classList.toggle('hidden', !open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Close file assistant' : 'Open file assistant');
    toggle.innerHTML = `<i data-lucide="${open ? 'x' : 'message-circle'}"></i><span>${open ? 'Close' : 'Assistant'}</span>`;
    if (window.lucide) window.lucide.createIcons();
    if (open) window.setTimeout(() => input.focus(), 0);
  }

  async function sendMessage(rawMessage) {
    const message = rawMessage.trim();
    if (!message || isPending || !context.workspaceId) return;

    const history = messages.filter((item) => !item.pending).slice(-8).map(({ role, content }) => ({ role, content }));
    messages.push({ role: 'user', content: message });
    const pendingMessage = { role: 'assistant', content: 'Searching file records…', pending: true };
    messages.push(pendingMessage);
    isPending = true;
    input.value = '';
    input.disabled = true;
    sendButton.disabled = true;
    renderMessages();

    const requestWorkspaceId = context.workspaceId;
    try {
      const result = await ChatbotAPI.ask(requestWorkspaceId, message, history);
      if (String(context.workspaceId) !== String(requestWorkspaceId)) return;
      pendingMessage.content = result.reply || 'I could not find a response for that request.';
      const workspaceId = requestWorkspaceId;
      try {
        const resultFiles = await FileAPI.list(workspaceId);
        if (String(context.workspaceId) === String(workspaceId)) {
          pendingMessage.files = mentionedFiles(pendingMessage.content, resultFiles.files || []);
          pendingMessage.workspaceId = workspaceId;
        }
      } catch (_) {}
      delete pendingMessage.pending;
    } catch (error) {
      pendingMessage.content = error.message || 'The assistant is unavailable. Check its setup and try again.';
      delete pendingMessage.pending;
    } finally {
      isPending = false;
      input.disabled = false;
      sendButton.disabled = false;
      renderMessages();
      input.focus();
    }
  }

  toggle.addEventListener('click', () => setOpen(panel.classList.contains('hidden')));
  closeButton.addEventListener('click', () => setOpen(false));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(input.value);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.classList.contains('hidden')) setOpen(false);
  });

  window.ManaweyyChatbot = {
    setContext(nextContext) {
      const next = nextContext || {};
      const nextWorkspaceId = next.workspaceId || null;
      if (String(nextWorkspaceId) !== String(context.workspaceId)) {
        setOpen(false);
        resetConversation();
      }

      context = {
        user: next.user || null,
        workspaceId: nextWorkspaceId,
        workspaceName: next.workspaceName || null
      };
      root.classList.toggle('hidden', !context.user || !context.workspaceId);
    }
  };

  resetConversation();
})();
