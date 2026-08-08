function decode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function queryParameters(query) {
  const result = new Map();
  for (const part of query.split('&')) {
    if (!part) continue;
    const separator = part.indexOf('=');
    const rawName = separator === -1 ? part : part.slice(0, separator);
    const rawValue = separator === -1 ? '' : part.slice(separator + 1);
    result.set(decode(rawName).toLowerCase(), decode(rawValue));
  }
  return result;
}

export function parseJellyfinUrl(input) {
  if (typeof input !== 'string' || input.length === 0) return null;

  const match = input.match(/^(https?):\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/i);
  if (!match) return null;

  const [, protocol, host, pathname, query = ''] = match;
  const itemMatch = pathname.match(/^(.*?)\/Items\/([^/]+)(?:\/|$)/i);
  if (!itemMatch) return null;

  const parameters = queryParameters(query);
  const apiKey = parameters.get('api_key') || parameters.get('apikey');
  if (!apiKey) return null;

  const basePath = itemMatch[1].replace(/\/$/, '');
  return {
    serverBase: `${protocol.toLowerCase()}://${host}${basePath}`,
    itemId: decode(itemMatch[2]),
    apiKey
  };
}

export function appendApiKey(url, apiKey) {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}api_key=${encodeURIComponent(apiKey)}`;
}

