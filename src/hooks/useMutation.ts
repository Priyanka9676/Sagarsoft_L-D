import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormInstance } from 'antd'
import { useNotify } from './useNotify'

export interface MutationOptions<R> {
  /** toast shown when it worked (text, or built from the result) */
  success?: string | ((result: R) => string)
  /** a form: the server's 422 field errors are shown on its fields instead of a toast */
  form?: FormInstance
  /** heading of the error toast ("Action Failed" unless said otherwise) */
  errorTitle?: string
  onSuccess?: (result: R) => void
}

/**
 * Runs one change (save, delete, send ...) the same way everywhere: `busy` while it runs, a success toast, the server's
 * field errors onto the form, any other error as a toast. `run` resolves to the result, or undefined when it failed
 * (it never throws, so a click handler needs no try/catch).
 *
 *   const save = useMutation((v: Values) => createThing(toInput(v)), { form, success: 'Saved.', onSuccess: close })
 *   <Button loading={save.busy} onClick={() => save.run(values)} />
 */
export function useMutation<A extends unknown[], R>(action: (...args: A) => Promise<R>, options: MutationOptions<R> = {}) {
  const notify = useNotify()
  const [busy, setBusy] = useState(false)
  // the latest action / options / notify, so `run` keeps one identity across renders
  const latest = useRef({ action, options, notify })
  useEffect(() => { latest.current = { action, options, notify } })

  const run = useCallback(async (...args: A): Promise<R | undefined> => {
    setBusy(true)
    try {
      const result = await latest.current.action(...args)
      const { success, onSuccess } = latest.current.options
      if (success) latest.current.notify.success(typeof success === 'function' ? success(result) : success)
      onSuccess?.(result)
      return result
    } catch (e) {
      const { form, errorTitle } = latest.current.options
      if (!(form && latest.current.notify.fieldErrors(form, e))) latest.current.notify.error(e, errorTitle)
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])

  return { run, busy }
}
