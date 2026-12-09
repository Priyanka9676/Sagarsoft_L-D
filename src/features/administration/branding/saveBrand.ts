import { getLoginBrand, saveLoginBrand, uploadBrandImage, type BrandImageKind, type LoginBrand } from '../../../api/platform'
import type { BrandDraft } from './previewModel'

export type ImageKey = 'logoUrl' | 'faviconUrl' | 'loginHeroImageUrl'
const KIND: Record<ImageKey, BrandImageKind> = { logoUrl: 'logo', faviconUrl: 'favicon', loginHeroImageUrl: 'hero' }

/**
 * Saves the brand. The draft's pictures are ready-to-draw addresses, which the API does not take back: a picked file is
 * uploaded first, a removed picture is null, and one left alone is sent as the API gave it.
 */
export async function saveBrand(draft: BrandDraft, files: Partial<Record<ImageKey, File>>): Promise<LoginBrand> {
  const saved = await getLoginBrand()
  const image = async (key: ImageKey): Promise<string | null> => {
    const file = files[key]
    if (file) return (await uploadBrandImage(KIND[key], file)).url
    return draft[key] ? (saved?.[key] ?? null) : null
  }
  return saveLoginBrand({
    displayName: draft.displayName.trim(),
    shortName: draft.shortName.trim(),
    logoUrl: await image('logoUrl'),
    faviconUrl: await image('faviconUrl'),
    loginHeroImageUrl: await image('loginHeroImageUrl'),
    primaryColor: draft.primaryColor,
    secondaryColor: draft.secondaryColor,
    accentColor: draft.accentColor,
    loginHeadline: draft.loginHeadline.trim(),
    loginTagline: draft.loginTagline.trim(),
    loginFeaturePoints: draft.loginFeaturePoints.filter((p) => p.title.trim() || p.text.trim()),
    loginPage: draft.loginPage,
    supportEmail: draft.supportEmail.trim(),
  })
}
