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
