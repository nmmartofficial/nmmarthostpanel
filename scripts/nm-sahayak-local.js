import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { verifiedAdmin } from '../src/utils/adminUser.js';
import {
  MAX_NM_SAHAYAK_PROMPT_LENGTH, NM_SAHAYAK_MODEL as model, NM_SAHAYAK_THEME_KEYS,
  validateSahayakProposal, validateThemeContext
} from '../src/utils/nmSahayak.js';

const localOrigins = ['http://localhost:5200', 'http://127.0.0.1:5200'];

export async function authorize(token, env) {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key || !url.startsWith('https://')) return false;
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: 'Bearer ' + token } }
  });
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user) return false;
  const profile = await client.from('admin_users')
    .select('tenant_id,company_code,auth_user_id,role,status,is_active')
    .eq('auth_user_id', user.id).maybeSingle();
  return !profile.error && verifiedAdmin(profile.data, user)?.role === 'super_admin';
}

async function ollama(path, payload) {
  const response = await fetch('http://127.0.0.1:11434/api/' + path, {
    method: payload ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(payload ? 140000 : 3000)
  });
  if (!response.ok) throw new Error('Ollama unavailable');
  return response.json();
}

export function createHandler({ canUse, ask = ollama, origins = localOrigins }) {
  return async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const origin = req.headers.origin;
    if (origin && !origins.includes(origin)) return send(403, { error: 'Origin not allowed' });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return send(204);
    if (req.method === 'GET' && req.url === '/health') {
      try {
        const { models } = await ask('tags');
        const available = models.some(item => item.name === model);
        return send(200, { available, model, message: available ? 'Ready' : 'Install ' + model });
      } catch {
        return send(200, { available: false, model, message: 'Start Ollama on this computer.' });
      }
    }
    if (req.method !== 'POST' || req.url !== '/api/propose') return send(404, { error: 'Unknown endpoint' });
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return send(401, { error: 'Sign in first.' });
    try {
      if (!await canUse(token)) return send(403, { error: 'Active super-admin required. Check local Supabase configuration.' });
    } catch {
      return send(503, { error: 'Could not verify your session.' });
    }
    let instruction, currentTheme;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 32768) return send(413, { error: 'Request too large.' });
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString());
      instruction = input.instruction?.trim();
      if (!instruction || instruction.length > MAX_NM_SAHAYAK_PROMPT_LENGTH) throw new Error();
      currentTheme = validateThemeContext(input.currentTheme);
    } catch {
      return send(400, { error: 'Invalid instruction or theme.' });
    }
    try {
      const result = await ask('generate', {
        model, format: 'json', stream: false, think: false,
        system: 'Suggest theme changes only. Understand Hindi, Hinglish and English. Return JSON with exactly these fields: scope (theme or unsupported), summary (1-240 characters), rationale (1-500 characters), clarifyingQuestion (null or a question), changes (only modified keys). For unsupported tasks use empty changes. Use #RRGGBB colors. Allowed key types: ' + JSON.stringify(NM_SAHAYAK_THEME_KEYS),
        prompt: JSON.stringify({ instruction, currentTheme })
      });
      return send(200, validateSahayakProposal(JSON.parse(result.response), currentTheme));
    } catch {
      return send(502, { error: 'No valid theme proposal from Ollama. Check the model and try again.' });
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = loadEnv('development', process.cwd(), 'VITE_');
  const origins = [...localOrigins];
  if (process.env.SAHAYAK_ORIGIN) origins.push(new URL(process.env.SAHAYAK_ORIGIN).origin);
  createServer(createHandler({ origins, canUse: token => authorize(token, env) }))
    .listen(4178, '127.0.0.1', () => console.log('NM Sahayak listening on http://127.0.0.1:4178'));
}
