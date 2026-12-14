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
      bubble.textContent = message.content;
      messageList.appendChild(bubble);
    });
    messageList.scrollTop = messageList.scrollHeight;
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

    try {
      const result = await ChatbotAPI.ask(context.workspaceId, message, history);
      pendingMessage.content = result.reply || 'I could not find a response for that request.';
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
