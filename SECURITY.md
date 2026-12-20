# Security policy

Atria runs plugins from anywhere, so a way around its sandbox is the kind of bug that matters most.
[Architecture](docs/architecture.md#security) describes the layers that keep plugins in.

## Reporting a problem

Please report a security problem privately, not in an issue. Open the
[Security tab](https://github.com/Panahifarah/atria/security) of this repository and choose
**Report a vulnerability**. Describe what an attacker can do and how, ideally with a small plugin,
page or backup file that shows it.

Please give the problem time to be fixed before you share it with anyone else.

## What counts

- A plugin that reaches anything outside its frame: extension APIs, the page, other plugins,
  storage it was not given, or hosts it did not list.
- A plugin that gets a permission the user did not agree to, or keeps running after a newer version
  asks for more.
- A backup file that grants permissions, or changes anything before the user confirms it.
- The store edition running code from outside its package.

The [known limitations](docs/architecture.md#known-limitations) are not vulnerabilities. A better
way to handle one of them is welcome as an issue.

## Supported versions

Fixes go into the latest release.
