(() => {
  const escapeHtml = (value = '') => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const label = value => String(value || '').replaceAll('_', ' ');
  window.mountSparkleAiAdmin = (db) => {
    if (document.querySelector('#sparkle-ai-admin')) return;
    const section = document.createElement('section');
    section.id = 'sparkle-ai-admin'; section.className = 'card customer-card';
    section.innerHTML = `<div class="customer-toolbar"><div><h2>Sparkle AI care desk</h2><p class="muted">Review assistant conversations and pending customer booking requests.</p></div><button type="button" data-ai-action="refresh">Refresh AI inbox</button></div>
      <div class="sparkle-admin-metrics"><article><small>Conversations</small><b id="ai-total-conversations">—</b></article><article><small>Awaiting staff</small><b id="ai-needs-staff">—</b></article><article><small>Booking requests</small><b id="ai-pending-count">—</b></article></div>
      <section class="sparkle-admin-section"><h3>Booking requests awaiting confirmation</h3><p class="muted">Approving confirms the request with staff. Contact the customer to agree the collection time and final quote.</p><div class="table-wrap"><table><thead><tr><th>Customer</th><th>Phone</th><th>Service / quantity</th><th>Preferred date</th><th>Pickup location</th><th>Notes</th><th>Action</th></tr></thead><tbody id="ai-booking-requests"></tbody></table><p id="ai-no-bookings" class="muted customer-empty hidden">No pending AI booking requests.</p></div></section>
      <section class="sparkle-admin-section"><h3>Customer conversations</h3><div class="sparkle-inbox-layout"><div class="table-wrap"><table><thead><tr><th>Started / updated</th><th>Status</th><th>Latest message</th><th>Action</th></tr></thead><tbody id="ai-conversations"></tbody></table><p id="ai-no-conversations" class="muted customer-empty hidden">No conversations yet.</p></div><div class="sparkle-thread"><div class="sparkle-thread-head"><b id="ai-thread-title">Select a conversation</b><div><button type="button" data-ai-action="takeover" disabled>Take over</button> <button type="button" data-ai-action="close" disabled>Close</button></div></div><div id="ai-thread-messages" class="sparkle-thread-messages"><p class="muted">Conversation history will appear here.</p></div><form id="ai-reply-form" class="sparkle-reply-form"><textarea name="reply" required maxlength="4000" placeholder="Reply as Sparkle staff…" disabled></textarea><button type="submit" disabled>Send reply</button></form></div></div></section>
      <section class="sparkle-admin-section"><h3>AI knowledge and FAQs</h3><p class="muted">Keep answers up to date. Active notes are supplied to Sparkle AI when it replies.</p><form id="ai-knowledge-form" class="sparkle-knowledge-form"><input type="hidden" name="id"><label>Title<input name="title" required maxlength="160" placeholder="e.g. Collection areas"></label><label>Category<input name="category" maxlength="80" value="FAQ"></label><label class="full">Information for the assistant<textarea name="content" required maxlength="5000" rows="4" placeholder="Write the accurate service information or answer"></textarea></label><label class="sparkle-knowledge-active"><input type="checkbox" name="active" checked> Active</label><button type="submit">Save knowledge</button><button type="button" data-ai-action="cancel-knowledge">Clear</button><p id="ai-knowledge-message" class="muted full" role="status"></p></form><div class="table-wrap"><table><thead><tr><th>Topic</th><th>Information</th><th>State</th><th>Updated</th><th>Action</th></tr></thead><tbody id="ai-knowledge"></tbody></table></div></section>`;
    document.querySelector('#admin-tools').insertAdjacentElement('afterend', section);
    const $ = selector => section.querySelector(selector);
    let selectedConversation = '';
    let knowledgeCache = [];
    const date = value => value ? new Date(value).toLocaleString() : '—';

    async function loadRequests() {
      const { data, error } = await db.from('sparkle_ai_booking_requests').select('*').eq('status', 'pending').order('created_at', { ascending: false });
      if (error) { $('#ai-no-bookings').textContent = error.message; $('#ai-no-bookings').classList.remove('hidden'); return; }
      $('#ai-pending-count').textContent = data?.length || 0;
      $('#ai-no-bookings').classList.toggle('hidden', Boolean(data?.length));
      $('#ai-booking-requests').innerHTML = (data || []).map(item => `<tr><td><b>${escapeHtml(item.customer_name)}</b><br><small>${escapeHtml(date(item.created_at))}</small></td><td><a href="tel:${escapeHtml(item.phone)}">${escapeHtml(item.phone)}</a></td><td>${escapeHtml(item.service_name)}<br>${escapeHtml(item.quantity)}</td><td>${escapeHtml(item.preferred_date)}</td><td>${escapeHtml(item.location)}</td><td>${escapeHtml(item.notes || '—')}</td><td><button type="button" data-ai-action="approve-request" data-id="${escapeHtml(item.id)}">Approve</button> <button class="danger" type="button" data-ai-action="reject-request" data-id="${escapeHtml(item.id)}">Reject</button></td></tr>`).join('');
    }
    async function loadConversations() {
      const [{ data, error }, { data: messages }] = await Promise.all([
        db.from('sparkle_ai_conversations').select('id,status,created_at,updated_at').order('updated_at', { ascending: false }).limit(60),
        db.from('sparkle_ai_messages').select('conversation_id,sender,content,created_at').order('created_at', { ascending: false }).limit(300),
      ]);
      if (error) { $('#ai-no-conversations').textContent = error.message; $('#ai-no-conversations').classList.remove('hidden'); return; }
      const latest = new Map();
      for (const item of messages || []) if (!latest.has(item.conversation_id)) latest.set(item.conversation_id, item);
      $('#ai-total-conversations').textContent = data?.length || 0;
      $('#ai-needs-staff').textContent = (data || []).filter(item => item.status === 'human_requested' || item.status === 'staff_replied').length;
      $('#ai-no-conversations').classList.toggle('hidden', Boolean(data?.length));
      $('#ai-conversations').innerHTML = (data || []).map(item => { const latestMessage = latest.get(item.id); return `<tr><td>${escapeHtml(date(item.updated_at || item.created_at))}</td><td>${escapeHtml(label(item.status))}</td><td>${escapeHtml(latestMessage?.content || 'No messages yet')}</td><td><button type="button" data-ai-action="open-thread" data-id="${escapeHtml(item.id)}">Open</button></td></tr>`; }).join('');
      if (selectedConversation && data?.some(item => item.id === selectedConversation)) await loadThread();
    }
    async function loadThread() {
      const { data, error } = await db.from('sparkle_ai_messages').select('id,sender,content,created_at').eq('conversation_id', selectedConversation).order('created_at', { ascending: true }).limit(200);
      if (error) { $('#ai-thread-messages').textContent = error.message; return; }
      $('#ai-thread-title').textContent = `Conversation · ${selectedConversation.slice(0, 8)}`;
      $('#ai-thread-messages').innerHTML = (data || []).map(item => `<article class="sparkle-thread-message ${escapeHtml(item.sender)}"><small>${escapeHtml(label(item.sender))} · ${escapeHtml(date(item.created_at))}</small><p>${escapeHtml(item.content)}</p></article>`).join('') || '<p class="muted">No messages yet.</p>';
      $('#ai-thread-messages').scrollTop = $('#ai-thread-messages').scrollHeight;
      $('#ai-reply-form textarea').disabled = false; $('#ai-reply-form button').disabled = false;
      section.querySelector('[data-ai-action="takeover"]').disabled = false;
      section.querySelector('[data-ai-action="close"]').disabled = false;
    }
    async function loadKnowledge() {
      const { data, error } = await db.from('sparkle_ai_knowledge').select('*').order('category').order('title');
      if (error) { $('#ai-knowledge-message').textContent = error.message; return; }
      knowledgeCache = data || [];
      $('#ai-knowledge').innerHTML = knowledgeCache.map(item => `<tr><td><b>${escapeHtml(item.title)}</b><br><small>${escapeHtml(item.category)}</small></td><td>${escapeHtml(item.content)}</td><td>${item.active ? 'Active' : 'Paused'}</td><td>${escapeHtml(date(item.updated_at))}</td><td><button type="button" data-ai-action="edit-knowledge" data-id="${escapeHtml(item.id)}">Edit</button> <button class="danger" type="button" data-ai-action="delete-knowledge" data-id="${escapeHtml(item.id)}">Delete</button></td></tr>`).join('');
    }
    async function refresh() { await Promise.all([loadRequests(), loadConversations(), loadKnowledge()]); }
    section.addEventListener('click', async event => {
      const button = event.target.closest('[data-ai-action]'); if (!button) return;
      const action = button.dataset.aiAction;
      if (action === 'refresh') return refresh();
      if (action === 'open-thread') { selectedConversation = button.dataset.id; return loadThread(); }
      if (action === 'takeover') { if (!selectedConversation) return; const { error } = await db.from('sparkle_ai_conversations').update({ status: 'human_requested', updated_at: new Date().toISOString() }).eq('id', selectedConversation); if (error) return alert(error.message); return refresh(); }
      if (action === 'close') { if (!selectedConversation) return; const { error } = await db.from('sparkle_ai_conversations').update({ status: 'closed', updated_at: new Date().toISOString() }).eq('id', selectedConversation); if (error) return alert(error.message); return refresh(); }
      if (action === 'approve-request' || action === 'reject-request') {
        const { data: { user } } = await db.auth.getUser();
        const { error } = await db.from('sparkle_ai_booking_requests').update({ status: action === 'approve-request' ? 'approved' : 'rejected', reviewed_by: user?.id, reviewed_at: new Date().toISOString() }).eq('id', button.dataset.id);
        if (error) return alert(error.message); return loadRequests();
      }
      if (action === 'edit-knowledge') {
        const item = knowledgeCache.find(entry => entry.id === button.dataset.id); if (!item) return;
        const form = $('#ai-knowledge-form'); form.elements.id.value = item.id; form.elements.title.value = item.title; form.elements.category.value = item.category; form.elements.content.value = item.content; form.elements.active.checked = item.active; form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (action === 'delete-knowledge') { if (!confirm('Delete this assistant knowledge item?')) return; const { error } = await db.from('sparkle_ai_knowledge').delete().eq('id', button.dataset.id); if (error) return alert(error.message); return loadKnowledge(); }
      if (action === 'cancel-knowledge') { $('#ai-knowledge-form').reset(); $('#ai-knowledge-form').elements.id.value = ''; $('#ai-knowledge-message').textContent = ''; }
    });
    $('#ai-knowledge-form').addEventListener('submit', async event => {
      event.preventDefault(); const form = new FormData(event.currentTarget); const { data: { user } } = await db.auth.getUser();
      const values = { title: String(form.get('title')).trim(), category: String(form.get('category') || 'FAQ').trim() || 'FAQ', content: String(form.get('content')).trim(), active: form.get('active') === 'on', updated_by: user?.id, updated_at: new Date().toISOString() };
      const id = String(form.get('id') || ''); const result = id ? await db.from('sparkle_ai_knowledge').update(values).eq('id', id) : await db.from('sparkle_ai_knowledge').insert(values);
      if (result.error) { $('#ai-knowledge-message').textContent = result.error.message; return; }
      event.currentTarget.reset(); event.currentTarget.elements.id.value = ''; $('#ai-knowledge-message').textContent = 'Assistant knowledge saved.'; await loadKnowledge();
    });
    $('#ai-reply-form').addEventListener('submit', async event => {
      event.preventDefault(); if (!selectedConversation) return;
      const form = new FormData(event.currentTarget); const reply = String(form.get('reply') || '').trim(); if (!reply) return;
      const { error: messageError } = await db.from('sparkle_ai_messages').insert({ conversation_id: selectedConversation, sender: 'staff', content: reply });
      if (messageError) return alert(messageError.message);
      const { error } = await db.from('sparkle_ai_conversations').update({ status: 'human_requested', updated_at: new Date().toISOString() }).eq('id', selectedConversation);
      if (error) alert(error.message); event.currentTarget.reset(); await refresh();
    });
    refresh();
    setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15000);
  };
})();
