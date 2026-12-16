using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BiiPodDesktop
{
    internal sealed class BiiPodMainForm : Form
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        private const string HomeUrl = "https://biipod.pages.dev";
        private const string UpdateManifestUrl = "https://biipod.pages.dev/desktop-update.json";

        private static readonly string AppVersion =
            Assembly.GetExecutingAssembly().GetName().Version != null
                ? string.Format("{0}.{1}.{2}",
                    Assembly.GetExecutingAssembly().GetName().Version.Major,
                    Assembly.GetExecutingAssembly().GetName().Version.Minor,
                    Assembly.GetExecutingAssembly().GetName().Version.Build)
                : "1.3.0";

        private static readonly string[] AdPatterns = new[]
        {
            "doubleclick.net",
            "googlesyndication.com",
            "googleadservices.com",
            "/pagead/",
            "/api/stats/ads",
            "/ptracking"
        };

        private static readonly HttpClient Http = CreateHttp();

        private readonly string _startUrl;
        private WebView2 _web;
        private Panel _topBar;
        private Label _lblStatus;
        private Button _btnPip;
        private bool _isFullscreen;
        private bool _isPip;
        private Rectangle _savedBounds;
        private FormWindowState _savedState;

        private static HttpClient CreateHttp()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            var cli = new HttpClient { Timeout = TimeSpan.FromSeconds(12) };
            cli.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "BiiPod-Desktop/1.2");
            return cli;
        }

        public BiiPodMainForm(string startUrl)
        {
            _startUrl = string.IsNullOrWhiteSpace(startUrl) ? HomeUrl : startUrl;
            Text = "BiiPod v" + AppVersion + " — Xem video trực tuyến không quảng cáo";
            Width = 1280;
            Height = 780;
            MinimumSize = new Size(420, 280);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(11, 13, 20);
            ForeColor = Color.FromArgb(243, 246, 252);
            Font = new Font("Segoe UI", 9.2f);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            HandleCreated += (s, e) =>
            {
                try { int v = 1; DwmSetWindowAttribute(Handle, 20, ref v, sizeof(int)); } catch { }
            };

            BuildUi();
            Shown += async (s, e) => await InitWebViewAsync();
        }

        private void BuildUi()
        {
            _topBar = new Panel
            {
                Dock = DockStyle.Top,
                Height = 40,
                BackColor = Color.FromArgb(18, 21, 33),
                Padding = new Padding(8, 5, 8, 5)
            };

            Button MkBtn(string text, int w, Action onClick)
            {
                var b = new Button
                {
                    Text = text,
                    Width = w,
                    Height = 28,
                    FlatStyle = FlatStyle.Flat,
                    BackColor = Color.FromArgb(26, 31, 48),
                    ForeColor = Color.FromArgb(240, 244, 252),
                    Cursor = Cursors.Hand,
                    Margin = new Padding(0, 0, 6, 0)
                };
                b.FlatAppearance.BorderColor = Color.FromArgb(46, 54, 78);
                b.Click += (s, e) => onClick();
                return b;
            }

            var left = new FlowLayoutPanel { Dock = DockStyle.Left, AutoSize = true, WrapContents = false, BackColor = Color.Transparent };
            left.Controls.Add(MkBtn("←", 34, () => { if (_web?.CoreWebView2?.CanGoBack == true) _web.CoreWebView2.GoBack(); }));
            left.Controls.Add(MkBtn("🏠 BiiPod", 88, GoHomeSmooth));
            left.Controls.Add(MkBtn("↻", 34, () => _web?.CoreWebView2?.Reload()));

            var right = new FlowLayoutPanel { Dock = DockStyle.Right, AutoSize = true, WrapContents = false, BackColor = Color.Transparent };
            _btnPip = MkBtn("📺 PiP", 70, TogglePipMode);
            right.Controls.Add(_btnPip);
            right.Controls.Add(MkBtn("⛶ Toàn màn hình", 118, ToggleFullscreen));
            right.Controls.Add(MkBtn("🔄 Cập nhật", 94, async () => await CheckUpdateAsync()));

            _lblStatus = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(152, 162, 188),
                Text = "BiiPod v" + AppVersion + " · Chặn quảng cáo gốc đang bật"
            };

            _topBar.Controls.Add(_lblStatus);
            _topBar.Controls.Add(left);
            _topBar.Controls.Add(right);

            _web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(11, 13, 20) };
            Controls.Add(_web);
            Controls.Add(_topBar);
        }

        private async Task InitWebViewAsync()
        {
            try
            {
                string userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BiiPod", "WebView2");
                Directory.CreateDirectory(userData);
                var env = await CoreWebView2Environment.CreateAsync(null, userData, new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"));
                await _web.EnsureCoreWebView2Async(env);
                var core = _web.CoreWebView2;

                core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
                core.WebResourceRequested += (s, args) =>
                {
                    string u = (args.Request.Uri ?? "").ToLowerInvariant();
                    for (int i = 0; i < AdPatterns.Length; i++)
                    {
                        if (u.Contains(AdPatterns[i]))
                        {
                            args.Response = env.CreateWebResourceResponse(null, 204, "No Content", "");
                            return;
                        }
                    }
                };

                await core.AddScriptToExecuteOnDocumentCreatedAsync(@"
                    (function(){
                        if (window.__biiAdSkip) return;
                        window.__biiAdSkip = true;
                        setInterval(function(){
                            try {
                                var skip = document.querySelector('.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button');
                                if (skip) skip.click();
                                if (document.querySelector('.ad-showing')) {
                                    var v = document.querySelector('video');
                                    if (v && isFinite(v.duration) && v.duration > 0) { v.muted = true; v.currentTime = v.duration; }
                                }
                            } catch (e) {}
                        }, 450);
                    })();
                ");

                core.DocumentTitleChanged += (s, e) =>
                {
                    if (!string.IsNullOrWhiteSpace(core.DocumentTitle))
                        Text = core.DocumentTitle + " — BiiPod";
                };

                core.ContextMenuRequested += (s, args) =>
                {
                    var mi = env.CreateContextMenuItem(
                        _isPip ? "↩ Tắt cửa sổ nổi (PiP)" : "📺 Cửa sổ nổi luôn trên cùng (PiP)",
                        null,
                        CoreWebView2ContextMenuItemKind.Command);
                    mi.CustomItemSelected += (ms, me) => BeginInvoke((Action)TogglePipMode);
                    args.MenuItems.Insert(0, mi);
                };

                core.Navigate(_startUrl);
            }
            catch (Exception ex)
            {
                _lblStatus.Text = "Lỗi khởi tạo WebView2: " + ex.Message;
            }
        }

        private async void GoHomeSmooth()
        {
            var cw = _web?.CoreWebView2;
            if (cw == null) return;
            var cur = (cw.Source ?? "").ToLowerInvariant();
            if (cur.Contains("biipod.pages.dev") && !cur.Contains("download.html"))
            {
                try
                {
                    await cw.ExecuteScriptAsync("(function(){var b=document.getElementById('brandHome');if(b){b.click();}})();");
                    return;
                }
                catch { }
            }
            cw.Navigate(HomeUrl);
        }

        private void TogglePipMode()
        {
            _isPip = !_isPip;
            if (_isPip)
            {
                if (_isFullscreen) ToggleFullscreen();
                _savedBounds = Bounds;
                _savedState = WindowState;
                WindowState = FormWindowState.Normal;
                TopMost = true;
                var wa = Screen.FromControl(this).WorkingArea;
                Bounds = new Rectangle(wa.Right - 536, wa.Bottom - 356, 520, 340);
                _btnPip.BackColor = Color.FromArgb(255, 59, 92);
                _lblStatus.Text = "Chế độ nổi (PiP) · luôn trên cùng";
            }
            else
            {
                TopMost = false;
                if (_savedBounds.Width >= 420) Bounds = _savedBounds;
                WindowState = _savedState;
                _btnPip.BackColor = Color.FromArgb(26, 31, 48);
                _lblStatus.Text = "BiiPod v" + AppVersion + " · Chặn quảng cáo gốc đang bật";
            }
        }

        private void ToggleFullscreen()
        {
            _isFullscreen = !_isFullscreen;
            if (_isFullscreen)
            {
                if (_isPip) TogglePipMode();
                _savedBounds = Bounds;
                _savedState = WindowState;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Maximized;
                _topBar.Visible = false;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                WindowState = _savedState;
                if (_savedBounds.Width >= 420) Bounds = _savedBounds;
                _topBar.Visible = true;
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.F11) { ToggleFullscreen(); return true; }
            if (keyData == (Keys.Control | Keys.Shift | Keys.P)) { TogglePipMode(); return true; }
            if (keyData == Keys.F5 || keyData == (Keys.Control | Keys.R)) { _web?.CoreWebView2?.Reload(); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        private async Task CheckUpdateAsync()
        {
            _lblStatus.Text = "Đang kiểm tra bản cập nhật…";
            try
            {
                string json = await Http.GetStringAsync(UpdateManifestUrl);
                var d = new JavaScriptSerializer().DeserializeObject(json) as Dictionary<string, object>;
                string latest = (d != null && d.ContainsKey("version") ? Convert.ToString(d["version"]) : "").TrimStart('v', 'V');
                if (string.IsNullOrEmpty(latest) || latest == AppVersion)
                {
                    _lblStatus.Text = "BiiPod v" + AppVersion + " đang là bản mới nhất.";
                    return;
                }
                if (MessageBox.Show(this, $"Đã có BiiPod Desktop v{latest}! Mở trang tải về ngay?", "Cập nhật BiiPod", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                    Process.Start(new ProcessStartInfo("https://biipod.pages.dev/download.html") { UseShellExecute = true });
            }
            catch
            {
                _lblStatus.Text = "Không kiểm tra được cập nhật lúc này.";
            }
        }
    }
}
