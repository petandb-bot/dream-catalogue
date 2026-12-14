# v0.2.9 — Optical Atmospheres

Baseline: v0.2.8.2. Retain the four modes, their film/palette character, REVEAL/BACK, the existing UI, PNG export and PWA.

## Rendering
- Build one opaque 2x2 atlas per image, with near/wide diffuse RGB and near/wide highlight RGB. Decode the downsampled image into linear light, extract highlights from source luminance, apply three separable box-blur passes and encode the atlas back to sRGB for texture storage.
- Limit each atlas tile to 448 pixels on its longest side. Reuse the same atlas for preview, variations and export; release old preview textures when replacing a photo.
- Shaders decode source and atlas RGB before light transport. Soft additions use remaining highlight headroom. Optical lengths are measured relative to the short image side; only fine grain is pixel-relative.
- SMOKE uses a domain-warped density field, exponential transmission, subtle ambient scattering, and source-driven illumination. No procedural columns, beam geometry or opaque white cores.
- VEIL uses a continuous thickness field and its slope for refraction, transmission, and restrained interference. No independent rings, sinusoidal crease overlays or unrelated lens centers.
- HALO retains the film response but uses source highlight diffusion instead of synthetic beams and light leaks.
- PRISM retains the directional optical volumes and film response, but derives chromatic separation from local refraction and limits caustic energy to existing light.
- Optical tint is gated by COLOR and SOURCE COLOR; all three effect controls at zero return the source image. The palette retains variation without forced external light sources.

## Verification
- CPU light-map regression: `node --test tests/optics.test.cjs`.
- Visual acceptance: on flat dark input there should be no independent beams, rings or bright pillars. On localized highlight input, bloom/scatter must follow actual light; VEIL refraction must retain detail without a duplicated displaced photo.
- Check preview/export visual scale, REVEAL/BACK, opening consecutive photos, and share/download on desktop and iOS Safari.
