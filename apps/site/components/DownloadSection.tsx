"use client";

import {
  Apple,
  Check,
  Copy,
  Download,
  ExternalLink,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import { testFlight, useDownload } from "@/lib/useDownload";
import { useLatestRelease } from "@/lib/useLatestRelease";

interface DownloadItem {
  name: string;
  badge: string;
  size: string;
  description: string;
  filename: string;
  url: string;
  checksum?: string;
}

export function DownloadSection() {
  const [selectedTab, setActiveTab] = useState<
    "mac" | "windows" | "linux" | "mobile"
  >();
  const { platform } = useDownload();
  const activeTab =
    selectedTab ??
    (platform === "ios" || platform === "android"
      ? "mobile"
      : platform === "unknown"
        ? "mac"
        : platform);
  const [copiedChecksum, setCopiedChecksum] = useState<string | null>(null);

  const copyChecksum = (hash: string) => {
    navigator.clipboard.writeText(hash);
    setCopiedChecksum(hash);
    setTimeout(() => setCopiedChecksum(null), 2000);
  };

  const release = useLatestRelease();

  const downloads: Record<
    "mac" | "windows" | "linux" | "mobile",
    DownloadItem[]
  > = {
    mac: [
      {
        name: "macOS Apple Silicon & Intel",
        badge: "Recommended (.dmg)",
        size: release.downloads?.macDmg?.size || "179.0 MB",
        description:
          "Universal DMG installer with embedded Whisper.cpp and Apple MLX acceleration.",
        filename:
          release.downloads?.macDmg?.filename ??
          `Cadence-${release.version}.dmg`,
        url:
          release.downloads?.macDmg?.url ??
          "/api/download?platform=mac&format=dmg",
        checksum: release.downloads?.macDmg?.checksum,
      },
      {
        name: "macOS Standalone Archive",
        badge: "ARM64 (.zip)",
        size: release.downloads?.macZip?.size || "171.7 MB",
        description:
          "Portable standalone zip for Apple Silicon (M1/M2/M3/M4) without installer.",
        filename:
          release.downloads?.macZip?.filename ||
          `Cadence-${release.version}-arm64.zip`,
        url:
          release.downloads?.macZip?.url ??
          "/api/download?platform=mac&format=zip",
        checksum: release.downloads?.macZip?.checksum,
      },
    ],
    windows: [
      {
        name: "Windows 64-bit Installer",
        badge: "Recommended (.exe)",
        size: release.downloads?.windows?.size || "143.9 MB",
        description:
          "Official NSIS installer with automatic background tray service and instant hotkeys.",
        filename:
          release.downloads?.windows?.filename ||
          `Cadence-${release.version}-setup.exe`,
        url:
          release.downloads?.windows?.url ?? "/api/download?platform=windows",
        checksum: release.downloads?.windows?.checksum,
      },
      {
        name: "Source & Offline Bundle",
        badge: "Full Bundle (.zip)",
        size: "38.5 MB",
        description:
          "Full release source archive for custom builds, self-hosting, and inspection.",
        filename: `cadence-${release.tag}.zip`,
        url: `https://github.com/rishabh777dev/cadence/archive/refs/tags/${release.tag}.zip`,
      },
    ],
    linux: [
      {
        name: "Linux AppImage",
        badge: "Universal x64",
        size: release.downloads?.linuxAppImage?.size || "187.3 MB",
        description:
          "Self-contained executable for Ubuntu, Fedora, Arch, and all major distributions.",
        filename:
          release.downloads?.linuxAppImage?.filename ||
          `Cadence-${release.version}.AppImage`,
        url:
          release.downloads?.linuxAppImage?.url ??
          "/api/download?platform=linux&format=appimage",
        checksum: release.downloads?.linuxAppImage?.checksum,
      },
      {
        name: "Debian / Ubuntu Package",
        badge: ".deb",
        size: release.downloads?.linuxDeb?.size || "133.1 MB",
        description:
          "Native deb package with desktop shortcut, tray integration, and system services.",
        filename:
          release.downloads?.linuxDeb?.filename ||
          `Cadence-${release.version}.deb`,
        url:
          release.downloads?.linuxDeb?.url ??
          "/api/download?platform=linux&format=deb",
        checksum: release.downloads?.linuxDeb?.checksum,
      },
    ],
    mobile: [
      {
        name: "Cadence for iPhone and iPad",
        badge: testFlight ? "TestFlight Beta" : "Coming soon",
        size: "",
        description: testFlight
          ? "Install the beta with Apple TestFlight."
          : "There is no public iOS beta invitation yet.",
        filename: "TestFlight Beta",
        url: testFlight ?? "",
      },
      {
        name: "Cadence Mobile for Android",
        badge: "Direct APK (.apk)",
        size: release.downloads?.androidApk?.size || "",
        description:
          "Dictate with Groq, OpenAI or Deepgram. Audio is sent to your chosen provider. If upgrading from 0.7.6 or 0.7.7, save your data before uninstalling the old app.",
        filename:
          release.downloads?.androidApk?.filename ||
          `Cadence-${release.version}.apk`,
        url:
          release.downloads?.androidApk?.url ??
          "/api/download?platform=android",
        checksum: release.downloads?.androidApk?.checksum,
      },
    ],
  };

  return (
    <section
      id="download"
      className="py-24 relative overflow-hidden section-auto-visibility"
    >
      {/* Background radial glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[500px] bg-radial from-[#C15F3D]/8 to-transparent blur-3xl pointer-events-none -z-10" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-14">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#C15F3D]/10 text-[#C15F3D] text-xs font-mono font-medium mb-3">
            <Download className="w-3.5 h-3.5" />
            <span>Official Desktop Releases</span>
          </div>
          <h2 className="text-3xl sm:text-5xl font-serif font-normal text-[#1A1815] dark:text-[#EDE9DF]">
            Install Cadence on{" "}
            <span className="italic text-[#C15F3D]">your device</span>.
          </h2>
          <p className="mt-4 text-[#787368] dark:text-[#A19B8E] text-base sm:text-lg">
            Free forever, open source, and self-hosted friendly. Select your
            platform below to download the latest signed build.
          </p>
        </div>

        {/* Platform Selector Tabs */}
        <div className="flex justify-center mb-8 sm:mb-10 px-2">
          <div className="inline-flex max-w-full overflow-x-auto no-scrollbar p-1 sm:p-1.5 rounded-2xl bg-[#F0ECE1] dark:bg-[#1A1916] border border-[#E2DBD0] dark:border-[#2B2823]">
            <button
              type="button"
              onClick={() => setActiveTab("mac")}
              className={`flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === "mac"
                  ? "bg-white dark:bg-[#2A2720] text-[#1A1815] dark:text-[#EDE9DF] shadow-xs font-semibold"
                  : "text-[#787368] dark:text-[#A19B8E] hover:text-[#1A1815] dark:hover:text-[#EDE9DF]"
              }`}
            >
              <Apple className="w-4 h-4" />
              <span>macOS</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("windows")}
              className={`flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === "windows"
                  ? "bg-white dark:bg-[#2A2720] text-[#1A1815] dark:text-[#EDE9DF] shadow-xs font-semibold"
                  : "text-[#787368] dark:text-[#A19B8E] hover:text-[#1A1815] dark:hover:text-[#EDE9DF]"
              }`}
            >
              <Monitor className="w-4 h-4" />
              <span>Windows</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("linux")}
              className={`flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === "linux"
                  ? "bg-white dark:bg-[#2A2720] text-[#1A1815] dark:text-[#EDE9DF] shadow-xs font-semibold"
                  : "text-[#787368] dark:text-[#A19B8E] hover:text-[#1A1815] dark:hover:text-[#EDE9DF]"
              }`}
            >
              <Terminal className="w-4 h-4" />
              <span>Linux</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("mobile")}
              className={`flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-all whitespace-nowrap shrink-0 ${
                activeTab === "mobile"
                  ? "bg-white dark:bg-[#2A2720] text-[#1A1815] dark:text-[#EDE9DF] shadow-xs font-semibold"
                  : "text-[#787368] dark:text-[#A19B8E] hover:text-[#1A1815] dark:hover:text-[#EDE9DF]"
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Mobile</span>
            </button>
          </div>
        </div>

        {/* Download Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          {downloads[activeTab].map((item) => (
            <div
              key={item.name}
              className="p-5 sm:p-8 rounded-3xl bg-[#FAF7F2] dark:bg-[#1A1916] border border-[#E2DBD0] dark:border-[#2B2823] shadow-md hover:border-[#C15F3D]/50 transition-all flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-[#C15F3D]/10 text-[#C15F3D] font-medium">
                    {item.badge}
                  </span>
                  <span className="text-xs font-mono text-[#787368] dark:text-[#A19B8E]">
                    {item.size}
                  </span>
                </div>

                <h3 className="text-xl font-semibold text-[#1A1815] dark:text-[#EDE9DF] mb-2">
                  {item.name}
                </h3>
                <p className="text-sm text-[#787368] dark:text-[#A19B8E] leading-relaxed mb-6">
                  {item.description}
                </p>
              </div>

              <div className="space-y-3">
                {item.url && (
                  <a
                    href={item.url}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3.5 rounded-xl bg-[#C15F3D] hover:bg-[#AA4E2F] text-white font-medium text-sm shadow-xs transition-all hover:scale-[1.01] active:scale-[0.99] text-center"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span className="truncate">Download {item.filename}</span>
                  </a>
                )}

                {/* Checksum & verification */}
                {item.checksum && (
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#787368] dark:text-[#A19B8E] pt-2">
                    <span
                      className="truncate max-w-[170px] xs:max-w-[220px]"
                      title={item.checksum}
                    >
                      SHA: {item.checksum.slice(0, 16)}...
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        item.checksum && copyChecksum(item.checksum)
                      }
                      className="flex items-center gap-1 hover:text-[#1A1815] dark:hover:text-[#EDE9DF] transition-colors shrink-0"
                    >
                      {copiedChecksum === item.checksum ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-500">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy SHA</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Developer CLI Option */}
        <div className="mt-10 sm:mt-12 max-w-4xl mx-auto p-4 sm:p-6 rounded-2xl bg-white/60 dark:bg-black/20 border border-[#E2DBD0] dark:border-[#2B2823] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-black/5 dark:bg-white/5 border border-[#E2DBD0] dark:border-[#2B2823] shrink-0">
              <Terminal className="w-5 h-5 text-[#C15F3D]" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[#1A1815] dark:text-[#EDE9DF]">
                Building from source or running headless?
              </div>
              <div className="text-xs text-[#787368] dark:text-[#A19B8E] font-mono">
                pnpm clone & build with embedded MLX / Whisper
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <code className="px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-mono bg-black/5 dark:bg-white/5 rounded-lg border border-[#E2DBD0] dark:border-[#2B2823] text-[#1A1815] dark:text-[#EDE9DF] select-all break-all sm:break-normal flex-1 sm:flex-initial">
              git clone https://github.com/rishabh777dev/cadence.git
            </code>
            <a
              href="https://github.com/rishabh777dev/cadence"
              target="_blank"
              rel="noreferrer"
              className="p-2 rounded-lg border border-[#E2DBD0] dark:border-[#2B2823] hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
              title="GitHub Repository"
            >
              <ExternalLink className="w-4 h-4 text-[#787368]" />
            </a>
          </div>
        </div>

        {/* System Requirements Grid */}
        <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-4xl mx-auto text-xs font-mono text-[#787368] dark:text-[#A19B8E] text-center">
          <div className="p-4 rounded-xl border border-[#E2DBD0]/60 dark:border-[#2B2823]/60 bg-white/30 dark:bg-black/10">
            <div className="font-semibold text-[#1A1815] dark:text-[#EDE9DF] mb-1">
              Apple macOS
            </div>
            <div>macOS 12.0 (Monterey) or later</div>
            <div className="text-[#C15F3D] mt-1">Apple Silicon recommended</div>
          </div>
          <div className="p-4 rounded-xl border border-[#E2DBD0]/60 dark:border-[#2B2823]/60 bg-white/30 dark:bg-black/10">
            <div className="font-semibold text-[#1A1815] dark:text-[#EDE9DF] mb-1">
              Microsoft Windows
            </div>
            <div>Windows 10 / 11 (64-bit)</div>
            <div className="text-[#C15F3D] mt-1">
              DirectSound & WASAPI support
            </div>
          </div>
          <div className="p-4 rounded-xl border border-[#E2DBD0]/60 dark:border-[#2B2823]/60 bg-white/30 dark:bg-black/10">
            <div className="font-semibold text-[#1A1815] dark:text-[#EDE9DF] mb-1">
              Linux Distributions
            </div>
            <div>Ubuntu 20.04+, Fedora 36+, Arch</div>
            <div className="text-[#C15F3D] mt-1">Wayland & X11 supported</div>
          </div>
        </div>
      </div>
    </section>
  );
}
