import type { ProjectConfig } from '../config.js';
import type { CheckResult, Finding, PageCapture, TrackerHit } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

interface Vendor {
  name: string;
  category: 'Tag manager' | 'Analytics' | 'Advertising' | 'Marketing/CRM' | 'Chat/support' | 'Consent' | 'Security' | 'Media' | 'Fonts';
  pattern: RegExp;
  idPattern?: RegExp;
}

const VENDORS: Vendor[] = [
  { name: 'Google Tag Manager', category: 'Tag manager', pattern: /googletagmanager\.com\/(gtm\.js|ns\.html)/, idPattern: /GTM-[A-Z0-9]+/ },
  { name: 'Google Analytics 4', category: 'Analytics', pattern: /googletagmanager\.com\/gtag\/js\?id=G-|(google-analytics|analytics\.google)\.com\/g\/collect/, idPattern: /G-[A-Z0-9]{6,}/ },
  { name: 'Universal Analytics (shut down July 2024)', category: 'Analytics', pattern: /google-analytics\.com\/(analytics|ga)\.js|google-analytics\.com\/(r\/|j\/)?collect\?v=1/, idPattern: /UA-\d+-\d+/ },
  { name: 'Google Ads', category: 'Advertising', pattern: /googleadservices\.com|googletagmanager\.com\/gtag\/js\?id=AW-|googleads\.g\.doubleclick\.net/, idPattern: /AW-\d+/ },
  { name: 'Google Floodlight / DoubleClick', category: 'Advertising', pattern: /(fls|ad|stats\.g)\.doubleclick\.net/, idPattern: /DC-\d+/ },
  { name: 'Meta (Facebook) Pixel', category: 'Advertising', pattern: /connect\.facebook\.net\/(.*\/(fbevents|sdk)\.js|signals\/)|facebook\.com\/tr[/?]/, idPattern: /[?&]id=(\d{10,})/ },
  { name: 'LinkedIn Insight Tag', category: 'Advertising', pattern: /snap\.licdn\.com|px\.ads\.linkedin\.com/, idPattern: /[?&]pid=(\d+)/ },
  { name: 'Microsoft UET (Bing Ads)', category: 'Advertising', pattern: /bat\.bing\.com/, idPattern: /[?&]ti=(\d+)/ },
  { name: 'TikTok Pixel', category: 'Advertising', pattern: /analytics\.tiktok\.com/, idPattern: /sdkid=([A-Z0-9]+)/ },
  { name: 'X (Twitter) Pixel', category: 'Advertising', pattern: /static\.ads-twitter\.com|analytics\.twitter\.com|t\.co\/i\/adsct/ },
  { name: 'Pinterest Tag', category: 'Advertising', pattern: /s\.pinimg\.com\/ct|ct\.pinterest\.com/, idPattern: /[?&]tid=(\d+)/ },
  { name: 'Reddit Pixel', category: 'Advertising', pattern: /redditstatic\.com\/ads|alb\.reddit\.com/ },
  { name: 'Microsoft Clarity', category: 'Analytics', pattern: /clarity\.ms/, idPattern: /clarity\.ms\/tag\/([a-z0-9]+)/ },
  { name: 'Hotjar', category: 'Analytics', pattern: /hotjar\.(com|io)/, idPattern: /hotjar-(\d+)\.js/ },
  { name: 'Mixpanel', category: 'Analytics', pattern: /cdn\.mxpnl\.com|api(-js)?\.mixpanel\.com/ },
  { name: 'Segment', category: 'Analytics', pattern: /cdn\.segment\.com|api\.segment\.io/ },
  { name: 'Matomo / Piwik', category: 'Analytics', pattern: /(matomo|piwik)\.(js|php)/ },
  { name: 'HubSpot', category: 'Marketing/CRM', pattern: /js\.hs-scripts\.com|js\.hs-analytics\.net|js\.hsforms\.net|track\.hubspot\.com|js\.hs-banner\.com/, idPattern: /hs-scripts\.com\/(\d+)\.js/ },
  { name: 'Marketo', category: 'Marketing/CRM', pattern: /munchkin\.marketo\.net|mktoresp\.com/ },
  { name: 'Salesforce Pardot', category: 'Marketing/CRM', pattern: /pi\.pardot\.com|pardot\.com\/pd\.js/ },
  { name: 'Intercom', category: 'Chat/support', pattern: /widget\.intercom\.io|js\.intercomcdn\.com/ },
  { name: 'Drift', category: 'Chat/support', pattern: /js\.driftt\.com/ },
  { name: 'Zendesk', category: 'Chat/support', pattern: /static\.zdassets\.com/ },
  { name: 'Tawk.to', category: 'Chat/support', pattern: /embed\.tawk\.to/ },
  { name: 'Cookiebot', category: 'Consent', pattern: /consent\.cookiebot\.com/ },
  { name: 'OneTrust', category: 'Consent', pattern: /cdn\.cookielaw\.org|onetrust\.com/ },
  { name: 'CookieYes', category: 'Consent', pattern: /cdn-cookieyes\.com/ },
  { name: 'Google reCAPTCHA', category: 'Security', pattern: /google\.com\/recaptcha|gstatic\.com\/recaptcha/ },
  { name: 'Cloudflare Turnstile', category: 'Security', pattern: /challenges\.cloudflare\.com\/turnstile/ },
  { name: 'YouTube embed', category: 'Media', pattern: /youtube(-nocookie)?\.com\/(embed|iframe_api)|ytimg\.com/ },
  { name: 'Vimeo embed', category: 'Media', pattern: /player\.vimeo\.com/ },
  { name: 'Google Fonts', category: 'Fonts', pattern: /fonts\.(googleapis|gstatic)\.com/ },
];

