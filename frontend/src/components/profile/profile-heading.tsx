import { clsx } from "clsx";
import type { ReactNode } from "react";

import {
  DISCIPLINE_CHIP_CLASSNAME,
  DISCIPLINE_LABELS,
} from "@/components/climbing/discipline-chip";
import { PageTitle } from "@/components/ui/typography";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { HardestSend } from "@/lib/analytics-types";

/** Sized by its own width (phone, 17rem side column or page-wide band), so no row ever wraps.
 * The badge padding is tight enough for 5.15d, 5.15d and V17 to share a row in the side column. */
export function ProfileHeading({
  name,
  image = null,
  hardest,
  nameAction,
  note,
}: {
  name: string;
  image?: string | null;
  hardest: HardestSend[];
  /** Keeps the visitor's friendship control beside the climber's name. */
  nameAction?: ReactNode;
  /** Shown under the badges, e.g. why a section is missing. */
  note?: ReactNode;
}) {
  return (
    <div className="@container min-w-0">
      {/* Rows are spaced by margins so an absent note adds no height. */}
      <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 @2xl:gap-x-4">
        {/* The avatar is centred on the name and badges, not on the note. */}
        <UserAvatar
          name={name}
          image={image}
          size="lg"
          className={clsx(
            "@max-2xl:size-12 @max-2xl:text-sm",
            hardest.length > 0 && "@xs:row-span-2",
          )}
        />
        <div className="flex min-w-0 items-center gap-1">
          <PageTitle size="sm" className="min-w-0 break-words @2xl:text-3xl">
            {name}
          </PageTitle>
          {nameAction}
        </div>
        {hardest.length > 0 && (
          <section
            aria-label="Hardest sends"
            className="col-span-2 mt-3 @xs:col-span-1 @xs:col-start-2 @xs:mt-1.5 @2xl:mt-2"
          >
            <ul role="list" className="flex flex-wrap gap-1.5 @2xl:gap-2">
              {hardest.map(({ type, grade }) => (
                <li
                  key={type}
                  className={clsx(
                    "inline-flex items-baseline gap-1 rounded-full px-1.5 py-0.5 whitespace-nowrap @2xl:px-2.5",
                    DISCIPLINE_CHIP_CLASSNAME[type],
                  )}
                >
                  <span className="text-xs leading-5 font-medium">{DISCIPLINE_LABELS[type]}</span>
                  <span className="text-sm leading-5 font-semibold text-foreground tabular-nums @2xl:text-base @2xl:leading-6">
                    {grade}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {/* A note can be a paragraph and buttons, so on a phone it takes the
            full width below the avatar. */}
        {note && (
          <div className="col-span-2 mt-1.5 text-sm @xs:mt-2 @2xl:col-span-1 @2xl:col-start-2 @2xl:mt-1.5">
            {note}
          </div>
        )}
      </div>
    </div>
  );
}
