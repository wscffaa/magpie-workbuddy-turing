#!/usr/bin/env bash
set -euo pipefail

# Install the provider and verify the selected Turing token source.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -n "${WORKBUDDY_DEVICE_TOKEN_FILE:-}" ]]; then
  echo "External token-file mode: skipping local SDK shim setup."
else
  bash "$SCRIPT_DIR/scripts/setup-shim.sh"
fi

MAGPIE_BIN="${MAGPIE_BIN:-$(command -v magpie || echo "$HOME/.local/bin/magpie")}"
if [[ -x "$MAGPIE_BIN" ]]; then
  echo "Mounting plugin into Magpie from $SCRIPT_DIR ..."
  PLUGIN_HELP="$("$MAGPIE_BIN" plugin --help 2>&1 || true)"
  if [[ "$PLUGIN_HELP" == *"plugin add --yes"* ]]; then
    "$MAGPIE_BIN" plugin add --yes "$SCRIPT_DIR"
  else
    "$MAGPIE_BIN" plugin add "$SCRIPT_DIR"
  fi
  echo ""
  echo "Next: disable the stock @magpie-community/opencode-workbuddy-auth plugin in Magpie:"
  echo "  $MAGPIE_BIN plugin off @magpie-community/opencode-workbuddy-auth"
else
  echo "note: magpie CLI not found; install it or add $SCRIPT_DIR from Magpie -> Plugins."
fi

echo ""
echo "Running live Turing Shield self-test ..."
node "$SCRIPT_DIR/test/test-turing.mjs"
