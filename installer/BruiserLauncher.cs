using System;
using System.Diagnostics;
using System.IO;
using System.Net.Sockets;
using System.Threading;
using System.Windows.Forms;

namespace BruiserLauncher
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string url = "http://localhost:3000";

            // If Bruiser AI is already listening on port 3000, just open the studio immediately
            if (IsPortOpen("127.0.0.1", 3000, 250))
            {
                OpenUrl(url);
                return;
            }

            string nodeExe = ResolveNodeExe(appDir);
            if (string.IsNullOrEmpty(nodeExe))
            {
                MessageBox.Show(
                    "Bruiser AI could not find its bundled Node.js runtime.\n\n" +
                    "Please re-run the Bruiser AI Setup installer or install Node.js 22+ from https://nodejs.org.",
                    "Bruiser AI — Runtime Missing",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            string runnerScript = Path.Combine(appDir, "scripts", "run-with-logs.mjs");
            if (!File.Exists(runnerScript))
            {
                MessageBox.Show(
                    "Bruiser AI launcher files are incomplete (missing scripts\\run-with-logs.mjs).\n\n" +
                    "Please re-run the Bruiser AI installer.",
                    "Bruiser AI — Files Missing",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            try
            {
                string logsDir = Path.Combine(appDir, "logs");
                Directory.CreateDirectory(logsDir);

                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + runnerScript + "\"",
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                psi.EnvironmentVariables["BRUISER_APP_ROOT"] = appDir;
                psi.EnvironmentVariables["NODE_ENV"] = "production";

                // Prepend bundled runtime folder to PATH so child processes use portable Node
                string runtimeDir = Path.Combine(appDir, "runtime");
                if (Directory.Exists(runtimeDir))
                {
                    string existingPath = Environment.GetEnvironmentVariable("PATH") ?? "";
                    psi.EnvironmentVariables["PATH"] = runtimeDir + ";" + existingPath;
                }

                Process serverProc = Process.Start(psi);
                if (serverProc != null)
                {
                    File.WriteAllText(Path.Combine(logsDir, "bruiser.pid"), serverProc.Id.ToString());
                }

                // Start the Windows System Tray Companion silently if present
                string trayScript = Path.Combine(appDir, "scripts", "tray-companion.ps1");
                if (File.Exists(trayScript))
                {
                    try
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = "powershell.exe",
                            Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + trayScript + "\" -AppRoot \"" + appDir + "\"",
                            WorkingDirectory = appDir,
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            WindowStyle = ProcessWindowStyle.Hidden
                        });
                    }
                    catch { }
                }

                // Wait up to 15 seconds for port 3000 to respond, then open the studio browser
                for (int i = 0; i < 60; i++)
                {
                    if (IsPortOpen("127.0.0.1", 3000, 200))
                    {
                        break;
                    }
                    Thread.Sleep(250);
                }

                OpenUrl(url);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Bruiser AI failed to start:\n\n" + ex.Message,
                    "Bruiser AI — Launch Error",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private static string ResolveNodeExe(string appDir)
        {
            string bundled = Path.Combine(appDir, "runtime", "node.exe");
            if (File.Exists(bundled)) return bundled;

            string[] candidates = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "nodejs", "node.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "nodejs", "node.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }

            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string dir in pathEnv.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try
                {
                    string candidate = Path.Combine(dir.Trim(), "node.exe");
                    if (File.Exists(candidate)) return candidate;
                }
                catch { }
            }
            return null;
        }

        private static bool IsPortOpen(string host, int port, int timeoutMs)
        {
            try
            {
                using (var client = new TcpClient())
                {
                    IAsyncResult ar = client.BeginConnect(host, port, null, null);
                    bool ok = ar.AsyncWaitHandle.WaitOne(TimeSpan.FromMilliseconds(timeoutMs));
                    if (!ok) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        private static void OpenUrl(string url)
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
            }
            catch { }
        }
    }
}
