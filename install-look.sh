#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# install-look.sh remains a compatibility entry point, but Future Crash + LOOK is
# one product. Direct invocations must not create a split install where LOOK is
# updated while the resident Fabric node is left behind. The unified installer
# sets FCL_UNIFIED_INSTALL_CHILD=1 when it calls back into this LOOK phase.
if [[ "${FCL_UNIFIED_INSTALL_CHILD:-0}" != "1" && -x "$ROOT/install.sh" ]]; then
  exec "$ROOT/install.sh" "$@"
fi

PRODUCT_VERSION="$(tr -d '[:space:]' < "$ROOT/VERSION")"
LOOK_VERSION="4.73.1"
FUTURE_CRASH_VERSION="1.3.0"

DRY=0
ASSUME_YES=0
NO_OPTIONAL=0
KITTY_CONFIG=0
FORCE_DOWNGRADE=0
BREW_BOOTSTRAPPED=0
installed_packages=()
created_dirs=()
ZSH_BACKUP=""

usage() {
  cat <<'EOF'
LOOK + FUTURE CRASH — system installer

Usage:
  ./install.sh [--dry-run] [--yes] [--no-optional] [--force-downgrade] [--kitty] [--openjev=MODE] [--uninstall]

  --dry-run          show what the installer would do
  --yes              accept optional component prompts
  --no-optional      install without optional Remote + AI/media components
  --kitty            install/check Kitty and activate the shared profile (backs up existing config)
  --force-downgrade  deliberately install over a newer unified release
  --openjev=MODE     unified installer option; LOOK accepts and defers it
  --uninstall        remove Future Crash + LOOK owned files
EOF
}

while (($#)); do
  case "$1" in
    --dry-run) DRY=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    --no-optional) NO_OPTIONAL=1 ;;
    --kitty) KITTY_CONFIG=1 ;;
    --force-downgrade) FORCE_DOWNGRADE=1 ;;
    --openjev=off|--openjev=auto|--openjev=adopt|--openjev=install) : ;;
    --mercury=prompt|--mercury=off|--mercury=install|--mercury-source=*) : ;;
    --uninstall)
      if command -v lk >/dev/null 2>&1; then
        exec lk uninstall
      fi
      echo "LOOK is not installed; nothing to uninstall."
      exit 0
      ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1"; usage; exit 2 ;;
  esac
  shift
done

have(){ command -v "$1" >/dev/null 2>&1; }
run(){ if ((DRY)); then printf '  →'; printf ' %q' "$@"; printf '\n'; else "$@"; fi; }

install_file() {
  # Copy and verify as one operation. A successful installer must never leave a
  # stale runtime module behind just because a later verification list drifted.
  local src="$1" dst="$2"
  run cp "$src" "$dst"
  if ((!DRY)) && ! cmp -s "$src" "$dst"; then
    echo "INSTALL ERROR: deployed file does not match source: $dst" >&2
    exit 5
  fi
}
verify_look_runtime() {
  # Source-tree imports can hide omitted files on an existing workstation.
  # Check only installed bytes, without starting the CLI or its services.
  python3 -I - "$1" <<'PY_LOOK_RUNTIME'
from pathlib import Path
import importlib
import runpy
import sys

entry = Path(sys.argv[1]).resolve()
namespace = runpy.run_path(str(entry), run_name="_look_installed_check")
assert callable(namespace["main"])
for name in ("book_reader", "book_native", "book_pacing", "capability_context",
             "command_picker", "print_mxw01", "shortcut_handoff", "task_state", "tool_workflow"):
    module = importlib.import_module(name)
    assert Path(module.__file__).resolve().parent == entry.parent, name
PY_LOOK_RUNTIME
}

ask() {
  local prompt="$1" default="$2" answer
  if ((NO_OPTIONAL)); then return 1; fi
  if ((ASSUME_YES)); then return 0; fi
  if ((DRY)) || [[ ! -t 0 ]]; then
    [[ "$default" == "Y" ]]
    return
  fi
  if [[ "$default" == "Y" ]]; then
    read -r -p "$prompt [Y/n] " answer
    [[ ! "$answer" =~ ^[Nn] ]]
  else
    read -r -p "$prompt [y/N] " answer
    [[ "$answer" =~ ^[Yy] ]]
  fi
}


version_lt() {
  local a="$1" b="$2"
  local a1=0 a2=0 a3=0 b1=0 b2=0 b3=0
  IFS=. read -r a1 a2 a3 <<< "${a%%[-+]*}"
  IFS=. read -r b1 b2 b3 <<< "${b%%[-+]*}"
  a1=${a1:-0}; a2=${a2:-0}; a3=${a3:-0}
  b1=${b1:-0}; b2=${b2:-0}; b3=${b3:-0}
  (( a1 < b1 )) && return 0
  (( a1 > b1 )) && return 1
  (( a2 < b2 )) && return 0
  (( a2 > b2 )) && return 1
  (( a3 < b3 ))
}

