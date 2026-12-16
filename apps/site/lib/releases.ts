export const REPO_OWNER = "rishabh777dev";
export const REPO_NAME = "cadence";
export const FALLBACK_TAG = "v0.7.9";
export const FALLBACK_VERSION = "0.7.9";

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
  digest?: string;
  content_type?: string;
}

export interface ReleaseFallbackSource {
  tag: string;
  version: string;
  assets: ReleaseAsset[];
}

export interface ReleaseInfo {
  tag: string;
  version: string;
  name: string;
  htmlUrl: string;
  publishedAt: string;
  assets: ReleaseAsset[];
  fallbackReleases?: ReleaseFallbackSource[];
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function getFilenameForTarget(
  version: string,
  platform: "windows" | "mac" | "linux" | "android",
  format?: string,
  arch?: string,
): string {
  const v = version.replace(/^v/, "");
  if (platform === "windows") {
    return `Cadence-${v}-setup.exe`;
  }
  if (platform === "mac") {
    if (format === "zip" || arch === "arm64") {
      return `Cadence-${v}-arm64.zip`;
    }
    return `Cadence-${v}.dmg`;
  }
  if (platform === "linux") {
    if (format === "deb") {
      return `Cadence-${v}.deb`;
    }
    return `Cadence-${v}.AppImage`;
  }
  if (platform === "android") {
    return `Cadence-${v}.apk`;
  }
  return `Cadence-${v}-setup.exe`;
}

function findMatchingAsset(
  assets: ReleaseAsset[] | undefined,
  platform: "windows" | "mac" | "linux",
  format?: string,
  arch?: string,
): ReleaseAsset | undefined {
  if (!assets || assets.length === 0) return undefined;

  return assets.find((a) => {
    const lower = a.name.toLowerCase();
    if (platform === "windows") {
      return lower.endsWith(".exe");
    }
    if (platform === "mac") {
      if (format === "zip" || arch === "arm64") {
        return lower.endsWith("-arm64.zip") || lower.endsWith(".zip");
      }
      return lower.endsWith(".dmg");
    }
    if (platform === "linux") {
      if (format === "deb") {
        return lower.endsWith(".deb");
      }
      return lower.endsWith(".appimage");
    }
    return false;
  });
}

function mapGitHubAssets(rawAssets: unknown): ReleaseAsset[] {
  if (!Array.isArray(rawAssets)) return [];
  return rawAssets.map(
    (a: {
      name: string;
      browser_download_url: string;
      size?: number;
      digest?: string;
      content_type?: string;
    }) => ({
      digest: a.digest,
      name: a.name,
      browser_download_url: a.browser_download_url,
      size: a.size || 0,
      content_type: a.content_type,
    }),
  );
}

function sha256(asset: ReleaseAsset) {
  return asset.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1];
}

