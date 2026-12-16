"use client";

import { useEffect, useState } from "react";
import { detectPlatform } from "./platform";

const names = {
  android: "Android",
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
  ios: "iOS",
  unknown: "",
};
export const testFlight = process.env.NEXT_PUBLIC_TESTFLIGHT_URL?.match(
  /^https:\/\/testflight\.apple\.com\/join\/[a-zA-Z0-9]+$/,
)?.[0];

export function useDownload() {
  const [platform, setPlatform] =
    useState<ReturnType<typeof detectPlatform>>("unknown");
  useEffect(() => {
    setPlatform(detectPlatform(navigator.userAgent, navigator.maxTouchPoints));
  }, []);
  const url =
    platform === "ios"
      ? (testFlight ?? "#download")
      : platform === "unknown"
        ? "#download"
        : `/api/download?platform=${platform}`;
  const label =
    platform === "ios"
      ? testFlight
        ? "Join TestFlight"
        : "iOS availability"
      : platform === "unknown"
        ? "Downloads"
        : `Download for ${names[platform]}`;
  return { platform, url, label };
}
