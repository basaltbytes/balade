# @balade/viewer

The walkthrough viewer of [balade](https://github.com/basaltbytes/balade) as a
React component. balade is an open-source CLI that turns committed walkthrough
files into interactive pull-request reviews; this package renders a compiled
payload inside your own application.

```sh
npm install @balade/viewer react react-dom effect
```

```tsx
import { WalkthroughView } from "@balade/viewer";
import "@balade/viewer/viewer.css";

export function ReviewPage({ payload }: { payload: unknown }) {
  return <WalkthroughView payload={payload} />;
}
```

React 19, React DOM 19 and Effect 4 are peers. Shiki, Pele and Octicons are
regular dependencies, so an application that already uses them shares one
copy; syntax grammars and Pele load as separate chunks only when a
walkthrough needs them. The stylesheet is scoped under `.balade-viewer` and uses
`--balade-*` tokens, so it does not change the host page.

Supply a `WalkthroughHost` to persist review marks, answer clarification
questions, or load the content of changed files a payload leaves out
(`loadFile`, also a prop of `Diff`). `Diff` renders changed files without a
walkthrough.

To arrange the review in your own layout, place the parts under
`Walkthrough.Root`: `Header`, or its pieces `Title`, `PullRequest`, `Stats` and
`Banners`; `Nav` and, for a narrow container, `SheetNav`; `Sections`, `Footer`
and `Clarifications`. Each is also a named export (`WalkthroughStats`, …) and
takes a `className` that replaces a conflicting default class, so `px-0`
replaces `px-4`. A page that already shows the pull request's title leaves
`Title` and `PullRequest` out:

```tsx
<Walkthrough.Root payload={payload} host={host}>
  <div className="flex gap-8">
    <article className="min-w-0 flex-1">
      <Walkthrough.Stats className="mt-0" />
      <Walkthrough.Banners className="mt-4" />
      <Walkthrough.Sections className="mt-6" />
    </article>
    <aside className="hidden w-64 shrink-0 @min-[768px]:block">
      <Walkthrough.Nav />
    </aside>
  </div>
  <Walkthrough.SheetNav />
</Walkthrough.Root>
```

The [integration guide](https://github.com/basaltbytes/balade/blob/main/docs/viewer.md)
covers the parts, how your Tailwind classes meet the viewer's, host adapters,
navigation, theme tokens and CSP. MIT licensed.
