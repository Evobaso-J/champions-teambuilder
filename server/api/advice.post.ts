import Anthropic from '@anthropic-ai/sdk'
import { timingSafeEqual } from 'node:crypto'
import { ADVICE_SYSTEM, advicePrompt } from '~~/shared/advice'
import { sanitizeTeam } from '~~/shared/team'

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Asks Claude for team advice. The prompt is built here from the team, so the endpoint cannot be used as an open proxy. */
export default defineEventHandler(async (event) => {
  const { anthropicApiKey, appKey } = useRuntimeConfig(event)
  if (!anthropicApiKey || !appKey) throw createError({ statusCode: 503, statusMessage: 'Advice is not configured' })
  if (!same(getHeader(event, 'x-app-key') ?? '', appKey)) throw createError({ statusCode: 401, statusMessage: 'Wrong app key' })

  const team = sanitizeTeam((await readBody(event))?.team)
  if (!team.length) throw createError({ statusCode: 400, statusMessage: 'Empty team' })

  const client = new Anthropic({ apiKey: anthropicApiKey })
  try {
    // shortcut: waits for the whole answer, which can outlast a short serverless timeout; stream it to the browser if that happens.
    const message = await client.beta.messages.stream({
      model: 'claude-opus-5-6',
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: ADVICE_SYSTEM,
      messages: [{ role: 'user', content: advicePrompt(team) }],
    }).finalMessage()
    if (message.stop_reason === 'refusal') throw createError({ statusCode: 502, statusMessage: 'The model declined to answer' })
    return { text: message.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('\n') }
  }
  catch (error) {
    if (error instanceof Anthropic.RateLimitError) throw createError({ statusCode: 429, statusMessage: 'Rate limited' })
    if (error instanceof Anthropic.APIError) throw createError({ statusCode: 502, statusMessage: 'Claude API error' })
    throw error
  }
})
