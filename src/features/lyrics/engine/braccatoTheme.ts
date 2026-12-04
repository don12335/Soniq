export const braccatoThemeCss = `
.blyrics-container {
  --blyrics-font-family: "Satoshi", var(--font-inter), system-ui, sans-serif;
  --blyrics-font-size: 2rem;
  --blyrics-font-weight: 600;
  --blyrics-line-height: 1.4;
  --blyrics-padding: 1.25rem;
  --blyrics-glow-color: transparent;
  --blyrics-highlight-color: transparent;
  --blyrics-scale: 1;
  --blyrics-animate-word-wobble: 0;
  --blyrics-wobble-duration: 0s;
  --blyrics-word-wobble-transform-from: none;
  --blyrics-word-wobble-transform-peak: none;
  --blyrics-word-wobble-transform-settle: none;
  --blyrics-word-wobble-transform-to: none;

  /* The sweep fills each word through a soft band instead of a hard edge. The
     band is 40% of the word and the travel stays at 1.6 units so a word still
     fills over its own duration. */
  --blyrics-highlight-swipe-start-from: -0.5;
  --blyrics-highlight-swipe-end-from: -0.1;
  --blyrics-highlight-swipe-start-to: 1.1;
  --blyrics-highlight-swipe-end-to: 1.5;
}

/* A phone is too narrow for 2rem lyrics: a line that does not fit is clipped by
   the container's overflow-x rather than shrunk. */
@media (max-width: 768px) {
  .blyrics-container {
    --blyrics-font-size: 1.5rem;
    --blyrics-padding: 0.875rem;
  }
}

.blyrics-container > div {
  transform: none !important;
}

.blyrics-container > div:hover {
  transform: none !important;
}

/* The package keeps a whole word group on one line so a word split into
   syllables never breaks apart. Scripts without spaces arrive as one group per
   line, which then runs off the side. Inline words restore the browser's own
   rules: no break inside a Latin word, breaks between CJK characters. */
.blyrics-word-group {
  white-space: normal;
  overflow-wrap: break-word;
}

.blyrics-word-group .blyrics--word,
.blyrics-word-group:not(.blyrics-word-group-long) .blyrics--word {
  display: inline;
}

.blyrics-background-lyric {
  font-size: 0.9em;
}

.blyrics--word,
.blyrics--word::after,
.blyrics-word-highlight {
  --blyrics-glow-color: transparent;
  --blyrics-highlight-color: transparent;
  transform: none !important;
}

.blyrics--word[data-long-word],
.blyrics--word[data-long-word]::after,
.blyrics--word[data-long-word] > .blyrics-word-highlight {
  --blyrics-glow-color: color(display-p3 1 1 1 / 1);
  --blyrics-highlight-color: color(display-p3 1 1 1 / 1);
  transform: none !important;
}
`;
