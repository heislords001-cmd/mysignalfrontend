// One AI client for the whole site. Works with any chat API that uses the OpenAI request format:
// NVIDIA, Mistral, OpenAI, Groq, OpenRouter, or your own server. Nothing is hard-wired to one model.
//
// Vercel settings (all optional except a provider key):
//   AI_PROVIDER      nvidia | mistral | custom          (default: mistral if only MISTRAL_API_KEY is set, else nvidia)
//   AI_API_KEY       key for the chosen provider       (or use NVIDIA_API_KEY / MISTRAL_API_KEY)
//   AI_BASE_URL      required for custom, e.g. https://api.openai.com/v1
//   AI_MODEL         text model name, exactly as the provider lists it
//   AI_VISION_MODEL  model used for chart images (must accept images)
// NVIDIA_MODEL / NVIDIA_VISION_MODEL still work for NVIDIA. Any failure returns null, so nothing else is blocked.

export type Endpoint = { url: string; key: string; model: string; provider: string }
export type AiResult = { ok: true; text: string; model: string; note?: string } | { ok: false; status: number | null; model: string; detail: string }

const PRESETS: Record<string, { url: string; keyEnv: string; text: string; vision: string }> = {
  nvidia: { url: 'https://integrate.api.nvidia.com/v1', keyEnv: 'NVIDIA_API_KEY', text: 'nvidia/nemotron-3.5-lightning-30b-a3b', vision: 'meta/llama-3.2-11b-vision-instruct' },
  groq: { url: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', text: 'llama-3.3-70b-versatile', vision: 'qwen/qwen3.8-27b' },
  // Gemini 3.8 Flash is the current stable Flash model per ai.google.dev/gemini-api/docs/models (checked 2026-12-29).
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY', text: 'gemini-3.8-flash', vision: 'gemini-3.8-flash' },
  mistral: { url: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY', text: 'mistral-large-latest', vision: 'pixtral-large-latest' },
}

const env = (k: string) => (process.env[k] ?? '').trim()

export function aiProvider(): string {
  const set = env('AI_PROVIDER').toLowerCase()
  if (set) return set
  return env('MISTRAL_API_KEY') && !env('NVIDIA_API_KEY') ? 'mistral' : 'nvidia'
}

export function aiEndpoint(kind: 'text' | 'vision', forceProvider?: string): Endpoint | null {
  const provider = forceProvider || aiProvider()
  const preset = PRESETS[provider]
  const base = forceProvider ? preset?.url || '' : env('AI_BASE_URL') || preset?.url || ''
  const key = env('AI_API_KEY') || (preset ? env(preset.keyEnv) : '')
  if (!base || !key) return null
  const isNvidia = provider === 'nvidia'
  const specific = kind === 'vision' ? env('AI_VISION_MODEL') || (isNvidia ? env('NVIDIA_VISION_MODEL') : '') : env('AI_MODEL') || (isNvidia ? env('NVIDIA_MODEL') : '')
  const general = env('AI_MODEL') || (isNvidia ? env('NVIDIA_MODEL') : '')
  const model = specific || (kind === 'vision' ? (preset?.vision ?? general) : (preset?.text ?? general))
  if (!model) return null
  return { url: `${base.replace(/\/$/, '')}/chat/completions`, key, model, provider }
}

// Mistral takes the image as a plain data-URL string; the OpenAI format takes an object with a url.
function imagePart(provider: string, dataUrl: string) {
  return provider === 'mistral' ? { type: 'image_url', image_url: dataUrl } : { type: 'image_url', image_url: { url: dataUrl } }
}

async function send(ep: Endpoint, messages: unknown[], maxTokens: number, timeoutMs: number, temperature = 0.1, outer?: AbortSignal): Promise<AiResult> {
  try {
    const signal = outer ? AbortSignal.any([outer, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
    const r = await fetch(ep.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ep.key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      // Gemini via Google's OpenAI-compatible endpoint: image_url data URLs are accepted,
      // response_format json_object keeps the chart-read JSON fields parseable, and the
      // token floor leaves room for thinking tokens so content never comes back empty.
      // reasoning_effort low is required for speed: 3.8 Flash defaults to medium thinking
      // and timed out at 12s on live chart reads 2026-12-29 (Vercel logs 09:08/09:10 UTC);
      // minimal is rejected by this model, low is its fastest valid level.
      body: JSON.stringify(ep.provider==='nvidia' ? { model: ep.model, max_tokens: maxTokens, stream:false, messages } : ep.provider==='groq' ? { model: ep.model, max_completion_tokens: Math.max(maxTokens, 1024), temperature: 0.7, reasoning_effort: 'none', reasoning_format: 'hidden', messages } : ep.provider==='gemini' ? { model: ep.model, max_tokens: Math.max(maxTokens, 2048), temperature, reasoning_effort: 'low', response_format: { type: 'json_object' }, messages } : { model: ep.model, max_tokens: maxTokens, temperature, messages }),
      signal,
    })
    if (!r.ok) return { ok: false, status: r.status, model: ep.model, detail: (await r.text().catch(() => '')).slice(0, 200) }
    const j = (await r.json()) as { choices?: { message?: { content?: string; reasoning_content?: string } }[] }
    const text = (j.choices?.[0]?.message?.content || j.choices?.[0]?.message?.reasoning_content || '').trim()
    if (!text) return { ok: false, status: r.status, model: ep.model, detail: 'The model returned no text.' }
    return { ok: true, text: text.slice(0, 4000), model: ep.model }
  } catch (e) {
    return { ok: false, status: null, model: ep.model, detail: (e as Error).message.slice(0, 160) }
  }
}

export async function askModel(prompt: string, timeoutMs = 20000): Promise<string | null> {
  const ep = aiEndpoint('text')
  if (!ep) return null
  const r = await send(ep, [{ role: 'user', content: prompt }], 200, timeoutMs)
  return r.ok ? r.text.slice(0, 600) : null
}

// Vision candidates across every provider whose key is present in Vercel, in priority order.
// Emmanuel chose Gemini Flash as the main chart brain (2026-12-29): it runs FIRST and alone,
// so a faster weaker model can never win the race. Only if Gemini fails or times out do the
// fallbacks race: Groq qwen/qwen3.8-27b (current Groq vision model per console.groq.com/docs/vision,
// checked 2026-12-28), then NVIDIA free vision endpoints (503 under capacity, several raced,
// first success wins, aborting the rest).
function visionCandidates(): Endpoint[] {
  const out: Endpoint[] = []
  const add = (provider: string, models: string[]) => {
    const preset = PRESETS[provider]
    const key = env(preset.keyEnv) || (aiProvider() === provider ? env('AI_API_KEY') : '')
    if (!key) return
    for (const model of models) out.push({ url: `${preset.url}/chat/completions`, key, model, provider })
  }
  add('gemini', [env('GEMINI_VISION_MODEL') || 'gemini-3.8-flash'])
  add('groq', [env('GROQ_VISION_MODEL') || 'qwen/qwen3.8-27b'])
  add('nvidia', [...new Set([
    env('AI_VISION_MODEL') || env('NVIDIA_VISION_MODEL') || 'meta/llama-3.2-11b-vision-instruct',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    'google/gemma-4-31b-it',
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
    'meta/llama-3.2-90b-vision-instruct',
  ])])
  add('mistral', ['pixtral-large-latest'])
  return out
}

export async function askVision(prompt: string, dataUrl: string, timeoutMs = 26000): Promise<AiResult> {
  const candidates = visionCandidates()
  if (!candidates.length) return { ok: false, status: null, model: '', detail: 'No AI provider is set up. Add GEMINI_API_KEY, GROQ_API_KEY or NVIDIA_API_KEY in Vercel.' }
  const cap = Math.min(timeoutMs, 26000)
  const started = Date.now()
  const failures: Extract<AiResult, { ok: false }>[] = []
  const attempt = (ep: Endpoint, budgetMs: number, outer?: AbortSignal) => {
    const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }, imagePart(ep.provider, dataUrl)] }]
    return send(ep, messages, 450, budgetMs, 0.1, outer)
  }
  // Tier 1: Gemini Flash alone, up to 18s of the 26s budget (client stops at 30s).
  // It is the main chart brain; fallbacks only run if it errors or times out.
  const primary = candidates.filter((ep) => ep.provider === 'gemini')
  const fallbacks = candidates.filter((ep) => ep.provider !== 'gemini')
  for (const ep of primary) {
    const r = await attempt(ep, Math.min(18000, cap))
    if (r.ok) return r
    const failed = r as Extract<AiResult, { ok: false }>
    failures.push(failed)
    console.error(`askVision primary ${ep.model} failed [${failed.status ?? 'timeout'}]: ${failed.detail.slice(0, 160)}`)
  }
  // Tier 2: Groq then NVIDIA raced first-success-wins with whatever budget remains.
  const remaining = cap - (Date.now() - started)
  if (fallbacks.length && remaining > 500) {
    const ctrl = new AbortController()
    const attempts = fallbacks.map((ep) => attempt(ep, remaining, ctrl.signal).then((r) => {
      if (!r.ok) throw r
      return r
    }))
    try {
      const hit = await Promise.any(attempts)
      ctrl.abort()
      if (failures.length) {
        const f = failures[0]
        let why = f.detail.replace(/\s+/g, ' ').slice(0, 140)
        try { why = (JSON.parse(f.detail)?.error?.message || why).slice(0, 140) } catch { /* plain text detail */ }
        return { ...hit, note: `Gemini failed (${f.status ?? 'timeout'}: ${why}), served by fallback.` }
      }
      return hit
    } catch (e) {
      const errs = (e as AggregateError).errors as Extract<AiResult, { ok: false }>[] | undefined
      failures.push(...(errs ?? []).filter(Boolean))
    }
  }
  const summary = failures.map((r) => `${r.model} [${r.status ?? 'timeout'}] ${r.detail.replace(/\s+/g, ' ').slice(0, 120)}`).join(' | ')
  console.error('askVision all providers failed:', summary)
  const first = failures[0]
  return first
    ? { ...first, detail: `Vision providers failed: ${summary}. Try again in a moment, or send the chart to Agent 44.` }
    : { ok: false, status: null, model: '', detail: 'Vision models are temporarily unavailable. Try again in a moment.' }
}

// Instant owner-agent chat: NVIDIA only (build.nvidia.com key), full history in, one reply out.
export async function askChat(messages: { role: string; content: string }[], maxTokens = 700, timeoutMs = 45000): Promise<AiResult> {
  const ep = aiEndpoint('text', 'nvidia')
  if (!ep) return { ok: false, status: null, model: '', detail: 'No NVIDIA key is set up. Add NVIDIA_API_KEY in Vercel.' }
  const first = await send(ep, messages, maxTokens, timeoutMs, 0.4)
  if (first.ok) return first
  return send({ ...ep, model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' }, messages, maxTokens, timeoutMs, 0.4)
}
