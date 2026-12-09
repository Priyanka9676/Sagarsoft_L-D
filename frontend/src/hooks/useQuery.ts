import { useCallback, useEffect, useRef, useState } from 'react'

interface QueryState<T> { data?: T; error?: Error; doneKey?: string }

/**
 * Tiny data hook. One request per `key` change; the effect aborts its request on cleanup, and the client
 * layer de-duplicates identical in-flight GETs, so React StrictMode's double effect costs one network call.
 * Previous data stays visible while a new key loads (tables do not flash empty). `loading` is derived
 * (no setState inside the effect body): a request is "done" when its key has been recorded.
 */
export function useQuery<T>(fetcher: (signal: AbortSignal) => Promise<T>, key: string, enabled = true) {
  const fetcherRef = useRef(fetcher)
  useEffect(() => { fetcherRef.current = fetcher })
  const [nonce, setNonce] = useState(0)
  const [state, setState] = useState<QueryState<T>>({})
  // A query switched off and on again (a tab left and came back to) reads again: count the switch-ons, so `loading` is
  // true while that request runs instead of looking settled on the result from before.
  const [switchedOn, setSwitchedOn] = useState({ enabled, count: 0 })
  if (switchedOn.enabled !== enabled) setSwitchedOn({ enabled, count: switchedOn.count + (enabled ? 1 : 0) })
  const requestKey = `${key}#${nonce}.${switchedOn.count}`

  useEffect(() => {
    if (!enabled) return
    const ac = new AbortController()
    fetcherRef.current(ac.signal).then(
      (data) => { if (!ac.signal.aborted) setState({ data, doneKey: requestKey }) },
      (error: Error) => {
        if (ac.signal.aborted || error?.name === 'AbortError') return
        setState((s) => ({ data: s.data, error, doneKey: requestKey }))
      },
    )
    return () => ac.abort()
  }, [requestKey, enabled])

  const settled = state.doneKey === requestKey
  const refetch = useCallback(() => setNonce((n) => n + 1), [])
  return { data: state.data, error: settled ? state.error : undefined, loading: enabled && !settled, refetch }
}
