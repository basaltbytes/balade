import { useMemo } from "react";
import type { ErrorCard, Section } from "../contract";
import { Chip, MarkButton } from "./bits";
import {
  CompleteBanner,
  ErrorCards,
  Header,
  HeaderPullRequest,
  HeaderStats,
  HeaderTitle,
  PersistBadge,
  ResetBanner,
  StaleBanner,
} from "./chrome";
import { mergeClasses } from "./class-names";
import { JumpLink, Nav } from "./nav";
import { Octicon } from "./octicon";
import { usePayload } from "./payload-context";
import { QaIndicator } from "./qa";
import { SectionProvider, useReview } from "./review-context";
import { SheetNav } from "./sheet-nav";
import { useStrings } from "./strings";
import { BlockView } from "../widgets";
import { useNavigation } from "./navigation-context";

function SectionView({
  section,
  errors,
  titles,
}: {
  section: Section;
  errors: ErrorCard[];
  titles: Map<string, string>;
}) {
  const { sectionId, active } = useNavigation();
  const review = useReview();
  const strings = useStrings();
  const reviewed = review.sectionReviewed(section.id);
  const files = review.filesOf(section);

  return (
    <SectionProvider id={section.id}>
      <section
        id={sectionId(section.id)}
        data-balade-section={section.id}
        className={`mb-16 ${reviewed ? "reviewed-section" : ""} ${active === section.id ? "is-active" : ""}`}
      >
        <div className="section-head flex items-center flex-wrap gap-2.5 mb-5">
          {/* The icon sits on the title's first line however many lines the title
              takes. Wrapped lines are tighter than the root's 1.5; the padding keeps
              a one-line title 1.5 lines tall, which the rail dot lines up with. */}
          <div className="flex min-w-0 items-baseline gap-2.5">
            <Octicon
              name={section.icon}
              size={18}
              className="relative top-px shrink-0 text-muted-foreground"
            />
            <h2 className="min-w-0 py-[0.175em] text-section leading-[1.15] font-semibold tracking-[-0.02em]">
              {section.title}
            </h2>
          </div>
          {section.badge && <Chip tone={section.badge.tone}>{section.badge.label}</Chip>}
          {section.file !== undefined && (
            <span className="font-mono text-[12px] text-muted-foreground truncate">
              {section.file}
            </span>
          )}
          <span className="ml-auto flex items-center gap-3">
            {files && (
              <span className="text-[11.5px] text-muted-foreground tabular-nums">
                {strings.filesViewed(files.done, files.total)}
              </span>
            )}
            <QaIndicator sectionId={section.id} />
            {reviewed && <Octicon name="check-circle-fill" size={15} className="text-added" />}
          </span>
        </div>

        <div className="section-body">
          {section.related !== undefined && section.related.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {section.related.map((ref) => (
                <JumpLink key={ref} id={ref}>
                  <Chip icon="link">{titles.get(ref) ?? ref}</Chip>
                </JumpLink>
              ))}
            </div>
          )}

          <ErrorCards errors={errors} />

          {section.blocks.map((block, index) => (
            <BlockView key={index} block={block} />
          ))}

          <div className="mt-6 flex justify-end">
            <MarkButton
              reviewed={reviewed}
              onToggle={() => review.markSection(section.id)}
              disabled={!review.ready}
            />
          </div>
        </div>
      </section>
    </SectionProvider>
  );
}

/** Every part takes a `className`, merged into its root element's classes. */
export interface WalkthroughPartProps {
  readonly className?: string;
}

export interface WalkthroughBannersProps extends WalkthroughPartProps {
  /** Overrides the distance from `Root` and the payload for the stale banner. */
  readonly headDistance?: number;
}

/** The title, pull request and stats in a `header`, then the banners as its siblings; `className` goes to the `header`. */
export function WalkthroughHeader({ headDistance, className }: WalkthroughBannersProps) {
  const payload = usePayload();
  return (
    <>
      <Header payload={payload} className={className} />
      <BannerList headDistance={headDistance} />
    </>
  );
}

export function WalkthroughTitle({ className }: WalkthroughPartProps) {
  return <HeaderTitle payload={usePayload()} className={className} />;
}

export function WalkthroughPullRequest({ className }: WalkthroughPartProps) {
  return <HeaderPullRequest payload={usePayload()} className={className} />;
}

export function WalkthroughStats({ className }: WalkthroughPartProps) {
  return <HeaderStats payload={usePayload()} className={className} />;
}

/** The banners in one element, hidden while none of them shows, so a host's spacing never outlives them. */
export function WalkthroughBanners({ headDistance, className }: WalkthroughBannersProps) {
  return (
    <div className={mergeClasses("empty:hidden", className)}>
      <BannerList headDistance={headDistance} />
    </div>
  );
}

function BannerList({ headDistance }: { headDistance: number | undefined }) {
  const payload = usePayload();
  return (
    <>
      <StaleBanner headDistance={headDistance ?? payload.headDistance} />
      <PersistBadge />
      <ResetBanner />
      <CompleteBanner />
      <ErrorCards errors={payload.errors.filter((error) => error.sectionId === undefined)} />
    </>
  );
}

export function WalkthroughNav({ className }: WalkthroughPartProps) {
  const payload = usePayload();
  const { active } = useNavigation();
  return <Nav payload={payload} active={active} className={className} />;
}

/** The bottom bar and the section sheet it opens below 768px; `className` goes to the bar. */
export function WalkthroughSheetNav({ className }: WalkthroughPartProps) {
  const payload = usePayload();
  const { active } = useNavigation();
  return <SheetNav payload={payload} active={active} className={className} />;
}

export function WalkthroughFooter({ className }: WalkthroughPartProps) {
  const payload = usePayload();
  const strings = useStrings();
  return (
    <footer
      className={mergeClasses(
        "border-t border-border pt-4 text-[12.5px] text-muted-foreground flex items-center gap-3 flex-wrap",
        className,
      )}
    >
      <span className="font-mono">{payload.sourcePath}</span>
      <span>·</span>
      <span>{strings.readOnlyArtifact}</span>
    </footer>
  );
}

export function WalkthroughSections({ className }: WalkthroughPartProps) {
  const payload = usePayload();
  const { titles, errorsBySection } = useMemo(() => {
    const titles = new Map(payload.sections.map((section) => [section.id, section.title]));
    const errorsBySection = new Map<string, ErrorCard[]>();
    for (const error of payload.errors) {
      if (error.sectionId === undefined) continue;
      const list = errorsBySection.get(error.sectionId) ?? [];
      list.push(error);
      errorsBySection.set(error.sectionId, list);
    }
    return { titles, errorsBySection };
  }, [payload]);
  return (
    <div className={mergeClasses("sections-rail mt-10", className)}>
      {payload.sections.map((section) => (
        <SectionView
          key={section.id}
          section={section}
          errors={errorsBySection.get(section.id) ?? []}
          titles={titles}
        />
      ))}
    </div>
  );
}
