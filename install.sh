#!/usr/bin/env bash
set -euo pipefail

# End-to-end installer: configure local macOS or Linux x86_64 / WSL2 Turing runner, mount plugin into Magpie, and run self-test.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

bash "$SCRIPT_DIR/scripts/setup-shim.sh"

MAGPIE_BIN="${MAGPIE_BIN:-$(command -v magpie || echo "$HOME/.local/bin/magpie")}"
if [[ -x "$MAGPIE_BIN" ]]; then
  echo "Mounting plugin into Magpie from $SCRIPT_DIR ..."
  "$MAGPIE_BIN" plugin add --yes "$SCRIPT_DIR"
  echo ""
  echo "Next: disable the stock @magpie-community/opencode-workbuddy-auth plugin in Magpie:"
  echo "  $MAGPIE_BIN plugin off @magpie-community/opencode-workbuddy-auth"
else
  echo "note: magpie CLI not found; install it or add $SCRIPT_DIR from Magpie -> Plugins."
fi

echo ""
echo "Running live Turing Shield self-test ..."
node "$SCRIPT_DIR/test/test-turing.mjs"
