# @balade/core

The payload contract and portable answer check of
[balade](https://github.com/basaltbytes/balade), an open-source CLI that turns
committed walkthrough files into interactive pull-request reviews.

This package runs in browsers and on servers. It uses no Node built-ins and
does not install the balade CLI or its agent runtime. Dependencies: Effect 4
(a peer), Markdoc and YAML.

```sh
npm install @balade/core effect
```

```ts
import { checkAnswer, clarificationContext, decodePayload, PAYLOAD_FORMAT } from "@balade/core";
import { Effect } from "effect";

// A payload produced by `balade build --format json` or `compilePayload`.
const payload = await Effect.runPromise(decodePayload(storedJson));

// Context for your own agent, then a check of the Markdoc answer it wrote.
const task = clarificationContext({ walkthrough: payload, anchor, question, turns });
const answer = await checkAnswer(markdocBody, { _tag: "Payload", payload });
// { _tag: "Accepted", blocks } or { _tag: "Rejected", diagnostics }
```

`decodePayload` returns an Effect that strictly checks the payload and fails
with `PayloadFormatUnsupported` for a format version it does not read or
`PayloadInvalid` for malformed data. It reads formats 1 and 2
(`PAYLOAD_FORMATS`); `PAYLOAD_FORMAT` is the one balade writes.
`checkAnswerEffect` is the Effect form of `checkAnswer`. Contract types such as
`Payload`, `Block`, `QaTurn` and `ReviewState` are exported as TypeScript types.

A changed file's entry holds its diff and, unless the build left it out, its
content at the pin. `fileContents` returns both sides of a text file, the base
rebuilt from the pin content and the diff:

```ts
import { fileContents } from "@balade/core";
import { Result } from "effect";

for (const entry of payload.files) {
  if (entry.diff === null) continue; // a binary file
  const sides = fileContents(entry.status, entry.diff);
  // Result.succeed({ old, new }), `null` on the side where the file does not exist,
  // or a ContentNotInPayload failure whose `reason` is "generated", "large" or "referenced".
}
```

An entry without content carries `contentOmitted` and the git blob ids of both
sides, `oldBlob` and `newBlob`. With the file's content at the pin from your own
source, `contentsFromPin(entry.status, entry.diff.unified, content)` rebuilds
both sides, and fails with `PatchMismatch` when the diff does not fit.

See the [balade README](https://github.com/basaltbytes/balade#library) for
compiling payloads and the full answer workflow. MIT licensed.
