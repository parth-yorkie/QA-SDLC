import type { ProjectConfig } from '../config.js';
import type { CheckResult, Finding, ImageInfo, NetworkEntry, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

const MIME_TO_FORMAT: Record<string, string> = {
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/tiff': 'tiff',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
};

const EXT_TO_FORMAT: Record<string, string> = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', webp: 'webp', avif: 'avif', svg: 'svg', bmp: 'bmp', ico: 'ico' };

const BAD_ALT = /^(image|img|photo|picture|graphic|banner|icon|logo|untitled|screenshot)\s*\d*$|^(img|dsc|pxl|screenshot)[-_ ]?\d+|\.(jpe?g|png|gif|webp|avif|svg)$/i;

export function checkImages(page: PageCapture, config: ProjectConfig): CheckResult {
  const findings: NewFinding[] = [];
  const allowed = new Set(config.images.allowed_formats.map((f) => (f === 'jpg' ? 'jpeg' : f)));
  const maxBytes = config.images.max_kb * 1024;
  const byUrl = new Map<string, NetworkEntry>();
  for (const entry of page.network) byUrl.set(entry.url, entry);

  const bySrc = new Map<string, ImageInfo[]>();
  for (const img of page.images) bySrc.set(img.src, [...(bySrc.get(img.src) ?? []), img]);

  for (const [src, uses] of bySrc) {
    const img = uses[0];
    const net = byUrl.get(src);
    const where = { selector: img.selector, url: src };
    const usedOn = uses.length > 1 ? ` (used ${uses.length}×)` : '';
    const fileName = decodeURIComponent(new URL(src).pathname.split('/').pop() || src);

    if ((net?.status && net.status >= 400) || net?.failed || (img.kind === 'img' && img.complete && img.naturalWidth === 0)) {
      findings.push({
        checker: 'images',
        severity: 'high',
        title: `Broken image: ${fileName}${usedOn}`,
        location: where,
        actual: net?.status ? `HTTP ${net.status}` : net?.failed ?? 'Image failed to decode',
        recommendation: 'Re-upload the image or fix the URL in the page builder/media library.',
      });
      continue;
    }

    const format = detectFormat(src, net);
    if (format && !allowed.has(format) && format !== 'ico') {
      const servedNote = net?.contentType ? ` (server sent ${net.contentType})` : '';
      findings.push({
        checker: 'images',
        severity: 'medium',
        title: `Image is ${format.toUpperCase()}, not WebP: ${fileName}${usedOn}`,
        location: where,
        expected: `One of: ${[...allowed].join(', ')}`,
        actual: `${format}${servedNote}${net?.bytes ? `, ${kb(net.bytes)}` : ''}`,
        recommendation:
          'Convert to WebP (e.g. Imagify, ShortPixel, EWWW or Converter for Media) and make sure the server actually delivers image/webp. Use SVG for logos and icons.',
      });
    }

    if (net?.bytes && net.bytes > maxBytes && format !== 'svg') {
      findings.push({
        checker: 'images',
        severity: net.bytes > maxBytes * 2 ? 'high' : 'medium',
        title: `Image is too heavy (${kb(net.bytes)}): ${fileName}${usedOn}`,
        location: where,
        expected: `≤ ${config.images.max_kb} KB`,
        actual: kb(net.bytes),
        recommendation: 'Compress the image and resize it to the largest size it is actually displayed at (2× for retina).',
      });
    }

    if (img.kind !== 'img') continue;

    if (img.renderedWidth > 0 && img.naturalWidth > img.renderedWidth * 2.5 && img.naturalWidth > 600) {
      findings.push({
        checker: 'images',
        severity: 'low',
        title: `Image is much larger than displayed: ${fileName}`,
        location: where,
        expected: `≈ ${img.renderedWidth * 2}px wide or less (2× display size)`,
        actual: `${img.naturalWidth}×${img.naturalHeight}px file shown at ${img.renderedWidth}×${img.renderedHeight}px`,
        recommendation: 'Use a smaller image size or add a proper srcset/sizes so browsers download the right size.',
      });
    }

    const missingAlt = uses.filter((u) => u.alt === null);
    if (missingAlt.length) {
      findings.push({
        checker: 'images',
        severity: 'medium',
        title: `Image has no alt attribute: ${fileName}${missingAlt.length > 1 ? ` (${missingAlt.length}×)` : ''}`,
        location: { selector: missingAlt[0].selector, url: src },
        expected: 'Descriptive alt text, or alt="" if purely decorative',
        recommendation: 'Add alt text in the Media Library or the page-builder image widget.',
      });
    } else if (img.alt && BAD_ALT.test(img.alt.trim())) {
      findings.push({
        checker: 'images',
        severity: 'low',
        title: `Alt text is not descriptive: "${img.alt}"`,
        location: where,
        expected: 'Alt text that describes what the image shows or does',
        recommendation: 'Write alt text a screen-reader user (and search engines) would find useful.',
      });
    }

    if (!img.hasWidthAttr || !img.hasHeightAttr) {
      findings.push({
        checker: 'images',
        severity: 'low',
        title: `Image is missing width/height attributes (causes layout shift): ${fileName}`,
        location: where,
        recommendation: 'Output width and height attributes on the <img> so the browser can reserve space (helps CLS).',
      });
    }

    if (img.aboveFold && img.loading === 'lazy') {
      findings.push({
        checker: 'images',
        severity: 'low',
        title: `Above-the-fold image is lazy-loaded: ${fileName}`,
        location: where,
        expected: 'loading="eager" (and fetchpriority="high" for the hero image)',
        actual: 'loading="lazy"',
        recommendation: 'Exclude above-the-fold images from lazy loading; it delays Largest Contentful Paint.',
      });
    }
  }

  return { findings };
}

function detectFormat(src: string, net?: NetworkEntry): string | undefined {
  if (net?.contentType && MIME_TO_FORMAT[net.contentType]) return MIME_TO_FORMAT[net.contentType];
  const ext = new URL(src).pathname.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_FORMAT[ext];
}

function kb(bytes: number) {
  return `${Math.round(bytes / 1024)} KB`;
}
