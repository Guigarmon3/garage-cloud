import { useState } from "react";
import type { CarImage } from "@shared/types";
import { Icon } from "./Icon";

interface MediaImageProps {
  image: CarImage | undefined;
  width: 400 | 800 | 1800;
  sizes?: string;
  alt: string;
  priority?: boolean;
  className?: string;
}

export function MediaImage({
  image,
  width,
  sizes = "100vw",
  alt,
  priority = false,
  className,
}: MediaImageProps) {
  const [localFailed, setLocalFailed] = useState(false);
  const [allFailed, setAllFailed] = useState(false);

  if (!image || allFailed) {
    return (
      <div
        className={`media-fallback ${className ?? ""}`}
        style={image?.avg ? { backgroundColor: image.avg } : undefined}
        role="img"
        aria-label={alt}
      >
        <Icon name="car" size={30} />
      </div>
    );
  }

  const useLocal = Boolean(image.local) && !localFailed;
  const src = useLocal
    ? image.local![`w${width}`]
    : `/coches/api/img?u=${encodeURIComponent(image.remote)}`;
  const srcSet = useLocal
    ? `${image.local!.w400} 400w, ${image.local!.w800} 800w, ${image.local!.w1800} 1800w`
    : undefined;

  return (
    <img
      className={className}
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      width={image.width}
      height={image.height}
      loading={priority ? "eager" : "lazy"}
      decoding={priority ? "sync" : "async"}
      fetchPriority={priority ? "high" : "auto"}
      style={image.avg ? { backgroundColor: image.avg } : undefined}
      onError={() => {
        if (useLocal) setLocalFailed(true);
        else setAllFailed(true);
      }}
    />
  );
}

export function imageProgress(images: CarImage[]) {
  const ready = images.filter((image) => image.status === "ready").length;
  const failed = images.filter((image) => image.status === "failed").length;
  return { ready, failed, total: images.length };
}
