// The project mark, inline, for the header of both pages: one copy, so the two
// documents cannot drift apart.
//
// It is the dark-surface reading of assets/brand/codetriage-mark-small.svg: the tile
// inverted to #F5F5F5 with the bars in #111111, exactly as codetriage-lockup-dark.svg
// does, because a #111111 tile on the #0f1216 page is invisible. Three bars, which the
// brand allows below 32 px. No xmlns - the page already parses this as an SVG element,
// and both pages promise no external reference. Decorative: the title beside it names
// the project.
export const MARK = '<svg class="mark" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" rx="12" fill="#F5F5F5"/><g fill="#111111"><rect x="20" y="42" width="44" height="14" rx="2"/><rect x="20" y="64" width="30" height="14" rx="2"/></g><rect x="20" y="20" width="60" height="14" rx="2" fill="#D79702"/></svg>';
