import { useBrandIdentity } from '../../brand/BrandContext'
import { LotusMark } from './TenantLoader'
import './SplashScreen.css'

/**
 * Full-screen app launch splash: the Sagarsoft logo on a white disc in a spinning ring, the name in white, sliding progress bar.
 * A domain with its own logo shows that instead of the name, on a white plate so any logo reads.
 */
export function SplashScreen({ label = 'Preparing your workspace…' }: { label?: string }) {
  const identity = useBrandIdentity()
  return (
    <div className="splash" role="status" aria-live="polite" aria-label={label}>
      <div className="splash-center">
        <div className="splash-mark"><LotusMark /></div>
        {identity?.logoUrl ? (
          <span className="splash-logo-plate"><img src={identity.logoUrl} alt={identity.name ?? ''} /></span>
        ) : (
          <strong className="splash-name">{identity?.name ?? 'Sagarsoft'}</strong>
        )}
        <p className="splash-label">{label}</p>
        <div className="splash-bar"><i /></div>
      </div>
      <p className="splash-foot">Powered by <strong>Sagarsoft</strong> © 2026</p>
    </div>
  )
}
