import { useState } from "react";
import { ProductName } from '../../components/ui/ProductName'
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Divider, Form, Input } from "antd";
import { ArrowRight, Check } from "lucide-react";
import { getSsoConfig, ssoLoginUrl } from "../../api/auth";
import { ApiError } from "../../api/client";
import type { BrandLoginPage } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { useBrand, useBrandIdentity, useBrandPalette } from "../../brand/BrandContext";
import { brandImageUrl, brandText, isCompanyName } from "../../brand/brandIdentity";
import { SplashScreen } from "../../components/ui/SplashScreen";
import { SPLASH_MS } from "../../config/splash";
import { useQuery } from "../../hooks/useQuery";
import NotFoundPage from "../errors/NotFoundPage";

interface FormValues {
  identifier: string;
  password: string;
}

// shown above the headline unless Branding saves its own line there
const DEFAULT_EYEBROW = "Learning Management System";
const DEFAULT_HEADLINE = "Enterprise Capability System";
const DEFAULT_TAGLINE =
  "Access a practitioner-built capability collective and an integrated learning workspace designed to scale expertise " +
  "across your teams. Equip your people with practical frameworks, bridge critical capability gaps, and build " +
  "organizational potential that stays with the enterprise.";
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

// why the server sent a Microsoft sign-in back (?sso=...)
const SSO_PROBLEMS: Record<string, string> = {
  not_registered: "Your Microsoft account has no user in this system yet. Contact your administrator.",
  inactive: "This account is inactive",
  cancelled: "Microsoft sign-in was cancelled.",
  expired: "Microsoft sign-in took too long. Try again.",
  failed: "Microsoft sign-in failed. Try again or use your password.",
};

/** The Microsoft four-square mark. */
const MicrosoftMark = () => (
  <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden>
    <path fill="#f25022" d="M1 1h9v9H1z" />
    <path fill="#7fba00" d="M11 1h9v9h-9z" />
    <path fill="#00a4ef" d="M1 11h9v9H1z" />
    <path fill="#ffb900" d="M11 11h9v9h-9z" />
  </svg>
);

interface Point { title: string | null; text: string | null }

/**
 * The brand's feature points: a list, or an object keyed "1", "2", ... (read in key order). Each one is a plain string,
 * or an object with a title and / or text (other shapes are skipped).
 */
function pointsOf(raw: unknown): Point[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? Object.entries(raw)
          .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
          .map(([, v]) => v)
      : [];
  return list
    .map((p): Point => {
      if (typeof p === "string") return { title: null, text: brandText(p) };
      const o = (p ?? {}) as Record<string, unknown>;
      return { title: brandText(o.title ?? o.heading), text: brandText(o.text ?? o.description ?? o.body) };
    })
    .filter((p) => p.title || p.text);
}

/** The company logo picture, with NEXORA and its line under it (not for a brand saved under another name). */
function CompanyLogo({ src, name }: { src: string; name?: string | null }) {
  return (
    <span className="auth-lockup">
      <img className="auth-default-logo" src={src} alt="Sagarsoft" />
      {isCompanyName(name) && <ProductName />}
    </span>
  )
}

const POSITIONS = ["left", "center", "right"] as const;
type Position = (typeof POSITIONS)[number];
const positionOf = (v: unknown, fallback: Position): Position => (POSITIONS.includes(v as Position) ? (v as Position) : fallback);

/**
 * The brand's sign-in layout and extra wording (`loginPage`, saved on the Branding page). Never saved: the classic
 * layout with the default wording, the picture behind the brand panel, the logo on the left and the card on the right.
 * Empty texts are not shown.
 */
