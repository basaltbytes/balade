---
"balade": patch
"@balade/core": patch
"@balade/viewer": patch
---

A `mermaid` fence is now drawn by [Pele](https://pele.run) instead of Mermaid.js. The fence tag and the diagram syntax are unchanged. Diagrams follow the viewer's theme colours and fonts, and only the diagram types a walkthrough uses are loaded. Labels with `<br/>`, HTML entities, backslashes or bold and italic text now draw; before, such a diagram showed its source as text. A `click … href`, a link or an image node draws as its label only. Node positions and edge routing differ from Mermaid.js. `@balade/viewer` depends on `pele` and no longer on `mermaid`.
