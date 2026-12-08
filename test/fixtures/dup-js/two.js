export function secondHandler(request, response) {
  const started = Date.now();
  const headers = request.headers || {};
  response.setHeader('x-started', String(started));
  response.setHeader('content-type', headers['content-type'] || 'application/json');
  const body = { ok: true, method: request.method, url: request.url, at: started };
  const serialized = JSON.stringify(body);
  response.writeHead(200, { 'content-length': Buffer.byteLength(serialized) });
  response.end(serialized);
  return serialized;
}
