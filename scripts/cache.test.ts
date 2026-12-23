import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cacheKey, sources } from './cache'

describe('cacheKey', () => {
  it('changes with an imported source text or a flag, and only then', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cache-'))
    const entry = join(dir, 'a.ts')
    writeFileSync(entry, `import { b } from './b'`)
    writeFileSync(join(dir, 'b.ts'), 'export const b = 1')
    const key = (flag: string) => cacheKey([...sources(entry), flag])
    const first = key('plain')
    expect(key('plain')).toBe(first)
    expect(key('switch')).not.toBe(first)
    writeFileSync(join(dir, 'b.ts'), 'export const b = 2')
    expect(key('plain')).not.toBe(first)
    rmSync(dir, { recursive: true })
  })
})
