"use client";

import Image from "next/image";
import { useState } from "react";

/**
 * The profile's cover picture, filling the header's band. A cover the proxy cannot serve (the
 * original is gone, which is common on old profiles) leaves the plain band, not a broken image.
 */
export function ProfileCover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Image
      src={src}
      alt=""
      fill
      sizes="(max-width: 640px) 100vw, 760px"
      loading="eager"
      className="object-cover max-sm:rounded-none sm:rounded-t-xl"
      onError={() => setFailed(true)}
    />
  );
}
