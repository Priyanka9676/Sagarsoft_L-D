import { getCertificateDefaultLogo } from '../../../api/admin'
import { useAuth } from '../../../auth/AuthContext'
import { useQuery } from '../../../hooks/useQuery'

/**
 * The logo a template's certificate may draw without one of its own: the Kanvas company default logo (top-left on every
 * "Company Default" template; null: the built-in Sagarsoft logo). The top-right logo is the template's own tenant logo, or none.
 */
export function useCertificateLogos() {
  const { user } = useAuth()
  const query = useQuery(getCertificateDefaultLogo, 'certificate-default-logo')
  // tenantCode: what the sample certificate number of this tenant's own templates starts with
  return { defaultLogo: query.data?.logo ?? null, tenantCode: user?.tenant.code }
}
