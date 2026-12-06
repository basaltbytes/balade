import type { QaAgentStatus, QaAskRequest, QaState, ReviewState } from "./contract";

/** One changed file's whole content, as the viewer asks a host for it. */
export interface FileRequest {
  /** The file's path at `commit`. Pull-request data: encode it before it reaches a URL. */
  readonly path: string;
  /** The commit to read it at: the walkthrough's pinned commit, or the head a `Diff` file names. */
  readonly commit: string;
  /** The file's git blob id at `commit`, 40 or 64 hex digits. The viewer caches answers by it. */
  readonly blob: string;
}

/**
 * Loads a changed file whose content the payload or the patch does not hold.
 * Resolve with the file's text; reject when it cannot be loaded. The viewer
 * calls it when a reader opens such a file, at most once per blob for as long
 * as the component stays mounted, and aborts `signal` when it unmounts.
 */
export type FileLoader = (request: FileRequest, signal: AbortSignal) => Promise<string>;

/** Capabilities owned by the embedding application. No capability is inferred from the origin. */
export interface WalkthroughHost {
  /** Omit to show a file whose content the payload leaves out as its changed lines only. */
  readonly loadFile?: FileLoader;
  /** Omit to keep review marks in memory. */
  readonly reviewState?: {
    load(signal: AbortSignal): Promise<ReviewState | null>;
    save(state: ReviewState, signal: AbortSignal): Promise<void>;
  };
  /** Omit to hide clarification controls. */
  readonly clarifications?: {
    status(signal: AbortSignal): Promise<QaAgentStatus>;
    load(signal: AbortSignal): Promise<QaState | null>;
    ask(request: QaAskRequest, signal: AbortSignal): Promise<QaState>;
    /** Without a subscription the viewer polls load. */
    subscribe?(onChange: (state: QaState) => void): () => void;
  };
}

/** Agent setup did not complete; the reader can try again. */
export class ClarificationAgentUnavailable extends Error {
  readonly _tag = "ClarificationAgentUnavailable";
  constructor() {
    super("The clarification agent is unavailable.");
    this.name = this._tag;
  }
}

/** The host no longer serves the generation displayed by this viewer. */
export class ClarificationGenerationChanged extends Error {
  readonly _tag = "ClarificationGenerationChanged";
  constructor() {
    super("The walkthrough generation changed.");
    this.name = this._tag;
  }
}
