#!/data/data/com.termux/files/usr/bin/bash
# One time: installs Java, creates your Android signing key, and stores it in GitHub secrets.
# KEEP the keystore file safe. If you lose it, nobody can ever update the app again.
set -e
command -v keytool >/dev/null || pkg install -y openjdk-17
D=~/authaly-signing; mkdir -p "$D"; chmod 700 "$D"
KS="$D/authaly-release.jks"; ALIAS=authaly
if [ -f "$KS" ]; then echo "Key already exists at $KS. Not replacing it."; else
  read -rsp "Choose a strong password (write it down): " PW; echo
  keytool -genkeypair -v -keystore "$KS" -alias $ALIAS -keyalg RSA -keysize 4096 -validity 10000 \
    -storepass "$PW" -keypass "$PW" -dname "CN=Authaly, O=Yalerima Technologies Limited, C=NG"
  echo "$PW" > "$D/password.txt"; chmod 600 "$D/password.txt"
fi
base64 -w0 "$KS" > "$D/keystore.base64"
echo; echo "Key folder: $D  (copy it to a safe place, NOT into git)"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  R=yalerimatechnologies-eng/AUTHALY-LEARN
  gh secret set ANDROID_KEYSTORE_BASE64 -R $R < "$D/keystore.base64"
  gh secret set ANDROID_KEYSTORE_PASSWORD -R $R < "$D/password.txt"
  gh secret set ANDROID_KEY_ALIAS -R $R -b "$ALIAS"
  echo "GitHub secrets saved."
else
  echo "Add three secrets by hand: GitHub repo > Settings > Secrets and variables > Actions > New secret"
  echo "  ANDROID_KEYSTORE_BASE64   = contents of $D/keystore.base64"
  echo "  ANDROID_KEYSTORE_PASSWORD = contents of $D/password.txt"
  echo "  ANDROID_KEY_ALIAS         = $ALIAS"
fi
