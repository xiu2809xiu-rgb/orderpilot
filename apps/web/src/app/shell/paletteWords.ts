import { featureNamespaces } from "@/features/nav";

/**
 * The word files that the palette draws itself with. The shell asks for them
 * together with the palette's part, so that they take one wait on a slow
 * network and not two.
 */
export const PALETTE_WORDS = [
  "common",
  "components",
  "record-tabs",
  // The name of the Help and words section of Settings.
  "settings",
  ...featureNamespaces,
];
