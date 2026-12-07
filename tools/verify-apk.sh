#!/usr/bin/env bash
# Статические проверки готового APK (docs/PROMPT.md, 17.5; docs/FACTS.md, раздел 10):
#   подпись схемами v2 и v3, отпечаток сертификата (и сверка с android/release-cert.sha256, если файл есть);
#   выравнивание (zipalign -c -P 16 -v 4); пакет, версия, minSdk 26, targetSdk 37, название, не debuggable;
#   allowBackup=false, usesCleartextTraffic=false, правила переноса данных; разрешения ровно по утверждённому списку;
#   веб-сборка нужного режима и capacitor.config.json внутри; классы плагинов на месте после R8; размер ≤ 8 МБ.
# Запуск: tools/verify-apk.sh <apk> <demo|work> [--allow-unsigned]
#   --allow-unsigned — только для сборки без ключа (CI): подпись не требуется, остальные проверки те же.
# Нужны: ANDROID_HOME (build-tools 37.0.0 или новее: apksigner, zipalign, aapt2, dexdump), unzip, node.
set -uo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
APP="$ROOT/packages/app"
MAX_BYTES=$((8 * 1024 * 1024)) # 8 МБ, 1 МБ = 1024 × 1024 байт
MIN_SDK=26
TARGET_SDK=37

usage() {
  echo "Запуск: tools/verify-apk.sh <apk> <demo|work> [--allow-unsigned]" >&2
  exit 2
}
[ $# -ge 2 ] && [ $# -le 3 ] || usage
APK=$1
FLAVOR=$2
ALLOW_UNSIGNED=0
if [ $# -eq 3 ]; then
  [ "$3" = "--allow-unsigned" ] || usage
  ALLOW_UNSIGNED=1
fi
case "$FLAVOR" in
  demo) PACKAGE=app.kktreis.demo; LABEL_KEY=demoName ;;
  work) PACKAGE=app.kktreis; LABEL_KEY=name ;;
  *) usage ;;
esac
[ -f "$APK" ] || { echo "Нет файла $APK" >&2; exit 2; }

SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
[ -n "$SDK" ] || { echo "Не задан ANDROID_HOME (или ANDROID_SDK_ROOT)." >&2; exit 2; }
BT="$SDK/build-tools/37.0.0"
if [ ! -x "$BT/aapt2" ]; then
  BT=$(find "$SDK/build-tools" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort -V | tail -n 1)
fi
for tool in apksigner zipalign aapt2 dexdump; do
  [ -x "$BT/$tool" ] || { echo "Нет $tool в ${BT:-$SDK/build-tools} (нужны build-tools 37.0.0)." >&2; exit 2; }
