(() => {
  const escapeHtml = (value = '') => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const label = value => String(value || '').replaceAll('_', ' ');
  window.mountSparkleChatAdmin = (db) => {
    if (document.querySelector('#sparkle-chat-admin')) return;
    const section = document.createElement('section');
    section.id = 'sparkle-chat-admin'; section.className = 'card customer-card';
    section.innerHTML = `<div class="customer-toolbar"><div><h2>Sparkle customer care</h2><p class="muted">Review customer conversations, pending pickup requests, and the knowledge base.</p></div><button type="button" data-chat-action="refresh">Refresh inbox</button></div>
      <div class="sparkle-admin-metrics"><article><small>Conversations</small><b id="chat-total-conversations">—</b></article><article><small>Awaiting staff</small><b id="chat-needs-staff">—</b></article><article><small>Booking requests</small><b id="chat-pending-count">—</b></article></div>
      <section class="sparkle-admin-section"><h3>Booking requests awaiting confirmation</h3><p class="muted">Approving confirms the request with staff. Contact the customer to agree the collection time and final quote.</p><div class="table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Service / quantity</th><th>Preferred date</th><th>Pickup location</th><th>Notes</th><th>Action</th></tr></thead><tbody id="chat-booking-requests"></tbody></table><p id="chat-no-bookings" class="muted customer-empty hidden">No pending chat booking requests.</p></div></section>
      <section class="sparkle-admin-section"><h3>Customer conversations</h3><div class="sparkle-inbox-layout"><div class="table-wrap"><table><thead><tr><th>Started / updated</th><th>Status</th><th>Latest message</th><th>Action</th></tr></thead><tbody id="chat-conversations"></tbody></table><p id="chat-no-conversations" class="muted customer-empty hidden">No conversations yet.</p></div><div class="sparkle-thread"><div class="sparkle-thread-head"><b id="chat-thread-title">Select a conversation</b><div><button type="button" data-chat-action="takeover" disabled>Take over</button> <button type="button" data-chat-action="close" disabled>Close</button></div></div><div id="chat-thread-messages" class="sparkle-thread-messages"><p class="muted">Conversation history will appear here.</p></div><form id="chat-reply-form" class="sparkle-reply-form"><textarea name="reply" required maxlength="4000" placeholder="Reply as Sparkle staff…" disabled></textarea><button type="submit" disabled>Send reply</button></form></div></div></section>
      <section class="sparkle-admin-section"><h3>Knowledge base and FAQs</h3><p class="muted">Saved answers are matched to customer questions and returned immediately. Add keywords customers are likely to type.</p><form id="knowledge-form" class="sparkle-knowledge-form"><input type="hidden" name="id"><label>Title<input name="title" required maxlength="160" placeholder="e.g. Collection areas"></label><label>Category<input name="category" maxlength="80" value="FAQ"></label><label class="full">Match keywords<input name="keywords" maxlength="500" placeholder="price, cost, wash and fold, duvet"></label><label class="full">Answer shown to customers<textarea name="content" required maxlength="5000" rows="4" placeholder="Write the exact answer customers should receive"></textarea></label><label class="sparkle-knowledge-active"><input type="checkbox" name="active" checked> Active</label><button type="submit">Save knowledge</button><button type="button" data-chat-action="cancel-knowledge">Clear</button><p id="knowledge-message" class="muted full" role="status"></p></form><div class="table-wrap"><table><thead><tr><th>Topic</th><th>Keywords</th><th>Answer</th><th>State</th><th>Updated</th><th>Action</th></tr></thead><tbody id="knowledge-entries"></tbody></table></div></section>`;
    document.querySelector('#admin-tools').insertAdjacentElement('afterend', section);
    const $ = selector => section.querySelector(selector);
    let selectedConversation = '';
    let knowledgeCache = [];
    const date = value => value ? new Date(value).toLocaleString() : '—';

    async function loadRequests() {
      const { data, error } = await db.from('chat_booking_requests').select('*').eq('status', 'pending').order('created_at', { ascending: false });
      if (error) { $('#chat-no-bookings').textContent = error.message; $('#chat-no-bookings').classList.remove('hidden'); return; }
      $('#chat-pending-count').textContent = data?.length || 0;
      $('#chat-no-bookings').classList.toggle('hidden', Boolean(data?.length));
      $('#chat-booking-requests').innerHTML = (data || []).map(item => `<tr><td><b>${escapeHtml(item.customer_name)}</b><br><small>${escapeHtml(date(item.created_at))}</small></td><td><a href="tel:${escapeHtml(item.phone)}">${escapeHtml(item.phone)}</a></td><td>${escapeHtml(item.service_name)}<br>${escapeHtml(item.quantity)}</td><td>${escapeHtml(item.preferred_date)}</td><td>${escapeHtml(item.location)}</td><td>${escapeHtml(item.notes || '—')}</td><td><button type="button" data-chat-action="approve-request" data-id="${escapeHtml(item.id)}">Approve</button> <button class="danger" type="button" data-chat-action="reject-request" data-id="${escapeHtml(item.id)}">Reject</button></td></tr>`).join('');
    }
    async function loadConversations() {
      const [{ data, error }, { data: messages }] = await Promise.all([
        db.from('chat_conversations').select('id,status,created_at,updated_at').order('updated_at', { ascending: false }).limit(60),
        db.from('chat_messages').select('conversation_id,sender,content,created_at').order('created_at', { ascending: false }).limit(300),
      ]);
      if (error) { $('#chat-no-conversations').textContent = error.message; $('#chat-no-conversations').classList.remove('hidden'); return; }
      const latest = new Map();
      for (const item of messages || []) if (!latest.has(item.conversation_id)) latest.set(item.conversation_id, item);
      $('#chat-total-conversations').textContent = data?.length || 0;
      $('#chat-needs-staff').textContent = (data || []).filter(item => item.status === 'human_requested' || item.status === 'staff_replied').length;
      $('#chat-no-conversations').classList.toggle('hidden', Boolean(data?.length));
      $('#chat-conversations').innerHTML = (data || []).map(item => { const latestMessage = latest.get(item.id); return `<tr><td>${escapeHtml(date(item.updated_at || item.created_at))}</td><td>${escapeHtml(label(item.status))}</td><td>${escapeHtml(latestMessage?.content || 'No messages yet')}</td><td><button type="button" data-chat-action="open-thread" data-id="${escapeHtml(item.id)}">Open</button> <button class="danger" type="button" data-chat-action="delete-conversation" data-id="${escapeHtml(item.id)}" aria-label="Delete conversation">Delete</button></td></tr>`; }).join('');
      if (selectedConversation && data?.some(item => item.id === selectedConversation)) await loadThread();
    }
    async function loadThread() {
      const { data, error } = await db.from('chat_messages').select('id,sender,content,created_at').eq('conversation_id', selectedConversation).order('created_at', { ascending: true }).limit(200);
      if (error) { $('#chat-thread-messages').textContent = error.message; return; }
      $('#chat-thread-title').textContent = `Conversation · ${selectedConversation.slice(0, 8)}`;
      $('#chat-thread-messages').innerHTML = (data || []).map(item => `<article class="sparkle-thread-message ${escapeHtml(item.sender)}"><small>${escapeHtml(label(item.sender))} · ${escapeHtml(date(item.created_at))}</small><p>${escapeHtml(item.content)}</p></article>`).join('') || '<p class="muted">No messages yet.</p>';
      $('#chat-thread-messages').scrollTop = $('#chat-thread-messages').scrollHeight;
      $('#chat-reply-form textarea').disabled = false; $('#chat-reply-form button').disabled = false;
      section.querySelector('[data-chat-action="takeover"]').disabled = false;
      section.querySelector('[data-chat-action="close"]').disabled = false;
    }
    async function loadKnowledge() {
      const { data, error } = await db.from('knowledge_base').select('*').order('category').order('title');
      if (error) { $('#knowledge-message').textContent = error.message; return; }
      knowledgeCache = data || [];
      $('#knowledge-entries').innerHTML = knowledgeCache.map(item => `<tr><td><b>${escapeHtml(item.title)}</b><br><small>${escapeHtml(item.category)}</small></td><td>${escapeHtml((item.keywords || []).join(', ') || '—')}</td><td>${escapeHtml(item.content)}</td><td>${item.active ? 'Active' : 'Paused'}</td><td>${escapeHtml(date(item.updated_at))}</td><td><button type="button" data-chat-action="edit-knowledge" data-id="${escapeHtml(item.id)}">Edit</button> <button class="danger" type="button" data-chat-action="delete-knowledge" data-id="${escapeHtml(item.id)}">Delete</button></td></tr>`).join('');
    }
    async function refresh() { await Promise.all([loadRequests(), loadConversations(), loadKnowledge()]); }
    section.addEventListener('click', async event => {
      const button = event.target.closest('[data-chat-action]'); if (!button) return;
      const action = button.dataset.chatAction;
      if (action === 'refresh') return refresh();
      if (action === 'open-thread') { selectedConversation = button.dataset.id; return loadThread(); }
      if (action === 'delete-conversation') {
        if (!confirm('Delete this conversation, its messages, and any pickup request linked to it? This cannot be undone.')) return;
        const conversationToDelete = button.dataset.id;
        const { error } = await db.from('chat_conversations').delete().eq('id', conversationToDelete);
        if (error) return alert(error.message);
        if (selectedConversation === conversationToDelete) {
          selectedConversation = '';
          $('#chat-thread-title').textContent = 'Select a conversation';
          $('#chat-thread-messages').innerHTML = '<p class="muted">Conversation history will appear here.</p>';
          $('#chat-reply-form').reset();
          $('#chat-reply-form textarea').disabled = true;
          $('#chat-reply-form button').disabled = true;
          section.querySelector('[data-chat-action="takeover"]').disabled = true;
          section.querySelector('[data-chat-action="close"]').disabled = true;
        }
        return refresh();
      }
      if (action === 'takeover') { if (!selectedConversation) return; const { error } = await db.from('chat_conversations').update({ status: 'human_requested', updated_at: new Date().toISOString() }).eq('id', selectedConversation); if (error) return alert(error.message); return refresh(); }
      if (action === 'close') { if (!selectedConversation) return; const { error } = await db.from('chat_conversations').update({ status: 'closed', updated_at: new Date().toISOString() }).eq('id', selectedConversation); if (error) return alert(error.message); return refresh(); }
      if (action === 'approve-request' || action === 'reject-request') {
        const { data: { user } } = await db.auth.getUser();
        const { error } = await db.from('chat_booking_requests').update({ status: action === 'approve-request' ? 'approved' : 'rejected', reviewed_by: user?.id, reviewed_at: new Date().toISOString() }).eq('id', button.dataset.id);
        if (error) return alert(error.message); return loadRequests();
      }
      if (action === 'edit-knowledge') {
        const item = knowledgeCache.find(entry => entry.id === button.dataset.id); if (!item) return;
        const form = $('#knowledge-form'); form.elements.id.value = item.id; form.elements.title.value = item.title; form.elements.category.value = item.category; form.elements.keywords.value = (item.keywords || []).join(', '); form.elements.content.value = item.content; form.elements.active.checked = item.active; form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (action === 'delete-knowledge') { if (!confirm('Delete this knowledge base entry?')) return; const { error } = await db.from('knowledge_base').delete().eq('id', button.dataset.id); if (error) return alert(error.message); return loadKnowledge(); }
      if (action === 'cancel-knowledge') { $('#knowledge-form').reset(); $('#knowledge-form').elements.id.value = ''; $('#knowledge-message').textContent = ''; }
    });
    $('#knowledge-form').addEventListener('submit', async event => {
      event.preventDefault(); const form = new FormData(event.currentTarget); const { data: { user } } = await db.auth.getUser();
      const values = { title: String(form.get('title')).trim(), category: String(form.get('category') || 'FAQ').trim() || 'FAQ', keywords: String(form.get('keywords') || '').split(',').map(word => word.trim()).filter(Boolean).slice(0, 30), content: String(form.get('content')).trim(), active: form.get('active') === 'on', updated_by: user?.id, updated_at: new Date().toISOString() };
      const id = String(form.get('id') || ''); const result = id ? await db.from('knowledge_base').update(values).eq('id', id) : await db.from('knowledge_base').insert(values);
      if (result.error) { $('#knowledge-message').textContent = result.error.message; return; }
      event.currentTarget.reset(); event.currentTarget.elements.id.value = ''; $('#knowledge-message').textContent = 'Knowledge base entry saved.'; await loadKnowledge();
    });
    $('#chat-reply-form').addEventListener('submit', async event => {
      event.preventDefault(); if (!selectedConversation) return;
      const form = new FormData(event.currentTarget); const reply = String(form.get('reply') || '').trim(); if (!reply) return;
      const { error: messageError } = await db.from('chat_messages').insert({ conversation_id: selectedConversation, sender: 'staff', content: reply });
      if (messageError) return alert(messageError.message);
      const { error } = await db.from('chat_conversations').update({ status: 'human_requested', updated_at: new Date().toISOString() }).eq('id', selectedConversation);
      if (error) alert(error.message); event.currentTarget.reset(); await refresh();
    });
    refresh();
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15000);
  };
})();
