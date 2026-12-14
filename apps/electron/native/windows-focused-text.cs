using System;
using System.Diagnostics;
using System.Text;
using System.Windows.Automation;

internal static class Program
{
    private const int MaxChars = 4096;

    private static string JsonEscape(string s)
    {
        if (string.IsNullOrEmpty(s)) return "\"\"";
        var sb = new StringBuilder(s.Length + 8);
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    [STAThread]
    private static int Main()
    {
        Console.OutputEncoding = Encoding.UTF8;
        try
        {
            AutomationElement focused = AutomationElement.FocusedElement;
            if (focused == null) return 1;

            bool isPassword = false;
            try
            {
                object pwdObj = focused.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty);
                if (pwdObj is bool && (bool)pwdObj) isPassword = true;
            }
            catch { }

            if (isPassword) return 1;

            int pid = 0;
            try { pid = focused.Current.ProcessId; } catch { }
            string appName = "";
            if (pid > 0)
            {
                try
                {
                    using (var proc = Process.GetProcessById(pid))
                    {
                        appName = proc.ProcessName ?? "";
                    }
                }
                catch { }
            }

            string text = null;
            object pat;
            if (focused.TryGetCurrentPattern(TextPattern.Pattern, out pat) && pat is TextPattern)
            {
                var tp = (TextPattern)pat;
                try
                {
                    text = tp.DocumentRange.GetText(MaxChars);
                }
                catch { }
            }

            if (text == null && focused.TryGetCurrentPattern(ValuePattern.Pattern, out pat) && pat is ValuePattern)
            {
                var vp = (ValuePattern)pat;
                try
                {
                    string val = vp.Current.Value;
                    if (val != null)
                    {
                        text = val.Length > MaxChars ? val.Substring(val.Length - MaxChars) : val;
                    }
                }
                catch { }
            }

            if (text == null) return 1;

            Console.WriteLine("{\"app\":" + JsonEscape(appName) + ",\"text\":" + JsonEscape(text) + "}");
            return 0;
        }
        catch
        {
            return 1;
        }
    }
}
