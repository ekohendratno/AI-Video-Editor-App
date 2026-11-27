"use client"

import { exportPlainUrl } from "@/lib/export/urls"

/**
 * Plays the shared MP4 directly. Local exports are served by the app; legacy ImageKit exports
 * continue to play from their original MP4 without generating HLS renditions.
 */
export function SharePlayer({
  mp4Url,
  width,
  height,
}: {
  mp4Url: string
  width: number
  height: number
}) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl bg-black shadow-lg"
      // The video's own shape, as large as fits: full width for landscape, ~72% of the screen tall for vertical.
      style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, 48rem, calc(72svh * ${width / height}))` }}
    >
      <video src={exportPlainUrl(mp4Url)} controls playsInline preload="metadata" className="size-full object-contain" />
    </div>
  )
}
