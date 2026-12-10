// Which mock of a state's recipe answers a request. Plain code with no imports: Node uses it (the server-side
// mocks, `tio-canvas state check`) and the state frame's service worker gets this same text (src/states/routes.js).
//
// A mock's `url` is either a path ("/api/login", matched against the frame's own site, on any host when it runs on
// the server) or a whole address ("https://api.example.com/users"). `*` stands for any run of characters. Without a
// "?" in the pattern the query string is ignored. `method` is optional (any method when left out).

export function patternToRegExp(pattern) {
  const escaped = String(pattern).split("*").map(part => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${escaped}$`);
}

export function mockMatches(mock, method, url, ownOrigin) {
  if (mock.method && String(mock.method).toUpperCase() !== String(method || "GET").toUpperCase()) return false;
  let target;
  try { target = new URL(url, ownOrigin || "http://localhost"); } catch { return false; }
  const pattern = String(mock.url);
  const withQuery = pattern.includes("?");
  if (pattern.startsWith("/")) {
    if (ownOrigin && target.origin !== new URL(ownOrigin).origin) return false;
    return patternToRegExp(pattern).test(withQuery ? target.pathname + target.search : target.pathname);
  }
  return patternToRegExp(pattern).test(withQuery ? target.origin + target.pathname + target.search : target.origin + target.pathname);
}

/** The first mock that answers `method url`, or null. `ownOrigin` is the frame's site; null on the server (any host). */
export function findMock(mocks, method, url, ownOrigin) {
  for (const mock of mocks || []) if (mockMatches(mock, method, url, ownOrigin)) return mock;
  return null;
}

/** The body and headers a mock answers with: an object or array is sent as JSON, a string as it is. */
export function mockResponseParts(mock) {
  const headers = Object.assign({}, mock.headers || {});
  const lower = Object.keys(headers).map(name => name.toLowerCase());
  let body = mock.body;
  if (body === undefined || body === null) body = "";
  else if (typeof body !== "string") { body = JSON.stringify(body); if (!lower.includes("content-type")) headers["content-type"] = "application/json; charset=utf-8"; }
  else if (!lower.includes("content-type")) headers["content-type"] = "text/plain; charset=utf-8";
  headers["x-tio-canvas-mock"] = "1";
  return { status: mock.status || 200, headers, body, delay: Math.max(0, Math.min(10000, Number(mock.delay) || 0)) };
}
