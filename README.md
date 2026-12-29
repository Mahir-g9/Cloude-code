# Cloud Code

## Files
- `server.js` — Express server, Supabase session verification, Cloud-mode Anthropic proxy and private file storage
- `package.json` — Node dependencies
- `public/index.html` — authentication, chat, model picker, Puter.js and settings
- `public/style.css` — responsive UI with monochrome Gemini and Custom themes
- `public/app.js` — Supabase Auth, provider/model selection, streaming chat and saved conversations
- `public/modules/provider-key-store.js` — browser-local provider API key storage and migration

## Render environment variables
Supabase: `SUPABASE_URL`, `SUPABASE_ANON_KEY`

Cloud provider: `CLAUDE_API_BASE_URL`, `CLAUDE_API_KEY`

Render build command: `npm install`
Render start command: `npm start`

## AI providers

Settings offers three modes:

- **Cloud** keeps the existing server-side Anthropic-compatible provider and model list.
- **Gemini** fetches `flash-lite` models from Google's OpenAI-compatible API and streams chat directly from the browser. The default Auto order prefers `gemini-3.5-flash-lite`; retries busy/rate-limited models four times before cooling them down and trying the next candidate.
- **Other** creates OpenAI-compatible profiles (including Groq and xAI's Grok) using a base URL and API key. Add the same provider more than once to use separate accounts as independent Auto fallbacks. Typing Gemini, Groq, Grok, ChatGPT/OpenAI, or Pollination in the profile name suggests its compatible base URL; you can still edit the URL. Models start unchecked; include only the models you want in chat. Its Models album has Gemini and provider tabs where models can be included/excluded; tap the active tab again to collapse its search and model list. Each tab has an actions menu to edit or delete that provider (with confirmation). In Other mode, the chat model picker shows Auto followed by only included Gemini and custom-provider models; Auto tries those models across their configured accounts.

Gemini and Other (Custom) modes use a black, white, and grayscale theme; Custom also shows the Cloud Code mark as a rotated square. Custom mode follows the device color scheme and reverses the monochrome palette for light mode. Its settings, Models album, and provider editor fill the screen. Its workspace includes pinned-chat filtering, project folders for organizing chats, and a quiz builder that asks the selected model to make a playable quiz card. Projects and chat organization use the same private cloud storage as chat history.

Type `/` in the chat composer to choose per-message tools such as web search, memory, chat naming, artifacts, virtual cards, clickable quiz cards, and `/image`; add multiple tool tags to one message. Image generators are configured in the Models album and run in fallback order with Pollinations first. Pollinations defaults to the `klein` model and requires a client API key; image requests spend the account's pollen balance. AI-created personal tools are plain-language prompts saved in this browser. The AI can list, create, edit, and delete personal tools, but cannot modify built-in tools or use personal prompts to run code.

Gemini and Other keys are kept in this browser's local storage and sent directly from the browser to the provider; Cloud Code does not store or proxy them. They remain after sign-out until removed or browser data is cleared, so avoid saving keys on shared devices. Existing tab-session keys are migrated automatically. Custom-mode background memory uses an included model from the configured provider accounts rather than starting a Puter sign-in flow. Model catalogs do not report account pricing, so Flash Lite entries are free-tier candidates, not a guarantee of free usage. Custom endpoints must be public HTTPS URLs, allow browser CORS, and support OpenAI-compatible `/models` and `/chat/completions` endpoints and function calling. Streaming is preferred, with a non-streaming fallback when the provider rejects streaming.

Puter.js supplies browser-side AI and file APIs without an API key. Gemini and Other (Custom) modes can use public GitHub reads/search, web search, skills, memory, chat naming, virtual cards, personal prompt tools, and private Supabase artifact saving; they do not execute arbitrary shell commands or access Termux. Public GitHub files can be read without `git` or `npm`; private repositories require a separate authorization flow, which is not included.

Image attachments are enabled only for models the app recognizes as image-capable and are limited to 5 MB. This is a model-name-based capability check because most `/models` APIs do not publish input-modality metadata.

No SQL, `.env`, `.env.example`, YAML or YML files are included. Chat history and artifacts use private Supabase Storage. `SUPABASE_SERVICE_KEY` is required for cloud persistence; `SUPABASE_PASSWORD`, `SUPABASE_DB_HOST`, and `SUPABASE_DB_USER` are not used.
