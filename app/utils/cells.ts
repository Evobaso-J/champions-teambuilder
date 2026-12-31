import type { Hit } from '~~/shared/analysis'

/** A hit that knocks out even on its lowest damage roll. */
export const sure = (hit: Hit | null) => !!hit && hit.min >= 100

/** A damage cell's colour: the harder the hit, the darker, in red for one we take and green for one we deal. Text stays at 4.5:1 on every shade. */
export function heat(hit: Hit | null, dealt = false) {
  if (!hit) return {}
  if (sure(hit)) return { backgroundColor: dealt ? '#166534' : '#991b1b', color: '#fff' }
  const [r, g, b] = dealt ? [22, 163, 74] as const : [220, 38, 38] as const
  // The colour over white, at most 70% so dark text stays readable.
  const alpha = Math.min(hit.max, 100) / 100 * 0.7
  const mix = (c: number) => Math.round(255 - (255 - c) * alpha)
  return { backgroundColor: `rgb(${mix(r)},${mix(g)},${mix(b)})`, color: '#18181b' }
}

/** Label and colours of a type cell, by how much damage the member takes. Each pair keeps its text at 4.5:1. */
export const TYPE_CELL: Record<number, { text: string, tone: string, legend?: string }> = {
  4: { text: '4×', tone: 'bg-red-800 text-white', legend: 'x4' },
  2: { text: '2×', tone: 'bg-red-300 text-red-900', legend: 'x2' },
  1: { text: '1×', tone: 'bg-elevated' },
  0.5: { text: '½', tone: 'bg-green-100 text-green-800', legend: 'half' },
  0.25: { text: '¼', tone: 'bg-green-300 text-green-900', legend: 'quarter' },
  0: { text: '0', tone: 'bg-zinc-700 text-white', legend: 'immune' },
}
