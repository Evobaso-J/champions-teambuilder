import { sanitizeTeam } from '~~/shared/team'
import type { Member } from '~~/shared/dex'

const KEY = 'team-v1'

/** The team being built, kept in this browser between visits. */
export function useTeam() {
  return useState<Member[]>('team', () => {
    try {
      return sanitizeTeam(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
    }
    catch {
      return []
    }
  })
}

export function saveTeam(team: Member[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(team))
  }
  catch { /* storage can be unavailable: the team then lasts for this visit only */ }
}
