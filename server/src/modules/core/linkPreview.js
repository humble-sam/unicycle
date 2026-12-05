/**
 * Link previews with SSRF protection:
 *  - http/https only, default ports only
 *  - hostname resolved first; any private, loopback, link-local, CGNAT, multicast or reserved address is refused
 *  - the request is pinned to the vetted IP (no DNS rebinding between check and connect)
 *  - redirects followed manually (max 3), each hop re-validated
 *  - 4 s timeout, 512 KB body cap, HTML only
 * Returns null on any failure; previews are optional.
 */
const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');

const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 4000;

function isPrivateIPv4(ip) {
  const p = ip.split('.').map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0
    || (p[0] === 169 && p[1] === 254)
    || (p[0] === 172 && p[1] >= 16 && p[1] <= 31)
    || (p[0] === 192 && p[1] === 168)
    || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
    || (p[0] === 192 && p[1] === 0 && p[2] === 0)
    || (p[0] === 198 && (p[1] === 18 || p[1] === 19))
    || p[0] >= 224;
}

function isPrivateIP(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIPv4(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

async function vetUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let address;
  if (net.isIP(host)) {
    address = host;
  } else {
    if (/(^|\.)localhost$/i.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return null;
    try {
      const res = await dns.lookup(host, { all: true });
      if (!res.length || res.some((r) => isPrivateIP(r.address))) return null;
      address = res[0].address;
    } catch {
      return null;
    }
  }
  if (isPrivateIP(address)) return null;
  return { url: u, address };
}

function fetchPinned({ url, address }) {
  return new Promise((resolve) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request({
      host: address,
      servername: net.isIP(url.hostname) ? undefined : url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers: { Host: url.host, 'User-Agent': 'UnicycleLinkPreview/1.0', Accept: 'text/html' },
      timeout: TIMEOUT_MS,
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: new URL(res.headers.location, url).toString() });
      }
      if (status !== 200 || !String(res.headers['content-type'] || '').includes('text/html')) {
        res.resume();
        return resolve(null);
      }
      let size = 0;
      const chunks = [];
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_BYTES) { req.destroy(); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}

const decode = (s) => s && s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

function meta(html, names) {
  for (const n of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${n}["']`, 'i');
    const m = html.match(re) || html.match(re2);
    if (m && m[1]) return decode(m[1]);
  }
  return null;
}

async function getPreview(rawUrl) {
  let target = rawUrl;
  for (let hop = 0; hop < 4; hop++) {
    const vetted = await vetUrl(target);
    if (!vetted) return null;
    const res = await fetchPinned(vetted);
    if (!res) return null;
    if (res.redirect) { target = res.redirect; continue; }
    const html = res.html;
    const titleTag = html.match(/<title[^>]*>([^<]{1,300})<\/title>/i);
    let image = meta(html, ['og:image', 'twitter:image']);
    if (image) {
      try {
        image = new URL(image, vetted.url).toString();
        if (!image.startsWith('https://')) image = null;
      } catch { image = null; }
    }
    const title = meta(html, ['og:title', 'twitter:title']) || (titleTag && decode(titleTag[1]));
    if (!title) return null;
    return {
      url: vetted.url.toString(),
      title: title.slice(0, 300),
      description: (meta(html, ['og:description', 'description', 'twitter:description']) || '').slice(0, 500) || null,
      image: image ? image.slice(0, 2000) : null,
      siteName: (meta(html, ['og:site_name']) || vetted.url.hostname).slice(0, 100),
    };
  }
  return null;
}

module.exports = { getPreview, isPrivateIP, vetUrl };
