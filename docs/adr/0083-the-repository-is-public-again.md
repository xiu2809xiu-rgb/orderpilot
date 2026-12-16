# ADR 0083: The repository is public again, and the written OK is lifted

- **Status:** Accepted. Richie decided on 16 Dec 2026.
- **Date:** 2026-12-16
- **Amends:** [ADR 0040](0040-what-going-private-changed.md) (what going private changed) and assumption A-31

## Context

The repository went private on 5 Nov 2026 (P-81, ADR 0040). On 11 Dec it was found public again. On 16 Dec Richie said he made it public on purpose: "Public is much better for us than private and we don't mind people reading our code and docs." The same day he said Spectra's files, which arrived through Google Drive, may be read with no restriction, and that the written OK on cloud AI (A-31) is no longer needed: "ignore that requirement, as it's passed to us to handle."

## Decision

1. **The repository stays public.** It is not to be made private again without Richie.
2. **Nothing that must stay private goes into it:** no key or password, no Spectra document, figure or name from their files, and no source code of a paid UI kit (React Bits Pro, ReUI Pro), whose licences forbid publishing it.
3. **Spectra's files stay on Richie's PC,** in `orderpilot-context` and `samples/`, never in Git and never on a public demo site. Notes about them in the repository are in our own words, with no figure of theirs.
4. **The written OK is lifted.** Our coding tools may read Spectra's files, and they may be tried with a cloud AI service that does not train on inputs, from one machine.
5. **The app's policy does not change here.** Area 4's AI destination policy keeps refusing real data inside OrderPilot until Angelyn reviews a change to it.
6. **Problems are reported privately,** never in a public issue or comment (SECURITY.md).

## Consequences

- Anyone can read the code, the docs, the board's issues and the pull requests, including the client's name and the product's design.
- GitHub Actions minutes for a public repository are not limited as they were for the private one.
- A key committed by mistake is public at once: the pre-commit guards and the secret scan matter more, and a leaked key must be revoked at once, not only removed.
- `apps/web/src/components/kit/DepthField.tsx` says it was rebuilt from a React Bits Pro block. It is checked against decision 2 in its own issue.
