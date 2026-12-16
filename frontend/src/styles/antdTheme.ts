import { theme, type ThemeConfig } from 'antd'
import { alpha, type ColorMode, type Palette } from '../brand/palette'

/**
 * The one Ant Design theme for the whole app, following specs/look-and-feel.md: the brand colours (src/brand/palette.ts),
 * soft brand-tinted borders, Inter, 14px cards, light tinted table headers. main.tsx applies it with the default colours
 * and BrandProvider again with the domain's brand, in light or dark mode (src/brand/colorMode.tsx).
 */
export const antdTheme = (p: Palette, mode: ColorMode = 'light'): ThemeConfig => ({
  algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
  token: {
    colorPrimary: p.primary,
    colorLink: p.primary,
    colorLinkHover: p.primaryHover,
    colorLinkActive: p.primaryDark,
    colorText: p.text900,
    colorTextSecondary: p.text500,
    colorTextTertiary: p.text400,
    // placeholders in every input, select and date picker: readable, so an empty filter does not look disabled
    colorTextPlaceholder: p.text400,
    colorBorder: p.line200,
    colorBorderSecondary: p.line100,
    colorBgLayout: p.page,
    colorBgContainer: p.surface,
    colorBgElevated: p.raised,
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    colorInfo: '#2563eb',
    colorPrimaryHover: p.primaryHover,
    borderRadius: 10,
    borderRadiusSM: 8,
    borderRadiusLG: 14,
    controlHeight: 40,
    controlHeightSM: 32,
    fontSize: 14,
    fontFamily: "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    // a brand with its own accent rings focused fields in it (antd's default ring is a tint of the primary colour)
    ...(p.accent !== p.primary && { controlOutline: alpha(p.accent, 0.45), controlOutlineWidth: 3 }),
  },
  components: {
    Table: {
      headerBg: p.tint50,
      headerColor: p.text900,
      headerSplitColor: 'transparent',
      borderColor: p.line150,
      rowHoverBg: p.tint50,
      cellPaddingBlock: 12,
      cellPaddingInline: 16,
      fontSize: 14,
    },
    Card: { borderRadiusLG: 14 },
    Input: { colorBgContainer: p.surface },
    InputNumber: { colorBgContainer: p.surface },
    // The platform app's dropdown text and list rows (a dropdown inside a popup stays 14px, see the popup field rules).
    Select: { colorBgContainer: p.surface, fontSize: 13, optionHeight: 38, optionPadding: '8px 12px' },
    // The calendar popup at the platform app's sizes (a date field inside a popup stays 40px, see styles/shared/pill-list.css).
    DatePicker: { fontSize: 13, borderRadius: 8, borderRadiusSM: 6, borderRadiusLG: 10, controlHeight: 32, controlHeightSM: 24, controlHeightLG: 40, colorBorder: p.line100 },
    // a light neutral track with the chosen item as a card-coloured pill (the same look as .pill-filters, styles/shared/filter-pills.css)
    Segmented: {
      trackBg: alpha(p.text900, 0.06), trackPadding: 3, itemSelectedBg: p.surface, itemSelectedColor: p.primary,
      itemColor: p.text500, itemHoverColor: p.text900, itemHoverBg: 'transparent', itemActiveBg: 'transparent',
    },
    // primary buttons take the accent colour (the brand colour when the brand has no accent)
    Button: { fontWeight: 600, primaryShadow: 'none', defaultShadow: 'none', colorPrimary: p.accent, colorPrimaryHover: p.accentHover, colorPrimaryActive: p.accentHover, primaryColor: p.onAccent },
    Modal: { headerBg: p.raised, contentBg: p.raised, titleFontSize: 17, footerBg: p.tint50 },
    // tooltips are white cards (styles/base/tooltips.css), like the course hover popup
    Tooltip: { colorBgSpotlight: p.surface, colorTextLightSolid: p.text900 },
    Tag: { defaultBg: p.page, defaultColor: p.primaryDark },
    Layout: { headerBg: p.surface, siderBg: p.surface, bodyBg: p.page },
    Tabs: { titleFontSize: 14, horizontalItemGutter: 28, inkBarColor: p.primary, itemSelectedColor: p.primary },
  },
})
