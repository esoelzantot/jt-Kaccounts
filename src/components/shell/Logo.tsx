/* eslint-disable @next/next/no-img-element */

/** J&T Express wordmark (public/brand/jt-logo.png, 482x130). */
export function Logo({ size = 28 }: { size?: number }) {
  return <img src="/brand/jt-logo.png" alt="J&T Express" height={size} width={Math.round((size * 482) / 130)} style={{ display: 'block', blockSize: size, inlineSize: 'auto' }} />;
}

/** The J&T mascot (public/brand/jt-mascot.png, 311x413). Decorative. */
export function Mascot({ height = 160, className }: { height?: number; className?: string }) {
  return (
    <img
      src="/brand/jt-mascot.png"
      alt=""
      aria-hidden
      className={className}
      height={height}
      width={Math.round((height * 311) / 413)}
      style={{ display: 'block', blockSize: height, inlineSize: 'auto' }}
    />
  );
}
