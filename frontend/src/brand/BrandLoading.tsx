import { LotusMark } from '../components/ui/TenantLoader'

/**
 * Shown on a first visit (nothing remembered about this domain's brand yet) until the brand lookup answers, so the
 * default colours are never shown for a branded domain. Deliberately neutral: the logo loader in greys, no brand
 * colour. Styled in src/styles/screens/brand-loading.css.
 */
export function BrandLoading() {
  return (
    <div className="brand-loading" role="status" aria-live="polite" aria-label="Loading">
      <span className="brand-loading-mark"><LotusMark /></span>
    </div>
  )
}
