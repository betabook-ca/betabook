type UrlObject = {
  pathname?: string | null;
  query?: Record<string, string | number | boolean | null | undefined>;
  hash?: string | null;
};

export type LinkHref = string | UrlObject;

const EXTERNAL_URL_RE = /^(?:[a-z][a-z\d+.-]*:)?\/\//i;
const SCHEME_RE = /^[a-z][a-z\d+.-]*:/i;

export function serializeHref(href: LinkHref): string {
  if (typeof href === "string") {
    return href;
  }
  const pathname = href.pathname ?? "";
  const search = new URLSearchParams();
  if (href.query) {
    for (const [key, value] of Object.entries(href.query)) {
      if (value != null) {
        search.set(key, String(value));
      }
    }
  }
  const query = search.toString();
  const hash = href.hash ? `#${href.hash.replace(/^#/, "")}` : "";
  return `${pathname}${query ? `?${query}` : ""}${hash}`;
}

export function isExternalHref(destination: string) {
  return EXTERNAL_URL_RE.test(destination) || SCHEME_RE.test(destination);
}
