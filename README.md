# Dream Catalogue v0.2.8.2 — WEBGL Brush-up

Direct brush-up of the v0.2.8 WEBGL codebase. The application structure, UI, controls, rendering architecture, REVEAL logic and mode engines are preserved.

Changes only:
- HALO: unchanged from v0.2.8.
- PRISM: modest lift to refraction/diffraction/caustic/ray visibility; no new geometry or engine replacement.
- SMOKE: same volumetric engine, shifted from gray smoke toward luminous off-white / cool-white vapor; darker pockets reduced and colored rays are less overlay-like.
- VEIL: same membrane engine, slightly stronger membrane visibility, pearlescence, arcs and milky transmission.
- Still p5.js WEBGL / GLSL, static single-pass per mode.

PWA files and icons are included.

## v0.2.8.3 — Stability release

Restores the exact v0.2.8.2 engine source and REVEAL recipes. No visual or control changes.
Photo loading, export locking and cleanup, PNG delivery fallback, and version-specific PWA caching are hardened.
Run `node --test tests/stability.test.cjs` for regression checks.

## v0.2.8.4 — Soft Atmospheres

A focused development of SMOKE and VEIL only, retaining their independently generated vapor and membrane fields. SMOKE uses a gradual density response, wider faint illumination and translucent scattering; VEIL favors broad pearlescent color and soft folds over sharp lines. Both retain the original photo coordinates and derive surrounding light only as a scalar luminance field. HALO, PRISM, REVEAL recipes, controls and stability fixes are unchanged.

## v0.2.8.5 — Distinct Light

SMOKE and VEIL remain unchanged from v0.2.8.4. HALO adds two film-exposure families while retaining a classic family. PRISM uses separate spectral projections, caustic patches, broad color fans and optical ghosts, without shifting the source RGB. Existing random recipes now drive the light families and palette of both modes. No additional controls.

## v0.2.8.6 — Transmitted Light & Vapor

VEIL uses continuous chromatic transmission and diffuse light instead of geometric folds, lenses and arcs. Palette interpolation and light phase no longer introduce abrupt color seams. SMOKE retains its plume field but develops stronger, more layered vapor, scattering and internal density contrasts. Neither mode displaces the source photo. HALO, PRISM, controls, recipes and stability behavior are unchanged.

## v0.2.8.7 — Native Save Routing

Desktop and other non-iOS browsers use standard PNG downloads (the browser controls the destination or save prompt). On iPhone and iPad, SAVE uses the native image-sharing menu when available; choose Save Image to add the PNG to Photos. If user activation expires or sharing is unavailable, the completed PNG remains available in a save dialog with a fresh SAVE TO PHOTOS action, a long-press image preview and DOWNLOAD PNG. The four rendering engines and export resolution are unchanged.

## v0.2.8.8 — Edit Headroom

The existing 0–100 LIGHT, ATMOSPHERE and COLOR controls gain progressive headroom above their initial values (70/82/90). HALO extends glow and off-frame light, PRISM strengthens projected spectral light, SMOKE increases vapor density and scattering, and VEIL strengthens continuous chromatic transmission. Bright regions receive less additional light to limit clipping. Initial and lower settings keep their previous rendering; SOURCE COLOR, recipes, save routing and output dimensions are unchanged.

## v0.2.8.9 — Continuous Veil

VEIL is rebuilt around two broad, analytic gradients of transmitted light. No spatial noise, phase wrapping, geometric masks, pixel grain or displaced neighbor sampling is used; the original pixel is sampled once. Recipe-dependent tints and a bounded continuous color/illumination response preserve the photograph's detail and avoid abrupt artificial color boundaries in skies. The EDIT headroom remains available. HALO, SMOKE, PRISM and save behavior are unchanged.

## v0.2.9.0 — Four Optical Engines

Each mode now has its own shader module under `engines/` and its own light, atmosphere, color response and optical compositing method.

- HALO: original film-color response, latent exposure, halation and broad off-frame light leakage.
- PRISM: sampled light energy projected as wavelength-separated caustics, soft diffraction ribbons and optical ghosts. No projected copy of the photograph.
- SMOKE: rising, layered vapor with optical depth, neutral scattering and internal shadow.
- VEIL: continuous chromatic absorption and soft reflection through a translucent film, without procedural edges or cell masks.

The original photograph's coordinates, REVEAL recipe generation, EDIT controls, source-color control, preview/export sizes, PNG saving and stability protections remain. Earlier releases remain in Git history. Run `node --test tests/stability.test.cjs` for regression checks.

## v0.2.9.1 — Optical Presence

A small strength-only adjustment to the four independent engines: richer HALO film exposure, greater PRISM projected light energy, slightly denser SMOKE scattering, and more visible VEIL absorption and soft reflection. Optical geometry, source coordinates, recipes, controls, default values and save behavior are unchanged.

## v0.2.9.2 — Irregular Prism / Latent Veil

- PRISM revisits the original optical volumes, vivid color response, uneven diffraction, caustics and oblique light. Radial rainbow rings and regularly spaced spectral ribbons are removed. The source remains undistorted; optical projections are generated from pooled scalar brightness rather than copies of source RGB.
- VEIL is redesigned around latent exposure: scene metering, broad invisible shadows, selective recovery of dark tones, subdued highlights and complementary shadow/light color responses. It no longer simulates a dyed film or adds a geometrical color veil.
- HALO and SMOKE, recipes, EDIT controls, preview/export behavior and saving are unchanged from v0.2.9.1.

## v0.2.9.3 — Emulsion, Crossed Exposure & Continuous Vapor

- HALO restores the initial film-color response and stronger halation, with three soft off-frame exposure sources, dispersed scalar-light sampling and a smooth exposure ceiling instead of duplicated photo detail.
- VEIL adds three distinct REVEAL responses: latent shadow, crossed complementary exposure, and counter-image development in which latent mid/dark tones emerge and highlights recede. Family selection is uniform across an image; all spatial response remains continuous.
- SMOKE retains the rising vapor and optical density but replaces lattice/hash turbulence with smooth analytic fields and samples fixed-region scalar illumination rather than shifting local photographic brightness. No hard geometric masks or cutoffs.
- PRISM, recipes, EDIT controls, UI, export and save behavior remain unchanged.

## v0.2.9.4 — Expressive Optics

Strengthen each existing engine without changing its optical geometry or recipe: HALO gains stronger residual exposure and off-frame light, PRISM more vivid local spectral concentration, SMOKE deeper vapor and internal scattering, and VEIL stronger latent tonal/chromatic separation with smooth limits at high response. The original photograph is never geometrically transformed. Default controls, REVEAL, UI, saving and export are unchanged.
