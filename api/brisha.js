import { handler } from '../server.js';

export default function brisha(req, res) {
  const incoming = new URL(req.url, 'http://localhost');
  if (incoming.pathname === '/api/brisha') {
    const path = incoming.searchParams.get('brishaPath');
    if (!path?.startsWith('/') || path.startsWith('//')) {
      res.statusCode = 404;
      return res.end('Página no encontrada.');
    }
    req.url = path;
  }
  return handler(req, res);
}
