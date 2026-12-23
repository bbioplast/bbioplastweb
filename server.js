const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createBackend, productImages } = require('./backend');
const { representation, sendRepresentation, streamFile } = require('./http-assets');

function createServer(options = {}) {
  const root = path.join(__dirname, 'public');
  const backend = createBackend(options);
  const renderer = require('./cms-render')({ db: backend.db, cms: backend.cms });
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml' };
  const aliases = new Set(['/admin', '/shop', '/quote', '/products', '/blog', '/contact', '/works', '/quotation-cart', '/account', '/privacy', '/register', '/login', '/signup', '/forgot']);
  const assets = new Map();
  const pages = new Map();
  const changeCount = backend.db.prepare('SELECT total_changes() AS value');
  const dataVersion = backend.db.prepare('PRAGMA data_version');
  let pageEpoch = '';
  let pageBytes = 0;

  function sitemap() {
    const origin = (process.env.PUBLIC_ORIGIN || 'https://bbioplastweb-production.up.railway.app').replace(/\/$/, '');
    const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
    const urls = ['/', '/products', '/works', '/blog', '/contact'].map(p => ({ loc: p }));
    for (const r of backend.db.prepare('SELECT sku,updated_at FROM products WHERE active=1 ORDER BY sku').all()) urls.push({ loc: '/products/' + encodeURIComponent(r.sku), lastmod: r.updated_at });
    for (const r of backend.db.prepare("SELECT slug,published_at FROM posts WHERE status='published' AND deleted_at IS NULL AND published_at<=? ORDER BY slug").all(new Date().toISOString())) urls.push({ loc: '/blog/' + r.slug, lastmod: r.published_at });
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => '<url><loc>' + esc(origin + u.loc) + '</loc>' + (u.lastmod ? '<lastmod>' + esc(String(u.lastmod).slice(0, 10)) + '</lastmod>' : '') + '</url>').join('') + '</urlset>';
  }

  async function handle(req, res) {
    let pathname, url;
    try { url = new URL(req.url, 'http://localhost'); pathname = decodeURIComponent(url.pathname); }
    catch { res.writeHead(400); res.end(); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (pathname === '/health') {
      try { backend.db.prepare('SELECT 1').get(); res.writeHead(200); res.end('ok'); }
      catch { res.writeHead(503); res.end('unavailable'); }
      return;
    }
    if (await backend.handle(req, res, url)) return;
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }); res.end(); return; }
    const media = pathname.match(/^\/media\/([a-f0-9]{64})\.(png|jpg|webp|glb)$/);
    if (media) {
      const file = path.join(backend.cms.mediaDir, media[1] + '.' + media[2]);
      let stat;
      try { stat = await fs.promises.stat(file); }
      catch { res.writeHead(404); res.end('Not found'); return; }
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      streamFile(req, res, file, stat, types['.' + media[2]], 'public,max-age=31536000,immutable');
      return;
    }
    if (pathname === '/sitemap.xml') {
      const xml = sitemap();
      res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public,max-age=300' });
      res.end(req.method === 'HEAD' ? undefined : xml);
      return;
    }
    if (aliases.has(pathname)) pathname = (pathname === '/signup' || pathname === '/forgot' ? '/login' : pathname) + '.html';
    let post, work, product, related, categoryName;
    const productMatch = pathname.match(/^\/products\/([^/]+)$/);
    if (productMatch) {
      const sku = productMatch[1];
      product = backend.db.prepare('SELECT * FROM products WHERE active=1 AND sku=? COLLATE NOCASE').get(sku);
      if (!product) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html lang="th"><meta charset="utf-8"><title>ไม่พบสินค้า</title><h1>ไม่พบสินค้านี้</h1><a href="/products">กลับไปหน้าสินค้าทั้งหมด</a></html>');
        return;
      }
      if (product.sku !== sku) { res.writeHead(301, { Location: '/products/' + encodeURIComponent(product.sku) }); res.end(); return; }
      product = { ...product, images: productImages(product), active: !!product.active, popular: !!product.popular };
      categoryName = backend.db.prepare('SELECT name FROM categories WHERE id=?').get(product.category_id)?.name;
      related = backend.db.prepare('SELECT id,sku,name,image,stock,popular,description,price FROM products WHERE active=1 AND category_id=? AND id<>? ORDER BY popular DESC,name LIMIT 4').all(product.category_id, product.id);
      pathname = '/products.html';
    }
    const detail = pathname.match(/^\/(blog|works)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
    if (detail) {
      const redirect = backend.db.prepare('SELECT target FROM cms_redirects WHERE path=?').get(pathname);
      if (redirect) { res.writeHead(301, { Location: redirect.target }); res.end(); return; }
      if (detail[1] === 'blog') post = backend.db.prepare("SELECT * FROM posts WHERE slug=? AND status='published' AND deleted_at IS NULL AND published_at<=?").get(detail[2], new Date().toISOString());
      else work = backend.cms.publicWork(detail[2]);
      if (!post && !work) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<html lang="th"><meta charset="utf-8"><title>ไม่พบเนื้อหา</title><h1>ไม่พบเนื้อหานี้</h1><a href="/' + detail[1] + '">กลับไปหน้ารายการ</a></html>');
        return;
      }
      pathname = '/' + detail[1] + '.html';
    }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    let stat;
    try { stat = await fs.promises.stat(file); }
    catch { res.writeHead(404); res.end('Not found'); return; }
    if (!stat.isFile()) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(file), type = types[ext] || 'application/octet-stream';
    if (ext === '.html') {
      // Invalidate on writes through this connection and through other SQLite connections.
      // These templates contain no private API/session data.
      const epoch = changeCount.get().value + ':' + dataVersion.get().data_version;
      if (epoch !== pageEpoch) { pages.clear(); pageBytes = 0; pageEpoch = epoch; }
      const key = file + ':' + stat.mtimeMs + ':' + (post?.slug || work?.slug || '') + ':' + (product?.id || '');
      let item = pages.get(key);
      if (!item) {
        const source = await fs.promises.readFile(file);
        item = representation(renderer.page(file, { post, work, product, related, category: categoryName, source }), type);
        if (item.bytes <= 1024 * 1024) {
          if (pages.size >= 32 || pageBytes + item.bytes > 8 * 1024 * 1024) { pages.clear(); pageBytes = 0; }
          // A CMS write may complete while the source file is being read.
          // Never install that in-flight response under a newer database epoch.
          const currentEpoch = changeCount.get().value + ':' + dataVersion.get().data_version;
          if (epoch === currentEpoch && epoch === pageEpoch) { pages.set(key, item); pageBytes += item.bytes; }
        }
      }
      sendRepresentation(req, res, item);
      return;
    }
    if (stat.size > 512 * 1024) {
      streamFile(req, res, file, stat, type, 'public,max-age=0,must-revalidate');
      return;
    }
    let cached = assets.get(file);
    if (!cached || cached.mtime !== stat.mtimeMs || cached.size !== stat.size) {
      cached = { mtime: stat.mtimeMs, size: stat.size, item: representation(await fs.promises.readFile(file), type) };
      if (assets.size >= 64) assets.clear();
      assets.set(file, cached);
    }
    sendRepresentation(req, res, cached.item, { cacheControl: 'public,max-age=0,must-revalidate', revalidate: true, lastModified: stat.mtime });
  }
  const server = http.createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error('Request failed:', error.message);
      if (res.headersSent) res.destroy();
      else { res.writeHead(500); res.end('เกิดข้อผิดพลาดในการแสดงหน้าเว็บไซต์'); }
    });
  });
  return { server, backend };
}

if (require.main === module) {
  const { server, backend } = createServer();
  server.listen(process.env.PORT || 3000, '0.0.0.0');
  process.on('SIGTERM', () => server.close(() => { backend.close(); process.exit(0); }));
}
module.exports = { createServer };
