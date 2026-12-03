"use client";

import { ShareLinkButton } from "@/components/sharing/share-link-button";
import type { ShareLink } from "@/components/sharing/share-link-dialog";
import { YEAR_REVIEW_SHARE_SENTENCE, yearReviewSharePath } from "@/lib/year-review-share";
import { shareYearReview, unshareYearReview } from "@/spa/lib/actions-client";
import { useRouter } from "@/spa/lib/navigation";

/** Share button and dialog for one year's recap, at `/year/{token}`. */
export function YearReviewShareLink({
  year,
  share,
  shareOrigin,
}: {
  year: number;
  /** The live link as the server last saw it, or null. */
  share: ShareLink;
  shareOrigin: string;
}) {
  const router = useRouter();
  // A failure can still have saved the change when only the response was
  // lost, so reload the page's link: the dialog then shows the real deadline.
  async function shareYear(expiry: Parameters<typeof shareYearReview>[1]) {
    const result = await shareYearReview(year, expiry);
    if (!result.ok) router.refresh();
    return result;
  }
  return (
    <ShareLinkButton
      // A link shares what its owner sees, so a private profile can share too.
      isPrivate={false}
      name={`your ${year} year in review`}
      sentence={YEAR_REVIEW_SHARE_SENTENCE}
      linkLabel="Year in review link"
      path={yearReviewSharePath}
      share={share}
      shareOrigin={shareOrigin}
      onShare={shareYear}
      onUnshare={() => unshareYearReview(year)}
      stopDescription="The link stops working for everyone you sent it to. Your climbing log is untouched, and you can share the year again later with a new link."
      // A year link names the partners it shows, so no tagged-climber note.
      showTaggedNote={false}
      expiryNote={`Whatever you pick, the link stops on March 1, ${year + 1}, when your recap moves on to ${year + 1}.`}
    />
  );
}
