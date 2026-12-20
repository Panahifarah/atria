export type SearchIntent = { kind: 'url'; url: string } | { kind: 'search'; query: string };

/** Endings that look like a domain but nearly always mean a file or a technology name. */
const NOT_A_TLD = new Set(
  'bmp c cfg conf cpp css csv doc docx exe gif go h htm html ini java jpeg jpg js json jsx kt lock log mjs pdf php png ppt pptx svg toml ts tsx txt vue webp xls xlsx xml yaml yml'.split(
    ' ',
  ),
);

const LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u;

/**
 * Decides whether the text is an address or something to search for. When in doubt it searches:
 * a wrong search is one click from the right page, a wrong address is an error screen.
 */
export function resolveInput(input: string): SearchIntent | null {
  const text = input.trim();
  if (!text) return null;

  // A leading "?" always searches, as it does in browser address bars.
  if (text.startsWith('?')) {
    const query = text.slice(1).trim();
    return query ? { kind: 'search', query } : null;
  }

  const url = toUrl(text);
  return url ? { kind: 'url', url } : { kind: 'search', query: text };
}

function toUrl(text: string): string | null {
  // A scheme leaves no doubt. Spaces after it are encoded, as in the browser's address bar.
  if (/^https?:\/\//i.test(text)) return URL.parse(text)?.href ?? null;
  if (/\s/.test(text)) return null;

  const match = /^(\[[0-9a-f:.]+\]|[^/?#:@[\]]+)(:\d{1,5})?([/?#].*)?$/i.exec(text);
  if (!match) return null;
  const [, host = '', port] = match;

  const local = host.toLowerCase() === 'localhost' || host.startsWith('[') || isIpv4(host);
  if (!local && !isDomain(host) && !(port && LABEL.test(host) && /\p{L}/u.test(host))) return null;

  // Machines on a local network rarely have a certificate.
  const scheme = local || !host.includes('.') ? 'http' : 'https';
  return URL.parse(`${scheme}://${text}`)?.href ?? null;
}

const isIpv4 = (host: string) =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split('.').every((part) => Number(part) <= 255);

function isDomain(host: string): boolean {
  const labels = host.split('.');
  const tld = labels.at(-1)?.toLowerCase() ?? '';
  return (
    labels.length > 1 &&
    labels.every((label) => LABEL.test(label)) &&
    (/^\p{L}{2,}$/u.test(tld) || tld.startsWith('xn--')) &&
    !NOT_A_TLD.has(tld)
  );
}
