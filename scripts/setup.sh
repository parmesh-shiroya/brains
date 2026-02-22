#!/bin/bash
set -e

echo "Setting up Brains..."

command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js required"; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "ERROR: GitHub CLI required. Install: brew install gh"; exit 1; }
command -v claude >/dev/null 2>&1 || { echo "ERROR: Claude Code required"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "ERROR: GitHub CLI not authenticated. Run: gh auth login"; exit 1; }

if ! command -v redis-server >/dev/null 2>&1; then
  echo "Installing Redis..."
  brew install redis
fi

if ! redis-cli ping >/dev/null 2>&1; then
  echo "Starting Redis..."
  brew services start redis
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Installing pm2..."
  npm install -g pm2
fi

echo "Installing dependencies..."
npm install

echo "Building..."
npm run build

mkdir -p ~/.brains/logs

echo "Setting up pm2 auto-start..."
pm2 startup

echo "Linking CLI..."
npm link

echo ""
echo "Brains setup complete!"
echo ""
echo "Next steps:"
echo "  1. Create config:  brains project add --name=myproject --repo=github.com/you/repo --path=/path/to/repo"
echo "  2. Edit config:    brains config edit"
echo "  3. Start:          brains start"
echo "  4. Check status:   brains status"
