#!/usr/bin/env bash
# One-time setup: installs Playwright and the Piper voice (the default), stores the optional OpenAI key
# in the macOS Keychain, writes a default config. Safe to run again: what is in place is kept.
#   setup.sh            full setup (asks for the key; Enter skips it)
#   setup.sh status     report what is configured, reveal nothing
#   setup.sh --no-install   skip the Playwright and Piper installs
set -euo pipefail

SERVICE="${VIDEO_WALKTHROUGH_KEYCHAIN_SERVICE:-video-walkthrough-openai}"
HOME_DIR="${VIDEO_WALKTHROUGH_HOME:-$HOME/.config/video-walkthrough}"
ACCOUNT="${USER:-$(id -un)}"

# Same pins as omhu-app's weekly report, so both narrate with the same voice.
PIPER_TTS_VERSION="1.8.0"
# onnxruntime, a piper-tts dependency, lags new Pythons (no 3.15 wheel), so pin the venv's Python too;
# pipx fetches a standalone build into its own home when the host has no such Python.
PIPER_PYTHON="3.12"
PIPER_VOICES_REVISION="5ec43b186ef915a195d3ddbcfd9916e76c503c3f"
PIPER_DIR="$HOME/.cache/piper" # scripts/lib/tts.mjs reads the models from here
# model name, its folder in rhasspy/piper-voices, sha256 of .onnx, sha256 of .onnx.json
PIPER_MODELS="
da_DK-talesyntese-medium da/da_DK/talesyntese/medium b9271efd25f7b8494bbd28d48dd675c8c119daa284f3ee488008935f515f1241 89fe13bd251406cc0088570d103ea7ac35823211d8466faf913268ab8506f41b
en_US-lessac-medium en/en_US/lessac/medium 5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0
"
# Piper's espeak-ng data fails to load from a deeply nested folder (or, likely, one with a space,
# like pipx's macOS default under ~/Library/Application Support), so keep its venv at a short path.
export PIPX_HOME="${PIPX_HOME:-$HOME/.local/pipx}"

have_key() { security find-generic-password -s "$SERVICE" >/dev/null 2>&1; }

# pipx's bin dir is not always on PATH (and is /opt/pipx_bin on some hosts): ask pipx, as tts.mjs does.
find_piper() {
  local dir
  command -v piper 2>/dev/null && return 0
  if command -v pipx >/dev/null; then
    dir="$(pipx environment --value PIPX_BIN_DIR 2>/dev/null || true)"
    [ -n "$dir" ] && [ -x "$dir/piper" ] && { echo "$dir/piper"; return 0; }
  fi
  [ -x "$HOME/.local/bin/piper" ] && { echo "$HOME/.local/bin/piper"; return 0; }
  return 1
}

sha_ok() { [ -s "$1" ] && [ "$(shasum -a 256 "$1" | cut -d' ' -f1)" = "$2" ]; }

# present, missing or checksum mismatch, over both files of a model
model_state() {
  local name="$1" onnx_sha="$2" json_sha="$3"
  [ -f "$PIPER_DIR/$name.onnx" ] && [ -f "$PIPER_DIR/$name.onnx.json" ] || { echo missing; return; }
  sha_ok "$PIPER_DIR/$name.onnx" "$onnx_sha" && sha_ok "$PIPER_DIR/$name.onnx.json" "$json_sha" && echo present || echo "checksum mismatch"
}

piper_status() {
  local bin name folder onnx_sha json_sha
  bin="$(find_piper)" && echo "piper: installed ($bin)" || echo "piper: missing (run scripts/setup.sh)"
  while read -r name folder onnx_sha json_sha; do
    [ -n "$name" ] || continue
    echo "piper model $name: $(model_state "$name" "$onnx_sha" "$json_sha")"
  done <<<"$PIPER_MODELS"
}

