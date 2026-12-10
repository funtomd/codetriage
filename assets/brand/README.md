# Brand

The mark is a dark tile holding five ranked bars: the top bar in amber is the first file worth
fixing, each bar below it shorter. The wordmark splits in two colours — `code` in ink, `triage` in
amber — because the split is the product's two halves: code, and sorting it by urgency.

## Files

| file | use |
|---|---|
| `codetriage-lockup-light.svg` | README header and any light surface (npm, docs, print). |
| `codetriage-lockup-dark.svg` | README header on a dark page (GitHub dark, dark docs) — light ink, amber word, inverted tile. |
| `codetriage-mark.svg` | square mark, 32 px and up: npm avatar, GitHub org, social. |
| `codetriage-mark-small.svg` | square mark simplified to three bars, for 16–32 px (favicon). |
| `png/codetriage-lockup-light.png` | raster lockup at 1320×240 with transparent background. |
| `png/codetriage-lockup-dark.png` | the same lockup for dark surfaces. |
| `png/codetriage-mark-512.png` | raster fallback of the mark, plus 256, 180, 64 and 32/16 favicons. |

The two lockups are separate files on purpose: `prefers-color-scheme` inside an SVG loaded by `<img>`
follows the operating system, not the page theme, so a single self-switching file goes invisible on
GitHub dark for anyone whose OS is light. README picks them with `<picture>`, and every other
consumer chooses the file that matches its own background.

The lockup sets its wordmark in Inter with `Segoe UI`, `Helvetica Neue` and `Arial` as fallbacks and
fixes the total width with `textLength`, so the composition holds whatever font the viewer has. A
wordmark in curves (baked outlines) waits for the typeface to be licensed and chosen.

## Colour

| token | light | dark | where |
|---|---|---|---|
| ink | `#111111` | `#F5F5F5` | the tile, the word `code`, the bars' background |
| hairline | `#333333` | none | a 1.2-unit inner stroke on the tile, so a dark tile keeps its silhouette on a dark page |
| brand amber | `#D79702` | `#D79702` | the tile's top bar, the mark's accent |
| text amber | `#B4780A` | `#E0A100` | the word `triage` only |

Two ambers on purpose: `#D79702` is a fill, `#B4780A` is the same colour darkened until text meets
contrast on white (~4:1). Painting the word `triage` with the brand amber drops it to ~2:1 and makes
the second half of the name disappear at small sizes.

## Rules

- The mark keeps its five bars; the three-bar version exists only for 16–32 px, where five turn to mush.
- The tile's corner radius is 6 % of its side (6 units of 100); the small variant uses 12 % because a
  tiny radius reads as a printing defect at 16 px.
- The corners are transparent, never white: every PNG is exported with an alpha channel, checked that a
  corner pixel has `A=0`. A white corner is what makes a rounded mark look pasted on a dark page.
- The hairline belongs to the dark tile only. The dark lockup inverts the tile to `#F5F5F5`, so it carries
  no hairline at all.
- Never place the mark on amber, never add a gradient, a shadow or an outer glow.
- Minimum sizes: mark 16 px (small variant), lockup 200 px wide.
