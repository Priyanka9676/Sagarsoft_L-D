import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { App as AntApp, ConfigProvider } from 'antd'
import { render } from '@testing-library/react'
import { vi } from 'vitest'
import { App } from '../App'
import { BrandProvider } from '../brand/BrandContext'
import { ColorModeProvider } from '../brand/colorMode'
import { AuthProvider } from '../auth/AuthContext'
import { resetRestore } from '../api/auth'
import { clearClientState, setAccessToken } from '../api/client'
import { primeMock, session } from './server'

export interface Call { method: string; path: string; query: string }

/** Render the whole app (StrictMode on) at `path`, with a fetch spy recording every request. */
export async function renderApp(path: string, privileges: string[], opts: { authenticated?: boolean; hadSavedBrand?: boolean; brandGateTimeoutMs?: number; splashMs?: number } = {}) {
  clearClientState()
  resetRestore()
  setAccessToken(null)
  session.privileges = privileges
  session.refreshOk = opts.authenticated !== false
  session.refreshCalls = 0
  await primeMock()

  const calls: Call[] = []
  const original = globalThis.fetch
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    // axios hands fetch a ready Request: read it as it is (copying it into a new Request would use up its body)
    const given = input as { url?: string; method?: string }
    const req = typeof input === 'object' && given.url && given.method ? given : new Request(input as RequestInfo, init)
    const u = new URL(req.url!)
    calls.push({ method: req.method!.toUpperCase(), path: u.pathname, query: u.search })
    return original(input as RequestInfo, init)
  })

  const utils = render(
    <StrictMode>
      <ConfigProvider>
        <AntApp>
          <MemoryRouter initialEntries={[path]}>
            <ColorModeProvider>
              <BrandProvider hadSaved={opts.hadSavedBrand ?? true} gateTimeoutMs={opts.brandGateTimeoutMs}>
                <AuthProvider splashMs={opts.splashMs}>
                  <App />
                </AuthProvider>
              </BrandProvider>
            </ColorModeProvider>
          </MemoryRouter>
        </AntApp>
      </ConfigProvider>
    </StrictMode>,
  )
  return { ...utils, calls, restore: () => spy.mockRestore() }
}

export const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms))
