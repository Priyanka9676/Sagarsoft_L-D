import { useState, type CSSProperties } from 'react'
import { useBrandIdentity } from '../../brand/BrandContext'
import { LndTag } from './LndTag'
import { LotusMark } from './TenantLoader'
import './SplashScreen.css'

/**
 * Full-screen app launch splash: the Sagarsoft logo on a white disc, a comet chasing its ring, waves leaving it and a spark circling it,
 * on the brand colour with a faint grid and slow dust; the name with L&D under it, "Learning & Development" and a status line in white. All of it is drawn by SplashScreen.css,
 * which carries the same rules as the splash in index.html (that one shows before this code has loaded): change both the same way.
 * A domain with its own logo shows that instead of the name, on a white plate so any logo reads.
 */
export function SplashScreen({ label = 'Preparing your workspace…' }: { label?: string }) {
  const identity = useBrandIdentity()
  // Time since the page opened, negated: every animation starts that far in, as the splash in index.html does (the script there), so this
  // one takes over from it, and from any other splash before it, at the same point of every cycle and nothing restarts or jumps.
  const [phase] = useState(() => `-${(performance.now() / 1000).toFixed(3)}s`)
  return (
    <div className="splash" role="status" aria-live="polite" aria-label={label} style={{ '--phase': phase } as CSSProperties}>
      <div className="splash-bg" aria-hidden="true"><i className="splash-stars" /><i className="splash-stars b" /></div>
      <div className="splash-center">
        <div className="splash-mark">
          <i className="splash-wave" /><i className="splash-wave w2" /><i className="splash-wave w3" />
          <i className="splash-orbit" /><i className="splash-track" /><i className="splash-spin"><i className="splash-comet" /></i>
          <LotusMark />
        </div>
        {identity?.logoUrl ? (
          <span className="splash-plate"><img src={identity.logoUrl} alt={identity.name ?? ''} /></span>
        ) : (
          <span className="splash-title">
            <strong className="splash-name">{identity?.name ?? 'Sagarsoft'}</strong>
            <LndTag name={identity?.name ?? 'Sagarsoft'} className="splash-tag" />
          </span>
        )}
        <span className="splash-dept">Learning &amp; Development</span>
        <p className="splash-label">{label}</p>
      </div>
      <p className="splash-foot">Powered by <strong>Sagarsoft</strong> © 2026</p>
    </div>
  )
}
