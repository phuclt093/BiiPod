using System;
using System.Windows.Forms;

namespace BiiPodDesktop
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string url = (args != null && args.Length > 0 && args[0].StartsWith("http", StringComparison.OrdinalIgnoreCase))
                ? args[0]
                : "https://biipod.pages.dev";
            Application.Run(new BiiPodMainForm(url));
        }
    }
}
