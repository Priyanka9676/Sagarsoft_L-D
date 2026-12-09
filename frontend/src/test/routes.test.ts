import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildPath } from '../api/client'
import { ROUTES } from '../api/paths'

const root = join(__dirname, '..', '..')

function envKeys(file: string): string[] {
  return readFileSync(join(root, file), 'utf8')
    .split(/\r?\n/)
    .map((line) => /^([A-Z0-9_]+)=/.exec(line.trim())?.[1])
    .filter((k): k is string => !!k)
}

describe('route configuration', () => {
  it('keeps only the base url (and mock switch) in .env and .env.example', () => {
    for (const file of ['.env', '.env.example']) {
      expect(envKeys(file).sort(), file).toEqual(['VITE_API_BASE_URL', 'VITE_USE_MOCK'])
    }
  })

  it('defines every path as an absolute /lms path template', () => {
    for (const [key, path] of Object.entries(ROUTES)) expect(path, key).toMatch(/^\/lms\/[a-z]/)
  })

  it('buildPath substitutes and URL-encodes parameters', () => {
    expect(buildPath('/lms/batches/{batchId}/approve', { batchId: 'a/b c' })).toBe('/lms/batches/a%2Fb%20c/approve')
    expect(buildPath(ROUTES.ROLE_PRIVILEGES, { roleId: 3 })).toBe('/lms/roles/3/privileges')
    expect(() => buildPath('/x/{id}', {})).toThrow(/id/)
  })

  it('has no endpoint string literal outside the src/api modules (source scan)', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) { if (name !== 'test') walk(p); continue }
        if (!/\.(ts|tsx)$/.test(name)) continue
        const inApi = p.split(String.fromCharCode(92)).join('/').includes('/src/api/')
        const text = readFileSync(p, 'utf8')
        if ((!inApi && /['"`]\/lms\/[a-z]/.test(text)) || /https?:\/\/localhost/.test(text)) offenders.push(p)
      }
    }
    walk(join(root, 'src'))
    expect(offenders).toEqual([])
  })
})
