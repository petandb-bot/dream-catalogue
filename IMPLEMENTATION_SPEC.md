# v0.2.8.2 brush-up notes

Baseline: v0.2.8 Optical Engines. No architecture rewrite.

HALO shader/common source is intentionally unchanged.
PRISM receives coefficient-only strength adjustments.
SMOKE keeps the same density, trail, refraction, transmission, beam and filament architecture; neutral scattering is whitened and shadow absorption reduced.
VEIL keeps the same membrane/fold/refraction/interference/lens/arc architecture; coefficients are raised modestly for visibility.

## v0.2.8.3 stability-only rollback

Restore commit 1175d77c3f1c27c1541e90b98e3cb35b2d491f93 (v0.2.8.2). Preserve shader strings, spectra, REVEAL recipe generation, shader uniforms, default parameters, original UI and export dimensions unchanged. Only harden image loading, UI locking, save lifecycle, preview scheduling and PWA caching. Later optical experiments remain in Git history.

## v0.2.8.4 — Soft Atmospheres

Base: v0.2.8.3 (bbbe73eace2e8ee437118dca580c5b5f740d4880). Scope is SMOKE and VEIL exclusively. Keep original recipe distributions, spectra, uniform binding, UI, export and PWA behavior. The two engines retain their original structure: SMOKE trails/density/transmission/scatter/rays; VEIL thickness/folds/interference/lens regions/pearl/arc. Use smoother density response, lower localized light contrast, broader and weaker rays and arcs, and scalar diffuse illumination sampled at distances relative to the short image side. No shifted RGB/source texture compositing within these two engines. HALO and PRISM are intentionally unchanged byte-for-byte. The earlier stable version remains in history.

## v0.2.8.5 — Distinct Light

Base: v0.2.8.4 (75eb4d1ebfd08c069e502aa70546c8d86bca154b). Do not change SMOKE or VEIL shaders, original recipe generation, vertex shader, palette entries, defaults, UI, or stability logic. HALO profile selection follows existing r0.x: classic (20%, original output), emulsion glow (44%) and off-frame film exposure (36%). Developed profiles use scalar highlight diffusion at relative image distances. PRISM uses projected scalar illumination and three families: caustic (34%), spectral fan (36%), optical ghost (30%). Preserve source UV and avoid shifted RGB copies in PRISM. The legacy HALO profile intentionally preserves the original rendering, including its original pixel-based sampling. Existing palette data and recipe randomness are also supplied to the two optical shaders.

## v0.2.8.6 — Transmitted Light & Vapor

Base: v0.2.8.5 (6002beceb5cac0017cbc466f56baaaf7b5613a3f). VEIL replaces wrapped palette lookup and geometric membrane primitives with a broad, nonperiodic optical thickness field, continuous cubic palette interpolation, two smoothly varying transmission layers, and scalar diffuse illumination. SMOKE preserves the four plumes, transmission, scattering and light rays; increase variation and optical density, strengthen neutral scattering and faint internal occlusion, and smooth its cyclic palette seam. Both preserve the original source UV and zero-effect passthrough. HALO, PRISM, vertex shader, spectra, recipe generation, uniform binding, defaults, controls, export and stability logic are unchanged; only the cache and displayed version advance.

## v0.2.8.7 — Native Save Routing

Base: v0.2.8.6 (763a5cffecf75a5ccef3e96422e5c02420f5b411). Route non-iOS platforms straight to the existing Blob download even if Web Share is supported; use iOS/iPadOS detection including desktop-class iPad user agents. Only Apple mobile platforms use file sharing for the OS Save Image action. If transient activation expires during PNG encoding or file sharing is unavailable, present the already encoded PNG in a modal with a user-activated Photos action (when supported), native image long press and explicit PNG download. No automatic file download after cancellation; retain the PNG for retry in the dialog. Release temporary graphics before delivery and clean up preview object URLs when the dialog closes. Do not alter render engines, recipe generation, uniforms, controls or export sizes.

## v0.2.8.8 — Edit Headroom

