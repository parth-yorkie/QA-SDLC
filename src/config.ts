import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { isStagingUrl } from './staging-url.js';

export interface PageConfig {
  name: string;
  url: string;
  figma?: string;
}

export interface ProjectConfig {
  project: string;
  pages: PageConfig[];
  auth?: { username: string; password_env: string };
  viewport: { width: number; height: number };
  tracking: {
    gtm_id: string[];
    ga4_id: string[];
    consent_required: boolean;
  };
  images: {
    allowed_formats: string[];
    max_kb: number;
  };
  links: {
    forbidden_hosts: string[];
    check: boolean;
  };
  responsive: {
    breakpoints: number[];
  };
  environment: 'production' | 'staging';
}

const DEFAULT_FORBIDDEN_HOSTS = [
  'localhost',
  '127.0.0.1',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'yoursite.com',
  'yourdomain.com',
  'domain.com',
];

function toList(value: unknown): string[] {
  if (value == null || value === '') return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

export function normalizeConfig(raw: Record<string, any>, source = 'config'): ProjectConfig {
  const allowedFormats = toList(raw.images?.allowed_formats).map((f) => f.toLowerCase());

  if (!Array.isArray(raw.pages) || raw.pages.length === 0) {
    throw new Error(`${source}: "pages" must list at least one { name, url }`);
  }
  for (const page of raw.pages) {
    if (!page?.name || !page?.url) throw new Error(`${source}: every page needs "name" and "url"`);
  }

  return {
    project: raw.project ?? 'Untitled project',
    pages: raw.pages,
    auth: raw.auth,
    viewport: { width: 1440, height: 900, ...raw.viewport },
    tracking: {
      gtm_id: toList(raw.tracking?.gtm_id),
      ga4_id: toList(raw.tracking?.ga4_id),
      consent_required: Boolean(raw.tracking?.consent_required),
    },
    images: {
      allowed_formats: allowedFormats.length ? allowedFormats : ['webp', 'avif', 'svg'],
      max_kb: Number(raw.images?.max_kb ?? 200),
    },
    links: {
      forbidden_hosts: [...DEFAULT_FORBIDDEN_HOSTS, ...toList(raw.links?.forbidden_hosts)],
      check: raw.links?.check !== false,
    },
    responsive: {
      breakpoints: toList(raw.responsive?.breakpoints).map(Number).filter((n) => n > 0).length
        ? toList(raw.responsive?.breakpoints).map(Number).filter((n) => n > 0)
        : [375, 768, 1440],
    },
    environment: raw.environment === 'production' ? 'production' : 'staging',
  };
}

export async function loadConfig(path: string): Promise<ProjectConfig> {
  return normalizeConfig(parse(await readFile(path, 'utf8')) ?? {}, path);
}

/** Build a one-page config from CLI flags, so a quick run needs no YAML file. */
export function configFromUrl(opts: { url: string; name?: string; figma?: string; gtm?: string; ga4?: string; width?: number }): ProjectConfig {
  return normalizeConfig({
    project: opts.name ?? new URL(opts.url).hostname,
    pages: [{ name: opts.name ?? 'Page', url: opts.url, figma: opts.figma }],
    viewport: opts.width ? { width: opts.width } : undefined,
    tracking: { gtm_id: opts.gtm, ga4_id: opts.ga4, consent_required: true },
    environment: isStagingUrl(opts.url) ? 'staging' : 'production',
  });
}
