import { useState, type CSSProperties } from 'react'
import { useBrandIdentity } from '../../brand/BrandContext'
import { isCompanyName } from '../../brand/brandIdentity'
import './SplashScreen.css'

/**
 * Full-screen app launch splash: the company logo (mark and name, one picture) with NEXORA and its line under it, on the brand colour, with a soft glow behind it,
 * a slim loading bar, slow dust, and a status line in white. All of it is drawn by SplashScreen.css, which carries
 * the same rules as the splash in index.html (that one shows before this code has loaded): change both the same way.
 * A domain with its own logo shows that instead, on a white plate so any logo reads.
 */
export function SplashScreen({ label = 'Preparing your workspace…' }: { label?: string }) {
  const identity = useBrandIdentity()
  // Time since the page opened, negated: every animation starts that far in, as the splash in index.html does (the script there), so this
  // one takes over from it, and from any other splash before it, at the same point of every cycle and nothing restarts or jumps.
  const [phase] = useState(() => `-${(performance.now() / 1000).toFixed(3)}s`)
  const company = isCompanyName(identity?.name)
  return (
    <div className="splash" role="status" aria-live="polite" aria-label={label} style={{ '--phase': phase } as CSSProperties}>
      <div className="splash-bg" aria-hidden="true"><i className="splash-stars" /><i className="splash-stars b" /></div>
      <div className="splash-center">
        <div className="splash-mark">
          {identity?.logoUrl ? (
            <span className="splash-plate"><img src={identity.logoUrl} alt={identity.name ?? ''} /></span>
          ) : (
            <img className="splash-logo" src={company ? '/sagarsoft-logo-white.png' : '/sagarsoft-mark.png'} alt={company ? 'Sagarsoft' : ''} style={company ? undefined : { aspectRatio: 'auto' }} />
          )}
        </div>
        {!identity?.logoUrl && (
          <span className="splash-title">
            <strong className="splash-name">{company ? 'NEXORA' : identity?.name}</strong>
            {company && <span className="splash-tag">Learn. Grow. Succeed.</span>}
          </span>
        )}
        <i className="splash-bar" aria-hidden="true" />
        <p className="splash-label">{label}</p>
      </div>
      <p className="splash-foot">Powered by <strong>Sagarsoft</strong> © 2026</p>
    </div>
  )
}
