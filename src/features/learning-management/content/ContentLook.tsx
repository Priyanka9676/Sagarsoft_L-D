import type { ReactNode } from 'react'
import { ConfigProvider } from 'antd'
import { LucideProvider } from 'lucide-react'
import { useContentTheme } from './contentTheme'
import './contentPage.css'

/** The platform's antd theme, page styles and 1.75 icon stroke, for a page that looks like its Course Content screens. */
export function ContentLook({ children }: { children: ReactNode }) {
  const contentTheme = useContentTheme()
  return (
    <ConfigProvider theme={contentTheme}>
      <LucideProvider strokeWidth={1.75}>
        <div className="lms-content-page">{children}</div>
      </LucideProvider>
    </ConfigProvider>
  )
}
