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

export interface PageCapture {
  name: string;
  url: string;
  finalUrl: string;
  html: string;
  text: string;
  links: LinkInfo[];
  images: ImageInfo[];
  elementIds: string[];
  inlineScripts: string[];
  noscriptHtml: string[];
  dataLayer: unknown[] | null;
  network: NetworkEntry[];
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
