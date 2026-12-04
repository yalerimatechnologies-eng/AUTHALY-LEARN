#!/data/data/com.termux/files/usr/bin/env bash
set -e

echo "🎨 Starting Authaly Brand Asset Pipeline..."

LOGO_SOURCE=""
for candidate in \
  "$HOME/storage/downloads/autar.png" \
  "$HOME/storage/shared/Download/autar.png" \
  "/sdcard/Download/autar.png" \
  "/storage/emulated/0/Download/autar.png"; do
  if [ -f "$candidate" ]; then
    LOGO_SOURCE="$candidate"
    break
  fi
done

if [ -z "$LOGO_SOURCE" ]; then
  LOGO_SOURCE=$(find "$HOME/storage" /sdcard/Download -iname "autar.png" 2>/dev/null | head -n 1 || true)
fi

if [ -z "$LOGO_SOURCE" ] || [ ! -f "$LOGO_SOURCE" ]; then
  echo "❌ Error: Could not locate autar.png in Downloads folder."
  exit 1
fi

echo "📌 Using source logo: $LOGO_SOURCE"

WEB_PUBLIC="apps/web/public/brand"
WEB_ASSETS="apps/web/src/assets/brand"
MOBILE_ASSETS="apps/mobile/assets/brand"

mkdir -p "$WEB_PUBLIC" "$WEB_ASSETS" "$MOBILE_ASSETS"

# Copy clean original master
cp "$LOGO_SOURCE" "$WEB_ASSETS/autar-master.png"
cp "$LOGO_SOURCE" "$MOBILE_ASSETS/autar-master.png"

generate_square_asset() {
  local size=$1
  local output=$2
  magick "$LOGO_SOURCE" \
    -background none \
    -resize "${size}x${size}" \
    -gravity center \
    -extent "${size}x${size}" \
    -strip \
    "$output"
}

# High-density UI logo preserving exact proportions (max dimension 400px)
magick "$LOGO_SOURCE" -background none -resize "400x400>" -strip "$WEB_ASSETS/autar-logo.png"
cp "$WEB_ASSETS/autar-logo.png" "$WEB_PUBLIC/autar-logo.png"
cp "$WEB_ASSETS/autar-logo.png" "$MOBILE_ASSETS/autar-logo.png"

# Generate Launcher, PWA, and Favicon assets
generate_square_asset 512 "$WEB_PUBLIC/icon-512.png"
generate_square_asset 192 "$WEB_PUBLIC/icon-192.png"
generate_square_asset 180 "$WEB_PUBLIC/apple-touch-icon.png"
generate_square_asset 64  "$WEB_PUBLIC/favicon-64.png"
generate_square_asset 32  "$WEB_PUBLIC/favicon-32.png"

# Generate multi-resolution favicon.ico
magick "$WEB_PUBLIC/favicon-32.png" "$WEB_PUBLIC/favicon-64.png" "apps/web/public/favicon.ico"

# Copy launcher icons to mobile assets
cp "$WEB_PUBLIC/icon-512.png" "$MOBILE_ASSETS/icon.png"
cp "$WEB_PUBLIC/icon-512.png" "$MOBILE_ASSETS/adaptive-icon.png"

echo "✅ Brand assets successfully generated."