done
command -v unzip >/dev/null || { echo "Нет unzip." >&2; exit 2; }
command -v node >/dev/null || { echo "Нет node." >&2; exit 2; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

FAILS=()
fail() { FAILS+=("$1"); echo "  ОШИБКА: $1"; }
ok() { echo "  ок: $1"; }
# Java печатает «Picked up JAVA_TOOL_OPTIONS…» в stderr каждой программы — убрать перед разбором.
drop_java_noise() { grep -v '^Picked up ' || true; }
json_field() { node -e 'const v = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]]; if (v === undefined) process.exit(1); console.log(v);' "$1" "$2"; }

EXPECTED_VERSION_NAME=$(json_field "$APP/version.json" versionName) || { echo "Нет versionName в packages/app/version.json" >&2; exit 2; }
EXPECTED_VERSION_CODE=$(json_field "$APP/version.json" versionCode) || { echo "Нет versionCode в packages/app/version.json" >&2; exit 2; }
EXPECTED_LABEL=$(json_field "$APP/brand.json" "$LABEL_KEY") || { echo "Нет $LABEL_KEY в packages/app/brand.json" >&2; exit 2; }
APPROVED_LIST="$APP/android/permissions-$FLAVOR.txt"
CERT_PIN_FILE="$APP/android/release-cert.sha256"

echo "Проверка APK: $APK (сборка $FLAVOR, build-tools $(basename "$BT"))"

# --- размер ---------------------------------------------------------------------------------------------
BYTES=$(wc -c < "$APK" | tr -d ' ')
SIZE_MB=$(awk -v b="$BYTES" 'BEGIN { printf "%.2f", b / 1048576 }')
if [ "$BYTES" -le "$MAX_BYTES" ]; then ok "размер $BYTES байт ($SIZE_MB МБ) ≤ 8 МБ"; else fail "размер $BYTES байт ($SIZE_MB МБ) больше 8 МБ"; fi

# --- подпись --------------------------------------------------------------------------------------------
SIGNED=no
CERT_SHA256=
SCHEMES=() # схемы, которыми apksigner действительно проверил подпись: v1, v2, v3, v3.1, v4
has_scheme() { local s; for s in ${SCHEMES[@]+"${SCHEMES[@]}"}; do [ "$s" = "$1" ] && return 0; done; return 1; }
SIGN_OUT=$("$BT/apksigner" verify --verbose --print-certs "$APK" 2>&1)
SIGN_RC=$?
SIGN_OUT=$(printf '%s\n' "$SIGN_OUT" | drop_java_noise)
if [ $SIGN_RC -eq 0 ]; then
  SIGNED=yes
  # строки вида «Verified using v3 scheme (APK Signature Scheme v3): true»
  while IFS= read -r scheme; do
    [ -n "$scheme" ] && SCHEMES+=("$scheme")
  done < <(sed -n 's/^Verified using \(v[0-9.]*\) scheme (.*): true$/\1/p' <<<"$SIGN_OUT")
  has_scheme v2 && ok "подпись v2" || fail "нет подписи схемы v2"
  has_scheme v3 && ok "подпись v3" || fail "нет подписи схемы v3"
  grep -qxF 'Number of signers: 1' <<<"$SIGN_OUT" || fail "подписантов должно быть ровно один"
  DIGESTS=$(sed -n 's/.*certificate SHA-256 digest: \([0-9a-f]\{64\}\)$/\1/p' <<<"$SIGN_OUT" | sort -u)
  if [ "$(grep -c . <<<"$DIGESTS")" -eq 1 ]; then
    CERT_SHA256=$DIGESTS
    ok "отпечаток сертификата SHA-256: $CERT_SHA256"
  else
    fail "не удалось однозначно прочитать отпечаток сертификата"
  fi
  if [ -f "$CERT_PIN_FILE" ]; then
    PIN=$(grep -v '^[[:space:]]*#' "$CERT_PIN_FILE" | tr -d ' :\t\r\n' | tr 'A-F' 'a-f')
    if [ -n "$CERT_SHA256" ] && [ "$PIN" = "$CERT_SHA256" ]; then
      ok "отпечаток совпадает с android/release-cert.sha256"
    else
      fail "отпечаток не совпадает с android/release-cert.sha256 (ожидался ${PIN:-пустой файл}): APK подписан другим ключом"
    fi
  else
    echo "  внимание: android/release-cert.sha256 нет — отпечаток ключа не закреплён, сверять не с чем"
  fi
elif [ $ALLOW_UNSIGNED -eq 1 ] && ! LC_ALL=C grep -qaF 'APK Sig Block 42' "$APK" &&
  ! unzip -Z1 "$APK" | grep -qE '^META-INF/[^/]+\.(SF|RSA|DSA|EC)$'; then
  # Разрешён только APK совсем без подписи; испорченная подпись — ошибка и с --allow-unsigned.
  echo "  внимание: APK НЕ ПОДПИСАН (разрешено --allow-unsigned): $(grep -m1 '^ERROR' <<<"$SIGN_OUT")"
else
  fail "подпись не прошла проверку apksigner:"
  printf '%s\n' "$SIGN_OUT" | sed 's/^/      /'
fi

# --- выравнивание ---------------------------------------------------------------------------------------
ALIGN_OUT=$("$BT/zipalign" -c -P 16 -v 4 "$APK" 2>&1)
if [ $? -eq 0 ] && grep -qF 'Verification successful' <<<"$ALIGN_OUT"; then
  ok "выравнивание (zipalign -c -P 16 -v 4)"
else
  fail "выравнивание не прошло проверку zipalign:"
  grep -v ' (OK' <<<"$ALIGN_OUT" | tail -n 20 | sed 's/^/      /'
fi

# --- манифест: пакет, версии, название ------------------------------------------------------------------
BADGING=$("$BT/aapt2" dump badging "$APK" 2>&1) || fail "aapt2 dump badging завершился с ошибкой"
PKG_LINE=$(grep -m1 '^package: ' <<<"$BADGING")
ACTUAL_PACKAGE=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" <<<"$PKG_LINE")
ACTUAL_CODE=$(sed -n "s/.* versionCode='\([^']*\)'.*/\1/p" <<<"$PKG_LINE")
ACTUAL_NAME=$(sed -n "s/.* versionName='\([^']*\)'.*/\1/p" <<<"$PKG_LINE")
[ "$ACTUAL_PACKAGE" = "$PACKAGE" ] && ok "пакет $ACTUAL_PACKAGE" || fail "пакет «$ACTUAL_PACKAGE», ожидался $PACKAGE"
[ "$ACTUAL_CODE" = "$EXPECTED_VERSION_CODE" ] && ok "versionCode $ACTUAL_CODE" || fail "versionCode «$ACTUAL_CODE», в version.json $EXPECTED_VERSION_CODE"
[ "$ACTUAL_NAME" = "$EXPECTED_VERSION_NAME" ] && ok "versionName $ACTUAL_NAME" || fail "versionName «$ACTUAL_NAME», в version.json $EXPECTED_VERSION_NAME"
grep -qxF "minSdkVersion:'$MIN_SDK'" <<<"$BADGING" && ok "minSdk $MIN_SDK" || fail "minSdk не $MIN_SDK: $(grep -m1 'minSdkVersion' <<<"$BADGING")"
grep -qxF "targetSdkVersion:'$TARGET_SDK'" <<<"$BADGING" && ok "targetSdk $TARGET_SDK" || fail "targetSdk не $TARGET_SDK: $(grep -m1 'targetSdkVersion' <<<"$BADGING")"
grep -qxF "application-label:'$EXPECTED_LABEL'" <<<"$BADGING" && ok "название «$EXPECTED_LABEL»" || fail "название не «$EXPECTED_LABEL»: $(grep -m1 '^application-label:' <<<"$BADGING")"
grep -qF "launchable-activity: name='app.kktreis.MainActivity'" <<<"$BADGING" && ok "запускаемая активность app.kktreis.MainActivity" || fail "нет запускаемой активности app.kktreis.MainActivity"
grep -q '^application-debuggable' <<<"$BADGING" && fail "APK собран с debuggable=true" || ok "не debuggable"

# --- манифест: резервные копии и открытый HTTP ----------------------------------------------------------
XMLTREE=$("$BT/aapt2" dump xmltree --file AndroidManifest.xml "$APK" 2>&1) || fail "aapt2 dump xmltree завершился с ошибкой"
manifest_attr() { sed -n "s/^ *A: http:\/\/schemas.android.com\/apk\/res\/android:$1([^)]*)=\(.*\)$/\1/p" <<<"$XMLTREE" | head -n 1; }
[ "$(manifest_attr allowBackup)" = "false" ] && ok "allowBackup=false" || fail "allowBackup не false"
[ "$(manifest_attr usesCleartextTraffic)" = "false" ] && ok "usesCleartextTraffic=false" || fail "usesCleartextTraffic не false (открытый HTTP)"
[ -n "$(manifest_attr dataExtractionRules)" ] && ok "dataExtractionRules задан (перенос данных на другой телефон запрещён)" || fail "нет dataExtractionRules"

# --- разрешения -----------------------------------------------------------------------------------------
ACTUAL_PERMISSIONS=$(sed -n "s/^uses-permission\(-sdk-23\)\{0,1\}: name='\([^']*\)'.*/\2/p" <<<"$BADGING" | sort -u)
if [ -f "$APPROVED_LIST" ]; then
  APPROVED=$(sed -e 's/#.*//' -e 's/[[:space:]]*$//' -e 's/^[[:space:]]*//' "$APPROVED_LIST" | grep -v '^$' | sort -u)
  EXTRA=$(comm -13 <(printf '%s\n' "$APPROVED") <(printf '%s\n' "$ACTUAL_PERMISSIONS") | grep -v '^$' || true)
  MISSING=$(comm -23 <(printf '%s\n' "$APPROVED") <(printf '%s\n' "$ACTUAL_PERMISSIONS") | grep -v '^$' || true)
  if [ -z "$EXTRA" ] && [ -z "$MISSING" ]; then
    ok "разрешения совпадают с android/permissions-$FLAVOR.txt ($(grep -c . <<<"$ACTUAL_PERMISSIONS") шт.)"
  else
    [ -n "$EXTRA" ] && fail "разрешения не из списка android/permissions-$FLAVOR.txt: $(tr '\n' ' ' <<<"$EXTRA")"
    [ -n "$MISSING" ] && fail "в APK нет разрешений из списка android/permissions-$FLAVOR.txt: $(tr '\n' ' ' <<<"$MISSING")"
  fi
else
  fail "нет утверждённого списка android/permissions-$FLAVOR.txt"
fi

# --- содержимое: веб-сборка и конфигурация --------------------------------------------------------------
ENTRIES=$(unzip -Z1 "$APK")
for entry in assets/public/index.html assets/capacitor.config.json assets/capacitor.plugins.json; do
  grep -qxF "$entry" <<<"$ENTRIES" && ok "$entry внутри" || fail "нет $entry"
done
unzip -q -o "$APK" 'assets/public/index.html' 'assets/capacitor.config.json' 'assets/capacitor.plugins.json' 'classes*.dex' -d "$WORK" 2>/dev/null
printf '%s\n' "$ENTRIES" > "$WORK/entries.txt"
CONTENT_OUT=$(node - "$WORK" "$FLAVOR" "$EXPECTED_VERSION_NAME" 2>&1 <<'EOF'
const fs = require('node:fs');
const path = require('node:path');
const [dir, flavor, versionName] = process.argv.slice(2);
const entries = new Set(fs.readFileSync(path.join(dir, 'entries.txt'), 'utf8').split('\n'));
const read = (p) => { try { return fs.readFileSync(path.join(dir, p), 'utf8'); } catch { return null; } };
const report = (good, text) => console.log(`${good ? 'ok' : 'fail'}\t${text}`);

const html = read('assets/public/index.html');
if (html !== null) {
  const meta = (name) => new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(html)?.[1];
  report(meta('tobol-mode') === flavor, `веб-сборка режима «${meta('tobol-mode') ?? '?'}» (нужен «${flavor}»)`);
  report(meta('tobol-version') === versionName, `версия веб-сборки «${meta('tobol-version') ?? '?'}» (в version.json «${versionName}»)`);
  const scripts = [...html.matchAll(/<script[^>]*\ssrc="\/([^"]+)"/g)].map((m) => m[1]);
  const missing = scripts.filter((s) => !entries.has(`assets/public/${s}`));
  report(scripts.length > 0 && missing.length === 0, `скрипты первого экрана внутри APK (${scripts.join(', ') || 'нет ни одного'})${missing.length ? `; нет: ${missing.join(', ')}` : ''}`);
}

const configText = read('assets/capacitor.config.json');
if (configText !== null) {
  const config = JSON.parse(configText);
  report(config.android?.webContentsDebuggingEnabled === false, 'отладка WebView выключена (android.webContentsDebuggingEnabled: false)');
  report(config.server?.url === undefined, `нет server.url (адреса живой перезагрузки)${config.server?.url ? `: ${config.server.url}` : ''}`);
  report(config.server?.androidScheme === 'https' && config.server?.cleartext !== true, 'схема https, без открытого HTTP (server.androidScheme, server.cleartext)');
  report(config.plugins?.CapacitorHttp?.enabled !== true, 'CapacitorHttp не включён');
}

// Capacitor загружает плагины по именам классов из capacitor.plugins.json: после R8 они должны быть на месте.
const pluginsText = read('assets/capacitor.plugins.json');
if (pluginsText !== null) {
  const plugins = JSON.parse(pluginsText);
  fs.writeFileSync(path.join(dir, 'expected-classes.txt'), plugins.map((p) => p.classpath).join('\n') + '\n');
  console.log(`plugins\t${plugins.length}`);
}
EOF
)
while IFS=$'\t' read -r status text; do
  case "$status" in
    ok) ok "$text" ;;
    fail) fail "$text" ;;
    plugins) PLUGIN_COUNT=$text ;;
    *) [ -n "$status$text" ] && fail "проверка содержимого: $status $text" ;;
  esac
