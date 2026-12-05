/** Text helpers that never split a surrogate pair (a split pair makes MariaDB JSON columns reject the value). */
function truncate(str, max) {
  if (str === null || str === undefined) return str;
  const s = String(str);
  if (s.length <= max) return s;
  const chars = Array.from(s);
  let out = '';
  for (const ch of chars) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

module.exports = { truncate };
