#!/usr/bin/env python3
"""BiiPod Desktop (Linux GTK3 + WebKit2GTK 4.1) — Xem video trực tuyến không quảng cáo + Picture-in-Picture."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
gi.require_version("WebKit2", "4.1")

from gi.repository import Gdk, GdkPixbuf, Gio, GLib, Gtk, WebKit2  # noqa: E402

APP_HOME_URL = "https://biipod.pages.dev"
UPDATE_MANIFEST_URL = "https://biipod.pages.dev/desktop-update.json"
DOWNLOAD_PAGE_URL = "https://biipod.pages.dev/download.html"
DESKTOP_VERSION = "1.3.0"

ADBLOCK_RULES: List[Dict[str, Any]] = [
    {"trigger": {"url-filter": "doubleclick\\.net"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "googlesyndication\\.com"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "googleadservices\\.com"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "youtube\\.com/pagead/"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "youtube\\.com/api/stats/ads"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "youtube\\.com/ptracking"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "youtube-nocookie\\.com/pagead/"}, "action": {"type": "block"}},
    {"trigger": {"url-filter": "youtube-nocookie\\.com/api/stats/ads"}, "action": {"type": "block"}},
]

YT_ADSKIP_JS = r"""
(function() {
  if (window.__biiAdSkip) return;
  window.__biiAdSkip = true;
  function tick() {
    try {
      var skip = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button');
      if (skip) skip.click();
      var adShowing = document.querySelector('.ad-showing');
      if (adShowing) {
        var v = document.querySelector('video');
        if (v && isFinite(v.duration) && v.duration > 0) {
          v.muted = true;
          v.currentTime = v.duration;
        }
      }
      var overlays = document.querySelectorAll('.ytp-ad-overlay-container, .ytp-ad-module');
      for (var i = 0; i < overlays.length; i++) overlays[i].style.display = 'none';
    } catch (e) {}
  }
  setInterval(tick, 450);
})();
"""


def parse_version(v: str) -> Tuple[int, ...]:
    nums = [int(x) for x in re.findall(r"\d+", str(v or ""))]
    return tuple(nums) if nums else (0,)


def compare_versions(a: str, b: str) -> int:
    pa, pb = list(parse_version(a)), list(parse_version(b))
    n = max(len(pa), len(pb))
    pa += [0] * (n - len(pa))
    pb += [0] * (n - len(pb))
    return (pa > pb) - (pa < pb)


def build_adblock_json() -> str:
    return json.dumps(ADBLOCK_RULES)


def read_installed_version() -> str:
    for p in (Path(__file__).resolve().parent.parent.parent / "DESKTOP_VERSION", Path("/usr/share/biipod/DESKTOP_VERSION")):
        if p.is_file():
            txt = p.read_text(encoding="utf-8").strip()
            if txt:
                return txt
    return DESKTOP_VERSION


class BiiPodDesktopWindow(Gtk.ApplicationWindow):
    def __init__(self, app: "BiiPodDesktopApp", start_url: str = APP_HOME_URL) -> None:
        super().__init__(application=app, title="BiiPod")
        self.app_ref = app
        self.version = read_installed_version()
        self._is_fullscreen = False
        self._is_pip = False
        self._saved_size: Tuple[int, int] = (1280, 780)

        self.set_default_size(1280, 780)
        self.set_position(Gtk.WindowPosition.CENTER)

        try:
            gs = Gtk.Settings.get_default()
            if gs is not None:
                gs.set_property("gtk-application-prefer-dark-theme", True)
        except Exception:
            pass

        for ic in (
            Path(__file__).resolve().parent.parent.parent / "site" / "icon.svg",
            Path("/usr/share/icons/hicolor/scalable/apps/biipod.svg"),
        ):
            if ic.is_file():
                try:
                    self.set_icon_from_file(str(ic))
                    break
                except Exception:
                    pass

        self._build_header()
        self._build_webview(start_url)
        self.connect("key-press-event", self._on_key_press)

    def _build_header(self) -> None:
        hb = Gtk.HeaderBar()
        hb.set_show_close_button(True)
        hb.set_title("BiiPod")
        hb.set_subtitle(f"Xem video không quảng cáo · v{self.version}")
        self.header = hb
        self.set_titlebar(hb)

        def _btn(icon: str, tip: str, cb) -> Gtk.Button:
            b = Gtk.Button.new_from_icon_name(icon, Gtk.IconSize.BUTTON)
            b.set_tooltip_text(tip)
            b.connect("clicked", lambda _w: cb())
            return b

        self.btn_back = _btn("go-previous-symbolic", "Quay lại (Alt+Left)", lambda: self.webview.go_back())
        self.btn_home = _btn("go-home-symbolic", "Trang chủ BiiPod (giữ video PiP)", self._go_home)
        self.btn_reload = _btn("view-refresh-symbolic", "Tải lại (F5)", lambda: self.webview.reload())
        hb.pack_start(self.btn_back)
        hb.pack_start(self.btn_home)
        hb.pack_start(self.btn_reload)

        self.btn_update = _btn("software-update-available-symbolic", "Kiểm tra cập nhật BiiPod", self._check_update)
        self.btn_fs = _btn("view-fullscreen-symbolic", "Toàn màn hình (F11)", self._toggle_fullscreen)
        self.btn_pip = Gtk.ToggleButton(label="📺 PiP")
        self.btn_pip.set_tooltip_text("Chế độ cửa sổ nổi luôn trên cùng (Ctrl+Shift+P)")
        self.btn_pip.connect("toggled", self._on_pip_toggled)

        hb.pack_end(self.btn_update)
        hb.pack_end(self.btn_fs)
        hb.pack_end(self.btn_pip)

    def _build_webview(self, start_url: str) -> None:
        data_dir = Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / "biipod"
        cache_dir = Path(os.environ.get("XDG_CACHE_HOME", str(Path.home() / ".cache"))) / "biipod"
        data_dir.mkdir(parents=True, exist_ok=True)
        cache_dir.mkdir(parents=True, exist_ok=True)

        wdata = WebKit2.WebsiteDataManager(base_data_directory=str(data_dir), base_cache_directory=str(cache_dir))
        wctx = WebKit2.WebContext.new_with_website_data_manager(wdata)
        ucm = WebKit2.UserContentManager()
        ucm.add_script(
            WebKit2.UserScript.new(
                YT_ADSKIP_JS,
                WebKit2.UserContentInjectedFrames.ALL_FRAMES,
                WebKit2.UserScriptInjectionTime.END,
                None,
                None,
            )
        )

        # Nạp WebKit Content Blocker chặn quảng cáo YouTube ngay ở tầng mạng
        store = WebKit2.UserContentFilterStore(path=str(cache_dir / "filters"))
        rules_bytes = GLib.Bytes.new(build_adblock_json().encode("utf-8"))

        def _on_filter_saved(st, res) -> None:
            try:
                flt = st.save_finish(res)
                if flt is not None:
                    ucm.add_filter(flt)
            except Exception:
                pass

        try:
            store.save("biipod-adblock", rules_bytes, None, _on_filter_saved)
        except Exception:
            pass

        wv = WebKit2.WebView(web_context=wctx, user_content_manager=ucm)
        settings = wv.get_settings()
        settings.set_enable_media(True)
        settings.set_enable_mediasource(True)
        settings.set_enable_javascript(True)
        settings.set_media_playback_requires_user_gesture(False)
        settings.set_enable_fullscreen(True)
        settings.set_enable_smooth_scrolling(True)

        wv.connect("notify::title", self._on_title_changed)
        wv.connect("context-menu", self._on_context_menu)
        wv.load_uri(start_url)
        self.webview = wv
        self.add(wv)

    def _on_title_changed(self, wv: WebKit2.WebView, _pspec) -> None:
        title = (wv.get_title() or "BiiPod").strip()
        self.header.set_title(title[:70])

    def _on_context_menu(self, wv: WebKit2.WebView, menu: WebKit2.ContextMenu, _ev, _hit) -> bool:
        menu.remove_all()
        act_pip = Gio.SimpleAction.new("bii-pip", None)
        act_pip.connect("activate", lambda _a, _p: self.btn_pip.set_active(not self.btn_pip.get_active()))
        menu.append(WebKit2.ContextMenuItem.new_from_gaction(
            act_pip,
            "↩ Tắt cửa sổ nổi (PiP)" if self._is_pip else "📺 Cửa sổ nổi luôn trên cùng (PiP)",
            None,
        ))
        act_reload = Gio.SimpleAction.new("bii-reload", None)
        act_reload.connect("activate", lambda _a, _p: wv.reload())
        menu.append(WebKit2.ContextMenuItem.new_from_gaction(act_reload, "Tải lại trang", None))
        act_home = Gio.SimpleAction.new("bii-home", None)
        act_home.connect("activate", lambda _a, _p: self._go_home())
        menu.append(WebKit2.ContextMenuItem.new_from_gaction(act_home, "Về trang chủ BiiPod", None))
        return False

    def _go_home(self) -> None:
        uri = (self.webview.get_uri() or "").lower()
        if "biipod.pages.dev" in uri and "download.html" not in uri:
            self.webview.evaluate_javascript(
                "(function(){var b=document.getElementById('brandHome');if(b){b.click();return true;}return false;})();",
                -1, None, None, None, None, None,
            )
        else:
            self.webview.load_uri(APP_HOME_URL)

    def _on_pip_toggled(self, btn: Gtk.ToggleButton) -> None:
        want_pip = btn.get_active()
        if want_pip == self._is_pip:
            return
        self._is_pip = want_pip
        if want_pip:
            if self._is_fullscreen:
                self.unfullscreen()
                self._is_fullscreen = False
            self._saved_size = self.get_size()
            self.set_keep_above(True)
            self.stick()
            self.resize(520, 340)
            self.header.set_subtitle("Chế độ nổi (PiP) · luôn trên cùng")
        else:
            self.set_keep_above(False)
            self.unstick()
            w, h = self._saved_size
            self.resize(max(900, w), max(600, h))
            self.header.set_subtitle(f"Xem video không quảng cáo · v{self.version}")

    def _toggle_fullscreen(self) -> None:
        if self._is_fullscreen:
            self.unfullscreen()
            self._is_fullscreen = False
        else:
            if self._is_pip:
                self.btn_pip.set_active(False)
            self.fullscreen()
            self._is_fullscreen = True

    def _on_key_press(self, _w: Gtk.Widget, ev: Gdk.EventKey) -> bool:
        ctrl = bool(ev.state & Gdk.ModifierType.CONTROL_MASK)
        shift = bool(ev.state & Gdk.ModifierType.SHIFT_MASK)
        alt = bool(ev.state & Gdk.ModifierType.MOD1_MASK)
        k = ev.keyval
        if k == Gdk.KEY_F11:
            self._toggle_fullscreen()
            return True
        if ctrl and shift and k in (Gdk.KEY_p, Gdk.KEY_P):
            self.btn_pip.set_active(not self.btn_pip.get_active())
            return True
        if (ctrl and k in (Gdk.KEY_r, Gdk.KEY_R)) or k == Gdk.KEY_F5:
            self.webview.reload()
            return True
        if alt and k == Gdk.KEY_Left:
            self.webview.go_back()
            return True
        return False

    def _check_update(self) -> None:
        self.header.set_subtitle("Đang kiểm tra bản cập nhật…")

        def _work() -> None:
            try:
                req = urllib.request.Request(UPDATE_MANIFEST_URL, headers={"User-Agent": "BiiPod-Desktop/1.2"})
                with urllib.request.urlopen(req, timeout=8) as resp:
                    data = json.loads(resp.read().decode("utf-8", errors="replace"))
                latest = str(data.get("version") or "").lstrip("vV")
                if latest and compare_versions(latest, self.version) > 0:
                    assets = data.get("assets") or []
                    deb = next((a for a in assets if str(a.get("name", "")).endswith(".deb")), None)
                    GLib.idle_add(self._prompt_update, latest, str(data.get("notes") or ""), deb)
                else:
                    GLib.idle_add(self.header.set_subtitle, f"BiiPod v{self.version} đang là bản mới nhất")
            except Exception:
                GLib.idle_add(self.header.set_subtitle, "Không kết nối được máy chủ cập nhật")

        threading.Thread(target=_work, daemon=True).start()

    def _prompt_update(self, latest: str, notes: str, deb_asset: Optional[Dict[str, Any]]) -> bool:
        self.header.set_subtitle(f"Có phiên bản mới v{latest}!")
        md = Gtk.MessageDialog(
            transient_for=self,
            flags=Gtk.DialogFlags.MODAL,
            message_type=Gtk.MessageType.INFO,
            buttons=Gtk.ButtonsType.YES_NO,
            text=f"Đã có BiiPod Desktop v{latest}",
        )
        md.format_secondary_text(notes or "Tải và cài đặt phiên bản mới ngay?")
        resp = md.run()
        md.destroy()
        if resp == Gtk.ResponseType.YES:
            if deb_asset and deb_asset.get("browser_download_url"):
                self._download_and_install(str(deb_asset["browser_download_url"]), str(deb_asset.get("name") or "biipod.deb"))
            else:
                subprocess.Popen(["xdg-open", DOWNLOAD_PAGE_URL])
        return False

    def _download_and_install(self, url: str, name: str) -> None:
        self.header.set_subtitle(f"Đang tải {name}…")

        def _work() -> None:
            try:
                dest = Path(tempfile.gettempdir()) / os.path.basename(name)
                req = urllib.request.Request(url, headers={"User-Agent": "BiiPod-Desktop/1.2"})
                with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as out:
                    shutil.copyfileobj(r, out)
                if shutil.which("pkexec"):
                    res = subprocess.run(["pkexec", "apt-get", "install", "-y", str(dest)], capture_output=True, text=True)
                    msg = "Cập nhật hoàn tất — hãy mở lại BiiPod!" if res.returncode == 0 else "Đã hủy hoặc lỗi cài gói .deb"
                else:
                    subprocess.Popen(["xdg-open", str(dest)])
                    msg = "Đã mở gói .deb bằng trình cài đặt"
                GLib.idle_add(self.header.set_subtitle, msg)
            except Exception as exc:
                GLib.idle_add(self.header.set_subtitle, f"Lỗi cập nhật: {exc}")

        threading.Thread(target=_work, daemon=True).start()


class BiiPodDesktopApp(Gtk.Application):
    def __init__(self, start_url: str = APP_HOME_URL) -> None:
        super().__init__(application_id="vn.pod.biipod", flags=Gio.ApplicationFlags.FLAGS_NONE)
        self.start_url = start_url

    def do_activate(self) -> None:
        win = self.get_active_window()
        if win is None:
            win = BiiPodDesktopWindow(self, start_url=self.start_url)
            win.show_all()
        else:
            win.present()


def main(argv: Optional[List[str]] = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    url = next((a for a in args if a.startswith(("http://", "https://"))), APP_HOME_URL)
    return BiiPodDesktopApp(start_url=url).run([sys.argv[0]])


if __name__ == "__main__":
    raise SystemExit(main())
