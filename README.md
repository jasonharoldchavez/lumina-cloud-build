# Maker Arcade — Living Atlas (local prototype)

**Make something. Keep it. Then explore how the world works.**

This repository contains the Cordova Android container and the first local-first
Maker Arcade prototype. It is a small, honest foundation for the broader Living
Atlas concept—not a claim that all previously discussed labs, 44 fields, or the
Integrated Research workbench have already been integrated.

## Included in this prototype

- **Wave & Tone:** adjustable sine-wave frequency and amplitude visualization.
- **Orbit Bench:** circular orbital speed from the Newtonian approximation
  `v = sqrt(GM/r)`.
- **Matter & Density:** mass divided by volume, with input validation.
- **Pattern Forge:** descriptive statistics for a finite comma-separated
  numeric sequence.
- **Saved work:** stores short experiment summaries in local device storage.
- **Local-first behavior:** no account, camera, network service, or external
  runtime dependency is required by the current labs.

All results are educational models. They are not professional scientific,
medical, engineering, or safety advice.

## Development

Requirements: Node.js 20, npm, Java 17, and Android SDK platform/build-tools 35
for the Android build.

Install and run the lab calculation tests:

```bash
npm ci
npm test
node --check www/js/app.js
```

Prepare and build a debug APK:

```bash
npx cordova prepare android
cd platforms/android
./tools/gradlew assembleDebug
```

The APK output is
`platforms/android/app/build/outputs/apk/debug/app-debug.apk`.

GitHub Actions runs the Node tests, checks source files, prepares Cordova, builds
a debug APK, and uploads that APK as the `maker-arcade-debug-apk` workflow
artifact. A debug APK is for installation/testing, not a signed Play Store
release.

## Project status and next integration steps

The canonical source for the Cordova web app is `www/`. Do not edit generated
`platforms/android/app/src/main/assets/www/` files directly; run
`cordova prepare android` after source changes.

This prototype currently includes four working lab calculations and a local
save list. The broader product plan still includes additional fields and labs,
the Integrated Research workbench, accessibility and device testing, broader
browser tests, packaging/signing, licensing review, and release validation.
Those features should be added as verified increments rather than implied by
the product name.

## Security and privacy notes

- The current content-security policy blocks network connections from the app.
- Saved summaries remain in this device's browser storage until cleared or
  app data is removed.
- No encryption is applied to local saved summaries.
- Do not store secrets, credentials, or sensitive personal information in the
  local notebook.
- The current `npm ci` run reports 8 high-severity dependency advisories. They
  have not yet been triaged or remediated. Review `npm audit` output and update
  affected dependencies before treating this prototype as a production release.

## Design & Blueprint Studio (draft)

The draft Living Atlas Design & Blueprint Studio is available at `www/design-studio.html` and is linked from the home screen. It provides a vector canvas with basic shapes, room/area rectangles, text labels, connectors, grid snapping, object movement and editing, bounded undo/redo, validated version-1 JSON import, local project persistence, notes, and SVG/JSON export.

### Current boundaries

- Room/area objects are schematic rectangles; dimensions are canvas units, not calibrated architectural units.
- SVG export is a vector drawing export, not a scaled construction document or CAD/BIM deliverable.
- The tool does not calculate structural loads, electrical or plumbing requirements, fire egress, accessibility, zoning, or building-code compliance.
- Saved projects are stored in browser local storage on the current device. They are not synchronized or backed up automatically.
- Undo/redo with a bounded 100-snapshot history and keyboard shortcuts is implemented.
- Version-1 JSON import is validated and limited to 1 MiB; imports become a new unsaved copy so they cannot silently overwrite an existing saved project.
- Layers, templates, measurement calibration, print layouts, and collaborative editing are not implemented.

The reliability update adds 20 focused Design Studio tests covering history behavior, pointer-ID filtering and drag rollback, object limits, JSON import, SVG escaping, and local-storage failure handling. It also preserves unreadable saved entries rather than silently dropping them during save. On December 29, 2026, GitHub Actions passed all 11 Node tests and completed the Android debug APK build for the pull-request merge commit. This confirms automated tests and build packaging, but not on-device interaction, touch behavior, or export handling. Treat the studio as an early design prototype until those device-level checks pass.
