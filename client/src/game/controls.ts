// Same line weight and silhouette on devices with different symbol fonts.
const paths = {
  menu:"M4 6h16M4 12h16M4 18h16",
  camera:"M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  bell:"M5 16c3-3 0-11 7-11s4 8 7 11l1 1H4zM10 20q2 2 4 0M12 3v2",
  map:"M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16",
  sound:"M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6M19 6q6 6 0 12",
  muted:"M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6",
  help:"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0 M9 9a3 3 0 1 1 5 2.3Q12 13 12 14m0 3v.1",
  expand:"M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  morning:"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  golden:"M5 14a7 7 0 0 1 14 0M2 15h20M6 19h12M12 2v2M3 6l2 2m14 0 2-2",
  sunset:"M6 15a6 6 0 0 1 12 0 M12 2v4m-3-2 3 3 3-3M2 15h20M5 18h14M9 21h6",
  night:"M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15zM17 3v6m-3-3h6",
  bike:"M9 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0m14 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0M5 16l4-8h7l-5 8H5m6 0L8 5H6m13 11L15 4h3",
};
export function icon(name:keyof typeof paths) {
  return `<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export function vehicleMark(id:string) {
  const electric = id==="ebike"||id==="escooter";
  const shape = id.endsWith("bike") ?
    '<circle cx="15" cy="33" r="11"/><circle cx="57" cy="33" r="11"/><path d="M15 33l12-17h23L33 33H15m18 0L25 10h-5m37 23L47 6h8"/>' :
    id.endsWith("scooter") ?
    '<circle cx="13" cy="39" r="5"/><circle cx="56" cy="39" r="5"/><path d="M13 36h30l10-9m3 12L49 6h-9M10 30q7-3 11 6"/>' :
    id==="roller" ?
    '<path d="M20 6h16l3 15 15 4q6 2 4 8H20zM20 14h16M36 23h6"/><circle cx="25" cy="40" r="4"/><circle cx="38" cy="40" r="4"/><circle cx="51" cy="40" r="4"/>' :
    '<path d="M4 20q4 7 12 7h40q8 0 12-7M15 23h42"/><circle cx="19" cy="35" r="5"/><circle cx="53" cy="35" r="5"/>';
  return `<svg aria-hidden="true" width="62" height="36" viewBox="0 0 72 48" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke="currentColor">${shape}${electric?'<path fill="#ffc656" stroke="#172636" stroke-width="1.4" d="M32 1L18 18h9l-3 13 15-19h-9z"/>':""}</svg>`;
}
