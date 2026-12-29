#!/usr/bin/env bash
# 시험 전용 앱을 android/build/im.apk 로 만든다. android/build.sh 다음에 실행한다.
set -euo pipefail
cd "$(dirname "$0")/../.."
jar=$ANDROID_HOME/platforms/android-35/android.jar
tools=$(ls -d "$ANDROID_HOME"/build-tools/3[5-9].* | grep -v rc | sort -V | tail -1)
out=android/build/im; rm -rf "$out"; mkdir -p "$out"
"$tools/aapt2" link -o "$out/base.apk" -I "$jar" --manifest android/test-im/AndroidManifest.xml --min-sdk-version 28 --target-sdk-version 34
javac -encoding UTF-8 --release 11 -classpath "$jar" -d "$out/classes" android/test-im/Im.java
"$tools/d8" --release --lib "$jar" --min-api 28 --output "$out" $(find "$out/classes" -name '*.class')
(cd "$out" && zip -q base.apk classes.dex)
"$tools/zipalign" -f -p 4 "$out/base.apk" android/build/im.apk
"$tools/apksigner" sign --ks "$KEY_FILE" --ks-type PKCS12 --ks-pass env:KEY_PASS android/build/im.apk
