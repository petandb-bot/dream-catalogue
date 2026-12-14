# Dream Catalogue v0.2.9 — Optical Atmospheres

A photographic atmosphere processor built with p5.js and WebGL.

Open an image, select an optical engine, and use **REVEAL** to discover a new variation. **EDIT** controls the light, atmosphere, color and original image chroma. **BACK** restores previous variations; **SAVE** exports a high-resolution PNG.

- **HALO** — highlight-driven diffusion and film response.
- **SMOKE** — uneven density, transmission and light scattering.
- **VEIL** — subtle refraction and pearlescent transmission through an irregular membrane.
- **PRISM** — local optical displacement and restrained spectral separation.

All engines share a compact source-derived linear-light map, regenerated only when a new photo is opened. Optical scales remain relative to the image, not the render resolution.

No build step. The PWA and mobile sharing workflow are retained.

Regression checks: `node --test tests/optics.test.cjs`.
