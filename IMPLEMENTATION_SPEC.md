# v0.2.11 — Absent Light

Direction: return to the colorful, dreamy photographic language of v0.2.8.2 rather than extending the image-distorting direction of v0.2.9. Restore the earlier default control values. Keep the UI, mode selection, REVEAL/BACK, PNG export and PWA.

## Non-negotiable geometry
- The original photograph has exactly one sampling path, `sourcePixel()`, at unchanged `vTexCoord` in every shader.
- No displacement, image refraction, warped copies, geometric distortion or shifted RGB channels of the source.
- Sampling or transforming a derived diffuse/highlight light map is allowed; PRISM uses this to disperse light, not photographic details.
- The light map and basic color/noise utilities are shared infrastructure. Each mode owns its GLSL composition, shape, tonal response and variation. Do not homogenize the modes around a single optical effect.

## Engines
- HALO preserves the earlier film tone and colored, diffuse exposure; broad soft highlight diffusion and optional feathered light leaks replace artificial beams.
- SMOKE uses independently varied, elongated, domain-warped vapor density, exponential transmission and light scattering. It is more visible than v0.2.9 while avoiding the previous fixed columns and opaque white masks.
- VEIL generates a smooth nonperiodic thickness field for pearlescent color, transmitted tonal variation and milky diffusion. No displacement, thin rings or repeated sinusoidal stripes.
- PRISM has a more restrained global film grade than HALO. Broad spectral regions distribute shifted samples of the blurred highlights, never shifted source pixels.

## Absent light
- Add optional occlusion to each engine, independently of source coordinates. Recipe probabilities: 38% unshaded, 42% gentle, 20% stronger. Intensity, direction, projected center and profile are stored in the recipe for BACK and export.
- HALO: a broad projected penumbra or a soft passing shadow reduces exposure, halo and light leakage.
- SMOKE: upstream vapor density attenuates scattering, with a limited reduction of transmitted light.
- VEIL: a translucent fold or curtain reduces milky glow and exposure, mildly filtering spectral color.
- PRISM: a soft optical stop reduces derived light along each spectral path and modestly dims local exposure.
- Shadows require both LIGHT and ATMOSPHERE; no new controls are needed. They reduce illumination rather than paint opaque black shapes. Avoid hard silhouettes, repeated geometry and additional source sampling. Unshaded recipes retain the v0.2.10 composition.

## Retained technical foundation
- One bounded, opaque 2x2 light atlas (diffuse and highlight RGB, near/wide scale) per input. Scene illumination is measured from the linear RGB average, not an independent bright external light.
- Preview and export reuse the atlas; optical distances are relative to the short image side; fine grain is pixel-relative.
- Preserve the current local processing and PWA flow.

## Verification
- `node --test tests/optics.test.cjs`: CPU light atlas, derived scene luminance, distinct engines, fixed source sampling, recipe restoration and shadow uniforms.
- All three effect controls at zero must reproduce the source image.
- Reject visual changes to photographic geometry at all settings, including when revealing a new variation.
- Check resolution consistency and actual browser/mobile export during integration.