function layoutOf(raw: Partial<BrandLoginPage> | null | undefined) {
  return {
    bold: raw?.template === "bold",
    centered: raw?.template === "centered",
    eyebrow: brandText(raw?.eyebrow) ?? DEFAULT_EYEBROW,
    cardTitle: brandText(raw?.cardTitle),
    cardSubtitle: brandText(raw?.cardSubtitle),
    helpText: brandText(raw?.helpText),
    footerText: brandText(raw?.footerText),
    ruler: raw?.ruler === true,
    pictureOnPage: raw?.pictureFill === "page",
    logoPosition: positionOf(raw?.logoPosition, "left"),
    cardPosition: positionOf(raw?.cardPosition, "right"),
  };
}

/**
 * Where the picture, the logo and the card go in the two split layouts (as the Branding page's preview draws them). A
 * centred card has its own pages.
 */
function placementOf(page: ReturnType<typeof layoutOf>, picture: string | null) {
  const pagePicture = picture && page.pictureOnPage ? picture : null;
  return {
    pagePicture,
    panelPicture: picture && !pagePicture ? picture : null,
    className: [`is-card-${page.cardPosition}`, `is-logo-${page.logoPosition}`, pagePicture ? "is-picture-page" : ""].filter(Boolean).join(" "),
  };
}

/**
 * Split-screen sign-in (specs/look-and-feel.md section 4), in the brand's layout: classic (brand-colour panel), bold
 * (big headline on the accent colour, numbered points, a cut-corner card) or glass (template "centered": the headline
 * and the form on a see-through panel over a full-page background), with the picture, logo and card where the brand
 * puts them. The logo, headline,
 * paragraph, feature points, picture and support e-mail are the domain's brand where it has them
 * (GET /api/brands/by-host), the Sagarsoft ones otherwise. The Branding page's preview (kavas_frontend BrandPreview) draws
 * both layouts the same way.
 */
