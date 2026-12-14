# Dream Catalogue v0.2.11 — Absent Light

A photographic atmosphere processor built with p5.js and WebGL.

Open a photo and use **REVEAL** to discover variations. **EDIT** provides light, atmosphere, color and source color. **BACK** restores previous variations; **SAVE** exports a high-resolution PNG.

The four engines are independent photographic treatments:

- **HALO** — film response, colored highlight diffusion and soft light leaks.
- **SMOKE** — uneven vapor density, transmission and luminous scattering.
- **VEIL** — translucent pearlescent color, soft film interference and milky light.
- **PRISM** — dispersed spectral light extracted from the photograph.

Some REVEAL variations also contain optional soft shadows from absent objects, vapor self-shadowing, translucent folds or spectral light occlusion. Unshaded variations retain the earlier look; shadow strength follows LIGHT and ATMOSPHERE.

The original photograph is never warped, displaced or separated into shifted RGB channels. PRISM may move blurred *light-only* samples, not image detail. A shared compact optical atlas supplies illumination, but each engine has its own composition and color behavior.

No build step. The PWA and mobile sharing workflow are retained.

Regression checks: `node --test tests/optics.test.cjs`.

