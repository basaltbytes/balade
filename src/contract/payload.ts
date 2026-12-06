/** Browser-safe payload boundary. No filesystem, Git or CLI runtime. */
import { Effect, Predicate, Schema } from "effect";
import { PAYLOAD_FORMATS, Payload as PayloadSchema } from "./schema.js";
import type { Payload } from "./types.js";

export { PAYLOAD_FORMAT, PAYLOAD_FORMATS } from "./schema.js";
export type * from "./types.js";

export class PayloadFormatUnsupported extends Schema.TaggedError<PayloadFormatUnsupported>()(
  "PayloadFormatUnsupported",
  { format: Schema.Int },
) {
  override get message(): string {
    return `Unsupported payload format ${this.format}; this version reads formats ${PAYLOAD_FORMATS.join(" and ")}. Recompile the walkthrough, or update balade to read a newer format.`;
  }
}

export class PayloadInvalid extends Schema.TaggedError<PayloadInvalid>()("PayloadInvalid", {
  cause: Schema.Defect(),
}) {}

export type PayloadDecodeError = PayloadFormatUnsupported | PayloadInvalid;

const payload: ReturnType<typeof Schema.decodeUnknownEffect<typeof PayloadSchema>> =
  Schema.decodeUnknownEffect(PayloadSchema, { onExcessProperty: "error" });

/** Strict decoding of every format in `PAYLOAD_FORMATS`. */
export const decodePayload = (
  input: Parameters<typeof payload>[0],
): Effect.Effect<Payload, PayloadDecodeError> => {
  // Inspect only the version before decoding its shape; malformed envelopes
  // still receive the complete schema diagnostic below.
  if (
    Predicate.hasProperty(input, "format") &&
    Predicate.isNumber(input.format) &&
    Number.isSafeInteger(input.format) &&
    !PAYLOAD_FORMATS.some((format) => format === input.format)
  ) {
    return Effect.fail(new PayloadFormatUnsupported({ format: input.format }));
  }
  return payload(input).pipe(Effect.mapError((cause) => new PayloadInvalid({ cause })));
};