install_piper() {
  local bin name folder onnx_sha json_sha file sha
  if ! command -v pipx >/dev/null; then
    command -v brew >/dev/null || { echo "pipx is missing and there is no Homebrew to install it; install pipx, then run this again." >&2; exit 1; }
    brew install pipx
  fi
  if pipx list --short 2>/dev/null | grep -qx "piper-tts $PIPER_TTS_VERSION"; then
    echo "piper-tts $PIPER_TTS_VERSION: already installed."
  else
    pipx install --force --quiet --python "$PIPER_PYTHON" --fetch-python=missing "piper-tts==$PIPER_TTS_VERSION"
  fi
  bin="$(find_piper)" || { echo "pipx installed piper-tts, but no piper binary was found." >&2; exit 1; }

  mkdir -p "$PIPER_DIR"
  while read -r name folder onnx_sha json_sha; do
    [ -n "$name" ] || continue
    for file in "$name.onnx" "$name.onnx.json"; do
      [ "$file" = "$name.onnx" ] && sha="$onnx_sha" || sha="$json_sha"
      sha_ok "$PIPER_DIR/$file" "$sha" && continue
      echo "Downloading ${file}…"
      curl --fail --silent --show-error --location -o "$PIPER_DIR/$file.part" \
        "https://huggingface.co/rhasspy/piper-voices/resolve/$PIPER_VOICES_REVISION/$folder/$file"
      if ! sha_ok "$PIPER_DIR/$file.part" "$sha"; then
        rm -f "$PIPER_DIR/$file.part"
        echo "Checksum mismatch for $file; nothing was installed for it." >&2
        exit 1
      fi
      mv "$PIPER_DIR/$file.part" "$PIPER_DIR/$file"
    done
  done <<<"$PIPER_MODELS"
  piper_status
}

if [ "${1:-}" = "status" ]; then
  [ -n "${OPENAI_API_KEY:-}" ] && echo "OPENAI_API_KEY: set (wins over Keychain)" || echo "OPENAI_API_KEY: not set"
  have_key && echo "Keychain ($SERVICE): key stored" || echo "Keychain ($SERVICE): no key"
  [ -f "$HOME_DIR/config.toml" ] && echo "config: $HOME_DIR/config.toml" || echo "config: none (default engine: piper)"
  piper_status
  [ -d "$HOME_DIR/node_modules/playwright" ] && echo "playwright: installed" || echo "playwright: missing"
  command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null && echo "ffmpeg: found" || echo "ffmpeg/ffprobe: MISSING (brew install ffmpeg)"
  ffmpeg -hide_banner -filters 2>/dev/null | grep -q " subtitles " && echo "ffmpeg subtitles filter (captions): available" || echo "ffmpeg subtitles filter: MISSING (needs libass; use captions=srt)"
  exit 0
fi

mkdir -p "$HOME_DIR"

if [ "${1:-}" != "--no-install" ]; then
  [ -f "$HOME_DIR/package.json" ] || echo '{"private":true}' > "$HOME_DIR/package.json"
  npm install --silent --prefix "$HOME_DIR" playwright
  "$HOME_DIR/node_modules/.bin/playwright" install chromium
  install_piper
fi

echo
echo "Optional OpenAI API key, for a more natural voice (platform.openai.com, billed per use; a ChatGPT subscription does not include API access)."
echo "Input is hidden. Press Enter to skip and keep the default Piper voice."
IFS= read -rs -p "Key: " key || true; echo
if [ -n "$key" ]; then
  # `security -i` reads the command from stdin, so the key never appears in `ps`.
  esc=${key//\\/\\\\}; esc=${esc//\"/\\\"}
  printf 'add-generic-password -U -s "%s" -a "%s" -w "%s"\n' "$SERVICE" "$ACCOUNT" "$esc" | security -i >/dev/null
  unset key esc
  echo "Stored in the Keychain as service '$SERVICE'."
  if [ ! -f "$HOME_DIR/config.toml" ]; then
    cat > "$HOME_DIR/config.toml" <<CFG
# video-walkthrough defaults. The engine is piper unless set here. Per-call: voice=openai:nova or voice=macos:Sara
# To narrate with OpenAI by default, uncomment both lines:
# engine = "openai"
# voice = "coral"
model = "gpt-4o-mini-tts"
instructions = "Speak calmly and naturally."
language = "en"
CFG
    echo "Wrote $HOME_DIR/config.toml"
  fi
else
  have_key && echo "Kept the existing Keychain key." || echo "No key stored; the piper engine is used."
fi
