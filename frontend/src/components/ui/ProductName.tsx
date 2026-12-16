import './ProductName.css'

/** The product's name and line, shown with the company logo picture. */
export function ProductName({ className = '' }: { className?: string }) {
  return (
    <span className={`product-name ${className}`.trim()}>
      <strong>NEXORA</strong>
      <span>Learn. Grow. Succeed.</span>
    </span>
  )
}
