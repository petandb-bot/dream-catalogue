# v0.2.8.2 brush-up notes

Baseline: v0.2.8 Optical Engines. No architecture rewrite.

HALO shader/common source is intentionally unchanged.
PRISM receives coefficient-only strength adjustments.
SMOKE keeps the same density, trail, refraction, transmission, beam and filament architecture; neutral scattering is whitened and shadow absorption reduced.
VEIL keeps the same membrane/fold/refraction/interference/lens/arc architecture; coefficients are raised modestly for visibility.

## v0.2.8.3 stability-only rollback

Restore commit 1175d77c3f1c27c1541e90b98e3cb35b2d491f93 (v0.2.8.2). Preserve shader strings, spectra, REVEAL recipe generation, shader uniforms, default parameters, original UI and export dimensions unchanged. Only harden image loading, UI locking, save lifecycle, preview scheduling and PWA caching. Later optical experiments remain in Git history.
