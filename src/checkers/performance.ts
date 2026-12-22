import type { CheckResult, Finding, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

export function checkPerformance(page: PageCapture): CheckResult {
  const findings: NewFinding[] = [];
  const p = page.perf;
  const add = (f: Omit<NewFinding, 'checker'>) => findings.push({ checker: 'performance', ...f });

  // Largest Contentful Paint
  if (p.lcp != null) {
    if (p.lcp > 4000) add({ severity: 'high', title: `Largest Contentful Paint is slow (${ms(p.lcp)})`, expected: '< 2.5s (good)', actual: ms(p.lcp), recommendation: 'Optimize the largest above-the-fold element: serve the hero image as a sized WebP with fetchpriority="high" (not lazy), reduce render-blocking CSS/JS, and improve server/TTFB.' });
    else if (p.lcp > 2500) add({ severity: 'medium', title: `Largest Contentful Paint needs improvement (${ms(p.lcp)})`, expected: '< 2.5s (good)', actual: ms(p.lcp), recommendation: 'Preload and prioritize the hero image/font, and cut render-blocking resources.' });
  }

  // Cumulative Layout Shift
  if (p.cls != null) {
    if (p.cls > 0.25) add({ severity: 'high', title: `Cumulative Layout Shift is poor (${p.cls})`, expected: '< 0.1 (good)', actual: String(p.cls), recommendation: 'Set width/height on images and embeds, reserve space for ads/banners, and preload fonts to stop content jumping.' });
    else if (p.cls > 0.1) add({ severity: 'medium', title: `Cumulative Layout Shift needs improvement (${p.cls})`, expected: '< 0.1 (good)', actual: String(p.cls), recommendation: 'Add dimensions to media and reserve space for late-loading elements.' });
  }

  // Time To First Byte
  if (p.ttfb != null) {
    if (p.ttfb > 1800) add({ severity: 'medium', title: `Slow server response / TTFB (${ms(p.ttfb)})`, expected: '< 800ms', actual: ms(p.ttfb), recommendation: 'Enable full-page caching (e.g. WP Rocket, LiteSpeed, or host-level cache), use a CDN, and review slow plugins/queries.' });
    else if (p.ttfb > 800) add({ severity: 'low', title: `TTFB could be faster (${ms(p.ttfb)})`, expected: '< 800ms', actual: ms(p.ttfb), recommendation: 'Add page caching and a CDN to cut server response time.' });
  }

  // Page weight
  if (p.transferBytes > 6_000_000) add({ severity: 'high', title: `Page is very heavy (${mb(p.transferBytes)} transferred)`, expected: '< 3 MB', actual: mb(p.transferBytes), recommendation: 'Compress images to WebP, remove unused plugins/scripts, and lazy-load below-the-fold media.' });
  else if (p.transferBytes > 3_000_000) add({ severity: 'medium', title: `Page is heavy (${mb(p.transferBytes)} transferred)`, expected: '< 3 MB', actual: mb(p.transferBytes), recommendation: 'Reduce image weight and trim third-party/page-builder scripts.' });

  // Request count
  if (p.requestCount > 120) add({ severity: 'low', title: `High number of requests (${p.requestCount})`, expected: '< ~80', actual: String(p.requestCount), recommendation: 'Combine/defer scripts, reduce plugins, and use sprites or icon fonts where possible.' });

  // Render-blocking resources
  if (p.renderBlockingScripts > 0) add({ severity: 'low', title: `${p.renderBlockingScripts} render-blocking script(s) in <head>`, actual: `${p.renderBlockingScripts} synchronous <script src> in head`, recommendation: 'Add defer/async or move non-critical scripts, or use a JS optimization plugin.' });
  if (p.renderBlockingStyles > 6) add({ severity: 'low', title: `${p.renderBlockingStyles} render-blocking stylesheets`, actual: `${p.renderBlockingStyles} stylesheets in head`, recommendation: 'Combine CSS and inline critical CSS; many stylesheets usually means several plugins each loading their own.' });

  // Long tasks (main-thread blocking → poor INP/responsiveness)
  if (p.longTasks > 10) add({ severity: 'low', title: `Heavy main-thread activity (${p.longTasks} long tasks)`, actual: `${p.longTasks} tasks over 50ms`, recommendation: 'Reduce/defer JavaScript; long tasks delay interactivity (INP).' });

  return { findings };
}

function ms(v: number) {
  return `${(v / 1000).toFixed(2)}s`;
}
function mb(v: number) {
  return `${(v / 1_000_000).toFixed(1)} MB`;
}
