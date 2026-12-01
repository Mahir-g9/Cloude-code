# Cloud Code

## Files
- `server.js` — Express server, Supabase session verification and Anthropic SDK proxy
- `package.json` — Node dependencies
- `public/index.html` — authentication, chat, model picker and settings
- `public/style.css` — responsive UI
- `public/app.js` — Supabase Auth, searchable model selection and saved conversations

## Render environment variables
Supabase: `SUPABASE_URL`, `SUPABASE_ANON_KEY`

Anthropic-compatible API: `CLAUDE_API_BASE_URL`, `CLAUDE_API_KEY`

Render build command: `npm install`
Render start command: `npm start`

The backend uses the Anthropic SDK with the supplied custom base URL and API key. It uses dynamic `import()` because the server entry point is CommonJS. The API key is never sent to the browser.

The chat model selector includes all 35 supplied model IDs, grouped by provider, with a searchable input. Selection is remembered per conversation. The server validates the selected model and verifies the user's Supabase access token before forwarding chat history to the provider.

No SQL, `.env`, `.env.example`, YAML or YML files are included. Chat history uses Supabase Auth `user_metadata`, which is only suitable for small amounts of data and not unlimited chat archives. `SUPABASE_SERVICE_KEY`, `SUPABASE_PASSWORD`, `SUPABASE_DB_HOST`, and `SUPABASE_DB_USER` are not used.
