This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run `npx tsc --noEmit` and `npx expo-doctor` before declaring any task done. (There is no ESLint config in `mobile/` yet; do not run `npx expo lint`, which would install one.)

## Screens in TripDiary

- TripDiary's app screen approach is decided in `docs/PLATFORMS.md` §1: for now the app is a **WebView hybrid** that loads the production web app, with native features (photos, notifications, location, sign-in) added through Expo modules. Do not add Expo Router or new React Native screens unless that document is changed first.
- WebView bridge message names and shapes are a shared contract (`docs/PLATFORMS.md` §2·§3): add-only, use new `_v2` names instead of changing a shape, and always answer the web's capability query.
- If Expo Router is adopted later, routes live in `mobile/src/app/`. The repository root `src/app/` is the web app (shared contract) — never put app routes there.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. In this repo `scripts/setup-claude-tools.sh` installs `eas-cli` globally, so `eas <command>` works; where it is not installed, use `npx eas-cli@latest <command>`. Store builds, submissions and `eas update` to the production channel come only from main (`docs/PLATFORMS.md` §4).
Docs: https://docs.expo.dev/eas/index.md

### Test and development builds (owner rule, 2026-11-29)

- **Test builds (standalone APK) run on GitHub Actions, not EAS**: `.github/workflows/android-test-build.yml` builds a release APK (JS bundle embedded, signed with the Expo prebuild debug key — not for stores) on every push to an `app/**` branch that touches `mobile/**`, or by hand from the Actions tab (optional `web_url` input to point the app at a Vercel preview). Download it from the run's Artifacts (kept 14 days). The workflow sets `APP_VARIANT=test`, so `mobile/app.config.ts` builds a separate app — name "TripDiary 테스트", package/bundle ID `com.amatacompany.tripdiary.test` — that installs alongside EAS builds instead of replacing them. Its data (WebView storage) is separate from the EAS app's. The EAS `development` profile sets `APP_VARIANT=development` (name "TripDiary 개발", ID `com.amatacompany.tripdiary.dev`, same `tripdiary-test` scheme), so dev-client builds also install alongside the store app. Without `APP_VARIANT`, `app.config.ts` returns `app.json` unchanged, so EAS and store builds keep the production IDs. The workflow runs `npx tsc --noEmit` and `npm test` before building. The `web_url` input only accepts `https://tripdiary-ashy.vercel.app` or this project's Vercel preview hosts (`tripdiary-…-amatacop-8457.vercel.app`, see `mobile/src/webUrl.ts`); anything else falls back to production.
- **Development builds (expo-dev-client) use EAS**: `eas build --profile development --platform android`, then run `npx expo start --dev-client` on a machine on the same network as the phone.
- Store builds and submissions stay on EAS from main only (`docs/PLATFORMS.md` §4).

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
