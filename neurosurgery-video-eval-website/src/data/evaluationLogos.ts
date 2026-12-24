import { EVALUATIONS } from "./evaluations.ts";
import { PROVIDER_ICONS } from "./providerIcons.ts";

const STATIC_MARKS = new Set(["internal", "qwen", "visurg", "surgmotion"]);

function initialsLogo(provider: string): string {
  const initials = provider.slice(0, 2).toUpperCase();
  const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'
    + '<rect width="48" height="48" rx="10" fill="#334155"/>'
    + '<text x="24" y="31" text-anchor="middle" font-family="sans-serif" font-size="21" fill="white">'
    + initials + "</text></svg>";
  return `data:image/svg+xml;base64,${btoa(mark)}`;
}

export function evaluationLogos(families: typeof EVALUATIONS.families) {
  const logos = new Map<string, { extension: string; url: string }>();
  for (const [provider, family] of families) {
    if (Object.hasOwn(PROVIDER_ICONS, provider) || STATIC_MARKS.has(provider)) continue;
    const url = family.logo ?? initialsLogo(provider);
    const type = url.slice("data:image/".length, url.indexOf(";"));
    logos.set(provider, { url, extension: type === "svg+xml" ? "svg" : type });
  }
  return logos;
}

export const EVALUATION_LOGOS = evaluationLogos(EVALUATIONS.families);

export function providerLogoUrl(provider: string): string {
  const logo = EVALUATION_LOGOS.get(provider);
  if (logo && import.meta.env.DEV) return logo.url;
  const extension = logo?.extension ?? (provider === "gemini" ? "svg" : "png");
  return `${import.meta.env.BASE_URL}provider-logos/${provider}.${extension}`;
}
