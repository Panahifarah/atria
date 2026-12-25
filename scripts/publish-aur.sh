#!/usr/bin/env bash
# Updates Atria's AUR packages to a released version: pkgver, pkgrel, the checksum of the release
# tarball and .SRCINFO, then commits and pushes. Run by the release workflow; see CONTRIBUTING.md.
#
#   TAG=v0.6.0 CHANNEL=rc     scripts/publish-aur.sh   # the -rc packages, for a pre-release
#   TAG=v0.6.0 CHANNEL=stable scripts/publish-aur.sh   # the stable packages, and -rc if older
#
# DRY_RUN=1 clones over HTTPS and shows the change, without committing or pushing. In CI,
# AUR_SSH_KEY holds the private key of an SSH key on the AUR account, and AUR_KNOWN_HOSTS the
# AUR's host keys. Needs makepkg (pacman),
# git, curl and ssh, and must not run as root, because makepkg refuses to.
set -euo pipefail

: "${TAG:?TAG is the version tag, such as v0.6.0}"
: "${CHANNEL:?CHANNEL is rc or stable}"
DRY_RUN="${DRY_RUN:-}"
version="${TAG#v}"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "::error::'$TAG' is not a version tag"; exit 1; }

case "$CHANNEL" in
  rc) packages=(chromium-extension-atria-rc firefox-extension-atria-rc) ;;
  # A pre-release package never stays behind the stable one.
  stable) packages=(chromium-extension-atria firefox-extension-atria
                    chromium-extension-atria-rc firefox-extension-atria-rc) ;;
  *) echo "::error::CHANNEL is rc or stable, not '$CHANNEL'"; exit 1 ;;
esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Without AUR_SSH_KEY, as on the maintainer's own machine, ssh uses its usual key and known_hosts.
if [ -z "$DRY_RUN" ] && [ -n "${AUR_SSH_KEY:-}" ]; then
  : "${AUR_KNOWN_HOSTS:?AUR_KNOWN_HOSTS is not set}"
  install -m 600 /dev/null "$work/key"
  printf '%s\n' "$AUR_SSH_KEY" > "$work/key"
  printf '%s\n' "$AUR_KNOWN_HOSTS" > "$work/known_hosts"
  export GIT_SSH_COMMAND="ssh -i $work/key -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$work/known_hosts"
fi

# The same tarball that every PKGBUILD downloads.
tarball="https://github.com/Panahifarah/atria/archive/refs/tags/v$version.tar.gz"
sum="$(curl -fsSL --retry 3 "$tarball" | sha256sum | cut -d' ' -f1)"
echo "v$version: $sum"

field() { sed -n "s/^$1=//p" PKGBUILD | head -1; }

for pkg in "${packages[@]}"; do
  echo "::group::$pkg"
  if [ -n "$DRY_RUN" ]; then remote="https://aur.archlinux.org/$pkg.git"
  else remote="ssh://aur@aur.archlinux.org/$pkg.git"; fi
  git clone --quiet "$remote" "$work/$pkg"
  cd "$work/$pkg"

  current="$(field pkgver)"
  if [ "$CHANNEL" = stable ] && [[ "$pkg" == *-rc ]] && [ "$(vercmp "$current" "$version")" -ge 0 ]; then
    echo "$pkg is at $current already, which is not older than $version."
    cd - >/dev/null; echo "::endgroup::"; continue
  fi
  if [ "$(vercmp "$current" "$version")" -gt 0 ]; then
    echo "::error::$pkg is at $current, newer than $version. Not going back."
    exit 1
  fi

  # The release tarball is the first source, and its checksum the first one.
  grep -q "^source=(\"\${pkgname}-\${pkgver}.tar.gz::" PKGBUILD ||
    { echo "::error::$pkg: the release tarball is not the first source any more"; exit 1; }
  sed -i -e "s/^pkgver=.*/pkgver=$version/" \
    -e "s/^pkgrel=.*/pkgrel=$([ "$current" = "$version" ] && field pkgrel || echo 1)/" \
    -e "s/^sha256sums=('[0-9a-f]\{64\}'/sha256sums=('$sum'/" PKGBUILD
  grep -q "^sha256sums=('$sum'" PKGBUILD || { echo "::error::$pkg: the checksum was not replaced"; exit 1; }

  makepkg --printsrcinfo > .SRCINFO
  # Downloads the sources again and checks every checksum, atria.pem included.
  makepkg --verifysource --noconfirm >"$work/verify.log" 2>&1 ||
    { cat "$work/verify.log"; echo "::error::$pkg: the sources do not match"; exit 1; }
  rm -f -- *.tar.gz

  git --no-pager diff --stat
  if git diff --quiet; then
    echo "$pkg is at $version already."
  elif [ -n "$DRY_RUN" ]; then
    git --no-pager diff
    echo "Dry run: not committed or pushed."
  else
    # The maintainer named in the PKGBUILD is the author, as in the earlier commits.
    maintainer="$(sed -n 's/^# Maintainer: \(.*\) <\(.*\)>$/\1\t\2/p' PKGBUILD)"
    git add PKGBUILD .SRCINFO
    git -c user.name="${maintainer%%$'\t'*}" -c user.email="${maintainer#*$'\t'}" \
      commit --quiet -m "Update $pkg to $version"
    git --no-pager log --oneline -1
    git push --quiet origin HEAD:master
  fi
  cd - >/dev/null
  echo "::endgroup::"
done
