// Model access for FrommConnect Hub.
//
// The Host's `llm` service is the only way to reach a model, and its API has
// two shapes depending on the Host version (`prepareCall` then `stream`, or a
// direct `stream`). Both are handled here so the rest of the plugin only sees
// "give me a prompt, get text back". `extractJson` is pure and unit-tested,
// because a model wrapping JSON in prose is the single most common failure.

export class AiError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AiError'
    this.code = code
  }
}

/**
 * Pull a JSON object out of a model answer.
 *
 * Models routinely wrap JSON in a ```json fence, add a sentence before it, or
 * both. Strategy: strip fences, then take the outermost braces and parse; if
 * that fails, try each fenced block in turn. Returns the parsed value or throws
 * AiError('unparseable') with a short excerpt for the UI.
 */
export function extractJson(text) {
  const raw = String(text ?? '').trim()
  if (!raw) throw new AiError('empty', 'The model returned no text.')

  const candidates = []
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi
  let match
  while ((match = fence.exec(raw)) !== null) candidates.push(match[1])
  candidates.push(raw)

  for (const candidate of candidates) {
    const trimmed = candidate.trim()
    if (!trimmed) continue
    try {
      return JSON.parse(trimmed)
    } catch {
      // fall through to the brace-slice attempt
    }
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        // try the next candidate
      }
    }
  }

  throw new AiError('unparseable', `The model did not return parseable JSON: ${raw.slice(0, 240)}`)
}

/**
 * Run one prompt to completion and return the text.
 *
 * `route` carries { provider, model, maxTokens, temperature }. Reasoning effort
 * is deliberately not set: the model may not support one and the Host default is
 * the right answer for a form-filling call.
 */
export async function streamText({ llm, route, system, user, signal }) {
  if (!llm) throw new AiError('no_llm', 'The Host has no model service.')
  if (!route?.provider || !route?.model) throw new AiError('no_model', 'No model is selected.')

  const messages = [{ role: 'user', content: [{ type: 'text', text: user }] }]
  const base = {
    provider: route.provider,
    model: route.model,
    messages,
    maxTokens: route.maxTokens,
    temperature: route.temperature,
    signal
  }
  if (system) base.system = system

  let stream
  if (typeof llm.prepareCall === 'function') {
    // Current Host shape: prepareCall validates/normalises the route and hands
    // back a config plus a stream bound to it.
    const prepared = await llm.prepareCall(base, signal)
    stream = prepared.stream({ ...prepared.config, messages, system: base.system, maxTokens: route.maxTokens, temperature: route.temperature, signal })
  } else {
    stream = await llm.stream(base)
  }

  let text = ''
  let finishReason = null
  for await (const chunk of stream) {
    if (chunk.type === 'text-delta') text += chunk.text ?? ''
    else if (chunk.type === 'finish') finishReason = chunk.reason ?? chunk.finish ?? null
  }

  if (signal?.aborted) throw new AiError('aborted', 'The model call was cancelled.')
  if (finishReason && /error/i.test(String(finishReason))) {
    throw new AiError('model_failed', `The model stopped with an error (${finishReason}).`)
  }
  if (!text.trim()) throw new AiError('empty_result', 'The model returned an empty answer.')
  return text
}

/**
 * Ask for JSON, retrying once with a corrective instruction when the answer
 * cannot be parsed. The retry is cheap and fixes most malformed-output cases
 * without bothering the user.
 */
export async function jsonCompletion({ llm, route, system, user, signal, maxTokens }) {
  const effective = { ...route, maxTokens: maxTokens ?? route?.maxTokens }
  try {
    const text = await streamText({ llm, route: effective, system, user, signal })
    return { value: extractJson(text), attempts: 1 }
  } catch (error) {
    if (!(error instanceof AiError) || (error.code !== 'unparseable' && error.code !== 'empty_result')) throw error
    const retryUser = `${user}\n\nYour previous answer could not be parsed as JSON. Reply with ONLY the JSON object, no prose and no code fence.`
    const text = await streamText({ llm, route: effective, system, user: retryUser, signal })
    return { value: extractJson(text), attempts: 2 }
  }
}

/**
 * Resolve which provider/model to use: an explicit setting wins, otherwise the
 * model the user picked for chat. Returns null when neither is available so the
 * caller can answer 409 with actionable copy instead of a stack trace.
 */
export function resolveRoute({ settings, selection }) {
  const provider = settings?.provider?.trim() || selection?.provider || ''
  const model = settings?.model?.trim() || selection?.model || ''
  if (!provider || !model) return null
  return { provider, model, maxTokens: settings?.maxTokens }
}
