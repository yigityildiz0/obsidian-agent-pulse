#!/bin/sh
# Installs the latest agent-pulse CLI release into ~/.agent-pulse/bin (macOS, Linux).
# Usage: curl -fsSL https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.sh | sh
set -eu
repo="yigityildiz0/obsidian-agent-pulse"

case "$(uname -s)" in
  Darwin) os="apple-darwin" ;;
  Linux) os="unknown-linux-musl" ;;
  *) echo "Unsupported OS: $(uname -s) (on Windows use scripts/install.ps1)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) cpu="x86_64" ;;
  arm64|aarch64) cpu="aarch64" ;;
  *) echo "Unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac
asset="agent-pulse-$cpu-$os.tar.gz"

# Newest cli-v* release that is not a prerelease (the API lists newest first; drafts are hidden).
api="https://api.github.com/repos/$repo/releases"
tag=""
for t in $(curl -fsSL -H "User-Agent: agent-pulse-installer" "$api?per_page=50" |
  grep -o '"tag_name": *"cli-v[^"]*"' | sed 's/.*"\(cli-v[^"]*\)"/\1/' | head -n 5); do
  if curl -fsSL -H "User-Agent: agent-pulse-installer" "$api/tags/$t" | grep -q '"prerelease": *false'; then
    tag="$t"
    break
  fi
done
[ -n "$tag" ] || { echo "No cli-v* release found in $repo" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
base="https://github.com/$repo/releases/download/$tag"
curl -fsSL -o "$tmp/$asset" "$base/$asset"
curl -fsSL -o "$tmp/SHA256SUMS" "$base/SHA256SUMS"

expected=$(awk -v f="$asset" '{ n=$2; sub(/^\*/, "", n); if (n == f) print tolower($1) }' "$tmp/SHA256SUMS")
[ -n "$expected" ] || { echo "No checksum for $asset in SHA256SUMS" >&2; exit 1; }
if command -v sha256sum >/dev/null 2>&1; then
  actual=$(sha256sum "$tmp/$asset" | awk '{print tolower($1)}')
else
  actual=$(shasum -a 256 "$tmp/$asset" | awk '{print tolower($1)}')
fi
[ "$expected" = "$actual" ] || { echo "Checksum mismatch for $asset (expected $expected, got $actual)" >&2; exit 1; }

bin="$HOME/.agent-pulse/bin"
mkdir -p "$bin"
tar -xzf "$tmp/$asset" -C "$tmp"
install -m 755 "$tmp/agent-pulse" "$bin/agent-pulse"

echo "Installed agent-pulse ${tag#cli-v} to $bin (SHA-256 verified)"
case ":$PATH:" in
  *":$bin:"*) ;;
  *)
    echo ""
    echo "Add it to PATH (then open a new terminal):"
    echo "  echo 'export PATH=\"\$HOME/.agent-pulse/bin:\$PATH\"' >> ~/.profile   # or ~/.zshrc"
    ;;
esac
echo ""
echo "Next step:"
echo '  agent-pulse register "<vault>"'
