#!/usr/bin/env bash
# Run inside apps/web after "npx cap add android". Puts the Authaly logo on the phone home screen.
set -euo pipefail
SRC="public/brand/icon-512.png"
R=android/app/src/main/res
[ -f "$SRC" ] || { echo "Logo missing: $SRC"; exit 1; }
CONV=$(command -v magick || command -v convert) || { echo "ImageMagick missing"; exit 1; }
mk() { # name legacy_px foreground_px
  local d="$R/mipmap-$1"; mkdir -p "$d"
  local inner=$(( $2 * 86 / 100 ))
  # old style icon (Android 7): logo on white square
  "$CONV" "$SRC" -resize ${inner}x${inner} -background white -gravity center -extent $2x$2 "$d/ic_launcher.png"
  # round icon
  "$CONV" -size $2x$2 xc:none -fill white -draw "circle $(( $2 / 2 )),$(( $2 / 2 )) $(( $2 / 2 )),0" \
    \( "$d/ic_launcher.png" \) -compose SrcIn -composite "$d/ic_launcher_round.png"
  # new style adaptive icon foreground: logo inside the safe middle 62 percent
  local f=$(( $3 * 62 / 100 ))
  "$CONV" "$SRC" -resize ${f}x${f} -background none -gravity center -extent $3x$3 "$d/authaly_foreground.png"
}
mk mdpi 48 108; mk hdpi 72 162; mk xhdpi 96 216; mk xxhdpi 144 324; mk xxxhdpi 192 432
mkdir -p "$R/mipmap-anydpi-v26" "$R/values"
for n in ic_launcher ic_launcher_round; do
cat > "$R/mipmap-anydpi-v26/$n.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/authaly_icon_bg"/>
    <foreground android:drawable="@mipmap/authaly_foreground"/>
</adaptive-icon>
XML
done
cat > "$R/values/authaly_icon.xml" <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources><color name="authaly_icon_bg">#FFFFFF</color></resources>
XML
# remove default Capacitor adaptive layers that could clash
rm -f "$R"/drawable-v24/ic_launcher_foreground.xml
echo "Icons made from $SRC"
