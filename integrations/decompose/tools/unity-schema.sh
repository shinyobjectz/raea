#!/usr/bin/env bash
# unity-schema.sh DATA_DIR OUT.json: MonoBehaviour schemas for a Unity player build whose files carry no TypeTrees
# (every release build). The layouts come from the game's own assemblies:
#   - Mono builds ship them (DATA_DIR/Managed/*.dll);
#   - IL2CPP builds keep them in Managed/Metadata/global-metadata.dat plus libil2cpp (lib/<abi>/libil2cpp.so on
#     Android, GameAssembly.dll on Windows), which Cpp2IL (MIT) turns into dummy assemblies, with the attribute
#     processors so [SerializeField] survives.
# monoschema (vendor/unity-rs/tools/monoschema, over AssetStudio, MIT) then writes the document
# MonoBehaviourSchemaRegistry reads. It runs one assembly at a time: one recursive type can overflow its stack, and
# that should cost one assembly, not the game.
#
# monoschema is built against AssetStudio with tools/patches/assetstudio-generic-fields.patch applied, so fields of
# generic serializable types (SerializableDictionary<string, Skin>: most games' skin and reward containers) lay out.
#
# Needs RAEA_CPP2IL (the Cpp2IL binary) for IL2CPP and RAEA_MONOSCHEMA (monoschema.dll).
set -euo pipefail

data=${1:?usage: unity-schema.sh DATA_DIR OUT.json}
out=${2:?usage: unity-schema.sh DATA_DIR OUT.json}
: "${RAEA_MONOSCHEMA:?set RAEA_MONOSCHEMA to monoschema.dll}"
work=$(mktemp -d "${TMPDIR:-/tmp}/unity-schema.XXXXXX")
trap 'rm -rf "$work"' EXIT

version=$(LC_ALL=C grep -aoE '[0-9]{4}\.[0-9]+\.[0-9]+[abfp][0-9]+' "$data/globalgamemanagers" "$data/data.unity3d" 2>/dev/null | head -1 | cut -d: -f2 || true)
[ -n "$version" ] || { echo "unity-schema: no Unity version found in $data" >&2; exit 1; }

dlls=$data/Managed
if [ -f "$data/Managed/Metadata/global-metadata.dat" ]; then
  : "${RAEA_CPP2IL:?set RAEA_CPP2IL to the Cpp2IL binary (IL2CPP build)}"
  root=$(cd "$data/../../.." 2>/dev/null && pwd || true)
  # a 64-bit build when the package has one, else whichever it ships (some carry only armeabi-v7a)
  bins=$(find "$root" "$data/.." -maxdepth 4 \( -name libil2cpp.so -o -name GameAssembly.dll -o -name GameAssembly.so \) 2>/dev/null || true)
  bin=$( { grep -m1 -E 'arm64|x86_64' <<<"$bins" || head -1 <<<"$bins"; } || true)
  [ -n "$bin" ] || { echo "unity-schema: IL2CPP metadata but no libil2cpp/GameAssembly near $data" >&2; exit 1; }
  dlls=$work/dummy
  "$RAEA_CPP2IL" --force-binary-path "$bin" --force-metadata-path "$data/Managed/Metadata/global-metadata.dat" \
    --force-unity-version "$version" --use-processor attributeanalyzer,attributeinjector \
    --output-as dummydll --output-to "$dlls" </dev/null >"$work/cpp2il.log" 2>&1 || {
    # the reason, not its stack (Cpp2IL cannot find a 32-bit ARM build's registrations at metadata v39: use the arm64 split)
    sed 's/\x1b\[[0-9;]*m//g' "$work/cpp2il.log" | grep -E 'Exception:|not able to be found' | head -3 >&2
    echo "unity-schema: Cpp2IL failed on $bin" >&2
    exit 1
  }
fi

n=0 failed=()
for dll in "$dlls"/*.dll; do
  name=$(basename "$dll" .dll)
  case $name in mscorlib | netstandard | System | System.* | Mono.* | __Generated) continue ;; esac
  if dotnet "$RAEA_MONOSCHEMA" "$dlls" "$version" "$work/part-$n.json" --assembly "$name" >"$work/part-$n.log" 2>&1; then
    n=$((n + 1))
  elif ! grep -q 'no serializable class' "$work/part-$n.log"; then
    failed+=("$name") # a crash (one recursive type overflows monoschema's stack), not an assembly with nothing to say
    rm -f "$work/part-$n.json"
  fi
done

# merge: one document, entries in assembly order
jq -s '{version: 1, entries: (map(.entries) | add // [])}' "$work"/part-*.json >"$out"
echo "unity-schema: $(jq '.entries | length' "$out") classes from $n assemblies (Unity $version) -> $out"
[ ${#failed[@]} -eq 0 ] || echo "unity-schema: monoschema crashed on ${failed[*]}" >&2
