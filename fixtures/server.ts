import { createServer, type Server } from 'node:http';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = fileURLToPath(new URL('.', import.meta.url));
const siteDir = join(here, 'site');
const imagesDir = join(siteDir, 'images');

const EXT_TYPES: Record<string, string> = { '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

// Like many WordPress WebP plugins, pick the Content-Type from the file bytes rather than the extension.
function sniffType(body: Buffer, path: string) {
  if (body.subarray(0, 4).toString() === 'RIFF' && body.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (body[0] === 0x89 && body.subarray(1, 4).toString() === 'PNG') return 'image/png';
  if (body[0] === 0xff && body[1] === 0xd8) return 'image/jpeg';
  return EXT_TYPES[extname(path)] ?? 'application/octet-stream';
}

async function generateImages() {
  await mkdir(imagesDir, { recursive: true });
  try {
    await access(join(imagesDir, 'hero.png'));
    return;
  } catch {}

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.evaluate('window.__name = (fn) => fn');
  const images: Record<string, string> = await page.evaluate(() => {
    const draw = (w: number, h: number, hue: number, noisy: boolean) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      const data = ctx.createImageData(w, h);
      for (let i = 0; i < data.data.length; i += 4) {
        const n = noisy ? Math.random() * 255 : 0;
        data.data[i] = (hue + n) % 255;
        data.data[i + 1] = (120 + n) % 255;
        data.data[i + 2] = 200;
        data.data[i + 3] = 255;
      }
      ctx.putImageData(data, 0, 0);
      return canvas;
    };
    return {
      'hero.png': draw(2400, 1400, 30, true).toDataURL('image/png'),
      'team.jpg': draw(600, 400, 90, false).toDataURL('image/jpeg', 0.8),
      'served-as-webp.jpg': draw(600, 400, 150, false).toDataURL('image/webp', 0.8),
      'portfolio.webp': draw(600, 400, 200, false).toDataURL('image/webp', 0.8),
      'stats-bg.png': draw(1440, 240, 10, false).toDataURL('image/png'),
    };
  });
  await browser.close();

  for (const [name, dataUrl] of Object.entries(images)) {
    await writeFile(join(imagesDir, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }
  await writeFile(
    join(imagesDir, 'logo.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><rect width="160" height="40" fill="#0071e3"/></svg>',
  );
}

/** Start the local buggy-fixture web server. Returns the base URL and a close() fn. */
export async function startFixtureServer(port = 4173): Promise<{ url: string; close: () => void }> {
  await generateImages();
  const server: Server = createServer(async (req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const filePath = normalize(join(siteDir, urlPath.endsWith('/') ? urlPath + 'index.html' : urlPath));
    if (!filePath.startsWith(siteDir)) return void res.writeHead(403).end();
    try {
      const body = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': sniffType(body, filePath) }).end(body);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/html' }).end('<h1>404 Not Found</h1>');
    }
  });
  await new Promise<void>((r) => server.listen(port, r));
  return { url: `http://localhost:${port}/`, close: () => server.close() };
}
