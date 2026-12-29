// What happened lately, kept in memory only, for a problem report the player can
// choose to copy. Nothing is sent or stored. Pure.
export function createLog({ kept = 50, now = () => Date.now() } = {}) {
  const rows = [];
  return {
    rows,
    add(what, detail = '') { rows.push({ at: now(), what, detail }); if (rows.length > kept) rows.shift(); },
    // about: { label: text } printed first. state: the game, so it can be set up again.
    report({ error, about = {}, state = null }) {
      const time = at => new Date(at).toISOString().slice(11, 23);
      return ['TileFirst Mahjong problem report', ...Object.entries(about).map(([k, v]) => `${k}: ${v}`), '', `Error: ${error ? error.stack || error : 'none'}`,
        ...(error && error.cause ? [`Cause: ${error.cause.stack || error.cause}`] : []), '', 'What happened before it (UTC):', ...rows.map(r => `${time(r.at)} ${r.what}${r.detail ? ` ${r.detail}` : ''}`), '', `Game: ${JSON.stringify(state)}`].join('\n');
    },
  };
}
