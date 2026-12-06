import { extendTailwindMerge } from "tailwind-merge";

/**
 * Merge a host's `className` into a part's own classes: a host class replaces
 * the part's class for the same property and variant instead of competing
 * with it in the cascade. The theme's reading sizes are named so `text-page`
 * stays a font size and a host's text color does not remove it.
 */
export const mergeClasses = extendTailwindMerge({
  extend: { theme: { text: ["prose", "section", "page"] } },
});
