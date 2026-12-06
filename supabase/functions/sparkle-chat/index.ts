import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-retry-count, traceparent, tracestate, baggage',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const todayInKaratina = () => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const normalize = (value: string) => value.toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const stopWords = new Set(['a', 'an', 'and', 'are', 'can', 'do', 'does', 'for', 'how', 'i', 'in', 'is', 'it', 'me', 'my', 'of', 'on', 'our', 'the', 'to', 'we', 'what', 'when', 'where', 'which', 'who', 'you', 'your', 'please', 'tell']);
type ChatConversation = { id: string; user_id: string | null; status: string; booking_data: Record<string, string> | null };
type KnowledgeRow = { id: string; title: string; category: string; content: string; keywords: string[] | null };
type BookingRow = { id: string; service_name: string; status: string; preferred_date: string | null; created_at: string };

function findKnowledgeAnswer(message: string, entries: KnowledgeRow[]) {
  const query = normalize(message);
  const queryTerms = new Set(query.split(' ').filter(term => term.length > 1 && !stopWords.has(term)));
  let best: { entry: KnowledgeRow; score: number } | null = null;
  for (const entry of entries) {
    let score = 0;
    const keywords = Array.isArray(entry.keywords) ? entry.keywords : [];
    for (const raw of keywords) {
      const keyword = normalize(raw);
      if (keyword.length > 1 && query.includes(keyword)) score += keyword.includes(' ') ? 7 : 4;
      for (const term of keyword.split(' ')) if (queryTerms.has(term)) score += 2;
    }
    for (const term of normalize(entry.title).split(' ')) if (queryTerms.has(term)) score += 3;
    for (const term of normalize(entry.category).split(' ')) if (queryTerms.has(term)) score += 1;
    for (const term of new Set(normalize(entry.content).split(' '))) if (term.length > 3 && queryTerms.has(term)) score += 0.25;
    if (!best || score > best.score) best = { entry, score };
  }
  return best && best.score >= 3 ? best.entry : null;
}

