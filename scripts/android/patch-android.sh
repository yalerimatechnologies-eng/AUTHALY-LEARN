#!/usr/bin/env bash
# Run inside apps/web after "npx cap add android". Sets version and permissions.
# Usage: patch-android.sh VERSION_NAME   (example 3.1 or 3.1.2)
set -euo pipefail
VN="$1"
IFS=. read -r MA MI PA <<<"$VN"; PA="${PA:-0}"
VC=$((MA*10000 + MI*100 + PA))
G=android/app/build.gradle
M=android/app/src/main/AndroidManifest.xml
sed -i "s/versionCode [0-9]*/versionCode $VC/; s/versionName \"[^\"]*\"/versionName \"$VN\"/" "$G"
grep -q "versionCode $VC" "$G" && grep -q "versionName \"$VN\"" "$G"
sed -i 's/minSdkVersion = [0-9]*/minSdkVersion = 24/' android/variables.gradle
for P in INTERNET RECORD_AUDIO CAMERA MODIFY_AUDIO_SETTINGS VIBRATE WAKE_LOCK POST_NOTIFICATIONS ACCESS_NETWORK_STATE; do
  grep -q "android.permission.$P\"" "$M" || sed -i "s#<application#<uses-permission android:name=\"android.permission.$P\" />\n    <application#" "$M"
done
# shrink code and resources for a smaller install
sed -i '0,/minifyEnabled false/s//minifyEnabled true\n            shrinkResources true/' "$G"
echo "$VC" > android/.version_code
echo "Patched: versionName=$VN versionCode=$VC"
