import express from 'express';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co'],
        fontSrc: ["'self'", 'data:']
      }
    }
  })
);

app.use(express.json({ limit: '100kb' }));

const MODEL_IDS = new Set([
  'cc/claude-opus-4-6', 'cc/claude-sonnet-4-5-20250929', 'cc/claude-haiku-4-5-20251001',
  'kr/claude-sonnet-4.5', 'kr/claude-haiku-4.5', 'kr/claude-opus-4.6',
  'cx/gpt-5.2-codex', 'cx/gpt-5.1-codex-max', 'gpt-5.5',
  'gh/gpt-5', 'gh/claude-4.5-sonnet', 'gh/gemini-3.1-pro-preview',
  'gc/gemini-3-flash-preview', 'gc/gemini-2.5-pro', 'gemini/gemini-3-pro', 'gemini/gemini-3-flash',
  'glm/glm-4.7', 'glm-5.1', 'MiniMax-M2.7', 'MiniMax-M2.1', 'kimi-k2.5', 'kimi-k2-thinking',
  'grok-4.20-0309-reasoning', 'deepseek/deepseek-chat', 'deepseek/deepseek-coder', 'deepseek-r1',
  'qwen3-coder-plus', 'nvidia/llama-3.3-70b-instruct', 'nvidia/mistral-7b-instruct',
  'groq/llama-3.3-70b', 'groq/mixtral-8x7b', 'Qwen 2.5 72B', 'Llama 3.1 70B', 'Llama 3.1 8B', 'Mistral 7B', 'Phi-3.5 Mini'
]);

// Clean initialization - OmniRoute natively supports the Anthropic SDK
const client = new Anthropic({
  baseURL: process.env.CLAUDE_API_BASE_URL,
  apiKey: process.env.CLAUDE_API_KEY
});

app.get('/api/config', (req, res) => {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return res.status(503).json({
      error: 'Add SUPABASE_URL and SUPABASE_ANON_KEY in Render Environment.'
    });
  }

  res.setHeader('Cache-Control', 'no-store');
  res.json({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY });
});

app.post('/api/chat', async (req, res) => {
  try {
    const authorization = req.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

    if (!token) {
      return res.status(401).json({ error: 'Please sign in again.' });
    }

    const { SUPABASE_URL, SUPABASE_ANON_KEY, CLAUDE_API_KEY, CLAUDE_API_BASE_URL } = process.env;

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      return res.status(503).json({ error: 'Supabase server configuration is missing.' });
    }

    if (!CLAUDE_API_KEY || !CLAUDE_API_BASE_URL) {
      return res.status(503).json({ error: 'Add CLAUDE_API_BASE_URL and CLAUDE_API_KEY to Render Environment.' });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return res.status(401).json({ error: 'Your session is invalid. Please sign in again.' });
    }

    const { model, messages } = req.body || {};

    if (!MODEL_IDS.has(model)) {
      return res.status(400).json({ error: 'Choose a supported model.' });
    }

    if (!Array.isArray(messages) || messages.length < 1 || messages.length > 40) {
      return res.status(400).json({ error: 'Invalid message history.' });
    }

    const safeMessages = [];
    for (const message of messages) {
      if (
        !message ||
        !['user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' ||
        !message.content.trim() ||
        message.content.length > 12000
      ) {
        return res.status(400).json({ error: 'A message is invalid or too long.' });
      }
      safeMessages.push({ role: message.role, content: message.content });
    }

    if (safeMessages.at(-1).role !== 'user') {
      return res.status(400).json({ error: 'The latest message must be from you.' });
    }

    const result = await client.messages.create({
      model,
      max_tokens: 4096,
      messages: safeMessages
    });

    const reply = (result.content || [])
      .filter(part => part.type === 'text')
      .map(part => part.text)
      .join('\n')
      .trim();

    if (!reply) {
      return res.status(502).json({ error: 'The selected model returned an empty response.' });
    }

    res.json({ reply, model: result.model || model, usage: result.usage || null });

  } catch (error) {
    console.error('Chat API error:', error.status || '', error.message);
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    
    res.status(status).json({
      error: status === 401 ? 'AI provider authentication failed. Check CLAUDE_API_KEY.' : error.message || 'The AI request failed.'
    });
  }
});

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0
}));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Cloud Code running on port ${PORT}`);
});
