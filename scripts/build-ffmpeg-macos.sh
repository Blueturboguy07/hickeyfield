#!/usr/bin/env bash
#
# Builds the FFmpeg that Hickeyfield ships for macOS (arm64) from the official sources, with the
# fewest libraries the app needs: libx264 (software H.264), FreeType + HarfBuzz + fontconfig
# (drawtext, the captions). It runs on a GitHub macOS runner (.github/workflows/ffmpeg-macos.yml).
#
# Output in $1 (default dist-ffmpeg/):
#   ffmpeg-<v>-macos-arm64.zip           the binary, as `ffmpeg`
#   ffmpeg-<v>-macos-arm64-sources.tar   the complete corresponding source and this script (GPL)
#   BUILD.txt                            checksums and the configure line
# The release asset is what scripts/fetch-ffmpeg.sh downloads and pins.
set -euo pipefail

FFMPEG_V=8.1
FREETYPE_V=2.14.1
HARFBUZZ_V=12.3.0
EXPAT_V=2.7.3
FONTCONFIG_V=2.17.1
X264_COMMIT=b35605ace3ddf7c1a5d67a2eb553f034aef41d55

SCRIPT="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
OUT="${1:-dist-ffmpeg}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
# The prefix is compiled into the binary as the place of fontconfig's configuration. Only root can
# make a folder in /opt on a user's Mac, so nobody else can put a configuration there.
PREFIX=/opt/hickeyfield-ffmpeg
sudo mkdir -p "$PREFIX"
sudo chown "$(id -un)" "$PREFIX"
WORK="$(mktemp -d)"
SRC="$WORK/sources"
mkdir -p "$SRC"

export MACOSX_DEPLOYMENT_TARGET=13.0
# Only our own libraries: nothing of Homebrew may get into the binary.
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_PATH=""
JOBS="$(sysctl -n hw.ncpu)"

get() { # file sha256 url
  curl --fail --location --retry 5 --retry-all-errors --silent --show-error -o "$SRC/$1" "$3"
  echo "$2  $SRC/$1" | shasum -a 256 -c -
  tar -xf "$SRC/$1" -C "$WORK"
}
get "ffmpeg-$FFMPEG_V.tar.xz" b072aed6871998cce9b36e7774033105ca29e33632be5b6347f3206898e0756a \
  "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_V.tar.xz"
get "freetype-$FREETYPE_V.tar.xz" 32427e8c471ac095853212a37aef816c60b42052d4d9e48230bab3bdf2936ccc \
  "https://download.savannah.gnu.org/releases/freetype/freetype-$FREETYPE_V.tar.xz"
get "harfbuzz-$HARFBUZZ_V.tar.xz" 8660ebd3c27d9407fc8433b5d172bafba5f0317cb0bb4339f28e5370c93d42b7 \
  "https://github.com/harfbuzz/harfbuzz/releases/download/$HARFBUZZ_V/harfbuzz-$HARFBUZZ_V.tar.xz"
get "expat-$EXPAT_V.tar.xz" 71df8f40706a7bb0a80a5367079ea75d91da4f8c65c58ec59bcdfbf7decdab9f \
  "https://github.com/libexpat/libexpat/releases/download/R_${EXPAT_V//./_}/expat-$EXPAT_V.tar.xz"
get "fontconfig-$FONTCONFIG_V.tar.xz" 9f5cae93f4fffc1fbc05ae99cdfc708cd60dfd6612ffc0512827025c026fa541 \
  "https://gitlab.freedesktop.org/api/v4/projects/890/packages/generic/fontconfig/$FONTCONFIG_V/fontconfig-$FONTCONFIG_V.tar.xz"