export function resolveDownloadUrl(
  release: ReleaseInfo,
  platform: "windows" | "mac" | "linux" | "android",
  format?: string,
  arch?: string,
): {
  url: string;
  filename: string;
  size?: string;
  tag?: string;
  checksum?: string;
} {
  const filename = getFilenameForTarget(
    release.version,
    platform,
    format,
    arch,
  );

  // Never downgrade below the verified APK if GitHub returns stale releases.
  if (platform === "android") {
    for (const candidate of [release, ...(release.fallbackReleases ?? [])]) {
      if (!/^\d+\.\d+\.\d+$/.test(candidate.version)) continue;
      const [major, minor, patch] = candidate.version.split(".").map(Number);
      const [baseMajor, baseMinor, basePatch] =
        FALLBACK_VERSION.split(".").map(Number);
      if (
        major < baseMajor ||
        (major === baseMajor && minor < baseMinor) ||
        (major === baseMajor && minor === baseMinor && patch < basePatch)
      )
        continue;
      const name = getFilenameForTarget(candidate.version, "android");
      const apk = candidate.assets.find(
        (asset) => asset.name === name && asset.size > 0,
      );
      if (apk)
        return {
          url: apk.browser_download_url,
          filename: name,
          tag: candidate.tag,
          size: formatFileSize(apk.size),
          checksum: sha256(apk),
        };
    }
    // Known published asset even when GitHub returns stale or incomplete metadata.
    return {
      url: "https://github.com/rishabh777dev/cadence/releases/download/v0.7.9/Cadence-0.7.9.apk",
      tag: "v0.7.9",
      filename: "Cadence-0.7.9.apk",
      size: formatFileSize(109093679),
      checksum:
        "6f975d4dbf208c79cacb51758dcf83496cc03e42f53fdf3e92a7539127617d2d",
    };
  }

  // Check primary release assets first
  const primaryAsset = findMatchingAsset(
    release.assets,
    platform,
    format,
    arch,
  );
  if (primaryAsset) {
    return {
      url: primaryAsset.browser_download_url,
      filename: primaryAsset.name,
      size: formatFileSize(primaryAsset.size),
      checksum: sha256(primaryAsset),
      tag: release.tag,
    };
  }

  // If the latest release omitted this platform asset (e.g. a platform job failed),
  // fall back to the newest published release that actually includes it.
  if (release.fallbackReleases) {
    for (const fallback of release.fallbackReleases) {
      const fallbackAsset = findMatchingAsset(
        fallback.assets,
        platform,
        format,
        arch,
      );
      if (fallbackAsset) {
        return {
          url: fallbackAsset.browser_download_url,
          filename: fallbackAsset.name,
          size: formatFileSize(fallbackAsset.size),
          checksum: sha256(fallbackAsset),
          tag: fallback.tag,
        };
      }
    }
  }

  // Deterministic GitHub direct download URL
  const directUrl = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${release.tag}/${filename}`;
  return {
    url: directUrl,
    filename,
    tag: release.tag,
  };
}

export async function getLatestRelease(): Promise<ReleaseInfo> {
  // Method 1: GitHub REST API with 60-second caching (fetch recent releases for per-asset fallback)
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "Cadence-Website",
    };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const res = await fetch(
      `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=10`,
      {
        headers,
        next: { revalidate: 60 },
      },
    );

    if (res.ok) {
      const list = await res.json();
      const published = Array.isArray(list)
        ? list.filter(
            (r: { draft?: boolean; prerelease?: boolean; tag_name?: string }) =>
              !r?.draft && !r?.prerelease && Boolean(r?.tag_name),
          )
        : [];
      const latest = published[0];

      if (latest?.tag_name) {
        const tag = latest.tag_name;
        const version = tag.replace(/^v/, "");
        const fallbackReleases: ReleaseFallbackSource[] = published
          .slice(1)
          .map(
            (r: {
              tag_name: string;
              assets?: unknown;
            }): ReleaseFallbackSource => ({
              tag: r.tag_name,
              version: r.tag_name.replace(/^v/, ""),
              assets: mapGitHubAssets(r.assets),
            }),
          );

        return {
          tag,
          version,
          name: latest.name || `Cadence ${tag}`,
          htmlUrl:
            latest.html_url ||
            `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${tag}`,
          publishedAt: latest.published_at || new Date().toISOString(),
          assets: mapGitHubAssets(latest.assets),
          fallbackReleases,
        };
      }
    }
  } catch (error) {
    console.warn("Failed to fetch release from GitHub API:", error);
  }

  // Method 2: Public GitHub HTML releases redirect (Zero API rate limits)
  try {
    const headRes = await fetch(
      `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`,
      {
        method: "HEAD",
        redirect: "manual",
        next: { revalidate: 60 },
      },
    );

    const location = headRes.headers.get("location");
    if (location) {
      const match = location.match(/\/tag\/(v?[0-9][a-zA-Z0-9.-]*)/);
      if (match?.[1]) {
        const rawTag = match[1];
        const tag = rawTag.startsWith("v") ? rawTag : `v${rawTag}`;
        const version = tag.replace(/^v/, "");
        return {
          tag,
          version,
          name: `Cadence ${tag}`,
          htmlUrl: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${tag}`,
          publishedAt: new Date().toISOString(),
          assets: [],
        };
      }
    }
  } catch (error) {
    console.warn("Failed to probe GitHub release redirect:", error);
  }

  // Method 3: Fallback baseline release
  return {
    tag: FALLBACK_TAG,
    version: FALLBACK_VERSION,
    name: `Cadence ${FALLBACK_TAG} Desktop Release`,
    htmlUrl: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${FALLBACK_TAG}`,
    publishedAt: "2026-12-16T10:46:48Z",
    assets: [],
  };
}
