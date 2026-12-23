export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export interface Finding {
  id: string;
  checker: string;
  title: string;
  severity: Severity;
  location?: { selector?: string; url?: string };
  expected?: string;
  actual?: string;
  evidence?: string[];
  recommendation: string;
  /** Path to proof PNG, relative to the QA run folder (see proofs in HTML). */
  proofImage?: string;
}

export interface NetworkEntry {
  url: string;
  method: string;
  resourceType: string;
  status?: number;
  contentType?: string;
  bytes?: number;
  failed?: string;
  postData?: string;
}

export interface LinkInfo {
  href: string | null;
  resolved: string;
  text: string;
  selector: string;
  visible: boolean;
  isToggle: boolean;
  looksLikeCta: boolean;
}

export interface ImageInfo {
  src: string;
  kind: 'img' | 'background';
  selector: string;
  alt: string | null;
  hasWidthAttr: boolean;
  hasHeightAttr: boolean;
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  loading: string | null;
  aboveFold: boolean;
  complete: boolean;
}

export interface HeadingInfo {
  level: number;
  text: string;
}

export interface JsonLdBlock {
  raw: string;
  valid: boolean;
  types: string[];
}

export interface SeoData {
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  canonical: string | null;
  robotsMeta: string | null;
  viewportMeta: string | null;
  lang: string | null;
  charset: string | null;
  h1Count: number;
  og: Record<string, string>;
  twitter: Record<string, string>;
  favicon: boolean;
  appleTouchIcon: boolean;
  jsonLd: JsonLdBlock[];
  hreflang: string[];
}

export interface OverflowElement {
  selector: string;
  right: number;
  tag: string;
  text: string;
}

export interface TapTarget {
  selector: string;
  width: number;
  height: number;
  text: string;
}

export interface TinyText {
  selector: string;
  fontSize: number;
  text: string;
}

export interface ResponsiveSnapshot {
  width: number;
  scrollWidth: number;
  innerWidth: number;
  overflowElements: OverflowElement[];
  smallTapTargets: TapTarget[];
  tinyText: TinyText[];
  tinyInputs: number;
}

export interface AxeViolation {
  id: string;
  impact: 'minor' | 'moderate' | 'serious' | 'critical' | null;
  help: string;
  helpUrl: string;
  nodes: { target: string; html: string }[];
}

export interface PerfMetrics {
  ttfb: number | null;
  fcp: number | null;
  lcp: number | null;
  cls: number | null;
  domInteractive: number | null;
  load: number | null;
  longTasks: number;
  transferBytes: number;
  requestCount: number;
  renderBlockingScripts: number;
  renderBlockingStyles: number;
}

export interface PageCapture {
  name: string;
  url: string;
  finalUrl: string;
  html: string;
  text: string;
  links: LinkInfo[];
  images: ImageInfo[];
  headings: HeadingInfo[];
  seo: SeoData;
  elementIds: string[];
  inlineScripts: string[];
  noscriptHtml: string[];
  dataLayer: unknown[] | null;
  network: NetworkEntry[];
  responsive: ResponsiveSnapshot[];
  axe: AxeViolation[];
  perf: PerfMetrics;
  viewport: { width: number; height: number };
  screenshot: string;
  consoleErrors: string[];
}

export interface TrackerHit {
  name: string;
  category: string;
  ids: string[];
  requests: number;
  sampleUrl: string;
}

export interface CheckResult {
  findings: Omit<Finding, 'id'>[];
  trackers?: TrackerHit[];
  otherThirdPartyHosts?: string[];
}