Base: v0.2.8.7 (324620bf2ad39361e945cbe82f88472221442c5d). Keep normalized 0–1 uniforms, initial slider values, range, recipes, optical field helpers, original source sampling and save routing. The shared EDIT_HEADROOM math supplies a bounded smooth response above the initial LIGHT (.70), ATMOSPHERE (.82) and COLOR (.90) values; it is exactly zero at/below these values. Each mode applies headroom to its own existing intensity terms, not its geometry: HALO glow/spill, PRISM spectral projections, SMOKE optical density and scattering, VEIL diffuse transmission and chroma. Added screen energy approaches saturation gradually and is reduced in brighter regions for HALO/PRISM/SMOKE. Do not overdrive SOURCE COLOR or blend/shift the underlying source image.

## v0.2.8.9 — Continuous Veil

Base: v0.2.8.8 (6bd13a67becc8c9f1f5a91feb4b121075acd84b2). Rebuild only VEIL after reported angular color seams in blue sky. The source photo/recipe from that report is unavailable, so the precise cause is not confirmed. Eliminate spatial FBM, lattice hash, phase, geometric masks, neighboring brightness taps and per-pixel grain from this mode. Two wide rational sigmoid gradients with continuous recipe-controlled directions and offsets set optical depth and interpolate two fixed recipe-dependent tints. Apply positive exponential RGB gains through a bounded rational transfer; add diffuse light with exponential screen transmission. Sample only the original UV, derive luminance response from that pixel, preserve zero-effect passthrough and the v0.2.8.8 EDIT headroom. The other three full shader strings, vertex shader, recipes, controls, uniform bindings, export and save routing remain byte-identical.

## v0.2.9.0 — Four Optical Engines

Base: v0.2.8.9 (223f6d0139ad8140af4e787631c52588a1176985). Separate the complete fragment shaders into `engines/halo.js`, `engines/prism.js`, `engines/smoke.js`, and `engines/veil.js`. The application retains a shared uniform-binding interface and vertex shader, not a shared optical shader or edit-headroom function. Load engine scripts before the app and include all four in the versioned PWA cache. The previous recipe distribution and slider range/defaults remain unchanged; each engine defines its own response curves and composition.

HALO recovers the original film response and source-color mixing. Sample scalar highlight energy in near, middle and far neighborhoods, add halation and a single diffuse off-frame exposure; use saturating exposure composition. PRISM extracts scalar luminosity at broad anchor neighborhoods, then independently projects soft wavelength-dependent light envelopes, spectral ribbons and partial glass ghosts. Preserve original source coordinates and avoid a recognizable duplicate of source RGB or luminance structure in the projection. Compose on a linear-light approximation. SMOKE retains independently seeded rising plumes and floor fog; render Beer-Lambert-style transmission, scattered neutral light and internal shadow without spectral bands or film grading. VEIL applies a wide, continuous, nonperiodic thickness field to subtractive dye absorption and faint reflection; no lattice noise, geometric masks, wrapped color phases, or neighboring samples. All engines bypass the effect if LIGHT, ATMOSPHERE and COLOR are zero. Keep photo loading, preview lifecycle, export and platform-specific saving behavior.

Regression coverage checks script separation, cache entries, source sampling, independent mode-specific optical paths, continuity constraints, unchanged recipes, slider and uniform bindings, and existing loading/export/save behavior.

## v0.2.9.1 — Optical Presence

Base: v0.2.9.0. Preserve every optical field, source UV, shader helper, recipe, parameter range/default, and application behavior. Increase HALO chemistry by about 10% with a bounded amount, and exposure by 18–24%; increase PRISM projection energy by 22–28%; raise SMOKE optical depth by about 12–13% and forward scattering modestly; raise VEIL absorption by about 23% and reflected light by about 15–18%. These factors act on optical terms, not directly on pixel differences. Preserve exponential saturation, zero-effect passthrough and independent compositing. Advance the visible version and PWA cache together.

## v0.2.9.2 — Irregular Prism / Latent Veil

