import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App as AntApp, ConfigProvider } from 'antd'
import { LucideProvider } from 'lucide-react'
import './styles/theme.scss'
import './styles/index.css' // every other stylesheet, in cascade order (see README.md, "Styles")
import { antdTheme } from './styles/antdTheme'
import { AuthProvider } from './auth/AuthContext'
import { App } from './App'
import { SplashScreen } from './components/ui/SplashScreen'
import { TenantLoader, TenantRing } from './components/ui/TenantLoader'
import { BrandProvider } from './brand/BrandContext'
import { ColorModeProvider } from './brand/colorMode'
import { restoreBrandIdentity } from './brand/brandIdentity'
import { restoreBrandColors } from './brand/brandTheme'
import { DEFAULT_PALETTE } from './brand/palette'
import { SPLASH_MS } from './config/splash'
import { removeSelectTitlesOnHover } from './utils/noSelectTitles'

removeSelectTitlesOnHover()
// A repeat visit paints the colours, name, logo and tab icon saved from the last one right away; BrandProvider then asks the API again.
const hadSavedBrand = restoreBrandColors()
restoreBrandIdentity()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* the default colours; BrandProvider applies the theme again in the domain's brand colours */}
    <ConfigProvider theme={antdTheme(DEFAULT_PALETTE)} button={{ loadingIcon: <TenantRing size={16} /> }} spin={{ indicator: <TenantLoader /> }}>
      {/* toasts are antd notifications, as in the admin app: top right, 4 seconds with a progress bar, paused on hover */}
      <AntApp notification={{ placement: 'topRight', duration: 4, showProgress: true, pauseOnHover: true, top: 64 }}>
        <LucideProvider strokeWidth={1.75}>
          <BrowserRouter>
            {/* light or dark (the person's choice, in the workspace only) */}
            <ColorModeProvider>
              <BrandProvider hadSaved={hadSavedBrand}>
                <AuthProvider splashMs={SPLASH_MS}>
                  <Suspense fallback={<SplashScreen />}>
                    <App />
                  </Suspense>
                </AuthProvider>
              </BrandProvider>
            </ColorModeProvider>
          </BrowserRouter>
        </LucideProvider>
      </AntApp>
    </ConfigProvider>
  </StrictMode>,
)