# x264 has no release tarballs: the commit id is the checksum.
git init -q "$WORK/x264"
git -C "$WORK/x264" fetch -q --depth 1 https://code.videolan.org/videolan/x264.git "$X264_COMMIT"
git -C "$WORK/x264" checkout -q "$X264_COMMIT"
git -C "$WORK/x264" archive --prefix=x264/ "$X264_COMMIT" | gzip -n > "$SRC/x264-${X264_COMMIT:0:12}.tar.gz"

(cd "$WORK/x264" && ./configure --prefix="$PREFIX" --enable-static --enable-pic --disable-cli \
  && make -j"$JOBS" && make install)
(cd "$WORK/expat-$EXPAT_V" && ./configure --prefix="$PREFIX" --enable-static --disable-shared \
  --without-docbook --without-examples --without-tests && make -j"$JOBS" && make install)
(cd "$WORK/freetype-$FREETYPE_V" && ./configure --prefix="$PREFIX" --enable-static --disable-shared \
  --with-harfbuzz=no --with-png=no --with-brotli=no --with-bzip2=no && make -j"$JOBS" && make install)
meson setup "$WORK/harfbuzz-build" "$WORK/harfbuzz-$HARFBUZZ_V" --prefix="$PREFIX" --libdir=lib \
  --buildtype=release --default-library=static --wrap-mode=nofallback -Dauto_features=disabled \
  -Dfreetype=enabled
ninja -C "$WORK/harfbuzz-build" install
meson setup "$WORK/fontconfig-build" "$WORK/fontconfig-$FONTCONFIG_V" --prefix="$PREFIX" --libdir=lib \
  --buildtype=release --default-library=static --wrap-mode=nofallback \
  -Ddoc=disabled -Dtests=disabled -Dtools=disabled -Dnls=disabled -Dcache-build=disabled
ninja -C "$WORK/fontconfig-build" install

CONFIGURE=(
  --prefix="$PREFIX" --arch=arm64 --cc=clang --cxx=clang++
  --enable-gpl --enable-libx264 --enable-libfreetype --enable-libharfbuzz --enable-libfontconfig
  --disable-autodetect --enable-pthreads --enable-zlib --enable-videotoolbox --enable-audiotoolbox
  --enable-securetransport --disable-shared --enable-static --disable-doc --disable-ffplay
  --pkg-config-flags=--static --extra-cflags="-I$PREFIX/include" --extra-ldflags="-L$PREFIX/lib"
  --extra-libs=-lc++
)
(cd "$WORK/ffmpeg-$FFMPEG_V" && ./configure "${CONFIGURE[@]}" && make -j"$JOBS" && make install)

# The fonts of this build machine's configuration must not be needed: a user's Mac has none.
rm -rf "$PREFIX/etc"

BIN="$PREFIX/bin/ffmpeg"
if otool -L "$BIN" | tail -n +2 | grep -v -E '^\s(/System/Library/|/usr/lib/)'; then
  echo "FAIL  the binary needs a library that a user's Mac does not have" >&2
  exit 1
fi

# The licence texts of the libraries travel with the sources.
NAME="ffmpeg-$FFMPEG_V-macos-arm64"
cp "$BIN" "$WORK/ffmpeg"
(cd "$WORK" && zip -q -X "$OUT/$NAME.zip" ffmpeg)
cp "$SCRIPT" "$SRC/build-ffmpeg-macos.sh"
"$BIN" -hide_banner -version > "$SRC/configure.txt"
tar -cf "$OUT/$NAME-sources.tar" -C "$SRC" .
cp "$BIN" "$PREFIX/bin/ffprobe" "$OUT/"
{
  echo "ARCHIVE_SHA=$(shasum -a 256 "$OUT/$NAME.zip" | cut -d' ' -f1)"
  echo "BINARY_SHA=$(shasum -a 256 "$WORK/ffmpeg" | cut -d' ' -f1)"
  echo "SOURCES_SHA=$(shasum -a 256 "$OUT/$NAME-sources.tar" | cut -d' ' -f1)"
  cat "$SRC/configure.txt"
} | tee "$OUT/BUILD.txt"