const PRIVACY_SENSITIVE = new Set<Vendor['category']>(['Analytics', 'Advertising', 'Marketing/CRM']);

export function checkTracking(page: PageCapture, config: ProjectConfig): CheckResult {
  const findings: NewFinding[] = [];
  const inline = [...page.inlineScripts, ...page.noscriptHtml].join('\n');
  const urls = page.network.map((n) => n.url);

  const trackers = buildInventory(page);
  const otherThirdPartyHosts = unknownThirdPartyHosts(page);

  // --- Google Tag Manager ---
  const gtmRequested = uniq(urls.flatMap((u) => (/googletagmanager\.com\/gtm\.js/.test(u) ? matchAll(u, /GTM-[A-Z0-9]+/g) : [])));
  const gtmInSource = uniq(matchAll(inline, /GTM-[A-Z0-9]{4,}/g));
  const gtmFound = uniq([...gtmRequested, ...gtmInSource]);

  if (config.tracking.gtm_id.length) {
    for (const expected of config.tracking.gtm_id) {
      if (!gtmFound.includes(expected)) {
        findings.push({
          checker: 'tracking',
          severity: 'critical',
          title: `Expected GTM container ${expected} is missing`,
          expected,
          actual: gtmFound.length ? `Found: ${gtmFound.join(', ')}` : 'No GTM container on the page',
          recommendation: 'Add the GTM snippet (head script + <noscript> iframe after <body>) with the correct container ID, e.g. via GTM4WP or Site Kit, or check the snippet was not lost when the theme/header was changed.',
        });
      }
    }
    const unexpected = gtmFound.filter((id) => !config.tracking.gtm_id.includes(id));
    if (unexpected.length) {
      findings.push({
        checker: 'tracking',
        severity: 'high',
        title: `Unexpected GTM container(s) on the page: ${unexpected.join(', ')}`,
        expected: config.tracking.gtm_id.join(', '),
        actual: gtmFound.join(', '),
        recommendation: 'Remove old, staging or agency containers. Multiple containers usually means duplicate tags and double-counted conversions.',
      });
    }
  } else if (gtmFound.length === 0) {
    findings.push({
      checker: 'tracking',
      severity: 'high',
      title: 'No Google Tag Manager container detected',
      actual: 'No gtm.js request and no GTM- ID in the page source',
      recommendation: 'Confirm with the client/marketing team whether GTM is required. If yes, add it and set tracking.gtm_id in the project config so future runs verify the exact ID.',
    });
  }

  for (const id of gtmInSource.filter((id) => !gtmRequested.includes(id))) {
    findings.push({
      checker: 'tracking',
      severity: 'high',
      title: `GTM snippet for ${id} is in the HTML but gtm.js was never requested`,
      actual: describeRequestOutcome(page, /googletagmanager\.com\/gtm\.js/),
      recommendation: 'Check the snippet for syntax errors, a consent plugin blocking it, or a JS optimization plugin (delay/defer JS) that prevents it from running.',
    });
  }

  for (const id of gtmRequested) {
    const failed = page.network.filter((n) => n.url.includes('googletagmanager.com/gtm.js') && n.url.includes(id) && (n.failed || (n.status ?? 0) >= 400));
    if (failed.length) {
      findings.push({
        checker: 'tracking',
        severity: 'critical',
        title: `GTM container ${id} failed to load — no tags in it will fire`,
        location: { url: failed[0].url },
        actual: failed[0].failed ? `Request failed (${failed[0].failed})` : `HTTP ${failed[0].status}`,
        recommendation: 'The container ID is wrong, deleted, or has never been published. Check the ID in GTM (Admin → Container settings) and publish a version.',
      });
    }
  }

  if (gtmFound.length && !page.noscriptHtml.some((n) => /googletagmanager\.com\/ns\.html/.test(n))) {
    findings.push({
      checker: 'tracking',
      severity: 'low',
      title: 'GTM <noscript> fallback iframe is missing',
      expected: '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-…"> right after <body>',
      recommendation: 'Add the GTM body snippet (most GTM plugins have a "body open" option; the theme must call wp_body_open()).',
    });
  }

  if (gtmFound.length && page.dataLayer === null) {
    findings.push({
      checker: 'tracking',
      severity: 'high',
      title: 'GTM is on the page but window.dataLayer does not exist',
      recommendation: 'GTM did not initialise. Check for JS errors and for plugins that delay or block scripts.',
    });
  }

  // --- GA4 ---
  const collectHits = page.network.flatMap((n) => parseCollectHits(n.url, n.postData));
  const ga4FromGtag = uniq(urls.flatMap((u) => (/googletagmanager\.com\/gtag\/js/.test(u) ? matchAll(u, /G-[A-Z0-9]{6,}/g) : [])));
  const ga4FromHits = uniq(collectHits.map((h) => h.tid).filter((t) => t.startsWith('G-')));
  const ga4InSource = uniq(matchAll(inline, /['"](G-[A-Z0-9]{6,})['"]/g).map((m) => m.replace(/['"]/g, '')));
  const ga4Found = uniq([...ga4FromGtag, ...ga4FromHits, ...ga4InSource]);

  for (const expected of config.tracking.ga4_id) {
    if (!ga4Found.includes(expected)) {
      findings.push({
        checker: 'tracking',
        severity: gtmFound.length ? 'high' : 'critical',
        title: `Expected GA4 property ${expected} is not sending data`,
        expected: `gtag/js or a /g/collect hit for ${expected}`,
        actual: ga4Found.length ? `Found GA4 IDs: ${ga4Found.join(', ')}` : 'No GA4 activity observed',
        recommendation: gtmFound.length
          ? 'Check the GA4 Configuration/Google tag in the GTM container is published and fires on All Pages (and is not waiting for consent that was never given).'
          : 'Add GA4 (via GTM, Site Kit or gtag.js) with the correct measurement ID.',
      });
    }
  }
  if (!config.tracking.ga4_id.length && ga4Found.length === 0) {
    findings.push({
      checker: 'tracking',
      severity: gtmFound.length ? 'medium' : 'high',
      title: 'No GA4 activity detected on page load',
      actual: gtmFound.length ? 'GTM loaded but no GA4 hits were sent' : 'No GA4 tag and no GTM',
      recommendation: 'Confirm GA4 is expected. If it is configured in GTM behind consent, accept consent manually and re-check in GTM Preview / GA4 DebugView. Set tracking.ga4_id in the config to verify the exact ID.',
    });
  }

  for (const id of ga4Found.filter((id) => !ga4FromHits.includes(id))) {
    findings.push({
      checker: 'tracking',
      severity: 'high',
      title: `GA4 ${id} is configured but no hits were sent`,
      actual: describeRequestOutcome(page, /(google-analytics|analytics\.google)\.com\/g\/collect|googletagmanager\.com\/gtag\/js/),
      recommendation: 'Verify in GA4 DebugView. Common causes: consent mode denying analytics_storage with no banner interaction, an ad blocker, a JS error, or a script-delay plugin.',
    });
  }

  const pageViews = new Map<string, number>();
  for (const hit of collectHits) if (hit.en === 'page_view') pageViews.set(hit.tid, (pageViews.get(hit.tid) ?? 0) + 1);
  for (const [tid, count] of pageViews) {
    if (count > 1) {
      findings.push({
        checker: 'tracking',
        severity: 'high',
        title: `GA4 ${tid} sent ${count} page_view events on one page load (duplicate tracking)`,
        expected: '1 page_view per page load',
        actual: `${count} page_view hits`,
        recommendation: 'GA4 is probably installed twice (e.g. hard-coded gtag.js + GTM, or Site Kit + GTM). Keep one installation.',
      });
    }
  }

  const uaIds = uniq([...matchAll(inline, /UA-\d{4,}-\d+/g), ...urls.flatMap((u) => matchAll(u, /UA-\d{4,}-\d+/g))]);
  if (uaIds.length || trackers.some((t) => t.name.startsWith('Universal Analytics'))) {
    findings.push({
      checker: 'tracking',
      severity: 'medium',
      title: `Universal Analytics is still installed${uaIds.length ? ` (${uaIds.join(', ')})` : ''}`,
      actual: 'UA stopped processing data in July 2024; this code only adds page weight',
      recommendation: 'Remove the UA snippet/plugin and make sure GA4 is collecting instead.',
    });
  }

  // --- Consent ---
  const consentDefault = (page.dataLayer ?? []).some((e) => Array.isArray(e) && e[0] === 'consent' && e[1] === 'default');
  if (config.tracking.consent_required) {
    if (!consentDefault) {
      findings.push({
        checker: 'tracking',
        severity: 'medium',
        title: 'Google Consent Mode v2 default state not detected',
        expected: "gtag('consent', 'default', {...}) pushed before any Google tags",
        recommendation: 'Enable Consent Mode in the consent plugin (Cookiebot, CookieYes, Complianz, etc.) or in the GTM consent initialisation trigger.',
      });
    }
    // With Consent Mode active, GA4 sends cookieless pings before consent by design.
    const preConsent = trackers.filter(
      (t) => PRIVACY_SENSITIVE.has(t.category as Vendor['category']) && !(consentDefault && t.name.startsWith('Google Analytics 4')),
    );
    for (const t of preConsent) {
      findings.push({
        checker: 'tracking',
        severity: 'high',
        title: `${t.name} fired before the visitor gave consent`,
        location: { url: t.sampleUrl },
        actual: `${t.requests} request(s) on page load with no consent interaction`,
        recommendation: 'Gate this tag behind the matching consent category in the consent plugin or GTM (Consent Settings → Require additional consent).',
      });
    }
  }

  return { findings, trackers, otherThirdPartyHosts };
}

