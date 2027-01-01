/** Where overlays go: inside the full-screen element while there is one, or they would not show. */
export const portalRoot = (): Element => document.fullscreenElement ?? document.body;