export default function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  // a signed-out visitor who followed an e-mail's link (?ref=email) goes on to that page; anyone else to the dashboard
  const asked = (useLocation().state as { from?: string } | null)?.from ?? "";
  const from = new URLSearchParams(asked.split("?")[1]).get("ref") === "email" ? asked : "/";
  const [error, setError] = useState(() => SSO_PROBLEMS[query.get("sso") ?? ""] ?? "");
  const sso = useQuery(getSsoConfig, "sso-config");
  const [busy, setBusy] = useState(false);
  // Set before signing in, so becoming authenticated does not redirect past the launch splash.
  const [signingIn, setSigningIn] = useState(false);
  const identity = useBrandIdentity();
  const palette = useBrandPalette();

  // Only domains that are an active brand (kan.brands) may show the sign-in page: BrandProvider asks the API once and
  // reports "missing" on a 404 (the page does not exist). Any other lookup failure keeps the sign-in usable.
  const { status: domain, brand } = useBrand();
  if (domain === "missing") return <NotFoundPage showBackToStart={false} />;
  if (status === "authenticated" && !signingIn) return <Navigate to={from} replace />;
  if (domain === "loading") return null;

  // A saved brand's cleared headline or paragraph stays empty; a host with no saved brand (localhost) shows the Sagarsoft text.
  const saved = brand?.brandId != null;
  const headline = saved ? brandText(brand?.loginHeadline) : (brandText(brand?.loginHeadline) ?? DEFAULT_HEADLINE);
  const tagline = saved ? brandText(brand?.loginTagline) : (brandText(brand?.loginTagline) ?? DEFAULT_TAGLINE);
  const picture = brandImageUrl(brand?.brandId, brand?.loginHeroImageUrl);
  const support = brandText(brand?.supportEmail);
  const supportEmail = support && EMAIL.test(support) ? support : null;
  const page = layoutOf(brand?.loginPage);
  // A centred page (glass, or the card in the middle) has no room for feature points: they would push it into a
  // scroll. The Branding editor offers them only beside a side card; a brand saved earlier may still carry some.
  const points = page.centered || page.cardPosition === "center" ? [] : pointsOf(brand?.loginFeaturePoints);
  const place = placementOf(page, picture);

  const onFinish = async (v: FormValues) => {
    setBusy(true);
    setError("");
    setSigningIn(true);
    try {
      await login({
        identifier: v.identifier.trim(),
        password: v.password,
      });
      await new Promise((done) => setTimeout(done, SPLASH_MS)); // the launch splash, now with the tenant's letter
      navigate(from, { replace: true });
    } catch (e) {
      setSigningIn(false);
      setError(
        e instanceof ApiError && e.status === 423
          ? "This account is locked. Contact your administrator."
          : e instanceof Error
            ? e.message
            : "Sign in failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const splash = signingIn && status === "authenticated" && <SplashScreen />;
  const form = (
    <>
      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          className="mb-3"
          role="alert"
        />
      )}
      <Form<FormValues>
        layout="vertical"
        onFinish={onFinish}
        requiredMark={false}
        autoComplete="on"
      >
        <Form.Item
          name="identifier"
          label="Employee ID or Email"
          rules={[
            {
              required: true,
              message: "Enter your employee ID or email",
            },
          ]}
        >
          <Input
            autoComplete="username"
            autoFocus
            placeholder={page.bold ? "Employee ID or work email" : "Employee ID or email"}
          />
        </Form.Item>
        <Form.Item
          name="password"
          label="Password"
          rules={[{ required: true, message: "Enter your password" }]}
        >
          <Input.Password autoComplete="current-password" />
        </Form.Item>
        <Button
          type="primary"
          htmlType="submit"
          block
          loading={busy}
          className="btn-signin"
        >
          Sign In
          {page.bold && <ArrowRight size={18} strokeWidth={2.5} aria-hidden />}
        </Button>
      </Form>
      {sso.data?.enabled && (
        <>
          <Divider plain className="my-3">or</Divider>
          <Button block size="large" icon={<MicrosoftMark />} onClick={() => window.location.assign(ssoLoginUrl(from === "/" ? "" : from))}>
            Sign in with Microsoft
          </Button>
        </>
      )}
    </>
  );

  // The bold layout's cut-corner card: its title, the form, then the help text and the support e-mail.
  const boldCard = (
    <div className="authb-card">
      <div className="authb-card-inner">
        <h1 className="authb-title">{page.cardTitle ?? "Sign In"}</h1>
        {page.cardSubtitle && <p className="authb-sub">{page.cardSubtitle}</p>}
        {form}
        {(page.helpText || supportEmail) && (
          <p className="authb-help">
            {page.helpText}
            {page.helpText && supportEmail && " "}
            {supportEmail && (
              <>
                Contact <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
  const brandLogo = (defaultLogo: string) =>
    identity?.logoUrl ? (
      <img className="auth-brand-logo" src={identity.logoUrl} alt={identity.name ?? "Logo"} />
    ) : (
      <CompanyLogo src={defaultLogo} name={identity?.name} />
    );

  // A centred card: each layout's own centred page, the headline and the paragraph above the card.
  if (!page.centered && page.cardPosition === "center" && page.bold) {
    // The bold page: the condensed headline and the paragraph, the cut-corner card, the numbered points in a row under it.
    const defaultLogo = picture || palette.onAccent.toLowerCase() === "#ffffff" ? "/sagarsoft-logo-outlined.png" : "/sagarsoft-logo.png";
    return (
      <div className={`authbc is-logo-${page.logoPosition}${picture ? " has-picture" : ""}`}>
        {splash}
        {picture && <img className="authbc-picture" src={picture} alt="" />}
        <div className="authbc-top">{brandLogo(defaultLogo)}</div>
        <main className="authbc-main">
          {page.eyebrow && <div className="authbc-eyebrow">{page.eyebrow}</div>}
          {headline && <h2 className="authbc-headline">{headline}</h2>}
          {tagline && <p className="authbc-tagline">{tagline}</p>}
          {boldCard}
          {points.length > 0 && (
            <ol className="authbc-points">
              {points.map((p, i) => (
                <li key={i}>
                  <span className="authb-num">{String(i + 1).padStart(2, "0")}</span>
                  <span>
                    {p.title && <strong>{p.title}</strong>}
                    {p.text && <span>{p.text}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </main>
        {page.ruler && <div className="authb-ruler authbc-ruler" aria-hidden />}
        <div className="authbc-foot">
          {page.footerText && <span>{page.footerText}</span>}
          <span className="authbc-legal">&copy; 2026 Sagarsoft</span>
        </div>
      </div>
    );
  }
  if (!page.centered && page.cardPosition === "center") {
    // The classic page: the headline and the paragraph above a white card, the feature points as chips under it.
    return (
      <div className={`authc is-logo-${page.logoPosition}${picture ? " has-picture" : ""}`}>
        {splash}
        {picture && <img className="authc-picture" src={picture} alt="" />}
        <div className="authc-top">{brandLogo("/sagarsoft-logo-white.png")}</div>
        <main className="authc-main">
          {page.eyebrow && <div className="authc-eyebrow">{page.eyebrow}</div>}
          {headline && <h2 className="authc-headline">{headline}</h2>}
          {tagline && <p className="authc-tagline">{tagline}</p>}
          <div className="auth-card authc-card">
            <h1 className="authc-title">{page.cardTitle ?? "Log in to your account"}</h1>
            {page.cardSubtitle && <p className="authc-sub">{page.cardSubtitle}</p>}
            {form}
            {page.helpText && <p className="authc-help">{page.helpText}</p>}
          </div>
          {points.length > 0 && (
            <ul className="authc-points">
              {points.map((p, i) => (
                <li key={i}>
                  <Check size={14} strokeWidth={2.75} aria-hidden />
                  {p.title ?? p.text}
                </li>
              ))}
            </ul>
          )}
          {supportEmail && (
            <p className="authc-support">
              Need help signing in? Contact <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
            </p>
          )}
        </main>
        <div className="authc-footer">&copy; 2026 Sagarsoft</div>
      </div>
    );
  }

  if (page.centered) {
    // The glass layout: the logo on top, then the headline, the paragraph and the form together on a see-through dark
    // panel over a full-page background (the picture under the brand colour, or the brand colour itself), the feature
    // points as chips under it. A centred page only: the panel is always in the middle.
    return (
      <div className={`authc is-logo-${page.logoPosition}${picture ? " has-picture" : ""}`}>
        {splash}
        {picture && <img className="authc-picture" src={picture} alt="" />}
        <div className="authc-top">
          {identity?.logoUrl ? (
            <img className="auth-brand-logo" src={identity.logoUrl} alt={identity.name ?? "Logo"} />
          ) : (
            <CompanyLogo src="/sagarsoft-logo-white.png" name={identity?.name} />
          )}
        </div>
        <main className="authc-main">
          <div className="authc-stack">
            <div className="authc-glass">
              {page.eyebrow && <div className="authc-eyebrow">{page.eyebrow}</div>}
              {headline && <h2 className="authc-headline">{headline}</h2>}
              {tagline && <p className="authc-tagline">{tagline}</p>}
              <div className="authc-glass-form">
                <h1 className="authc-title">{page.cardTitle ?? "Log in to your account"}</h1>
                {page.cardSubtitle && <p className="authc-sub">{page.cardSubtitle}</p>}
                {form}
              </div>
              {page.helpText && <p className="authc-help">{page.helpText}</p>}
            </div>
            {points.length > 0 && (
              <ul className="authc-points">
                {points.map((p, i) => (
                  <li key={i}>
                    <Check size={14} strokeWidth={2.75} aria-hidden />
                    {p.title ?? p.text}
                  </li>
                ))}
              </ul>
            )}
            {supportEmail && (
              <p className="authc-support">
                Need help signing in? Contact <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
              </p>
            )}
          </div>
        </main>
        <div className="authc-footer">&copy; 2026 Sagarsoft</div>
      </div>
    );
  }

  if (page.bold) {
    // The Sagarsoft logo on the accent panel: white text and a white edge round the mark on a picture or a dark accent (the
    // mark's own orange would vanish on an orange panel), navy text on a light one.
    const defaultLogo = picture || palette.onAccent.toLowerCase() === "#ffffff" ? "/sagarsoft-logo-outlined.png" : "/sagarsoft-logo.png";
    return (
      <div className={`authb-shell ${place.className}`}>
        {splash}
        {place.pagePicture && <img className="auth-page-picture" src={place.pagePicture} alt="" />}
        <div className={`authb-panel${picture ? " has-picture" : ""}`}>
          {place.panelPicture && <img className="authb-picture" src={place.panelPicture} alt="" />}
          <div className="authb-logo">
            {identity?.logoUrl ? (
              <img className="auth-brand-logo" src={identity.logoUrl} alt={identity.name ?? "Logo"} />
            ) : (
              <CompanyLogo src={defaultLogo} name={identity?.name} />
            )}
          </div>
          <div className="authb-body">
            {page.eyebrow && <div className="authb-eyebrow">{page.eyebrow}</div>}
            {headline && <h2 className="authb-headline">{headline}</h2>}
            {tagline && <p className="authb-tagline">{tagline}</p>}
            {points.length > 0 && (
              <ol className="authb-points">
                {points.map((p, i) => (
                  <li key={i}>
                    <span className="authb-num">{String(i + 1).padStart(2, "0")}</span>
                    <span>
                      {p.title && <strong>{p.title}</strong>}
                      {p.text && <span>{p.text}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          {page.ruler && <div className="authb-ruler" aria-hidden />}
          {page.footerText && (
            <div className="authb-foot">
              <span>{page.footerText}</span>
              <img src={defaultLogo} alt="Sagarsoft" />
            </div>
          )}
        </div>

        <div className="authb-side">
          {boldCard}
          <div className="authb-legal">&copy; 2026 Sagarsoft</div>
        </div>
      </div>
    );
  }

  return (
    <div className={`auth-shell ${place.className}`}>
      {splash}
      {place.pagePicture && <img className="auth-page-picture" src={place.pagePicture} alt="" />}
      <div className={`auth-left${picture ? " has-picture" : ""}`}>
        {place.panelPicture && <img className="auth-left-picture" src={place.panelPicture} alt="" />}
        <div className="auth-left-logo">
          {identity?.logoUrl ? (
            <img className="auth-brand-logo" src={identity.logoUrl} alt={identity.name ?? "Logo"} />
          ) : (
            <CompanyLogo src="/sagarsoft-logo-white.png" name={identity?.name} />
          )}
        </div>
        <div className="auth-hero-wrap">
          <div className="auth-hero">
            {page.eyebrow && <div className="auth-eyebrow">{page.eyebrow}</div>}
            {headline && <h2>{headline}</h2>}
            {tagline && <p>{tagline}</p>}
          </div>
        </div>
        {points.length > 0 && (
          <ul className="auth-points">
            {points.map((p, i) => (
              <li key={i}>
                {p.title && <strong>{p.title}</strong>}
                {p.text && <span>{p.text}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="auth-right">
        <div className="auth-right-inner">
          <h1 className="auth-heading">{page.cardTitle ?? "Log in to your account"}</h1>
          {page.cardSubtitle && <p className="auth-subheading">{page.cardSubtitle}</p>}

          <div className="auth-card">{form}</div>
          {page.helpText && <p className="auth-help">{page.helpText}</p>}
          {supportEmail && (
            <p className="auth-help">
              Need help signing in? Contact <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
            </p>
          )}
        </div>
        <div className="auth-footer">&copy; 2026 Sagarsoft</div>
      </div>
    </div>
  );
}
