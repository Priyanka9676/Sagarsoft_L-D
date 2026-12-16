import { useMemo } from 'react'
import { theme, type ThemeConfig } from 'antd'
import { useBrandPalette } from '../../../brand/BrandContext'
import { useColorMode } from '../../../brand/colorMode'
import { alpha, type ColorMode, type Palette } from '../../../brand/palette'

/**
 * The platform app's Ant Design theme, word for word (its `antdTheme`, minus the sidebar Menu / Layout), applied to
 * the LMS Content page only, so every font size and weight there - page, popups, tables, inputs, buttons - matches
 * the platform's Course Content screens: 13px base text, 12px table cells, 16px modal titles, 8px radius. Its colours
 * are the brand's (src/brand/palette.ts), in light or dark mode: use useContentTheme().
 */
export const contentTheme = (p: Palette, mode: ColorMode = 'light'): ThemeConfig => ({
  algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
  token: {
    colorPrimary: p.primary,
    colorLink: p.primary,
    colorLinkHover: p.primaryHover,
    colorLinkActive: p.primaryDark,
    colorText: p.text900,
    colorTextSecondary: p.text500,
    colorTextTertiary: p.text400,
    colorBorder: p.line100,
    colorBorderSecondary: p.line100,
    colorBgLayout: p.page,
    colorBgContainer: p.surface,
    colorBgElevated: p.raised,
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    borderRadius: 8,
    fontSize: 13,
    fontFamily: "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    // the platform keeps antd's default control sizes
    controlHeight: 32,
    controlHeightSM: 24,
    borderRadiusSM: 4,
    borderRadiusLG: 8,
  },
  components: {
    Table: {
      headerBg: p.tint50,
      headerColor: p.text400,
      headerSplitColor: 'transparent',
      borderColor: p.line100,
      rowHoverBg: p.tint50,
      cellPaddingBlock: 12,
      cellPaddingInline: 20,
      fontSize: 12,
    },
    Input: { colorBgContainer: p.surface },
    InputNumber: { colorBgContainer: p.surface },
    Select: { colorBgContainer: p.surface, colorTextQuaternary: p.text900 },
    Segmented: { itemSelectedBg: p.tint200, itemSelectedColor: p.primary, trackBg: p.tint50, trackPadding: 4 },
    Modal: { headerBg: p.raised, contentBg: p.raised, titleFontSize: 16 },
    Tag: { defaultBg: p.page, defaultColor: p.primaryDark },
    Tabs: { titleFontSize: 14, horizontalItemGutter: 28 },
    Tooltip: { colorBgSpotlight: p.surface, colorTextLightSolid: p.text900 },
    // undo the tenant app's Button overrides (the platform uses antd's defaults); primary buttons keep the accent colour
    Button: {
      fontWeight: 400,
      primaryShadow: `0 2px 0 ${alpha(p.accent, 0.1)}`,
      defaultShadow: '0 2px 0 rgba(0, 0, 0, 0.02)',
      colorPrimary: p.accent,
      colorPrimaryHover: p.accentHover,
      colorPrimaryActive: p.accentHover,
      primaryColor: p.onAccent,
    },
    Card: { borderRadiusLG: 8 },
  },
})

/** contentTheme in the domain's brand colours and the mode in force. */
export function useContentTheme() {
  const palette = useBrandPalette()
  const { mode } = useColorMode()
  return useMemo(() => contentTheme(palette, mode), [palette, mode])
}
