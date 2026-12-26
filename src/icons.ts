/** Icon set: 24px grid, filled shapes, drawn in the current text colour. */

function svg(body: string, size: number): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
}

function shape(path: string, size = 22): string {
  return svg(`<path fill="currentColor" fill-rule="evenodd" d="${path}"/>`, size);
}

/** A circular arrow with the number of seconds it jumps set inside it. */
function jump(path: string): string {
  return svg(
    `<path fill="currentColor" d="${path}"/><text x="12" y="16.1" fill="currentColor" font-size="7.6" font-weight="800" text-anchor="middle">10</text>`,
    30,
  );
}

export const icons = {
  play: shape("M8 5v14l11-7z"),
  pause: shape("M6 19h4V5H6zm8-14v14h4V5z"),
  info: shape(
    "M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z",
  ),
  plus: shape("M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"),
  check: shape("m9 16.2-3.5-3.5-1.4 1.4L9 19 20.3 7.7l-1.4-1.4z"),
  close: shape(
    "M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7 2.9 18.3 9.2 12 2.9 5.7 4.3 4.3l6.3 6.3 6.3-6.3z",
    24,
  ),
  back: shape("M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z", 26),
  chevronLeft: shape("M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z", 30),
  chevronRight: shape("M8.6 16.6 10 18l6-6-6-6-1.4 1.4L13.2 12z", 30),
  chevronDown: shape("M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z"),
  search: shape(
    "M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 13 15.2l.3.3v.8l5 5 1.5-1.5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z",
  ),
  star: shape(
    "M12 17.3 18.2 21l-1.6-7L22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2 7.5 14l-1.7 7z",
    15,
  ),
  thumbUp: shape(
    "M9 21h9c.8 0 1.5-.5 1.8-1.2l3-7.1c.1-.2.2-.5.2-.7v-2a2 2 0 0 0-2-2h-6.3l.9-4.6v-.3c0-.4-.2-.8-.4-1.1L14.2 1 7.6 7.6C7.2 8 7 8.5 7 9v10c0 1.1.9 2 2 2zM9 9l4.3-4.3L12 10h9v2l-3 7H9zM1 9h4v12H1z",
  ),
  thumbUpFilled: shape(
    "M1 21h4V9H1zm22-11a2 2 0 0 0-2-2h-6.3l.9-4.6v-.3c0-.4-.2-.8-.4-1.1L14.2 1 7.6 7.6C7.2 8 7 8.5 7 9v10c0 1.1.9 2 2 2h9c.8 0 1.5-.5 1.8-1.2l3-7.1c.1-.2.2-.5.2-.7z",
  ),
  thumbDown: shape(
    "M15 3H6c-.8 0-1.5.5-1.8 1.2l-3 7.1c-.1.2-.2.5-.2.7v2c0 1.1.9 2 2 2h6.3l-.9 4.6v.3c0 .4.2.8.4 1.1L9.8 23l6.6-6.6c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2zm0 12-4.3 4.3L12 14H3v-2l3-7h9zm4-12h4v12h-4z",
  ),
  thumbDownFilled: shape(
    "M15 3H6c-.8 0-1.5.5-1.8 1.2l-3 7.1c-.1.2-.2.5-.2.7v2c0 1.1.9 2 2 2h6.3l-.9 4.6v.3c0 .4.2.8.4 1.1L9.8 23l6.6-6.6c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2zm4 0v12h4V3z",
  ),
  heart: shape(
    "M16.5 3A6 6 0 0 0 12 5.1 6 6 0 0 0 7.5 3 5.5 5.5 0 0 0 2 8.5c0 3.8 3.4 6.9 8.6 11.5l1.4 1.3 1.4-1.3C18.6 15.4 22 12.3 22 8.5 22 5.4 19.6 3 16.5 3zm-4.4 15.6-.1.1-.1-.1C7.1 14.2 4 11.4 4 8.5 4 6.5 5.5 5 7.5 5c1.5 0 3 1 3.6 2.4h1.9C13.5 6 15 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.9-3.1 5.7-7.9 10.1z",
  ),
  heartFilled: shape(
    "m12 21.3-1.4-1.3C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3 9.2 3 10.9 3.8 12 5.1A6 6 0 0 1 16.5 3C19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.5z",
  ),
  share: shape(
    "m16 5-1.4 1.4L13 4.8V16h-2V4.8L9.4 6.4 8 5l4-4zm4 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10c0-1.1.9-2 2-2h3v2H6v11h12V10h-3V8h3a2 2 0 0 1 2 2z",
  ),
  trailer: shape(
    "m18 4 2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V4zM4 10h16v8H4z",
  ),
  edit: shape(
    "M3 17.2V21h3.8L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.9 1.9 3.8 3.7z",
  ),
  trash: shape("M6 19c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"),
  recent: shape(
    "M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.1 4.9l-1.4 1.5A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z",
  ),
  dice: shape(
    "M19 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM7.5 18a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0-9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4.5 4.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm4.5 4.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm0-9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z",
  ),
  // Player
  back10: jump("M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"),
  forward10: jump("M12 5V1l5 5-5 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z"),
  volumeHigh: shape(
    "M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z",
    28,
  ),
  volumeLow: shape("M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z", 28),
  volumeOff: shape(
    "M16.5 12A4.5 4.5 0 0 0 14 8v2.2l2.4 2.4.1-.6zm2.5 0c0 .9-.2 1.8-.5 2.6l1.5 1.5A8.8 8.8 0 0 0 21 12a9 9 0 0 0-7-8.8v2.1a7 7 0 0 1 5 6.7zM4.3 3 3 4.3 7.7 9H3v6h4l5 5v-6.7l4.2 4.2c-.6.5-1.4.9-2.2 1.2v2.1a9 9 0 0 0 3.7-1.9L19.7 21l1.3-1.3-9-9zM12 4 9.9 6.1 12 8.2z",
    28,
  ),
  fullscreen: shape("M7 14H5v5h5v-2H7zm-2-4h2V7h3V5H5zm12 7h-3v2h5v-5h-2zM14 5v2h3v3h2V5z", 30),
  fullscreenExit: shape(
    "M5 16h3v3h2v-5H5zm3-8H5v2h5V5H8zm6 11h2v-3h3v-2h-5zm2-11V5h-2v5h5V8z",
    30,
  ),
  pictureInPicture: shape(
    "M19 11h-8v6h8zm4 8V5a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h18a2 2 0 0 0 2-2zm-2 0H3V5h18z",
    26,
  ),
  next: shape("m6 18 8.5-6L6 6zM16 6v12h2V6z", 28),
  episodes: shape("M8 3h13v10H8zm2 2v6h9V5zM5.5 7H4v10h13v-1.5H5.5zM2.5 11H1v10h13v-1.5H2.5z", 27),
  subtitles: shape(
    "M20 4H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H4V6h16zM6 10h2v2H6zm4 0h8v2h-8zM6 14h8v2H6zm10 0h2v2h-2z",
    28,
  ),
  tune: shape(
    "M3 17v2h6v-2zM3 5v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z",
    26,
  ),
  replay: shape("M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"),
};
