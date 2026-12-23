import { expect, it } from 'vitest'
import { TYPES } from '~~/shared/dex'
import { TYPE_COLOR } from './typeColor'

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

it('gives every type a badge colour that white text reads on at 4.5:1', () => {
  for (const type of TYPES) {
    expect(TYPE_COLOR[type], type).toMatch(/^#[0-9a-f]{6}$/)
    expect(1.05 / (luminance(TYPE_COLOR[type]!) + 0.05), type).toBeGreaterThanOrEqual(4.5)
  }
})