done <<<"$CONTENT_OUT"

# --- классы после R8 ------------------------------------------------------------------------------------
shopt -s nullglob
DEX_FILES=("$WORK"/classes*.dex)
shopt -u nullglob
if [ ${#DEX_FILES[@]} -eq 0 ]; then
  fail "в APK нет classes*.dex"
else
  "$BT/dexdump" "${DEX_FILES[@]}" 2>/dev/null | sed -n "s/^ *Class descriptor *: 'L\(.*\);'$/\1/p" | tr '/' '.' | sort -u > "$WORK/classes.txt"
  echo "app.kktreis.MainActivity" >> "$WORK/expected-classes.txt"
  MISSING_CLASSES=$(grep -v '^$' "$WORK/expected-classes.txt" | sort -u | comm -23 - "$WORK/classes.txt")
  if [ -z "$MISSING_CLASSES" ]; then
    ok "классы плагинов после R8 на месте (${PLUGIN_COUNT:-?} плагинов и MainActivity; всего классов $(wc -l < "$WORK/classes.txt" | tr -d ' '))"
  else
    fail "после R8 нет классов: $(tr '\n' ' ' <<<"$MISSING_CLASSES")"
  fi
fi

# --- итог -----------------------------------------------------------------------------------------------
if [ "$SIGNED" = yes ]; then
  # Только схемы, которые проверил apksigner (нужны v2 и v3; чего-то нет — выше ОШИБКА).
  SIGN_SUMMARY="$(IFS=+; echo "${SCHEMES[*]:-ни одной схемы}"), SHA-256 ${CERT_SHA256:-не прочитан}"
else
  SIGN_SUMMARY='НЕТ'
fi
echo
echo "Сводка: $PACKAGE $ACTUAL_NAME (versionCode $ACTUAL_CODE), $BYTES байт ($SIZE_MB МБ), подпись: $SIGN_SUMMARY"
echo "Разрешения ($FLAVOR):"
sed 's/^/  /' <<<"$ACTUAL_PERMISSIONS"
if [ ${#FAILS[@]} -gt 0 ]; then
  echo
  echo "APK не прошёл проверку: ${#FAILS[@]} ошибок." >&2
  exit 1
fi
if [ "$SIGNED" = yes ]; then
  echo "APK прошёл все проверки."
else
  echo "APK прошёл все проверки, кроме подписи: он НЕ ПОДПИСАН и на телефон не установится."
fi
