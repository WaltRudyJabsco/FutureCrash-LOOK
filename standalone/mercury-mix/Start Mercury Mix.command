#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  printf 'Mercury Mix needs Python 3. Install it from python.org, then try again.\n'
  read -r answer
  exit 1
fi
python3 serve.py
