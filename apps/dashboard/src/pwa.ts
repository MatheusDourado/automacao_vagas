import { readFileSync } from "node:fs";

// Public PWA shell. Nothing here may contain personal data: browsers fetch these without the session cookie.
export const CACHE = "careerops-shell-v1"; // bump to invalidate; sw.js deletes every other cache on activate

const icon = (name: string) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
export const ICONS: Record<string, Buffer> = {
  "icon-192.png": icon("icon-192.png"),
  "icon-512.png": icon("icon-512.png"),
  "icon-maskable-512.png": icon("icon-maskable-512.png"),
};

export const MANIFEST = JSON.stringify({
  name: "CareerOps",
  short_name: "CareerOps",
  lang: "pt-BR",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#0e1116",
  theme_color: "#0e1116",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
});

export const OFFLINE = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CareerOps · sem conexão</title>
<style>:root{color-scheme:dark light}body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;background:#0e1116;color:#e8ebf0}
@media(prefers-color-scheme:light){body{background:#f4f6fa;color:#1b1f24}}h1{font-size:20px;margin:0}p{margin:0;opacity:.75}</style></head>
<body><h1>Sem conexão com o Mac</h1><p>Verifique se o Mac está ligado e online. Tente de novo em instantes.</p></body></html>`;

// Only navigations are intercepted (network first, offline page as fallback). Every other request,
// including data and the live stream, goes straight to the network and is never stored.
export const SW = `const CACHE=${JSON.stringify(CACHE)};
const SHELL=["/offline.html","/icons/icon-192.png","/icons/icon-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  if(e.request.mode!=="navigate")return;
  e.respondWith(fetch(e.request).catch(()=>caches.match("/offline.html")));
});
`;
