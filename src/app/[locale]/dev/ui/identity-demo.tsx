import { useTranslations } from "next-intl";

import { Logo } from "@/components/brand/logo";
import { appIconUrl, appleIconUrl } from "@/components/brand/app-icons";
import { Card, CardTitle } from "@/components/ui/card";
import { BrandMarkIcon } from "@/components/ui/icons";

/** The mark's sizes on the brand sheet (px): the favicon's 16 up to a large tile. */
const MARK_SIZES = ["size-4", "size-6", "size-8", "size-12", "size-24"] as const;

/**
 * Brand pairs and their measured WCAG 2.x contrast (docs/UI_COMPONENTS.md "Themes"), night / light.
 * The swatch shows the pair through the live tokens; the numbers were measured from globals.css.
 */
const PAIRS = [
  { key: "brandOnPage", fg: "text-brand", bg: "bg-background", night: "7.06", light: "5.03" },
  { key: "brandOnCard", fg: "text-brand", bg: "bg-card", night: "6.52", light: "5.49" },
  { key: "brandLabel", fg: "text-brand-foreground", bg: "bg-brand", night: "7.06", light: "5.49" },
  { key: "brandOnMuted", fg: "text-foreground", bg: "bg-brand-muted", night: "13.85", light: "15.47" },
  { key: "likeOnCard", fg: "text-like", bg: "bg-card", night: "7.09", light: "6.29" },
  { key: "postsOnMuted", fg: "text-section-posts", bg: "bg-section-posts-muted", night: "8.03", light: "4.98" },
  { key: "snapsOnMuted", fg: "text-section-snaps", bg: "bg-section-snaps-muted", night: "7.69", light: "5.13" },
  { key: "videosOnMuted", fg: "text-section-videos", bg: "bg-section-videos-muted", night: "7.38", light: "5.96" },
  { key: "mutedOnPage", fg: "text-muted-foreground", bg: "bg-background", night: "7.66", light: "6.36" },
] as const;

/** The generated icons as the browser and the home screen get them, at the sizes they are used. */
const APP_ICON_SHOTS = [
  { src: "/icon", size: 16, key: "favicon16" },
  { src: "/icon", size: 32, key: "favicon32" },
  { src: appleIconUrl(), size: 180, key: "apple180" },
  { src: appIconUrl("512"), size: 512, key: "manifest512" },
  { src: appIconUrl("maskable-512"), size: 192, key: "maskable" },
] as const;

/** /dev/ui "Identity": the logo, the mark at its sizes and in one colour, the generated icons, the colours with their contrast, the type. */
export function IdentityDemo() {
  const t = useTranslations("DevUi.identity");
  return (
    <div className="flex flex-col gap-6" data-demo="identity">
      <Card>
        <CardTitle>{t("logo")}</CardTitle>
        <div className="flex flex-wrap items-end gap-8">
          <Logo size="lg" />
          <Logo />
          <Logo size="sm" />
          <Logo markOnly />
        </div>
      </Card>

      <Card>
        <CardTitle>{t("mark")}</CardTitle>
        <div className="flex flex-wrap items-end gap-6 text-brand">
          {MARK_SIZES.map((size) => (
            <BrandMarkIcon key={size} className={size} />
          ))}
        </div>
        <p className="text-[13px] text-muted-foreground">{t("oneColour")}</p>
        <div className="flex flex-wrap items-end gap-6">
          <span className="flex items-end gap-4 text-foreground">
            <BrandMarkIcon className="size-4" />
            <BrandMarkIcon className="size-8" />
            <BrandMarkIcon className="size-12" />
          </span>
          <span className="flex items-end gap-4 rounded-xl bg-brand p-3 text-brand-foreground">
            <BrandMarkIcon className="size-8" />
            <BrandMarkIcon className="size-12" />
          </span>
          <span className="flex items-end gap-4 rounded-xl bg-foreground p-3 text-background">
            <BrandMarkIcon className="size-8" />
            <BrandMarkIcon className="size-12" />
          </span>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("appIcons")}</CardTitle>
        <div className="flex flex-wrap items-end gap-6" data-demo="app-icons">
          {APP_ICON_SHOTS.map(({ src, size, key }) => (
            <figure key={key} className="flex flex-col items-start gap-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- the generated PNG as served, at its real size. */}
              <img src={src} width={size} height={size} alt={t(`icons.${key}`)} />
              <figcaption className="text-xs text-muted-foreground">{t(`icons.${key}`)}</figcaption>
            </figure>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle>{t("colours")}</CardTitle>
        <div className="flex flex-col divide-y divide-border text-[13px]">
          <div className="grid grid-cols-[1fr_5rem_5rem] gap-3 pb-2 font-semibold text-muted-foreground">
            <span>{t("pair")}</span>
            <span>{t("night")}</span>
            <span>{t("light")}</span>
          </div>
          {PAIRS.map(({ key, fg, bg, night, light }) => (
            <div key={key} className="grid grid-cols-[1fr_5rem_5rem] items-center gap-3 py-2">
              <span className="flex items-center gap-3">
                <span className={`inline-flex h-8 min-w-12 items-center justify-center rounded-lg border border-border px-2 font-semibold ${fg} ${bg}`}>{t("sample")}</span>
                {t(`pairs.${key}`)}
              </span>
              <span className="tabular-nums">{night}</span>
              <span className="tabular-nums">{light}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle>{t("type")}</CardTitle>
        <div className="flex flex-col gap-3">
          <p className="font-display text-[26px] leading-tight font-semibold">{t("typePage")}</p>
          <p className="font-display text-[19px] leading-snug font-semibold">{t("typeCard")}</p>
          <p className="font-display text-[17px] leading-snug font-semibold">{t("typeCompact")}</p>
          <p className="font-display text-[22px] leading-none font-extrabold tracking-[-0.03em]">{t("typeWordmark")}</p>
          <p className="text-[15px] leading-relaxed">{t("typeBody")}</p>
        </div>
      </Card>
    </div>
  );
}