function parseDate(value: string, today: string) {
  const text = normalize(value);
  if (text === 'today') return today;
  if (text === 'tomorrow') {
    const tomorrow = new Date(`${today}T00:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    return tomorrow.toISOString().slice(0, 10);
  }
  const iso = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const local = value.trim().match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/);
  const candidate = iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : local ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}` : '';
  if (!candidate) return null;
  const date = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === candidate && candidate >= today ? candidate : null;
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method === 'GET') return json({ ok: true, message: 'Sparkle chat is ready. Send a POST request from the website chat.' });
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (Number(request.headers.get('content-length') || 0) > 16000) return json({ error: 'The request is too large.' }, 413);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (!serviceKey || !supabaseUrl) return json({ error: 'Chat is not configured yet. Please contact staff directly.' }, 503);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Send valid JSON.' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Send a JSON object.' }, 400);
  const input = body as Record<string, unknown>;
  const message = typeof input.message === 'string' ? input.message.trim().slice(0, 2000) : '';
  const action = input.action === 'poll' ? 'poll' : 'send';
  const guestKey = typeof input.guest_key === 'string' ? input.guest_key : '';
  const conversationId = typeof input.conversation_id === 'string' ? input.conversation_id : '';
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (input.action !== undefined && input.action !== 'poll' && input.action !== 'send') return json({ error: 'Invalid chat action.' }, 400);
  if ((action === 'send' && !message) || !uuidPattern.test(guestKey) || (conversationId && !uuidPattern.test(conversationId))) return json({ error: 'A valid message and chat session are required.' }, 400);
  if (action === 'send') {
    const { data: allowed, error } = await db.rpc('chat_allow_request', { p_guest_key: guestKey });
    if (error) { console.error('Chat rate limit failed:', error.message); return json({ error: 'Chat is temporarily unavailable. Please contact staff directly.' }, 503); }
    if (!allowed) return json({ error: 'You have sent several messages quickly. Please wait a minute and try again.' }, 429);
  }

  const bearer = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  let userId: string | null = null;
  if (bearer) {
    const { data } = await db.auth.getUser(bearer);
    userId = data.user?.id || null;
  }

  let conversation: ChatConversation | null = null;
  if (conversationId) {
    const { data, error } = await db.from('chat_conversations').select('*').eq('id', conversationId).eq('guest_key', guestKey).maybeSingle();
    if (error) return json({ error: 'Could not load this chat.' }, 500);
    conversation = data as ChatConversation | null;
  }
  if (!conversation) {
    if (action === 'poll') return json({ conversation_id: null, messages: [] });
    const { data, error } = await db.from('chat_conversations').insert({ guest_key: guestKey, user_id: userId }).select('*').single();
    if (error) return json({ error: 'Could not start this chat.' }, 500);
    conversation = data as ChatConversation;
  } else if (userId && !conversation.user_id) {
    await db.from('chat_conversations').update({ user_id: userId }).eq('id', conversation.id);
    conversation.user_id = userId;
  }

  if (action === 'poll') {
    const { data: messages } = await db.from('chat_messages').select('id,sender,content,created_at').eq('conversation_id', conversation.id).order('created_at', { ascending: true }).limit(100);
    return json({ conversation_id: conversation.id, status: conversation.status, messages: messages || [] });
  }
  if (conversation.status === 'human_requested' || conversation.status === 'closed') {
    await db.from('chat_messages').insert({ conversation_id: conversation.id, sender: 'customer', content: message });
    await db.from('chat_conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversation.id);
    const reply = conversation.status === 'closed' ? 'This conversation is closed. Please call 0714 884 592 to start a new request.' : 'Your message is with our team. A staff member will reply here as soon as possible.';
    if (conversation.status === 'closed') await db.from('chat_messages').insert({ conversation_id: conversation.id, sender: 'assistant', content: reply });
    const { data: messages } = await db.from('chat_messages').select('id,sender,content,created_at').eq('conversation_id', conversation.id).order('created_at', { ascending: true }).limit(100);
    return json({ conversation_id: conversation.id, reply, booking_data: conversation.booking_data || {}, messages: messages || [] });
  }

  const { error: customerMessageError } = await db.from('chat_messages').insert({ conversation_id: conversation.id, sender: 'customer', content: message });
  if (customerMessageError) return json({ error: 'Your message could not be saved.' }, 500);
  const bookingQuery = userId
    ? db.from('bookings').select('id,service_name,status,preferred_date,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(5)
    : Promise.resolve({ data: [] as BookingRow[] });
  const chatRequestQuery = userId
    ? db.from('chat_booking_requests').select('id,service_name,status,preferred_date,created_at').or(`customer_id.eq.${userId},conversation_id.eq.${conversation.id}`).order('created_at', { ascending: false }).limit(8)
    : db.from('chat_booking_requests').select('id,service_name,status,preferred_date,created_at').eq('conversation_id', conversation.id).order('created_at', { ascending: false }).limit(5);
  const [{ data: knowledge, error: knowledgeError }, { data: history }, existingBookings, chatRequests] = await Promise.all([
    db.from('knowledge_base').select('id,title,category,content,keywords').eq('active', true).limit(200),
    db.from('chat_messages').select('sender,content').eq('conversation_id', conversation.id).order('created_at', { ascending: false }).limit(16),
    bookingQuery,
    chatRequestQuery,
  ]);
  if (knowledgeError) return json({ error: 'The knowledge base is temporarily unavailable. Please call 0714 884 592.' }, 503);
  const entries = (knowledge || []) as KnowledgeRow[];
  const bookingData = conversation.booking_data && typeof conversation.booking_data === 'object' ? { ...conversation.booking_data } : {};
  const today = todayInKaratina();
  const normalizedMessage = normalize(message);
  let reply = '';
  let requestHuman = false;
  let bookingRequestId: string | null = null;
  const humanRequest = /\b(complaint|complain|unhappy|not satisfied|refund|speak to (a )?(person|human|staff)|talk to (a )?(person|human|staff)|real person|call me)\b/.test(normalizedMessage);
  const finalizeBooking = async () => {
    const { data: existing, error: lookupError } = await db.from('chat_booking_requests').select('id').eq('conversation_id', conversation.id).maybeSingle();
    if (lookupError) return { id: null, error: lookupError };
    if (existing) return { id: existing.id as string, error: null };
    const { data, error } = await db.from('chat_booking_requests').insert({
      conversation_id: conversation.id, customer_id: userId, customer_name: bookingData.customer_name,
      phone: bookingData.phone, service_name: bookingData.service_name, quantity: bookingData.quantity,
      preferred_date: bookingData.preferred_date, location: bookingData.location, notes: '',
    }).select('id').single();
    return { id: data?.id as string | undefined, error };
  };
  if (humanRequest) {
    requestHuman = true;
    reply = 'I’m sorry about that. I’ve sent this conversation to the Sparkle team. A staff member will reply here, or you can call 0714 884 592.';
  } else if (/\b(cancel|stop) (my )?(booking|request)\b/.test(normalizedMessage) && bookingData.mode === 'booking') {
    Object.keys(bookingData).forEach(key => delete bookingData[key]);
    reply = 'I’ve stopped collecting that booking request. Ask me any question or say “book a pickup” to start again.';
  } else if (bookingData.mode === 'booking') {
    const fields = [
      ['customer_name', 'What name should I put on the request?'],
      ['phone', 'What phone number can staff use to contact you?'],
      ['service_name', 'Which laundry service would you like?'],
      ['quantity', 'How much laundry should we collect? For example, 3 kg or 2 duvets.'],
      ['preferred_date', 'What collection date do you prefer? Please use YYYY-MM-DD, or say today or tomorrow.'],
      ['location', 'Where should the team collect your laundry? Include your hostel, estate, or building.'],
    ] as const;
    const next = fields.find(([key]) => !bookingData[key]);
    if (!next) {
      const saved = await finalizeBooking();
      if (saved.error) { console.error('Could not save chat booking request:', saved.error.message); reply = 'I could not save the request just now. Please try again or call 0714 884 592.'; }
      else { bookingRequestId = saved.id || null; bookingData.mode = 'submitted'; reply = 'Your booking request is with the Sparkle team for confirmation. Staff will contact you to confirm the collection time and final quote.'; }
    } else {
      const [field] = next;
      let value = message.trim();
      if (field === 'customer_name') value = value.replace(/^(my name is|i am|i'm)\s+/i, '').trim();
      if (field === 'phone') {
        const digits = value.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15) value = '';
      }
      if (field === 'preferred_date') value = parseDate(value, today) || '';
      const maxLength = field === 'customer_name' ? 120 : field === 'phone' ? 30 : field === 'service_name' ? 160 : field === 'location' ? 500 : 120;
      if (!value) reply = field === 'phone' ? 'Please enter a valid phone number with at least 7 digits.' : field === 'preferred_date' ? 'Please enter a valid future date as YYYY-MM-DD, or say today or tomorrow.' : next[1];
      else {
        bookingData[field] = value.slice(0, maxLength);
        const missing = fields.find(([key]) => !bookingData[key]);
        if (missing) reply = missing[1];
        else {
          const saved = await finalizeBooking();
          if (saved.error) { console.error('Could not save chat booking request:', saved.error.message); reply = 'I could not save the request just now. Please try again or call 0714 884 592.'; }
          else { bookingRequestId = saved.id || null; bookingData.mode = 'submitted'; reply = 'Your booking request is with the Sparkle team for confirmation. Staff will contact you to confirm the collection time and final quote.'; }
        }
      }
    }
  } else if (/\b(?:book|booking|schedule a pickup|request a pickup|pickup request|collection request|arrange a pickup|collect my laundry)\b/.test(normalizedMessage) || /\b(?:i need|i want) (?:a )?pickup\b/.test(normalizedMessage)) {
    bookingData.mode = 'booking';
    reply = 'I can send a pickup request for staff to confirm. First, what name should I put on the request?';
  } else if (/^(hi|hello|hey|good morning|good afternoon|good evening)$/.test(normalizedMessage)) {
    reply = 'Hello! Ask me about Sparkle services, prices, pickup areas, or say “book a pickup” to send a request to staff.';
  } else if (/\b(thank you|thanks|cheers)\b/.test(normalizedMessage)) {
    reply = 'You’re welcome. Is there anything else I can help with?';
  } else if (/\b(status|progress|track|ready|my order|my laundry)\b/.test(normalizedMessage)) {
    if (existingBookings.error || chatRequests.error) {
      requestHuman = true;
      reply = 'I could not check the order status right now. I’ve sent your question to staff to follow up.';
    } else {
      const rows = [...(existingBookings.data || []), ...(chatRequests.data || [])] as BookingRow[];
      reply = rows.length
        ? `Here is the latest status I can see:\n${rows.map(row => `${row.service_name}: ${row.status.replaceAll('_', ' ')} (preferred date: ${row.preferred_date || 'not set'})`).join('\n')}`
        : userId
          ? 'I could not find an order linked to this account. Please check that you are signed in with the account used to book, or ask staff for help.'
          : 'To check an existing order, please log in to the account used to make the booking. I can also pass your question to staff.';
    }
  } else {
    const match = findKnowledgeAnswer(message, entries);
    reply = match?.content || 'I don’t have a saved answer for that yet. I’ve sent your question to the Sparkle team, or you can call 0714 884 592. What service or topic do you need help with?';
    if (!match) requestHuman = true;
  }

  const newStatus = requestHuman ? 'human_requested' : 'open';
  await db.from('chat_conversations').update({ booking_data: bookingData, status: newStatus, updated_at: new Date().toISOString() }).eq('id', conversation.id);
  await db.from('chat_messages').insert({ conversation_id: conversation.id, sender: 'assistant', content: reply });
  const { data: savedMessages } = await db.from('chat_messages').select('id,sender,content,created_at').eq('conversation_id', conversation.id).order('created_at', { ascending: true }).limit(100);
  return json({ conversation_id: conversation.id, reply, booking_data: bookingData, booking_request_id: bookingRequestId, human_requested: requestHuman, messages: savedMessages || [] });
});
