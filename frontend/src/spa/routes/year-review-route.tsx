import { Navigate, useLocation, useParams } from "react-router";

import { CurrentPageAuthCallout } from "@/components/auth/current-page-auth-callout";
import { signUpCard } from "@/components/auth/sign-up-card";
import { useGradePreferences } from "@/components/climbing/grade-preferences";
import { ClimberNotFound } from "@/components/profile/climber-not-found";
import { expiredLinkCard } from "@/components/sharing/expired-link-card";
import { AppLink } from "@/components/ui/app-link";
import { EYEBROW_CLASS } from "@/components/ui/eyebrow";
import { InlineAlert } from "@/components/ui/inline-alert";
import { SkeletonListRows } from "@/components/ui/skeleton";
import { PageTitle } from "@/components/ui/typography";
import { UserAvatar } from "@/components/ui/user-avatar";
import { YearReviewStoryPlayer } from "@/components/year-in-review/story-player";
import { YearReviewShareLink } from "@/components/year-in-review/year-review-share-link";
import { YearReviewFootnote, YearReviewStory } from "@/components/year-in-review/year-review-story";
import { buildYearInReview, storySlides, type YearReview } from "@/lib/year-in-review";
import { yearReviewPath } from "@/lib/year-review-share";
import { fetchApi, type ApiResponse } from "@/spa/lib/api";
import { usePageTitle } from "@/spa/lib/document-navigation";
import { isNotFoundError } from "@/spa/lib/fetch-json";
import { useRetainedPage } from "@/spa/lib/use-retained-page";

type OwnerPage = ApiResponse<"/api/pages/users/{id}/year">;
type SharedPage = ApiResponse<"/api/pages/year/{token}">;
type Rows = OwnerPage["data"];

const PAGE_CLASS = "mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6";

/** The builder's input from the Worker's rows: areas arrive as a list. */
function useReview(year: number, today: string, rows: Rows): YearReview {
  const prefs = useGradePreferences();
  const areas = new Map(rows.areas.map((area) => [area.id, { name: area.name, path: area.path }]));
  return buildYearInReview({ year, today, ...rows, areas }, prefs);
}

function loadError(error: unknown) {
  if (!error) return null;
  if (isNotFoundError(error)) return "Year in review not found";
  return error instanceof Error ? error.message : "Couldn't load the year in review. Try again.";
}

function OwnerRecap({ data, ownerId }: { data: OwnerPage; ownerId: string }) {
  const review = useReview(data.year, data.today, data.data);
  return (
    <div className={PAGE_CLASS}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className={EYEBROW_CLASS}>Year in review</span>
          <PageTitle size="lg">Your {data.year} in climbing</PageTitle>
        </div>
        <YearReviewShareLink
          year={data.year}
          share={data.share}
          shareOrigin={window.location.origin}
          isPrivate={data.isPrivate}
        />
      </header>
      <YearReviewStoryPlayer
        slides={storySlides(review)}
        year={review.year}
        whose="Your"
        canDownload
      />
      <YearReviewStory review={review} ownerId={ownerId} ownerName={data.ownerName} mode="owner" />
      <YearReviewFootnote review={review} ownerId={ownerId} />
    </div>
  );
}

/** The owner's recap. It shows one year, the recap year (last year until
 * March, then this one); any other year's URL moves there. */
function OwnerYear({ ownerId }: { ownerId: string }) {
  const { year: yearParam } = useParams();
  const page = useRetainedPage<OwnerPage>({
    resource: "year-review:OwnerYear",
    scope: ownerId,
    query: "",
    load: (signal) => fetchApi("/api/pages/users/{id}/year", { path: { id: ownerId }, signal }),
  });
  const canonical = page.data ? yearParam === String(page.data.year) : false;
  // Titled only once the URL names the year: the redirect from /year keeps
  // this component mounted, and the router retitles every new path.
  usePageTitle(page.data && canonical ? `Your ${page.data.year} in climbing` : null);
  const message = loadError(page.error);
  if (message) return <InlineAlert>{message}</InlineAlert>;
  if (!page.data) return <SkeletonListRows rows={6} />;
  if (!canonical) return <Navigate to={yearReviewPath(ownerId, page.data.year)} replace />;
  return <OwnerRecap data={page.data} ownerId={ownerId} />;
}

function SharedRecap({
  data,
  viewerId,
}: {
  data: Extract<SharedPage, { owner: unknown }>;
  viewerId: string | null;
}) {
  const { pathname } = useLocation();
  const review = useReview(data.year, data.today, data.data);
  const { owner, year } = data;
  return (
    <div className={PAGE_CLASS}>
      <header className="flex min-w-0 items-center gap-3">
        <UserAvatar name={owner.name} image={owner.image} size="lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className={EYEBROW_CLASS}>Year in review</span>
          <PageTitle className="min-w-0 break-words">
            <AppLink href={`/users/${owner.id}`}>{owner.name}</AppLink>&apos;s {year} in climbing
          </PageTitle>
        </div>
      </header>
      <YearReviewStoryPlayer
        slides={storySlides(review)}
        year={review.year}
        whose={`${owner.name}'s`}
      />
      <YearReviewStory review={review} ownerId={owner.id} ownerName={owner.name} mode="shared" />
      {!viewerId &&
        signUpCard({
          ownerName: owner.name,
          path: pathname,
          pitch: "Log your own climbing, and get your own year in review every December.",
        })}
    </div>
  );
}

/** A year-in-review link: the recap as its owner sees it, without the
 * owner's actions. Holding the token is the permission. */
function SharedYear({ token, viewerId }: { token: string; viewerId: string | null }) {
  const page = useRetainedPage<SharedPage>({
    resource: "year-review:SharedYear",
    scope: JSON.stringify([viewerId, token]),
    query: "",
    load: (signal) => fetchApi("/api/pages/year/{token}", { path: { token }, signal }),
  });
  const { data } = page;
  usePageTitle(
    data && "owner" in data ? `${data.owner.name}'s ${data.year} climbing year in review` : null,
  );
  const message = loadError(page.error);
  if (message) return <InlineAlert>{message}</InlineAlert>;
  if (!data) return <SkeletonListRows rows={6} />;
  if ("expired" in data) return expiredLinkCard("recaps");
  if ("redirectTo" in data) return <Navigate to={data.redirectTo} replace />;
  return <SharedRecap data={data} viewerId={viewerId} />;
}

export default function YearReviewRoute({ viewerId }: { viewerId: string | null }) {
  const { id, token } = useParams();
  if (token) return <SharedYear token={token} viewerId={viewerId} />;
  if (!viewerId) return <CurrentPageAuthCallout />;
  if (id !== viewerId) return <ClimberNotFound />;
  return <OwnerYear key={id} ownerId={id} />;
}
