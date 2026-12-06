# Sparkle customer chat

The customer widget gives immediate replies from the staff-managed knowledge base. It does not call an AI model or require an external model key. The same chat can collect a pickup request, show account-linked order statuses, and route unresolved questions or complaints to staff.

## Deploy the chat

1. Apply the migration that renames the old chat tables and adds answer keywords:

   ```sh
   supabase db push --project-ref ddvzobvioyulvchokvwo
   ```

2. Deploy the public chat endpoint. Signed-out visitors can use it; the function validates each browser chat key and applies a per-session rate limit.

   ```sh
   supabase functions deploy sparkle-chat --project-ref ddvzobvioyulvchokvwo --no-verify-jwt
   ```

3. Deploy the website files alongside `index.html` and `staff.html`: `sparkle-chat.css`, `sparkle-chat-widget.js`, `sparkle-chat-admin.css`, and `sparkle-chat-admin.js`.

4. Sign in to the staff portal and open **Customer chat**. Add and maintain entries in **Knowledge base and FAQs**. Write the exact answer customers should receive, then add matching words and phrases separated by commas.

5. If the earlier model-based endpoint was deployed, remove it after the replacement is live and verified:

   ```sh
   supabase functions delete sparkle-ai --project-ref ddvzobvioyulvchokvwo
   supabase secrets unset GEMINI_API_KEY GEMINI_MODEL --project-ref ddvzobvioyulvchokvwo
   ```

## How replies are selected

- For each customer message, the function compares the words and phrases against active knowledge-base titles, categories, keywords, and answer text. A match returns the saved answer directly.
- If no answer matches, it routes the question to the staff inbox and tells the customer the team will follow up.
- Complaints and explicit requests to speak to a person are routed to staff.
- Pickup booking follows a fixed sequence: name, phone, service, quantity, preferred date, and location. The request stays pending until staff approves or rejects it.
- Signed-in customers can ask for status on account-linked bookings. Guest customers can check the request in the same browser conversation.

To edit Edge Function code in VS Code, install the recommended **Deno** extension (`denoland.vscode-deno`) and reload the window. Workspace settings enable Deno only under `supabase/functions`.
