// VISIT-SUBMIT-001 diagnostic preload: refuse every non-loopback fetch so the
// geolocation-enabled server can never reach Google (or anything else).
const original = globalThis.fetch;
globalThis.blockedEgress = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    globalThis.blockedEgress.push(url.hostname);
    process.stderr.write(`[egress-blocked] ${url.hostname}\n`);
    throw new TypeError('fetch failed (VS001 egress blocked)');
  }
  return original(input, init);
};
