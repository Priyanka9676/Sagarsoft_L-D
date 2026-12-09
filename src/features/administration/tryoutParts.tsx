import { useEffect, useState } from 'react'

/** The picture's URL, or null once it has failed to load (e.g. the brand names a file the server no longer has). */
export function useWorkingImage(url: string | null) {
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    const img = new Image()
    img.onerror = () => setFailed(url)
    img.src = url
    return () => {
      img.onerror = null
    }
  }, [url])
  return url && url !== failed ? url : null
}