installed_release_version() {
  local manifest="$HOME/.local/share/look/install_manifest.json"
  [[ -f "$manifest" ]] || return 1
  local value=""
  value="$(sed -n 's/.*"release"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | head -n1)"
  if [[ -z "$value" ]]; then
    value="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"future-crash-look-\([^"]*\)".*/\1/p' "$manifest" | head -n1)"
  fi
  [[ -n "$value" ]] || return 1
  printf '%s\n' "$value"
}

preflight_version_guard() {
  local installed=""
  installed="$(installed_release_version || true)"
  [[ -n "$installed" ]] || return 0

  if version_lt "$PRODUCT_VERSION" "$installed"; then
    echo
    echo "VERSION GUARD"
    echo "  installed: Future Crash + LOOK $installed"
    echo "  requested: Future Crash + LOOK $PRODUCT_VERSION"
    if ((FORCE_DOWNGRADE)); then
      echo "  ! deliberate downgrade allowed by --force-downgrade"
    else
      echo "  Refusing to overwrite a newer unified installation."
      echo "  Use --force-downgrade only if you intentionally want the older release."
      exit 3
    fi
  elif [[ "$PRODUCT_VERSION" == "$installed" ]]; then
    echo "  ✓ Future Crash + LOOK $PRODUCT_VERSION already installed; reconciling files"
  else
    echo "  ↑ updating Future Crash + LOOK $installed → $PRODUCT_VERSION"
  fi
}

preflight_version_guard

echo "FUTURE CRASH + LOOK $PRODUCT_VERSION — terminal environment installer"
echo "LOOK $LOOK_VERSION · Future Crash $FUTURE_CRASH_VERSION · $(uname -s) · $(uname -m)"
echo
echo "One install: LOOK underneath, Future Crash on top."
echo "Remote access and local AI remain optional."

if ! have brew; then
  if ((DRY)); then
    echo "✗ Homebrew/Linuxbrew (would bootstrap)"
  else
    echo
    echo "BOOTSTRAP"
    echo "  LOOK uses Homebrew/Linuxbrew as its package layer."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    BREW_BOOTSTRAPPED=1
    [[ -x /opt/homebrew/bin/brew ]] && eval "$(/opt/homebrew/bin/brew shellenv)"
    [[ -x /home/linuxbrew/.linuxbrew/bin/brew ]] && eval "$(/home/linuxbrew/.linuxbrew/bin/brew shellenv)"
  fi
fi

package_for() {
  case "$1" in
    python3) printf '%s\n' python ;;
    nvim) printf '%s\n' neovim ;;
    pdftotext) printf '%s\n' poppler ;;
    *) printf '%s\n' "$1" ;;
  esac
}

echo
echo "LOOK WORKSTATION"
core=(zsh python3 git zoxide fzf fd nvim bat fortune cowsay fastfetch chafa pdftotext ttyd lsof mpv qrencode)
core+=(sox espeak-ng)
core+=(yt-dlp ffmpeg)
# MPRIS is an optional Linux system-player adapter, not a LOOK core dependency.
# Never feed playerctl through Linuxbrew: use the distribution package manager
# later, non-fatally, and keep the rest of LOOK installable without it.
missing=()
for c in "${core[@]}"; do
  if have "$c"; then
    printf '  ✓ %s\n' "$c"
  else
    printf '  ✗ %s\n' "$c"
    missing+=("$(package_for "$c")")
  fi
