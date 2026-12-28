#!/usr/bin/env bash
# 외부 라이브러리와 Gradle 없이 APK 를 만든다. 사용: KEY_FILE=… KEY_PASS=… android/build.sh <버전 번호> [--debug-mode]
set -euo pipefail
cd "$(dirname "$0")/.."
code=${1:?버전 번호가 필요합니다}; debug=${2:-}
sdk=${ANDROID_HOME:?}; jar=$sdk/platforms/android-35/android.jar
tools=$(ls -d "$sdk"/build-tools/3[5-9].* | grep -v rc | sort -V | tail -1)
out=android/build; rm -rf "$out"; mkdir -p "$out"/{www/www,res/drawable-nodpi,gen,classes,dex}
cp -r index.html manifest.webmanifest css js icons "$out/www/www/"
cp -r android/res/. "$out/res/"; cp icons/icon-512.png "$out/res/drawable-nodpi/icon.png"
"$tools/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$tools/aapt2" link -o "$out/base.apk" -I "$jar" --manifest android/AndroidManifest.xml -A "$out/www" --java "$out/gen" \
  --min-sdk-version 28 --target-sdk-version 34 --version-code "$code" --version-name "1.$code" $debug "$out/res.zip"
javac -encoding UTF-8 --release 11 -Xlint:all,-options,-deprecation,-classfile,-serial -classpath "$jar" -d "$out/classes" $(find android/src "$out/gen" -name '*.java')
"$tools/d8" --release --lib "$jar" --min-api 28 --output "$out/dex" $(find "$out/classes" -name '*.class')
(cd "$out/dex" && zip -q ../base.apk classes.dex)
"$tools/zipalign" -f -p 4 "$out/base.apk" "$out/lunch.apk"
"$tools/apksigner" sign --ks "$KEY_FILE" --ks-type PKCS12 --ks-pass env:KEY_PASS "$out/lunch.apk"
"$tools/apksigner" verify --print-certs "$out/lunch.apk" | grep SHA-256
if "$tools/aapt2" dump permissions "$out/lunch.apk" | grep -q INTERNET; then echo '인터넷 권한이 들어갔습니다' >&2; exit 1; fi
