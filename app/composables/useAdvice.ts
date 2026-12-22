import { ADVICE_SYSTEM, advicePrompt } from '~~/shared/advice'
import type { Member } from '~~/shared/dex'

type Sample = (input: string, opts: { onText: (t: { text: string }) => void }) => Promise<{ text: string }>
type Host = { claude?: { use?: (name: string) => Promise<Sample | null> } }

const KEY = 'app-key'

export function useAdvice() {
  const text = ref('')
  const pending = ref(false)
  /** '' | 'key' (the server wants the app key) | 'unavailable' | 'failed' */
  const error = ref('')
  const appKey = ref('')
  try {
    appKey.value = localStorage.getItem(KEY) ?? ''
  }
  catch { /* no storage: the key is typed again next visit */ }

  async function ask(team: Member[]) {
    pending.value = true
    error.value = ''
    text.value = ''
    try {
      // Inside a Claude artifact the page asks Claude directly; the deployed site goes through its own server.
      const sample = await (window as Host).claude?.use?.('sample')
      if (sample) {
        await sample(`${ADVICE_SYSTEM}\n\n${advicePrompt(team)}`, { onText: t => (text.value = t.text) })
        return
      }
      try {
        localStorage.setItem(KEY, appKey.value)
      }
      catch { /* see above */ }
      const res = await $fetch<{ text: string }>('/api/advice', {
        method: 'POST',
        body: { team },
        headers: { 'x-app-key': appKey.value },
      })
      text.value = res.text
    }
    catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      error.value = status === 401 ? 'key' : status === 503 || status === 404 ? 'unavailable' : 'failed'
    }
    finally {
      pending.value = false
    }
  }

  return { text, pending, error, appKey, ask }
}