function buildInventory(page: PageCapture): TrackerHit[] {
  const hits: TrackerHit[] = [];
  const inline = page.inlineScripts.join('\n');
  for (const vendor of VENDORS) {
    const matched = page.network.filter((n) => vendor.pattern.test(n.url));
    if (!matched.length) continue;
    const ids = new Set<string>();
    if (vendor.idPattern) {
      for (const m of matched) {
        const found = m.url.match(vendor.idPattern) ?? m.postData?.match(vendor.idPattern);
        if (found) ids.add(found[1] ?? found[0]);
      }
    }
    if (vendor.name.startsWith('Meta')) for (const id of matchAll(inline, /fbq\(\s*['"]init['"]\s*,\s*['"](\d+)['"]/g)) ids.add(id.match(/\d{6,}/)![0]);
    hits.push({ name: vendor.name, category: vendor.category, ids: [...ids], requests: matched.length, sampleUrl: matched[0].url });
  }
  return hits;
}

function unknownThirdPartyHosts(page: PageCapture): string[] {
  const own = registrableDomain(new URL(page.finalUrl).hostname);
  const hosts = new Set<string>();
  const knownHosts = new Set<string>();
  for (const n of page.network) {
    let url: URL;
    try {
      url = new URL(n.url);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    if (registrableDomain(url.hostname) === own) continue;
    if (VENDORS.some((v) => v.pattern.test(n.url))) knownHosts.add(url.hostname);
    else hosts.add(url.hostname);
  }
  return [...hosts].filter((h) => !knownHosts.has(h)).sort();
}

function registrableDomain(host: string) {
  const parts = host.split('.');
  const twoPartTld = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(parts.slice(-2).join('.'));
  return parts.slice(twoPartTld ? -3 : -2).join('.');
}

function parseCollectHits(url: string, postData?: string): { tid: string; en: string }[] {
  if (!/(google-analytics|analytics\.google)\.com\/g\/collect/.test(url)) return [];
  const query = new URL(url).searchParams;
  const lines = postData ? postData.split('\n').filter(Boolean) : [''];
  return lines.map((line) => {
    const body = new URLSearchParams(line);
    return { tid: query.get('tid') ?? body.get('tid') ?? '', en: body.get('en') ?? query.get('en') ?? '' };
  });
}

function describeRequestOutcome(page: PageCapture, pattern: RegExp) {
  const reqs = page.network.filter((n) => pattern.test(n.url));
  if (!reqs.length) return 'No matching network request observed';
  return reqs.map((r) => `${r.url.slice(0, 90)} → ${r.failed ? `failed (${r.failed})` : `HTTP ${r.status ?? '?'}`}`).join('; ');
}

function matchAll(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((m) => m[0]);
}

function uniq<T>(items: T[]): T[] {
  return [...new Set(items)];
}
