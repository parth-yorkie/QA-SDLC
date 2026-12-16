import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';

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
  };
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

export async function loadConfig(path: string): Promise<ProjectConfig> {
  const raw = parse(await readFile(path, 'utf8')) ?? {};
  const allowedFormats = toList(raw.images?.allowed_formats).map((f) => f.toLowerCase());

  if (!Array.isArray(raw.pages) || raw.pages.length === 0) {
    throw new Error(`${path}: "pages" must list at least one { name, url }`);
  }
  for (const page of raw.pages) {
    if (!page?.name || !page?.url) throw new Error(`${path}: every page needs "name" and "url"`);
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
    },
  };
}
