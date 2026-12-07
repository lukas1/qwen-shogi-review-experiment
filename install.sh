#!/bin/sh
# Install the shogi kifu review skill into ~/.agents/skills/ as a symlink.
# Usage: ./install.sh [skills-dir]   (default: ~/.agents/skills)
set -e
SRC=$(cd "$(dirname "$0")" && pwd)
SKILLS_DIR=${1:-"$HOME/.agents/skills"}
NAME=$(basename "$SRC")
DEST="$SKILLS_DIR/$NAME"

mkdir -p "$SKILLS_DIR"
if [ -e "$DEST" ] || [ -L "$DEST" ]; then
  echo "already installed: $DEST"
  echo "remove it first to reinstall: rm '$DEST'"
  exit 0
fi
ln -s "$SRC" "$DEST"
echo "installed skill: $DEST -> $SRC"
echo "restart your agent (or /reload) to pick it up"
