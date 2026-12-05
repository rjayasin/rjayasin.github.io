// Shared by /projects/ and each project's own page; loaded at the end of <body>.
Common.paintFavicon({ glyph: '🛠️', fontSize: 44, transparent: true });
Common.initDarkMode();
Common.initSitemapShortcut();

// Clips are played from here rather than with `autoplay`, so reduced motion gets controls instead.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const video of document.querySelectorAll('.clips video')) {
  if (reduceMotion) video.controls = true;
  else video.play().catch(() => (video.controls = true));
}
