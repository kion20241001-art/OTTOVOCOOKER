# Third-party notices

## Adapted Three.js

- Source distribution: `@douyin-microapp/microapp-ar-three@0.0.5`, `package/libs/three.js`.
- Primary package: https://www.npmjs.com/package/@douyin-microapp/microapp-ar-three
- Retrieved archive: https://registry.npmjs.org/@douyin-microapp/microapp-ar-three/-/microapp-ar-three-0.0.5.tgz
- Upstream file SHA-256 before local patches: `5a52d15969e577a2c86ea19c60666e8f5144dd0ef1bd5cbe7b436f6b877d8f33`.
- Runtime `THREE.REVISION`: `131`. This is an adapted build, not the current upstream Three release.
- Copyright (c) 2019 wechat-miniprogram; Copyright 2010-2021 Three.js Authors.
- License: MIT. Full notices in `vendor/ADAPTER_LICENSE` and `vendor/THREE_LICENSE`; original copyright headers retained.
- Only the adapted Three build is bundled. The package's AR wrappers, tslib and its other npm dependencies are not imported.

Local changes:

1. Bind `regeneratorRuntime` as a local CommonJS variable.
2. Replace two leftover WeChat filesystem/request calls with a fail-closed adapter (`vendor/platform.js`). No external model or texture is loaded by this application.
3. Apply event-target methods to instances rather than constructor prototypes; this avoids modifying `Object.prototype`.
4. Forward animation callbacks to the supplied canvas, and make canvas adaptation properties reinitializable.

## regenerator-runtime

- Version: 0.14.1, https://www.npmjs.com/package/regenerator-runtime
- Copyright (c) 2014-present, Facebook, Inc.
- License: MIT, see `vendor/REGENERATOR_LICENSE`.
- Modification: removed the trailing global installation / Function fallback. It is required as a local CommonJS runtime by the adapted Three build.

## Project code and visual assets

Original application source in this package is supplied under the root `LICENSE`. Third-party files retain their own notices. `assets/mascot.jpg` is derived from the reference character image supplied for this project and is excluded from the source-code MIT grant; its rights remain with the original owner. `assets/startup-v5.mp4` and `assets/startup-poster.jpg` are derived from the user-supplied startup video, are excluded from the source-code MIT grant, and remain under their original rights. OTTOVO names and marks likewise remain with their owners. The pot thumbnails are renders of this project's procedural sample model and do not certify the appearance of an actual product.

## Feather icons

- Source: `feather-icons@4.29.2`, https://github.com/feathericons/feather
- MIT license, see `vendor/FEATHER_LICENSE`.
- Only the SVG icons used by the native UI are bundled, with `currentColor` replaced by fixed palette values; no new runtime npm dependency.

## Generated design assets

`assets/landing-kitchen.jpg`, `assets/kitchen-guide.jpg`, and the three independent PNGs in `designs/` were generated from the supplied visual references for this project. The designs retain the OTTOVO brand context. They do not represent camera output, verified product CAD, or new rights in the brand. The kitchen guide is used only on the explicitly labelled illustration in the error/permission page.