Base: v0.2.9.1 (cb0539066c06913430152ff5954b5dbecd6bc908). Modify only PRISM and VEIL optical shaders, version/cache metadata and relevant regression assertions. Restore PRISM's original three independent optical volumes, source color response, irregular diffraction sheets, caustics and oblique off-frame light. Use a moderated version of the original color response, vivid spectral colors, scene brightness pooled at fixed anchor neighborhoods and soft analytic volumes. Eliminate all radial arc/ring primitives and evenly spaced spectral ribbons. No displaced source RGB or transformed photographic detail: the three fixed-region averages supply scalar light intensity only. Maintain a single pass with bounded exposure.

Replace VEIL's transmissive dye/film model with latent exposure and virtual shadow/light response. Four fixed-region luminance averages form a continuous bilinear light-meter field. Overlapping soft elliptical attenuation fields act only as exposure weights and have no boundaries. Original pixel luminance determines independent shadow, midtone and highlight responses; a bounded rational exposure transfer, continuous color separation, shadow toe, selective highlight compression and complementary latent color produce scene-dependent results. Recipe variation changes the relative weight of shadow development and latent counter-exposure. No discontinuous procedural masks, periodic palettes, neighboring displaced RGB, fog or glow. Maintain all-zero bypass in both engines and preserve the original source UV.

Keep HALO and SMOKE byte-identical to v0.2.9.1; keep shared vertex shader, palette, recipe generation, uniforms, sliders/defaults, save behavior and export dimensions unchanged. Regression tests cover engine isolation, original optical structure, ring removal, source sampling, continuous VEIL processing and existing app stability.

## v0.2.9.3 — Emulsion, Crossed Exposure & Continuous Vapor

Base: v0.2.9.2 (d60eb5509a151d3e0fb48541d708d99f76797685). Restore initial HALO film color strength (bounded uColor*1.18), three independent off-frame exposure rays, stronger local halation and highlight shoulder. Use weighted 18-point disc scalar-light sampling at image-relative distances, not shifted RGB or sparse repeated photographic detail. Use a smooth energy compression before saturating exposure to preserve highlights at maximum strength.

Extend VEIL's latent exposure into three REVEAL families using existing uniform uR0.w: inherited latent shadow development, crossed-light with opposing soft shade fields and complementary colors, and counter-image with selectively lifted latent mid/dark tones, restrained highlights and opposite tonal color. Families blend across seed intervals, never across a spatial mask. A smooth response to the original pixel chroma further binds the new color to the scene. Preserve zero-effect passthrough and continuous field construction.

SMOKE user screenshot showed unintended sharp translucent polygons; their exact cause cannot be reproduced from the screenshot alone. Remove all spatial lattice hashing, cell interpolation and wrapped texture coordinates from SMOKE. Replace turbulent density with four smooth noncommensurate, phase-modulated wave components, preserving the four rise/plume profiles, wind, optical depth and scattering. Replace displaced neighborhood lighting samples with fixed-region metering and continuous bilinear interpolation. Use a smooth scatter ceiling and positive-rise approximation. Keep source coordinates unchanged; no geometry masks or hard spatial cuts. PRISM is byte-identical from v0.2.9.2. Preserve application, recipes, uniform binding, defaults, resolution and export/saving behavior; only advance version/cache metadata.

## v0.2.9.4 — Expressive Optics

Base: v0.2.9.3 (502556f5b7766e572954ffb0afa261450d5f7260). Preserve every shader helper, spatial optical field, seed/recipe, UI control, normalized slider/default, source coordinate and export behavior. Increase engine-local coefficients only: HALO local halation and exposure rays/leak with existing exponential saturation and compression; PRISM original-direction color response, selective chroma gain, caustic/diffraction/ray energy while retaining non-radial geometry; SMOKE optical depth, internal contrast and scattered radiance while retaining continuous vapor and fixed scalar metering; VEIL smoothly increase signed latent exposure and chromatic response, with bounded additional amplification at high exposure/dye magnitude and a slightly stronger highlight shoulder. No shared strength function, polygon masks, rings, added noise, coordinate transform or UI changes. Advance visible version and PWA cache ID together.
