import { Effect, Predicate, Result } from "effect";
import { useEffect, useMemo, type CSSProperties, type ReactNode } from "react";
import { decodePayload } from "../../src/contract/payload";
import type { Payload } from "./contract";
import type { WalkthroughHost } from "./host";
import { ensureLangs, withHighlightFallback } from "./highlight/shiki";
import { NavigationProvider, useNavigation, type NavigationProps } from "./ui/navigation-context";
import { FileContentProvider } from "./ui/file-content-context";
import { PayloadProvider } from "./ui/payload-context";
import { QaProvider } from "./ui/qa-context";
import { QaPanel, SelectionAsk } from "./ui/qa";
import { RenderRuntimeProvider, useRenderEffect } from "./ui/render-runtime";
import { ReviewProvider, useReviewApi } from "./ui/review-context";
import { mergeClasses } from "./ui/class-names";
import { StringsProvider, useStrings } from "./ui/strings";
import {
  WalkthroughBanners,
  WalkthroughFooter,
  WalkthroughHeader,
  WalkthroughNav,
  WalkthroughPullRequest,
  WalkthroughSections,
  WalkthroughSheetNav,
  WalkthroughStats,
  WalkthroughTitle,
  type WalkthroughBannersProps,
  type WalkthroughPartProps,
} from "./ui/walkthrough-parts";
import { ViewportOverlay, ViewportProvider } from "./ui/viewport";

export { Diff, type DiffProps, type DiffFile, type DiffPatch } from "./diff";
export type { FileLoader, FileRequest, WalkthroughHost } from "./host";
export { ClarificationAgentUnavailable, ClarificationGenerationChanged } from "./host";
export type {
  Payload,
  Block,
  QaTurn,
  QaState,
  QaAgentStatus,
  QaAskRequest,
  ReviewState,
} from "./contract";

export interface WalkthroughProps extends NavigationProps {
  /** A compiled payload, decoded at this boundary even for JavaScript consumers. */
  readonly payload: unknown;
  readonly host?: WalkthroughHost;
  readonly headDistance?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
}

export interface WalkthroughRootProps extends WalkthroughProps {
  readonly children: ReactNode;
}

function Root({
  payload: input,
  host,
  headDistance,
  children,
  className,
  style,
  ...navigation
}: WalkthroughRootProps) {
  const decoded = useMemo(() => Effect.runSync(decodePayload(input).pipe(Effect.result)), [input]);
  if (Result.isFailure(decoded)) {
    const lang = Predicate.hasProperty(input, "lang") && input.lang === "fr" ? "fr" : "en";
    return (
      <StringsProvider lang={lang}>
        <div className={mergeClasses("balade-viewer", className)} style={style} lang={lang}>
          <PayloadError unsupported={decoded.failure._tag === "PayloadFormatUnsupported"} />
        </div>
      </StringsProvider>
    );
  }
  const payload = decoded.success;
  return (
    <RenderRuntimeProvider>
      <StringsProvider lang={payload.lang}>
        <NavigationProvider {...navigation} content={payload}>
          <ViewerState
            payload={payload}
            host={host}
            headDistance={headDistance}
            className={className}
            style={style}
          >
            {children}
          </ViewerState>
        </NavigationProvider>
      </StringsProvider>
    </RenderRuntimeProvider>
  );
}

function PayloadError({ unsupported }: { unsupported: boolean }) {
  const strings = useStrings();
  return (
    <p role="alert" className="px-6 py-8">
      {unsupported ? strings.payloadFormatUnsupported : strings.payloadUnreadable}
    </p>
  );
}

