import type { StatsTable } from '@smogon/calc'
import { STATS } from '~~/shared/dex'

const list = new Intl.ListFormat('it', { type: 'conjunction' })

/** "a, b e c". */
export const listText = (names: string[]) => list.format(names)

/** Stat points as "32 Att / 32 Vel", with the stat labels of the page. */
export const spreadText = (sp: StatsTable, label: (stat: string) => string) =>
  STATS.filter(s => sp[s]).map(s => `${sp[s]} ${label(s)}`).join(' / ') || '–'

/** A damage range in % of the defender's HP. */
export const rangeText = (hit: { min: number, max: number }) => `${hit.min}–${hit.max}%`

/** A role's name without the examples it may carry in brackets, for sentences that list several. */
export const shortRole = (label: string) => label.split(' (')[0]!

const grouped = new Intl.NumberFormat('it', { useGrouping: 'always' })
/** A count of games as the buttons write it, "1.000": Italian leaves four digits ungrouped by default. */
export const gamesText = (n: number) => grouped.format(n)

/** A gap between two win rates in whole points, with its sign: "−10". */
export const pointsText = (gap: number) => `${gap > 0 ? '+' : '−'}${Math.abs(Math.round(100 * gap))}`
