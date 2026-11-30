import { expect, it } from "vitest";

import { publicEntryTemplate } from "./public-entry-template.ts";

it("retains literal replacement characters in entry markup and prioritizes the stylesheet", () => {
  const index =
    '<head><link href="/site.css" rel="stylesheet"><script type="module" src="/app.js"></script></head><body><div id="root"></div></body>';
  const frame = "<section>$& $$</section>";
  const html = publicEntryTemplate(index, frame);
  expect(html).toContain(frame + '<div id="root"');
  expect(html).toContain('<link fetchpriority="high" href="/site.css" rel="stylesheet">');
});
