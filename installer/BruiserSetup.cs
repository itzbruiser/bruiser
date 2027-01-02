using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace BruiserSetupHelper
{
    public class SetupForm : Form
    {
        private readonly string _appDir;
        private readonly string _envPath;

        private TextBox _geminiKeyBox;
        private TextBox _twitchIdBox;
        private TextBox _twitchSecretBox;
        private TextBox _youtubeIdBox;
        private TextBox _youtubeSecretBox;
        private Label _statusLabel;

        public SetupForm()
        {
            _appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            _envPath = Path.Combine(_appDir, ".env");

            Text = "Bruiser AI — Local API Key & Account Setup Helper";
            Size = new Size(580, 520);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            BackColor = Color.FromArgb(15, 16, 24);
            ForeColor = Color.FromArgb(240, 242, 250);
            Font = new Font("Segoe UI", 9.5f);

            BuildUi();
            LoadExistingEnv();
        }

        private void BuildUi()
        {
            int y = 18;
            var header = new Label
            {
                Text = "Bruiser AI Local Credentials Setup",
                Font = new Font("Segoe UI", 13f, FontStyle.Bold),
                ForeColor = Color.White,
                Location = new Point(22, y),
                AutoSize = true
            };
            Controls.Add(header);
            y += 28;

            var subtitle = new Label
            {
                Text = "Saved safely to your local .env file on this PC (never uploaded). Only Gemini is needed for free AI.",
                ForeColor = Color.FromArgb(165, 175, 200),
                Location = new Point(22, y),
                Size = new Size(520, 32)
            };
            Controls.Add(subtitle);
            y += 38;

            _geminiKeyBox = AddFieldWithLink(
                "Google Gemini API Key (Free Tier — Recommended)",
                "Get Free Key",
                "https://aistudio.google.com/apikey",
                true,
                ref y
            );

            _twitchIdBox = AddFieldWithLink(
                "Twitch Client ID (Optional — for 2-way chat, clips & Shield Mode)",
                "Twitch Dev Console",
                "https://dev.twitch.tv/console/apps",
                false,
                ref y
            );

            _twitchSecretBox = AddFieldWithLink(
                "Twitch Client Secret (Optional)",
                null,
                null,
                true,
                ref y
            );

            _youtubeIdBox = AddFieldWithLink(
                "YouTube OAuth Client ID (Optional)",
                "Google Cloud Console",
                "https://console.cloud.google.com/apis/credentials",
                false,
                ref y
            );

            _youtubeSecretBox = AddFieldWithLink(
                "YouTube OAuth Client Secret (Optional)",
                null,
                null,
                true,
                ref y
            );

            _statusLabel = new Label
            {
                Text = "Redirect URIs: http://localhost:3000/api/auth/twitch/callback  &  .../youtube/callback",
                ForeColor = Color.FromArgb(148, 163, 184),
                Location = new Point(22, y + 4),
                Size = new Size(520, 24),
                Font = new Font("Segoe UI", 8.5f)
            };
            Controls.Add(_statusLabel);
            y += 34;

            var saveBtn = new Button
            {
                Text = "Save & Launch Bruiser AI",
                Location = new Point(22, y),
                Size = new Size(210, 36),
                BackColor = Color.FromArgb(124, 58, 237),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold)
            };
            saveBtn.FlatAppearance.BorderSize = 0;
            saveBtn.Click += (s, e) => SaveAndLaunch(true);
            Controls.Add(saveBtn);

            var saveOnlyBtn = new Button
            {
                Text = "Save Only",
                Location = new Point(242, y),
                Size = new Size(110, 36),
                BackColor = Color.FromArgb(30, 34, 52),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat
            };
            saveOnlyBtn.FlatAppearance.BorderColor = Color.FromArgb(65, 72, 100);
            saveOnlyBtn.Click += (s, e) => SaveAndLaunch(false);
            Controls.Add(saveOnlyBtn);

            var closeBtn = new Button
            {
                Text = "Close",
                Location = new Point(450, y),
                Size = new Size(92, 36),
                BackColor = Color.FromArgb(24, 27, 40),
                ForeColor = Color.FromArgb(200, 208, 225),
                FlatStyle = FlatStyle.Flat
            };
            closeBtn.FlatAppearance.BorderColor = Color.FromArgb(55, 62, 85);
            closeBtn.Click += (s, e) => Close();
            Controls.Add(closeBtn);
        }

        private TextBox AddFieldWithLink(string label, string linkText, string linkUrl, bool secret, ref int y)
        {
            var lbl = new Label
            {
                Text = label,
                Location = new Point(22, y),
                AutoSize = true,
                ForeColor = Color.FromArgb(226, 232, 240)
            };
            Controls.Add(lbl);

            if (!string.IsNullOrEmpty(linkText) && !string.IsNullOrEmpty(linkUrl))
            {
                var lnk = new LinkLabel
                {
                    Text = linkText,
                    Location = new Point(415, y),
                    Size = new Size(130, 18),
                    TextAlign = ContentAlignment.TopRight,
                    LinkColor = Color.FromArgb(167, 139, 250),
                    ActiveLinkColor = Color.White
                };
                lnk.Click += (s, e) =>
                {
                    try { Process.Start(new ProcessStartInfo { FileName = linkUrl, UseShellExecute = true }); }
                    catch { }
                };
                Controls.Add(lnk);
            }

            y += 20;
            var box = new TextBox
            {
                Location = new Point(22, y),
                Size = new Size(520, 26),
                BackColor = Color.FromArgb(23, 25, 38),
                ForeColor = Color.White,
                BorderStyle = BorderStyle.FixedSingle,
                UseSystemPasswordChar = secret
            };
            Controls.Add(box);
            y += 38;
            return box;
        }

        private void LoadExistingEnv()
        {
            if (!File.Exists(_envPath)) return;
            foreach (string rawLine in File.ReadAllLines(_envPath))
            {
                string line = rawLine.Trim();
                if (string.IsNullOrEmpty(line) || line.StartsWith("#")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string key = line.Substring(0, eq).Trim();
                string val = line.Substring(eq + 1).Trim().Trim('"');
                if (key == "GEMINI_API_KEY") _geminiKeyBox.Text = val;
                else if (key == "TWITCH_CLIENT_ID") _twitchIdBox.Text = val;
                else if (key == "TWITCH_CLIENT_SECRET") _twitchSecretBox.Text = val;
                else if (key == "YOUTUBE_CLIENT_ID") _youtubeIdBox.Text = val;
                else if (key == "YOUTUBE_CLIENT_SECRET") _youtubeSecretBox.Text = val;
            }
        }

        private void SaveAndLaunch(bool launchAfter)
        {
            try
            {
                var updates = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    { "GEMINI_API_KEY", _geminiKeyBox.Text.Trim() },
                    { "TWITCH_CLIENT_ID", _twitchIdBox.Text.Trim() },
                    { "TWITCH_CLIENT_SECRET", _twitchSecretBox.Text.Trim() },
                    { "YOUTUBE_CLIENT_ID", _youtubeIdBox.Text.Trim() },
                    { "YOUTUBE_CLIENT_SECRET", _youtubeSecretBox.Text.Trim() }
                };

                if (File.Exists(_envPath))
                {
                    File.Copy(_envPath, _envPath + ".bak", true);
                }

                var outputLines = new List<string>();
                var handled = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                if (File.Exists(_envPath))
                {
                    foreach (string rawLine in File.ReadAllLines(_envPath))
                    {
                        string trimmed = rawLine.Trim();
                        int eq = trimmed.IndexOf('=');
                        if (!trimmed.StartsWith("#") && eq > 0)
                        {
                            string key = trimmed.Substring(0, eq).Trim();
                            if (updates.ContainsKey(key))
                            {
                                outputLines.Add(key + "=" + updates[key]);
                                handled.Add(key);
                                continue;
                            }
                        }
                        outputLines.Add(rawLine);
                    }
                }

                foreach (var kv in updates)
                {
                    if (!handled.Contains(kv.Key))
                    {
                        outputLines.Add(kv.Key + "=" + kv.Value);
                    }
                }

                File.WriteAllLines(_envPath, outputLines);
                _statusLabel.ForeColor = Color.FromArgb(110, 231, 183);
                _statusLabel.Text = "Saved .env successfully (backup written to .env.bak).";

                if (launchAfter)
                {
                    string exe = Path.Combine(_appDir, "BruiserAI.exe");
                    string bat = Path.Combine(_appDir, "Start-Bruiser-AI.bat");
                    if (File.Exists(exe))
                    {
                        Process.Start(new ProcessStartInfo { FileName = exe, WorkingDirectory = _appDir, UseShellExecute = true });
                    }
                    else if (File.Exists(bat))
                    {
                        Process.Start(new ProcessStartInfo { FileName = bat, WorkingDirectory = _appDir, UseShellExecute = true });
                    }
                    Close();
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("Could not write .env file:\n\n" + ex.Message, "Save Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }
    }
}
