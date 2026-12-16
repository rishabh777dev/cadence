export function detectPlatform(
  ua: string,
  touches = 0,
): "android" | "ios" | "mac" | "windows" | "linux" | "unknown" {
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && touches > 1))
    return "ios";
  if (/windows/i.test(ua)) return "windows";
  if (/linux/i.test(ua)) return "linux";
  if (/macintosh|mac os x/i.test(ua)) return "mac";
  return "unknown";
}
