(() => {
  const db = window.sparkleSupabaseClient;
  if (!db) return;
  const guestStore = 'sparkle-chat-guest-key';
  const conversationStore = 'sparkle-chat-conversation-id';
  const makeId = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  let guestKey = localStorage.getItem(guestStore);
  if (!guestKey) { guestKey = makeId(); localStorage.setItem(guestStore, guestKey); }
  let conversationId = localStorage.getItem(conversationStore) || '';
  let pollTimer;
  let sending = false;
  const launcher = document.createElement('button');
  launcher.className = 'sparkle-chat-launcher'; launcher.type = 'button'; launcher.textContent = '✦ Chat with Sparkle'; launcher.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('section');
  panel.className = 'sparkle-chat-panel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Sparkle Laundry customer care');
  panel.innerHTML = '<header class="sparkle-chat-head"><div><h2>Sparkle chat</h2><p>Here to help with your laundry, anytime</p></div><button type="button" class="sparkle-chat-close" aria-label="Close chat">×</button></header><div class="sparkle-chat-messages" aria-live="polite" aria-label="Conversation"></div><p class="sparkle-chat-status">Replies use the Sparkle knowledge base. Staff confirm pickup requests and final prices.</p><form class="sparkle-chat-compose"><label class="sparkle-chat-sr-only" for="sparkle-chat-input">Your message</label><textarea id="sparkle-chat-input" maxlength="2000" placeholder="Ask about services or start a booking…" required></textarea><button type="submit">Send</button></form>';
  document.body.append(launcher, panel);
  const messagesEl = panel.querySelector('.sparkle-chat-messages');
  const input = panel.querySelector('textarea');
  const sendButton = panel.querySelector('form button');
  const status = panel.querySelector('.sparkle-chat-status');
  const seen = new Set();
  function renderMessages(messages = []) {
    const priorScroll = messagesEl.scrollTop + messagesEl.clientHeight >= messagesEl.scrollHeight - 40;
    if (!messages.length && !conversationId) messagesEl.innerHTML = '<div class="sparkle-chat-msg assistant">Hi! I’m Sparkle Laundry help. Ask me about our services, prices, pickup options, or say “I’d like to book” to get started.</div>';
    for (const item of messages) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      const bubble = document.createElement('div'); bubble.className = `sparkle-chat-msg ${item.sender}`; bubble.textContent = item.content; messagesEl.appendChild(bubble);
    }
    if (priorScroll || messagesEl.scrollHeight < messagesEl.clientHeight + 20) messagesEl.scrollTop = messagesEl.scrollHeight;
  }
  async function sync(action = 'poll', message = '') {
    const { data, error } = await db.functions.invoke('sparkle-chat', { body: { action, message, guest_key: guestKey, conversation_id: conversationId || undefined } });
    if (error) throw error;
    if (data.conversation_id && data.conversation_id !== conversationId) { conversationId = data.conversation_id; localStorage.setItem(conversationStore, conversationId); }
    renderMessages(data.messages || []);
    if (data.status === 'human_requested') status.textContent = 'A Sparkle team member has this conversation and will reply here.';
    return data;
  }
  async function poll() { if (!conversationId || panel.hidden) return; try { await sync('poll'); } catch { /* the next poll retries */ } }
  function openPanel() { panel.hidden = false; launcher.setAttribute('aria-expanded', 'true'); launcher.textContent = '✦ Sparkle chat'; renderMessages([]); input.focus(); sync('poll').catch(() => { status.textContent = 'Chat service is not ready. Please call 0714 884 592 for help.'; }); pollTimer = setInterval(poll, 5000); }
  function closePanel() { panel.hidden = true; launcher.setAttribute('aria-expanded', 'false'); launcher.textContent = '✦ Chat with Sparkle'; clearInterval(pollTimer); }
  launcher.addEventListener('click', () => panel.hidden ? openPanel() : closePanel());
  panel.querySelector('.sparkle-chat-close').addEventListener('click', closePanel);
  panel.querySelector('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || sending) return;
    sending = true; sendButton.disabled = true; status.textContent = 'Finding an answer…'; status.classList.remove('sparkle-chat-error');
    try { const data = await sync('send', message); input.value = ''; status.textContent = data.human_requested ? 'A Sparkle team member will reply here.' : 'Replies use the Sparkle knowledge base. Staff confirm pickup requests and final prices.'; }
    catch (error) { status.textContent = error.message || 'Message could not be sent. Please try again or call 0714 884 592.'; status.classList.add('sparkle-chat-error'); }
    finally { sending = false; sendButton.disabled = false; input.focus(); }
  });
})();