function ViewerState({
  payload,
  host,
  headDistance,
  children,
  className,
  style,
}: {
  payload: Payload;
  host: WalkthroughHost | undefined;
  headDistance: number | undefined;
  children: ReactNode;
  className: string | undefined;
  style: CSSProperties | undefined;
}) {
  const review = useReviewApi(payload, host?.reviewState);
  const run = useRenderEffect();
  const { root, scrollRoot } = useNavigation();
  const presentation = useMemo(
    () => (headDistance === undefined ? payload : { ...payload, headDistance }),
    [payload, headDistance],
  );
  useEffect(() => {
    const langs = new Set(payload.files.map((file) => file.lang));
    for (const section of payload.sections) {
      for (const block of section.blocks) if (block.b === "code") langs.add(block.lang);
    }
    return run(ensureLangs([...langs]).pipe(withHighlightFallback(undefined)), () => undefined);
  }, [payload, run]);
  return (
    <div
      ref={root}
      lang={payload.lang}
      className={mergeClasses("balade-viewer", review.hideReviewed && "hide-reviewed", className)}
      style={style}
    >
      <PayloadProvider value={presentation}>
        <ReviewProvider value={review}>
          <QaProvider payload={payload} host={host?.clarifications}>
            <FileContentProvider loadFile={host?.loadFile}>
              <ViewportProvider root={root} scrollRoot={scrollRoot}>
                {children}
              </ViewportProvider>
            </FileContentProvider>
          </QaProvider>
        </ReviewProvider>
      </PayloadProvider>
    </div>
  );
}

export interface WalkthroughClarificationsProps extends WalkthroughPartProps {
  /** `inline` lists the threads in place; `drawer` opens them over the viewer. */
  readonly layout?: "inline" | "drawer";
}

/** The selection prompt and the threads panel; `className` goes to the panel, `[data-qa-panel]`. */
function Clarifications({ layout = "inline", className }: WalkthroughClarificationsProps) {
  return (
    <>
      <SelectionAsk />
      {layout === "drawer" ? (
        <ViewportOverlay>
          <QaPanel layout="drawer" className={className} />
        </ViewportOverlay>
      ) : (
        <QaPanel layout="inline" className={className} />
      )}
    </>
  );
}

/** Classes for the default layout's own elements, merged like a part's `className`. */
export interface WalkthroughLayoutClassNames {
  /** The row holding the section list and the reading column. */
  readonly layout?: string;
  /** The section list's column, shown from 768px. */
  readonly aside?: string;
  /** The reading column: header, sections and footer. */
  readonly main?: string;
}

export interface WalkthroughViewProps extends WalkthroughProps {
  readonly classNames?: WalkthroughLayoutClassNames;
}

function DefaultLayout({ classNames }: { classNames: WalkthroughLayoutClassNames | undefined }) {
  return (
    <>
      <div
        className={mergeClasses(
          "mx-auto max-w-[1280px] flex gap-8 px-4 @min-[640px]:px-6",
          classNames?.layout,
        )}
      >
        <aside
          className={mergeClasses(
            "w-[268px] shrink-0 hidden @min-[768px]:block",
            classNames?.aside,
          )}
        >
          <div className="sticky top-0 max-h-screen overflow-y-auto py-8 pr-2">
            <WalkthroughNav />
          </div>
        </aside>
        <main
          className={mergeClasses(
            "min-w-0 flex-1 max-w-[960px] py-8 pb-28 @min-[768px]:pb-8",
            classNames?.main,
          )}
        >
          <WalkthroughHeader />
          <WalkthroughSections />
          <WalkthroughFooter />
        </main>
      </div>
      <WalkthroughSheetNav />
      <Clarifications layout="drawer" />
    </>
  );
}

/** The default responsive layout, built from the same composable parts. */
export function WalkthroughView({ classNames, ...props }: WalkthroughViewProps) {
  return (
    <Root {...props}>
      <DefaultLayout classNames={classNames} />
    </Root>
  );
}

export {
  Root as WalkthroughRoot,
  Clarifications as WalkthroughClarifications,
  WalkthroughBanners,
  WalkthroughFooter,
  WalkthroughHeader,
  WalkthroughNav,
  WalkthroughPullRequest,
  WalkthroughSections,
  WalkthroughSheetNav,
  WalkthroughStats,
  WalkthroughTitle,
  type WalkthroughBannersProps,
  type WalkthroughPartProps,
};

export const Walkthrough = {
  Root,
  Header: WalkthroughHeader,
  Title: WalkthroughTitle,
  PullRequest: WalkthroughPullRequest,
  Stats: WalkthroughStats,
  Banners: WalkthroughBanners,
  Nav: WalkthroughNav,
  SheetNav: WalkthroughSheetNav,
  Sections: WalkthroughSections,
  Footer: WalkthroughFooter,
  Clarifications,
};
