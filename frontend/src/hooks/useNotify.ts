import { App } from 'antd'
import type { FormInstance } from 'antd'
import { ApiError, errorMessage } from '../api/client'

/**
 * Toasts (antd notification, the same tinted card the admin app shows: a title, and for a failure what went wrong) + 422
 * field-error mapping. 403 shows the access-denied text but never logs the user out.
 */
export function useNotify() {
  const { notification } = App.useApp()
  return {
    success: (text: string, description?: string) => notification.success({ title: text, description }),
    info: (text: string) => notification.info({ title: text }),
    /** `title` names what failed ("Action Failed" unless said otherwise); the message from the server goes under it. */
    error: (e: unknown, title = 'Action Failed') => notification.error({ title, description: errorMessage(e) }),
    /** Put server-side 422 field errors onto the form; returns true when it handled them. */
    fieldErrors: (form: FormInstance, e: unknown): boolean => {
      if (e instanceof ApiError && e.status === 422 && Object.keys(e.fieldErrors).length) {
        form.setFields(Object.entries(e.fieldErrors).map(([name, msg]) => ({ name, errors: [msg] })))
        return true
      }
      return false
    },
  }
}
