import type { ComponentProps } from "react";

import { isExternalHref, serializeHref } from "@/spa/lib/link-href";
import type RouterLink from "@/spa/lib/router-link";

type LinkProps = ComponentProps<typeof RouterLink>;

/** Stands in for RouterLink in tests, which have no app router: a plain
 * anchor without the router-only props that, like the real Link, keeps a
 * plain left-click for itself instead of letting jsdom navigate. */
export default function Link({
  href,
  prefetch: _prefetch,
  replace: _replace,
  scroll: _scroll,
  onNavigate,
  onClick,
  children,
  ...props
}: LinkProps) {
  const destination = serializeHref(href);
  return (
    <a
      href={destination}
      {...props}
      onClick={(event) => {
        onClick?.(event);
        const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (
          isExternalHref(destination) ||
          event.defaultPrevented ||
          event.button !== 0 ||
          modified ||
          (props.target && props.target !== "_self") ||
          props.download != null
        )
          return;
        onNavigate?.({ preventDefault: () => event.preventDefault() });
        event.preventDefault();
      }}
    >
      {children}
    </a>
  );
}

/** No navigation is ever in flight without a router. */
export function useLinkStatus() {
  return { pending: false };
}
