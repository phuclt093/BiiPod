#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DEFAULT_VER="$(tr -d '[:space:]' < "$ROOT_DIR/DESKTOP_VERSION" 2>/dev/null || echo 1.2.0)"
VERSION="${BIIPOD_VERSION:-$DEFAULT_VER}"
ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"
PKG_NAME="biipod_${VERSION}_${ARCH}"
STAGE="$ROOT_DIR/build/deb-stage/$PKG_NAME"
OUT_DIR="$ROOT_DIR/dist"
OUT_DEB="$OUT_DIR/${PKG_NAME}.deb"

echo "==> Đóng gói BiiPod Desktop Linux ($PKG_NAME)..."
rm -rf "$STAGE"
mkdir -p \
  "$STAGE/DEBIAN" \
  "$STAGE/usr/share/biipod" \
  "$STAGE/usr/bin" \
  "$STAGE/usr/share/applications" \
  "$STAGE/usr/share/icons/hicolor/scalable/apps" \
  "$OUT_DIR"

cp "$ROOT_DIR/desktop/linux/biipod_desktop.py" "$STAGE/usr/share/biipod/biipod_desktop.py"
chmod 755 "$STAGE/usr/share/biipod/biipod_desktop.py"
printf '%s\n' "${VERSION}" > "$STAGE/usr/share/biipod/DESKTOP_VERSION"
cp "$ROOT_DIR/site/icon.svg" "$STAGE/usr/share/icons/hicolor/scalable/apps/biipod.svg"

cat > "$STAGE/usr/bin/biipod" <<'EOF'
#!/usr/bin/env bash
exec /usr/bin/env python3 /usr/share/biipod/biipod_desktop.py "$@"
EOF
chmod 755 "$STAGE/usr/bin/biipod"

cat > "$STAGE/usr/share/applications/biipod.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Version=1.0
Name=BiiPod
GenericName=Video Player
Comment=Xem video trực tuyến không quảng cáo + Picture-in-Picture
Keywords=biipod;youtube;video;tv;pod;
Exec=/usr/bin/biipod %U
Icon=biipod
Terminal=false
Categories=AudioVideo;Video;
StartupNotify=true
EOF

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$STAGE/usr/share/applications/biipod.desktop" || true
fi

INSTALLED_KB="$(du -sk "$STAGE/usr" | awk '{print $1}')"
cat > "$STAGE/DEBIAN/control" <<EOF
Package: biipod
Version: ${VERSION}
Section: video
Priority: optional
Architecture: ${ARCH}
Installed-Size: ${INSTALLED_KB}
Maintainer: Pod Tools <pod@localhost>
Depends: python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, gstreamer1.0-libav, gstreamer1.0-plugins-good, gstreamer1.0-plugins-bad
Description: BiiPod — Nền tảng xem video trực tuyến không quảng cáo
 Ứng dụng desktop siêu nhẹ xem YouTube không quảng cáo tích hợp Content Blocker và Picture-in-Picture.
EOF

dpkg-deb --build --root-owner-group "$STAGE" "$OUT_DEB"
ls -lh "$OUT_DEB"