done
if ((${#missing[@]})); then
  run brew install "${missing[@]}"
  if ((!DRY)); then installed_packages+=("${missing[@]}"); fi
fi

echo
echo "BOOK READER"
if ask "  Install Bookokrat for reading EPUB/PDF inside the terminal?" Y; then
  if ! have bookokrat; then
    run brew install bookokrat || echo "  Optional reader unavailable; use lk books reader install or the system reader."
  fi
fi

echo
echo "DISC IMPORT + REMINDERS"
if ask "  Install disc import and native notification helpers?" Y; then
  if ! have HandBrakeCLI; then
    run brew install handbrake || echo "  HandBrake unavailable; lk media import drives reports available adapters."
  fi
  if [[ "$(uname -s)" == "Darwin" ]]; then
    if ! have makemkvcon && [[ ! -x /Applications/MakeMKV.app/Contents/MacOS/makemkvcon ]]; then
      echo "  MakeMKV adapter ready; official installation: https://www.makemkv.com/download/"
      echo "  Homebrew currently disables this cask for Gatekeeper compatibility; LOOK does not bypass that check."
    fi
    echo "  Audio CDs use the mounted macOS audio volume and ffmpeg; native alerts use macOS."
  elif command -v apt-get >/dev/null 2>&1; then
    run sudo apt-get install -y cdparanoia libnotify-bin pulseaudio-utils sound-theme-freedesktop || echo "  Some optical/notification helpers unavailable; check lk media import drives."
  elif command -v dnf >/dev/null 2>&1; then
    run sudo dnf install -y cdparanoia libnotify pulseaudio-utils sound-theme-freedesktop || echo "  Some optical/notification helpers unavailable; check lk media import drives."
  elif command -v pacman >/dev/null 2>&1; then
    run sudo pacman -S --needed --noconfirm cdparanoia libnotify libpulse sound-theme-freedesktop || echo "  Some optical/notification helpers unavailable; check lk media import drives."
  else
    echo "  Install cd-paranoia/cdparanoia, notify-send and an audio notification player with your system package manager."
  fi
  if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "  MakeMKV Linux CLI is detected when installed; official setup: https://www.makemkv.com/download/"
  fi
fi

# Remote is deliberately offered rather than silently assumed: installation is
# useful only after the user authenticates this machine into a tailnet.
echo
echo "LOOK REMOTE"
if have tailscale; then
  echo "  ✓ tailscale"
else
  echo "  webterm() can expose this shell securely to your own devices."
  if ask "  Install Tailscale?" Y; then
    run brew install tailscale
    if ((!DRY)); then installed_packages+=("tailscale"); fi
  else
    echo "  · skipped tailscale"
  fi
fi

# Ollama is a larger choice. LOOK supports it deeply but does not require it.
echo
echo "LOOK AI"
if have ollama; then
  echo "  ✓ ollama"
else
  echo "  lo adds local chat, workspace tools, memory, search, and PDF reading."
  if ask "  Install Ollama?" N; then
    run brew install ollama
    if ((!DRY)); then installed_packages+=("ollama"); fi
  else
    echo "  · skipped ollama"
  fi
fi

# On a Linux NVIDIA workstation, LOOK can own a clean isolated ComfyUI service.
# Discovery runs before install so old model libraries on mounted drives can be reused.
echo
echo "LOOK GENERATIVE MEDIA"
if [[ "$(uname -s)" == "Linux" ]] && have nvidia-smi; then
  gpu_line="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>/dev/null | head -n1 || true)"
  echo "  ✓ NVIDIA GPU${gpu_line:+ · $gpu_line}"
  echo "  ComfyUI enables local image generation; old model folders can be reused without copying."
  if ask "  Set up local ComfyUI image generation on this GPU?" Y; then
    comfy_args=(--install)
    ((ASSUME_YES)) && comfy_args+=(--yes)
    if ((DRY)); then
      echo "  → python3 $ROOT/look/comfy_bootstrap.py ${comfy_args[*]}"
    else
      python3 "$ROOT/look/comfy_bootstrap.py" "${comfy_args[@]}"
    fi
  else
    echo "  · skipped ComfyUI setup"
  fi
else
  echo "  · no Linux NVIDIA GPU detected on this machine"
  echo "  A client can still use ComfyUI hosted on another LOOK machine."
fi

echo
echo "LOOK MEDIA"
if [[ "$OSTYPE" == linux* ]]; then
  media_args=()
  ((DRY)) && media_args+=(--dry-run)
  python3 "$ROOT/tools/configure_media.py" "${media_args[@]}" || echo "  ! mpv desktop registration needs attention"
fi
if have mpv; then
  echo "  ✓ mpv · canonical local/Fabric playback edge"
else
  echo "  ! mpv should have been installed with the workstation dependencies"
  echo "    media control remains available, but this node will not advertise playback until mpv is present"
fi

ZDIR="${ZSH:-$HOME/.oh-my-zsh}"
if [[ ! -d "$ZDIR" ]]; then
  run git clone --depth=1 https://github.com/ohmyzsh/ohmyzsh.git "$ZDIR"
  if ((!DRY)); then created_dirs+=("$ZDIR"); fi
fi
CUSTOM="${ZSH_CUSTOM:-$ZDIR/custom}"
clone() {
  if [[ ! -d "$2" ]]; then
    run git clone --depth=1 "$1" "$2"
    if ((!DRY)); then created_dirs+=("$2"); fi
  fi
}
clone https://github.com/romkatv/powerlevel10k.git "$CUSTOM/themes/powerlevel10k"
clone https://github.com/zsh-users/zsh-autosuggestions.git "$CUSTOM/plugins/zsh-autosuggestions"
clone https://github.com/zsh-users/zsh-syntax-highlighting.git "$CUSTOM/plugins/zsh-syntax-highlighting"

if have lk; then
  existing_lk="$(command -v lk)"
  case "$existing_lk" in
    "$HOME/.local/bin/lk"|"$HOME/.local/share/look/lk") ;;
    *)
      echo "WARNING: 'lk' already exists at: $existing_lk"
      echo "LOOK will install ~/.local/bin/lk; review this collision if that command matters to you."
      ;;
  esac
fi

run mkdir -p "$HOME/.local/share/look" "$HOME/.local/bin"

# A resident Living AI process has imported the currently installed LOOK code.
# Stop it BEFORE replacing those files so an upgrade can never leave old policy
# executing against new on-disk state.
if ((!DRY)); then
  OLD_LOOK="$HOME/.local/share/look/lk"
  if [[ -x "$OLD_LOOK" ]]; then
    "$OLD_LOOK" ai stop >/dev/null 2>&1 || true
    for _ in {1..50}; do
      [[ ! -S "$HOME/.local/share/look/ai.sock" && ! -f "$HOME/.local/share/look/ai.pid" ]] && break
      sleep 0.05
    done
  fi

  MEMORY="$HOME/.local/share/look/ollama_memory.json"
  if [[ ! -f "$MEMORY" ]]; then
    printf '{"long":"","recent":[]}\n' > "$MEMORY"
    chmod 600 "$MEMORY"
  fi
fi

install_file "$ROOT/look/lk" "$HOME/.local/share/look/lk"
run mkdir -p "$HOME/.local/share/look/docs"
install_file "$ROOT/look/docs/REFERENCE.md" "$HOME/.local/share/look/docs/REFERENCE.md"
install_file "$ROOT/look/docs/command_forms.json" "$HOME/.local/share/look/docs/command_forms.json"
run mkdir -p "$HOME/.local/share/look/tldr" "${XDG_CACHE_HOME:-$HOME/.cache}/tldr/pages/common"
install_file "$ROOT/look/tldr/lk.md" "$HOME/.local/share/look/tldr/lk.md"
install_file "$ROOT/look/tldr/lk.md" "${XDG_CACHE_HOME:-$HOME/.cache}/tldr/pages/common/lk.md"
install_file "$ROOT/look/look_renderer.py" "$HOME/.local/share/look/look_renderer.py"
install_file "$ROOT/look/look_ai.py" "$HOME/.local/share/look/look_ai.py"
install_file "$ROOT/look/memory_learning.py" "$HOME/.local/share/look/memory_learning.py"
install_file "$ROOT/look/lo_engine.py" "$HOME/.local/share/look/lo_engine.py"
install_file "$ROOT/look/capability_context.py" "$HOME/.local/share/look/capability_context.py"
install_file "$ROOT/look/task_state.py" "$HOME/.local/share/look/task_state.py"
install_file "$ROOT/look/tool_workflow.py" "$HOME/.local/share/look/tool_workflow.py"
install_file "$ROOT/look/lo_stream.py" "$HOME/.local/share/look/lo_stream.py"
install_file "$ROOT/look/task_brain.py" "$HOME/.local/share/look/task_brain.py"
install_file "$ROOT/look/lo_history.py" "$HOME/.local/share/look/lo_history.py"
install_file "$ROOT/look/managed_folders.py" "$HOME/.local/share/look/managed_folders.py"
install_file "$ROOT/look/media_sidecar.py" "$HOME/.local/share/look/media_sidecar.py"
install_file "$ROOT/look/media_open.py" "$HOME/.local/share/look/media_open.py"
install_file "$ROOT/look/archive_tv.py" "$HOME/.local/share/look/archive_tv.py"
install_file "$ROOT/look/media_protection.py" "$HOME/.local/share/look/media_protection.py"
install_file "$ROOT/look/destination_history.py" "$HOME/.local/share/look/destination_history.py"
install_file "$ROOT/look/ytr.py" "$HOME/.local/share/look/ytr.py"
install_file "$ROOT/look/ytd.py" "$HOME/.local/share/look/ytd.py"
install_file "$ROOT/look/notebook.py" "$HOME/.local/share/look/notebook.py"
install_file "$ROOT/look/note_composer.py" "$HOME/.local/share/look/note_composer.py"
install_file "$ROOT/look/work_desk.py" "$HOME/.local/share/look/work_desk.py"
install_file "$ROOT/look/screen_shot.py" "$HOME/.local/share/look/screen_shot.py"
install_file "$ROOT/look/screen_shot_gui.py" "$HOME/.local/share/look/screen_shot_gui.py"
install_file "$ROOT/look/clipboard_image.py" "$HOME/.local/share/look/clipboard_image.py"
install_file "$ROOT/look/clipboard_items.py" "$HOME/.local/share/look/clipboard_items.py"
install_file "$ROOT/look/clipboard_shelf.py" "$HOME/.local/share/look/clipboard_shelf.py"
install_file "$ROOT/look/shortcut_handoff.py" "$HOME/.local/share/look/shortcut_handoff.py"
install_file "$ROOT/look/notebook_markdown.py" "$HOME/.local/share/look/notebook_markdown.py"
install_file "$ROOT/look/command_help.py" "$HOME/.local/share/look/command_help.py"
install_file "$ROOT/look/command_picker.py" "$HOME/.local/share/look/command_picker.py"
install_file "$ROOT/look/web_desk.py" "$HOME/.local/share/look/web_desk.py"
install_file "$ROOT/look/transcription.py" "$HOME/.local/share/look/transcription.py"
install_file "$ROOT/look/docs/command_help.json" "$HOME/.local/share/look/docs/command_help.json"
install_file "$ROOT/look/notebook_core.py" "$HOME/.local/share/look/notebook_core.py"
install_file "$ROOT/look/weather_forecast.py" "$HOME/.local/share/look/weather_forecast.py"
install_file "$ROOT/look/latin.py" "$HOME/.local/share/look/latin.py"
install_file "$ROOT/look/latin_core.py" "$HOME/.local/share/look/latin_core.py"
install_file "$ROOT/look/latin_data.py" "$HOME/.local/share/look/latin_data.py"
install_file "$ROOT/look/latin_course.py" "$HOME/.local/share/look/latin_course.py"
install_file "$ROOT/look/wiki_online.py" "$HOME/.local/share/look/wiki_online.py"
install_file "$ROOT/look/wiki_inline.py" "$HOME/.local/share/look/wiki_inline.py"
install_file "$ROOT/look/wiki_images.py" "$HOME/.local/share/look/wiki_images.py"
install_file "$ROOT/look/wiki_links.py" "$HOME/.local/share/look/wiki_links.py"
install_file "$ROOT/look/words_desk.py" "$HOME/.local/share/look/words_desk.py"
install_file "$ROOT/look/words.py" "$HOME/.local/share/look/words.py"
install_file "$ROOT/look/wiki.py" "$HOME/.local/share/look/wiki.py"
install_file "$ROOT/look/book_audio.py" "$HOME/.local/share/look/book_audio.py"
install_file "$ROOT/look/book_cover.py" "$HOME/.local/share/look/book_cover.py"
install_file "$ROOT/look/book_preview.py" "$HOME/.local/share/look/book_preview.py"
install_file "$ROOT/look/book_speech.py" "$HOME/.local/share/look/book_speech.py"
install_file "$ROOT/look/book_reader.py" "$HOME/.local/share/look/book_reader.py"
install_file "$ROOT/look/book_native.py" "$HOME/.local/share/look/book_native.py"
install_file "$ROOT/look/book_pacing.py" "$HOME/.local/share/look/book_pacing.py"
install_file "$ROOT/look/print_core.py" "$HOME/.local/share/look/print_core.py"
install_file "$ROOT/look/print_mxw01.py" "$HOME/.local/share/look/print_mxw01.py"
install_file "$ROOT/look/print_destinations.py" "$HOME/.local/share/look/print_destinations.py"
install_file "$ROOT/look/print_details.py" "$HOME/.local/share/look/print_details.py"
install_file "$ROOT/look/print_desk.py" "$HOME/.local/share/look/print_desk.py"
install_file "$ROOT/look/print_completion.py" "$HOME/.local/share/look/print_completion.py"
install_file "$ROOT/look/museum_assistant.py" "$HOME/.local/share/look/museum_assistant.py"
install_file "$ROOT/look/museum_desk.py" "$HOME/.local/share/look/museum_desk.py"
install_file "$ROOT/look/museum_library.py" "$HOME/.local/share/look/museum_library.py"
install_file "$ROOT/look/museum_art.py" "$HOME/.local/share/look/museum_art.py"
install_file "$ROOT/look/museum_cache.py" "$HOME/.local/share/look/museum_cache.py"
install_file "$ROOT/look/museum_fullscreen.py" "$HOME/.local/share/look/museum_fullscreen.py"
install_file "$ROOT/look/radio_assistant.py" "$HOME/.local/share/look/radio_assistant.py"
install_file "$ROOT/look/receipt_desk.py" "$HOME/.local/share/look/receipt_desk.py"
install_file "$ROOT/look/fortune_assistant.py" "$HOME/.local/share/look/fortune_assistant.py"
install_file "$ROOT/look/photo_capture.py" "$HOME/.local/share/look/photo_capture.py"
install_file "$ROOT/look/qr_decoder.js" "$HOME/.local/share/look/qr_decoder.js"
install_file "$ROOT/look/qr_decoder.LICENSE" "$HOME/.local/share/look/qr_decoder.LICENSE"
install_file "$ROOT/look/photo_qr.js" "$HOME/.local/share/look/photo_qr.js"
install_file "$ROOT/look/theater_terminal.py" "$HOME/.local/share/look/theater_terminal.py"
install_file "$ROOT/look/theater_desk.py" "$HOME/.local/share/look/theater_desk.py"
install_file "$ROOT/look/fortune_deck.py" "$HOME/.local/share/look/fortune_deck.py"
install_file "$ROOT/look/print_design.py" "$HOME/.local/share/look/print_design.py"
echo "  Optional offline banner lettering and fortune rendering (pyfiglet + Pillow)"
run python3 "$HOME/.local/share/look/print_design.py" --setup || echo "  Lettering setup unavailable; run lk print setup later."
install_file "$ROOT/look/lounge.py" "$HOME/.local/share/look/lounge.py"
install_file "$ROOT/look/mixer.py" "$HOME/.local/share/look/mixer.py"
install_file "$ROOT/look/printing.py" "$HOME/.local/share/look/printing.py"
install_file "$ROOT/look/print_text_workflow.py" "$HOME/.local/share/look/print_text_workflow.py"
install_file "$ROOT/look/book_assistant.py" "$HOME/.local/share/look/book_assistant.py"
install_file "$ROOT/look/force_player.py" "$HOME/.local/share/look/force_player.py"
install_file "$ROOT/look/books.py" "$HOME/.local/share/look/books.py"
install_file "$ROOT/look/book_core.py" "$HOME/.local/share/look/book_core.py"
install_file "$ROOT/look/book_starter.py" "$HOME/.local/share/look/book_starter.py"
install_file "$ROOT/look/media_core.py" "$HOME/.local/share/look/media_core.py"
install_file "$ROOT/look/media_storage.py" "$HOME/.local/share/look/media_storage.py"
install_file "$ROOT/look/media_offline.py" "$HOME/.local/share/look/media_offline.py"
install_file "$ROOT/look/media_metadata.py" "$HOME/.local/share/look/media_metadata.py"
install_file "$ROOT/look/media_library_ui.py" "$HOME/.local/share/look/media_library_ui.py"
install_file "$ROOT/look/disc_import.py" "$HOME/.local/share/look/disc_import.py"
install_file "$ROOT/look/disc_metadata.py" "$HOME/.local/share/look/disc_metadata.py"
install_file "$ROOT/look/disc_ui.py" "$HOME/.local/share/look/disc_ui.py"
install_file "$ROOT/look/fabric_files.py" "$HOME/.local/share/look/fabric_files.py"
install_file "$ROOT/look/media_art.py" "$HOME/.local/share/look/media_art.py"
install_file "$ROOT/look/media_duration.py" "$HOME/.local/share/look/media_duration.py"
install_file "$ROOT/look/media_ui_work.py" "$HOME/.local/share/look/media_ui_work.py"
install_file "$ROOT/look/media_cover_lookup.py" "$HOME/.local/share/look/media_cover_lookup.py"
install_file "$ROOT/look/visualizer_settings.py" "$HOME/.local/share/look/visualizer_settings.py"
install_file "$ROOT/look/curtain_client.py" "$HOME/.local/share/look/curtain_client.py"
install_file "$ROOT/look/curtain_gui.py" "$HOME/.local/share/look/curtain_gui.py"
install_file "$ROOT/look/saver_text.py" "$HOME/.local/share/look/saver_text.py"
install_file "$ROOT/look/saver.py" "$HOME/.local/share/look/saver.py"
install_file "$ROOT/look/animation_tv.py" "$HOME/.local/share/look/animation_tv.py"
install_file "$ROOT/look/animation_gui.py" "$HOME/.local/share/look/animation_gui.py"
install_file "$ROOT/look/saver_gui.py" "$HOME/.local/share/look/saver_gui.py"
install_file "$ROOT/look/player_visuals.py" "$HOME/.local/share/look/player_visuals.py"
install_file "$ROOT/look/terminal_style.py" "$HOME/.local/share/look/terminal_style.py"
install_file "$ROOT/look/media_watch.py" "$HOME/.local/share/look/media_watch.py"
install_file "$ROOT/look/file_catalog.py" "$HOME/.local/share/look/file_catalog.py"
install_file "$ROOT/look/real_genius.py" "$HOME/.local/share/look/real_genius.py"
install_file "$ROOT/look/games.py" "$HOME/.local/share/look/games.py"
install_file "$ROOT/look/comfy_bootstrap.py" "$HOME/.local/share/look/comfy_bootstrap.py"
run chmod +x "$HOME/.local/share/look/look_ai.py" "$HOME/.local/share/look/comfy_bootstrap.py" "$HOME/.local/share/look/media_watch.py"
run mkdir -p "$HOME/.local/share/look/workflows"
install_file "$ROOT/look/workflows/sdxl-api.json" "$HOME/.local/share/look/workflows/sdxl-api.json"
run chmod +x "$HOME/.local/share/look/lk"
if ((!DRY)); then
  if ! verify_look_runtime "$HOME/.local/share/look/lk"; then
    echo "INSTALL ERROR: installed LOOK runtime does not import; dependency error is above" >&2
    exit 5
  fi
  ln -sfn "$HOME/.local/share/look/lk" "$HOME/.local/bin/lk"
  # Start the newly installed broker now. The shell hook remains a fallback.
  "$HOME/.local/share/look/lk" ai start >/dev/null 2>&1 || true
  # Reconcile an already-configured Ollama tailnet share into the native user
  # service manager. This is topology discovery, not a Linux assumption: LOOK
  # chooses systemd on Linux, launchd on macOS, and process fallback elsewhere.
  if command -v tailscale >/dev/null 2>&1 && tailscale serve status 2>/dev/null | grep -q ':11435'; then
    "$HOME/.local/share/look/lk" ollama share >/dev/null 2>&1 || true
  fi
fi

LOOK_ZSH_DIR="$HOME/.config/look"
LOOK_ZSH_FILE="$LOOK_ZSH_DIR/look.zsh"
LOOK_HOOK_START="# >>> LOOK Shell >>>"
LOOK_HOOK_END="# <<< LOOK Shell <<<"

run mkdir -p "$LOOK_ZSH_DIR"

if [[ -f "$HOME/.zshrc" ]]; then
  B="$HOME/.zshrc.backup.$(date +%Y%m%d-%H%M%S)"
  run cp "$HOME/.zshrc" "$B"
  ZSH_BACKUP="$B"
  echo "Backed up ~/.zshrc → $B"
fi

# LOOK owns this fragment; the user's ~/.zshrc remains theirs.
install_file "$ROOT/look/zshrc" "$LOOK_ZSH_FILE"
run mkdir -p "$LOOK_ZSH_DIR/completions"
install_file "$ROOT/look/completions/_lk" "$LOOK_ZSH_DIR/completions/_lk"
install_file "$ROOT/look/completions/_lo" "$LOOK_ZSH_DIR/completions/_lo"
install_file "$ROOT/look/completions/_lmk" "$LOOK_ZSH_DIR/completions/_lmk"

if ((!DRY)); then
  touch "$HOME/.zshrc"
  python3 - "$HOME/.zshrc" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
text = path.read_text() if path.exists() else ""
start = "# >>> LOOK Shell >>>"
end = "# <<< LOOK Shell <<<"

while start in text:
    a = text.find(start)
    b = text.find(end, a)
    if b < 0:
        text = text[:a].rstrip() + "\n"
        break
    b += len(end)
    left = text[:a].rstrip()
    right = text[b:].lstrip("\n")
    text = (left + "\n\n" if left else "") + right

hook = """# >>> LOOK Shell >>>
[[ -f "$HOME/.config/look/look.zsh" ]] && source "$HOME/.config/look/look.zsh"
# <<< LOOK Shell <<<
"""
text = text.rstrip()
if text:
    text += "\n\n"
text += hook
path.write_text(text)
PY
fi

[[ -f "$HOME/.zsh_secrets" ]] || run cp "$ROOT/look/zsh_secrets.example" "$HOME/.zsh_secrets"
run chmod 600 "$HOME/.zsh_secrets"

if ((!DRY)); then
  zsh -n "$LOOK_ZSH_FILE"
  zsh -n "$HOME/.zshrc"

  # Seed LO intelligence without overwriting local memory or learned craft.
  LOOK_STATE="$HOME/.local/share/look"
  run mkdir -p "$LOOK_STATE"
  [[ -f "$LOOK_STATE/core.md" ]] || run cp "$ROOT/look/core.md" "$LOOK_STATE/core.md"
  [[ -f "$LOOK_STATE/skills.md" ]] || run cp "$ROOT/look/skills.md" "$LOOK_STATE/skills.md"
  run mkdir -p "$LOOK_STATE/personalities"
  # Bundled personalities are release-owned instruction packs; user selection is stored separately.
  for personality in "$ROOT"/look/personalities/*.md; do
    [[ -f "$personality" ]] && run cp "$personality" "$LOOK_STATE/personalities/"
  done
  [[ -f "$LOOK_STATE/ollama_memory.json" ]] || run cp "$ROOT/look/memory.json" "$LOOK_STATE/ollama_memory.json"

  FUTURE_DIR="$HOME/.local/share/future-crash"
  run mkdir -p "$FUTURE_DIR"
  run cp "$ROOT/future-crash/future_crash.py" "$FUTURE_DIR/future_crash.py"
  install_file "$ROOT/future-crash/lo_worker.py" "$FUTURE_DIR/lo_worker.py"
run cp "$ROOT/future-crash/personality.md" "$FUTURE_DIR/personality.md"
  run cp "$ROOT/future-crash/future-crash" "$HOME/.local/bin/future-crash"
  run chmod +x "$HOME/.local/bin/future-crash"

  # Record only what this installer can prove it added. `lk uninstall` uses
  # this manifest so it never guesses that a pre-existing package belongs to LOOK.
  export LOOK_MANIFEST_PACKAGES="$(printf '%s\n' "${installed_packages[@]-}")"
  export LOOK_MANIFEST_DIRS="$(printf '%s\n' "${created_dirs[@]-}")"
  export LOOK_MANIFEST_ZSH_BACKUP="$ZSH_BACKUP"
  export LOOK_MANIFEST_BREW_BOOTSTRAPPED="$BREW_BOOTSTRAPPED"
  export FCL_RELEASE_VERSION="$PRODUCT_VERSION"
  export FCL_LOOK_VERSION="$LOOK_VERSION"
  export FCL_FUTURE_CRASH_VERSION="$FUTURE_CRASH_VERSION"
  python3 - <<'PY'
import json, os
from pathlib import Path

state = Path.home()/".local/share/look"
state.mkdir(parents=True, exist_ok=True)
old = {}
old_path = state/"install_manifest.json"
try:
    old = json.loads(old_path.read_text())
except Exception:
    old = {}

old_packages = old.get("packages") if isinstance(old.get("packages"), list) else []
old_dirs = old.get("created_dirs") if isinstance(old.get("created_dirs"), list) else []

manifest = {
    "product": "future-crash-look",
    "release": os.environ.get("FCL_RELEASE_VERSION", "3.1.0"),
    "components": {
        "look": os.environ.get("FCL_LOOK_VERSION", "4.31.0"),
        "future_crash": os.environ.get("FCL_FUTURE_CRASH_VERSION", "1.1.14"),
    },
    "packages": sorted(set(old_packages + [x for x in os.environ.get("LOOK_MANIFEST_PACKAGES","").splitlines() if x])),
    "created_dirs": sorted(set(old_dirs + [x for x in os.environ.get("LOOK_MANIFEST_DIRS","").splitlines() if x])),
    "zsh_backup": os.environ.get("LOOK_MANIFEST_ZSH_BACKUP","") or old.get("zsh_backup",""),
    "brew_bootstrapped": (os.environ.get("LOOK_MANIFEST_BREW_BOOTSTRAPPED","0") == "1") or bool(old.get("brew_bootstrapped", False)),
}
tmp = state/"install_manifest.json.tmp"
tmp.write_text(json.dumps(manifest, indent=2) + "\n")
tmp.chmod(0o600)
tmp.replace(state/"install_manifest.json")
PY

  # Optional reference terminal experience. Core remains independent.
  TERMINAL_OS="$(uname -s 2>/dev/null || echo unknown)"
  echo
  echo "TERMINAL EXPERIENCE"
  if [[ "$TERMINAL_OS" == "Darwin" ]]; then
    echo "  Recommended: Kitty · Zsh · Powerlevel10k · MesloLGS NF"
  else
    echo "  Recommended: Kitty · Zsh · Powerlevel10k · MesloLGS NF"
  fi
  echo "  Future Crash + LOOK works without these."
  echo
  if (( KITTY_CONFIG )) || ask "  Install/check recommended terminal components?" N; then
    if [[ "$TERMINAL_OS" == "Darwin" ]] && command -v brew >/dev/null 2>&1; then
      [[ -d "/Applications/kitty.app" || -d "$HOME/Applications/kitty.app" ]] \
        && echo "  ✓ Kitty" \
        || run brew install --cask kitty
      if system_profiler SPFontsDataType 2>/dev/null | grep -qi "MesloLGS"; then
        echo "  ✓ MesloLGS NF"
      else
        echo "  Installing MesloLGS NF…"
        if [[ "$DRY" == "1" ]]; then
          echo "  [dry-run] brew install --cask font-meslo-for-powerlevel10k"
        else
          brew install --cask font-meslo-for-powerlevel10k || echo "  Optional font install failed; continuing."
        fi
      fi
    elif [[ "$TERMINAL_OS" != "Darwin" ]]; then
      # Kitty and its raster helpers are independent dependencies. Do not skip
      # ImageMagick/Poppler merely because Kitty was already present.
      if command -v kitty >/dev/null 2>&1; then echo "  ✓ Kitty"; fi
      NEED_KITTY=0; NEED_IMAGE=0; NEED_PDF=0
      command -v kitty >/dev/null 2>&1 || NEED_KITTY=1
      { command -v magick >/dev/null 2>&1 || command -v convert >/dev/null 2>&1; } || NEED_IMAGE=1
      command -v pdftoppm >/dev/null 2>&1 || NEED_PDF=1
      if (( NEED_KITTY || NEED_IMAGE || NEED_PDF )); then
        if command -v apt-get >/dev/null 2>&1; then
          PKGS=(); (( NEED_KITTY )) && PKGS+=(kitty); (( NEED_IMAGE )) && PKGS+=(imagemagick); (( NEED_PDF )) && PKGS+=(poppler-utils)
          if [[ "$DRY" == "1" ]]; then echo "  [dry-run] sudo apt-get install -y ${PKGS[*]}"; else sudo apt-get install -y "${PKGS[@]}" || echo "  Optional terminal/preview helpers install failed; ASCII remains available."; fi
        elif command -v dnf >/dev/null 2>&1; then
          PKGS=(); (( NEED_KITTY )) && PKGS+=(kitty); (( NEED_IMAGE )) && PKGS+=(ImageMagick); (( NEED_PDF )) && PKGS+=(poppler-utils)
          if [[ "$DRY" == "1" ]]; then echo "  [dry-run] sudo dnf install -y ${PKGS[*]}"; else sudo dnf install -y "${PKGS[@]}" || echo "  Optional terminal/preview helpers install failed; ASCII remains available."; fi
        elif command -v pacman >/dev/null 2>&1; then
          PKGS=(); (( NEED_KITTY )) && PKGS+=(kitty); (( NEED_IMAGE )) && PKGS+=(imagemagick); (( NEED_PDF )) && PKGS+=(poppler)
          if [[ "$DRY" == "1" ]]; then echo "  [dry-run] sudo pacman -S --noconfirm ${PKGS[*]}"; else sudo pacman -S --noconfirm "${PKGS[@]}" || echo "  Optional terminal/preview helpers install failed; ASCII remains available."; fi
        else
          echo "  Optional Kitty/ImageMagick/Poppler components are incomplete; install them with your distribution's package manager."
        fi
      else
        echo "  ✓ Image preview helpers"
      fi

      # Optional MPRIS bridge for Spotify/VLC/browser media keys. This is an
      # edge capability: failure must never abort LOOK/Fabric installation.
      if command -v playerctl >/dev/null 2>&1; then
        echo "  ✓ playerctl · Linux system-media adapter"
      else
        echo "  playerctl not found · optional Linux system-media adapter"
        if command -v apt-get >/dev/null 2>&1; then
          [[ "$DRY" == "1" ]] && echo "  [dry-run] sudo apt-get install -y playerctl" || sudo apt-get install -y playerctl || echo "  Optional playerctl install failed; LOOK media remains available."
        elif command -v dnf >/dev/null 2>&1; then
          [[ "$DRY" == "1" ]] && echo "  [dry-run] sudo dnf install -y playerctl" || sudo dnf install -y playerctl || echo "  Optional playerctl install failed; LOOK media remains available."
        elif command -v pacman >/dev/null 2>&1; then
          [[ "$DRY" == "1" ]] && echo "  [dry-run] sudo pacman -S --noconfirm playerctl" || sudo pacman -S --noconfirm playerctl || echo "  Optional playerctl install failed; LOOK media remains available."
        else
          echo "  Install playerctl with your distribution package manager to control MPRIS players."
        fi
      fi
      if command -v fc-list >/dev/null 2>&1 && fc-list | grep -qi "MesloLGS"; then
        echo "  ✓ MesloLGS NF"
      else
        echo "  MesloLGS NF recommended; font installation left user-controlled on Linux."
      fi
    fi

    if [[ -d "${ZSH_CUSTOM:-$HOME/.oh-my-zsh/custom}/themes/powerlevel10k" \
       || -d "$HOME/powerlevel10k" || -d "$HOME/.powerlevel10k" ]]; then
      echo "  ✓ Powerlevel10k"
    else
      echo "  Powerlevel10k recommended; prompt configuration remains user-owned."
    fi
    echo "  Personal font/terminal overrides belong in kitty-local.conf."
  fi

  echo
  echo "LOOK + FUTURE CRASH installed."
  echo "  future-crash  # launch the workstation"
  echo "  rst           # same launch, after exec zsh"
  echo "  fcr           # short Future Crash launcher"
  echo "  lk            # LOOK shell"
  echo "  lo            # LOOK Ollama"
  echo "  lk settings   # configure AI / hosts / access"
  echo "  lk comfy discover   # optional: find an older ComfyUI install/models"
  echo "  lk schedule         # persistent delayed/recurring LO jobs"
  echo "  lk shortcuts  # inspect optional shell shortcut collisions/policy"
  echo
  echo "  1. exec zsh"
  echo "  2. lk doctor"
  echo "  3. future-crash"
  echo
  echo "Reference: lk help"
fi


# User-owned man page: no sudo, and harmless if the source is absent.
LOOK_MAN_SRC="$ROOT/look/lk.1"
LOOK_MAN_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/man/man1"
if [[ -f "$LOOK_MAN_SRC" ]]; then
  run mkdir -p "$LOOK_MAN_DIR"
  run cp "$LOOK_MAN_SRC" "$LOOK_MAN_DIR/lk.1"
fi


# Terminal configuration is explicitly selected and user-owned; runtime pushes
# never rewrite it. The helper backs up any previous profile before activation.
if (( KITTY_CONFIG )); then
  KITTY_ARGS=()
  if (( DRY )); then
    KITTY_ARGS+=(--dry-run)
    echo "[dry-run] would check/install Kitty with Homebrew cask on Mac or the distribution package manager on Linux"
  fi
  python3 "$ROOT/tools/configure_kitty.py" "${KITTY_ARGS[@]}"
fi
