# Sparkle AI setup

Sparkle AI adds a customer chat widget to `index.html` and an AI care desk to `staff.html`. Conversation history, staff knowledge, and pending AI booking requests are stored in Supabase. AI booking requests stay pending until staff approve or reject them.

## Deploy

1. Apply the database migration to the linked Sparkle Supabase project:

   ```sh
   supabase db push
   ```

2. Create a Gemini API key in Google AI Studio and add it to the Edge Function secrets. Keep it on the server; do not put it in website JavaScript or a checked-in `.env` file.

   ```sh
   supabase secrets set GEMINI_API_KEY=your_server_side_key GEMINI_MODEL=gemini-3.8-flash
   ```

3. Deploy the public customer-care function. It authenticates optional customer sessions itself, and verifies guest conversations using the private random chat key stored in that browser.

   ```sh
   supabase functions deploy sparkle-ai --no-verify-jwt
   ```

4. Deploy the website with the new `sparkle-ai.css`, `sparkle-ai-widget.js`, `sparkle-ai-admin.css`, and `sparkle-ai-admin.js` files next to `index.html` and `staff.html`.

5. Sign in to the staff portal and open **Sparkle AI** in the staff navigation. Review the initial knowledge items, add accurate business FAQs, and confirm that a test chat appears in the inbox before inviting customers to use it.

The customer endpoint is public so signed-out visitors can start chats. The function validates its own chat session key and applies per-session rate limiting. Keep `verify_jwt = false` in `supabase/config.toml`; deploy with `--no-verify-jwt` so the Supabase gateway allows browser `OPTIONS` preflight requests to reach the function's CORS handler.

For local Edge Function development, copy `.env.example` to an untracked local `.env` file and replace its placeholder with the server-side API key. The Supabase CLI supplies the Supabase URL and service role key to deployed functions.

## VS Code TypeScript diagnostics

The Supabase Edge Function uses the Deno runtime and URL imports. Install the recommended **Deno** extension (`denoland.vscode-deno`), then reload the VS Code window. Workspace settings enable Deno only under `supabase/functions`, keeping browser files on the normal TypeScript service. The function also annotates its request and database result callbacks for clearer diagnostics.

## How the AI works

- The backend calls Gemini's `generateContent` API from the Supabase Edge Function; the Gemini key is server-side only. Configure usage limits and billing in Google AI Studio.
- Staff and admins can edit the knowledge used in future answers, inspect the complete chat history, take over conversations, and close them.
- Booking details collected in chat create one `pending` row per conversation in `sparkle_ai_booking_requests`. Staff review it in the portal. Approval records staff confirmation; staff should still agree on a pickup time and final quote with the customer.
- Signed-in customers can ask Sparkle AI about bookings associated with their account. Guest visitors can check the AI request from the same browser conversation. Existing orders are only shown when linked to the signed-in account.
- The customer widget keeps a random chat key and conversation ID in that browser's local storage. Clearing site data starts a new guest conversation; staff conversation history remains in Supabase.

The model can misunderstand a message, so staff should verify request details before approving. Do not place payment credentials, Supabase service-role keys, or Gemini API keys in the browser.
