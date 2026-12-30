'use client';

import React from 'react';

interface SpriteProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  scale?: number;
  className?: string;
}

export function PixelImage({ src, alt, width, height, scale = 2, className = '' }: SpriteProps) {
  return (
    <img
      src={src}
      alt={alt}
      width={width * scale}
      height={height * scale}
      draggable={false}
      className={`pixel-img ${className}`}
      style={{ width: width * scale, height: height * scale }}
    />
  );
}

interface SheetProps {
  src: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  scale?: number;
  durationSec?: number;
  loop?: boolean;
  stillFrame?: number;
  className?: string;
  ariaLabel?: string;
}

/**
 * Pure CSS steps() sprite-sheet player.
 * Scales strictly by integer multiples so pixels remain razor-sharp.
 * Automatically pauses/freezes on the final/still frame when prefers-reduced-motion is enabled.
 */
export function SpriteSheet({
  src,
  frameWidth,
  frameHeight,
  frames,
  scale = 2,
  durationSec = 0.8,
  loop = true,
  stillFrame,
  className = '',
  ariaLabel,
}: SheetProps) {
  const w = frameWidth * scale;
  const h = frameHeight * scale;
  const totalW = frameWidth * frames * scale;
  const endPos = -totalW;
  const staticOffset = typeof stillFrame === 'number' ? -(stillFrame * w) : -((frames - 1) * w);

  return (
    <div
      role={ariaLabel ? 'img' : undefined}
      aria-label={ariaLabel}
      className={`sprite-sheet ${loop ? 'sprite-loop' : 'sprite-once'} ${className}`}
      style={
        {
          width: w,
          height: h,
          backgroundImage: `url(${src})`,
          backgroundSize: `${totalW}px ${h}px`,
          backgroundPosition: `${typeof stillFrame === 'number' ? staticOffset : 0}px 0px`,
          '--sheet-end': `${endPos}px`,
          '--sheet-last': `${-((frames - 1) * w)}px`,
          '--sheet-steps': frames,
          '--sheet-duration': `${durationSec}s`,
        } as React.CSSProperties
      }
    />
  );
}

export function AvatarSprite({ id, scale = 3, className = '' }: { id: string; scale?: number; className?: string }) {
  return (
    <PixelImage
      src={`/sprites/avatars/${id || 'pigeon'}.png`}
      alt={`${id} avatar`}
      width={16}
      height={16}
      scale={scale}
      className={className}
    />
  );
}
