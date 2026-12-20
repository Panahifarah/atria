# Contributing

1. Run `npm ci`, then `npm run dev`, and load `dist/chromium` as an unpacked extension.
2. Add a test for a change in behavior: `tests` for logic, `e2e` for anything that needs a browser.
3. Run `npm run check`, `npm run test:e2e` and `npm run test:firefox` before you open a pull request.

Before you add a feature to the core, ask whether it could be a plugin. If the plugin API cannot
support it yet, improving the API is usually the better change.

- Keep `src/core` free of imports from `src/plugins` and `src/ui`.
- Treat everything that arrives from a plugin as untrusted, and check it in `broker.ts`.
- Changes to `src/plugin-api/types.ts` must work with existing plugins. Update `docs/plugin-api.md`.
- Explain new dependencies. There is one at runtime, and that is deliberate.

Please report security problems privately, as [SECURITY.md](SECURITY.md) describes, and not in an
issue.

## Translations

No programming needed, see [docs/translating.md](docs/translating.md). New texts in the interface go into
`src/locales/en.json`. Do not fill in other languages by guessing: they show English until someone who
speaks them adds the text.

## Releases

CI runs the same checks on every push and pull request, and keeps the built packages for 14 days.

To release, set the new version with `npm version <x.y.z> --no-git-tag-version`, commit it, then push
a tag `v<x.y.z>` on that commit. The release workflow stops if the tag and `package.json` disagree,
runs all checks again and publishes the packages it tested. Versions are plain `x.y.z` because browsers
accept nothing else.

For the extension stores, upload the `-store` packages of that release and follow
[store/listing.md](store/listing.md).

The release workflow can submit new versions to addons.mozilla.org by itself. The first version has to
be submitted by hand. After that, store an [API key](https://addons.mozilla.org/developers/addon/api/key/)
as the secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` of the GitHub environment `addons.mozilla.org`, and
set the repository variable `PUBLISH_FIREFOX` to `true`.
