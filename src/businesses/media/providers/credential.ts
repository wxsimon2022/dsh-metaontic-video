// Accept a pasted Authorization header without sending a duplicate Bearer prefix.
export function normalizeCredential(raw:unknown) {
  if (typeof raw!=='string') return '';
  // Accept a single quoted value copied from a config file. Never join lines or keys.
  const value=raw.trim().replace(/^(['"])([^'"\r\n]+)\1$/, '$2').trim();
  const token=value.replace(/^(?:authorization:[ \t]*)?bearer(?:[ \t]+|$)/i,'');
  return /[^\x21-\x7e]|['"]|^\*+$|\*{4,}|^authorization:|^bearer$/i.test(token) ? '' : token;
}
