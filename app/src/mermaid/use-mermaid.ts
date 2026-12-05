import { Effect } from "effect";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useRenderEffect } from "../ui/render-runtime";
import {
  DEFAULT_DIAGRAM_FONT,
  lazyMermaidRenderer,
  logMermaidFailure,
  type MermaidRenderer,
  renderDiagram,
} from "./mermaid";

/** The renderer a test replaces; production reads the lazy pele import. */
export const MermaidRendererContext = createContext<MermaidRenderer>(lazyMermaidRenderer);

export type Diagram =
  | { readonly state: "pending" }
  | { readonly state: "drawn"; readonly svg: string }
  | { readonly state: "unavailable" };

const PENDING: Diagram = { state: "pending" };
const UNAVAILABLE: Diagram = { state: "unavailable" };

/**
 * Pele loads from an effect hook, so a diagram is `pending` through server
 * rendering and until the browser draws it. Labels are measured in the font the
 * `frame` element resolves to, so the layout fits the host's type. An empty
 * source never reaches the renderer.
 */
export function useMermaidDiagram(
  source: string,
  frame: RefObject<HTMLDivElement | null>,
): Diagram {
  const runAppEffect = useRenderEffect();
  const instance = useId();
  const draw = useRef(0);
  const renderer = useContext(MermaidRendererContext);
  const [diagram, setDiagram] = useState<Diagram>(PENDING);

  useEffect(() => {
    const element = frame.current;
    if (source === "" || element === null) {
      setDiagram(UNAVAILABLE);
      return;
    }
    setDiagram(PENDING);
    draw.current += 1;
    return runAppEffect(
      renderDiagram(
        renderer,
        `balade-mermaid-${instance.replace(/[^a-zA-Z0-9_-]/g, "")}-${draw.current}`,
        source,
        { fontFamily: getComputedStyle(element).fontFamily || DEFAULT_DIAGRAM_FONT.fontFamily },
      ).pipe(
        Effect.map((svg): Diagram => ({ state: "drawn", svg })),
        Effect.catch((error) => logMermaidFailure(error).pipe(Effect.as(UNAVAILABLE))),
      ),
      setDiagram,
    );
  }, [instance, renderer, source, frame, runAppEffect]);

  return diagram;
}
