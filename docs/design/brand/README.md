# Spectra's logo

`spectra-logos.pdf` is the logo sheet that Spectra Innovations gave us. It shows three versions: the full logo with the company's name and tagline, the logo with the name, and the mark on its own.

- **Whose it is.** The logo belongs to Spectra Innovations, not to OrderPilot. Spectra gave it to us and we may use it (Richie, 27 Dec 2026, [A-65](../../assumptions.md)). That covers this project. It is no licence for anyone who copies this repository.
- **The one exception.** No other Spectra file goes into Git ([ADR 0083](../../adr/0083-the-repository-is-public-again.md), decision 7).
- **Where the app shows it.** `apps/web/public/spectra-mark.svg` holds the mark on a white tile. The side panel, the sign-in page, the crash page, the loading screen and the browser tab all use that one file, through `apps/web/src/app/Logo.tsx` and `index.html`. The product keeps its own name, OrderPilot, which stands beside the mark wherever words fit.

## The rules

1. **Never redraw, recolour, stretch or tint it.** The mark in the app is the sheet's own drawing, point for point. `apps/web/src/app/Logo.test.tsx` compares the two and fails when a point or a colour differs.
2. **It stands on white in both themes.** Half of the mark is grey, which would sink into the navy of the dark theme.
3. **Its two colours are Spectra's.** The design tokens stay our own: nothing in [the design system](../design-system.md) is taken from the logo.

## How this copy was made

The file Spectra sent also held data that its design program keeps for itself, and a thumbnail. Neither is part of the logo and this repository is public, so both were left out. The page, its fonts and its drawing commands are unchanged: drawn at twice its size, the copy and the original do not differ in a single pixel. A test refuses a sheet that brings the private data back.
