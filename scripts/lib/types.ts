/** Shared catalog, API and dashboard data contracts. */
/** Display roles are independent of dependency categories and publication state. */
export type DashboardGroup = 'extensions' | 'infrastructure';
/**
 * Why a published extension is of no use just by loading it: `setup` registers no blocks until
 * a startup flag is set, `unimplemented` has only the template's sample block.
 */
export type ExtensionAvailability = 'setup' | 'unimplemented';
/** How to open the build that turns a `setup` extension on; `with` names the repositories to load first. */
export interface StartupLink {
  with?: string[];
  /** What the build leaves off. */
  note?: { en: string; ja: string };
  /** Why the Editor's own screen for adding extensions must not offer this build for now. */
  editorHold?: string;
}

export interface SiteConfig {
  title?: string;
  tagline?: string;
  taglineJa?: string;
  disclaimer?: string;
  disclaimerJa?: string;
  repoUrl?: string;
  headerScript?: string;
  demoEditorUrl?: string;
}

export interface Category {
  id: string;
  title: string;
  titleJa?: string | null;
  description?: string | null;
  descriptionJa?: string | null;
}

export interface WorkspacePackageCatalog {
  prefix: string;
  works?: Record<string, { title: string; titleJa: string; pagePath: string; projectPath?: string }>;
}

export interface DashboardWorkspacePackage {
  name: string;
  title: string;
  titleJa: string;
  sourceUrl: string;
  pageUrl?: string;
  demo?: DemoProject | null;
}

export interface RawCatalog {
  owner: string;
  scope?: string;
  site?: SiteConfig;
  categories: (Category & { packages?: string[] })[];
  localProtocols?: string[];
  overrides?: Record<string, {
    npm?: string | false;
    npmReason?: { en: string; ja: string };
    pages?: false;
    pagesUrl?: string;
    demoPath?: string;
    demoUrl?: string;
    application?: true;
    dashboardGroup?: DashboardGroup;
    availability?: ExtensionAvailability;
    startupLink?: StartupLink;
    note?: string;
    label?: string;
    description?: string;
    descriptionJa?: string;
    buildSource?: 'fixed-editor-gui';
    editorCatalogHold?: string;
    releaseHold?: string;
    pinnedManifests?: Record<string, string>;
    testOnlyDependencies?: string[];
    workspacePackages?: WorkspacePackageCatalog;
    workPageUrl?: string;
    practiceFor?: string;
    workTitle?: { en: string; ja: string };
  }>;
}

export interface CatalogEntry {
  repo: string;
  category: string;
  dashboardGroup?: DashboardGroup;
  availability?: ExtensionAvailability;
  startupLink?: StartupLink;
  /** A deployed app, regardless of its display category. */
  application?: true;
  npm: string | null;
  npmReason?: { en: string; ja: string };
  /** False when the repository's Pages site is deliberately not shown. */
  pages: boolean;
  /** An app hosted on a sibling project's GitHub Pages site. */
  pagesUrl?: string;
  /** The repository-relative path to a project distributed with its source. */
  demoPath?: string;
  /** A public SB3 URL, checked for CORS and ZIP format during collection. */
  demoUrl?: string;
  note: string | null;
  label: string;
  description: string | null;
  descriptionJa: string | null;
  buildSource?: 'fixed-editor-gui';
  /** Why the Editor catalog deliberately leaves this extension out for now. */
  editorCatalogHold?: string;
  /** Why a dependency release must not bump and publish this repository; its owner releases it. */
  releaseHold?: string;
  /** Nested package.json files whose family versions are pinned on purpose, each with the reason. */
  pinnedManifests?: Record<string, string>;
  /** Family devDependencies this repository uses only in tests (see `turbowarpPlus.testOnlyDependencies`). */
  testOnlyDependencies?: string[];
  workspacePackages?: WorkspacePackageCatalog;
  workPageUrl?: string;
  practiceFor?: string;
  workTitle?: { en: string; ja: string };
}

export interface Catalog {
  owner: string;
  scope: string;
  site: SiteConfig;
  localProtocols: string[];
  categories: Category[];
  entries: CatalogEntry[];
  npmToRepo: Map<string, string>;
}

export interface PackageManifest {
  name?: string;
  version?: string;
  description?: string;
  private?: boolean;
  license?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  /** Settings read by this dashboard and its release planner. */
  turbowarpPlus?: {
    /**
     * Family devDependencies used only by tests. Their releases are not a reason to publish this
     * package: the range is raised the next time it is published for another reason.
     */
    testOnlyDependencies?: string[];
  };
}

export interface Commit {
  oid: string;
  committedDate: string;
}

export interface TagNode {
  name: string;
  target?: { oid?: string; committedDate?: string; target?: Partial<Commit> };
}

export interface Release {
  tagName: string;
  publishedAt: string;
  url: string;
  isPrerelease: boolean;
}

export interface RepositoryNode {
  name: string;
  description: string | null;
  url: string;
  homepageUrl: string | null;
  isArchived: boolean;
  isPrivate: boolean;
  isFork: boolean;
  parent?: { nameWithOwner: string; defaultBranchRef?: { name: string; target: Commit | null } | null } | null;
  pushedAt: string | null;
  stargazerCount: number;
  licenseInfo?: { spdxId: string } | null;
  issues?: { totalCount: number };
  pullRequests?: { totalCount: number };
  defaultBranchRef?: { name: string; target: Commit | null } | null;
  latestRelease?: Release | null;
  tags?: { nodes: TagNode[] };
  packageJson?: { text?: string } | null;
  readmeEn?: { text?: string } | null;
  readmeJa?: { text?: string } | null;
  blockIcon?: { text?: string } | null;
  samplesManifest?: { text?: string } | null;
  extensionConfig?: { text?: string } | null;
  extensionConfigJson?: { text?: string } | null;
  viteConfig?: { text?: string } | null;
  fixedEditorSource?: { text?: string } | null;
  fixedEditorContract?: { text?: string } | null;
  fixedEditorBuild?: { text?: string } | null;
  fixedEditorLockedPins?: { text?: string } | null;
}

export interface RevisionStatus {
  state: 'empty' | 'untagged' | 'released' | 'unreleased' | 'fork';
  head: Commit | null;
  tag: { name: string; oid: string | null; committedDate: string | null } | null;
  release: Release | null;
  aheadBy: number | null;
  /**
   * How many of the `aheadBy` commits only merged dependency updates without a release (the release executor's
   * `chore(deps): update dependencies of <name> without a release`). Omitted when the commits could not be listed.
   */
  dependencyMergesAhead?: number;
  upstream?: { repository: string; branch: string; head: string; aheadBy: number | null; behindBy: number | null };
}

export interface PagesStatus {
  enabled: boolean;
  url?: string | null;
  status?: string | null;
  buildType?: string | null;
  cname?: string | null;
  live?: boolean;
  httpStatus?: number | null;
  overviewDigest?: string;
  overviewJaUrl?: string;
  overviewEnUrl?: string;
  svgFaviconUrl?: string | null;
  faviconUrl?: string | null;
  error?: string;
}

export interface NpmStatus {
  name: string | null;
  published: boolean;
  notAPackage?: boolean;
  reason?: { en: string; ja: string };
  latest?: string | null;
  lastPublishedAt?: string | null;
  versionCount?: number;
  versions?: string[];
  deprecated?: string | null;
  distTags?: Record<string, string>;
  matchesTag?: boolean | null;
  error?: string;
}

export interface RangeVerdict {
  local: boolean;
  stale: boolean;
  unresolvable?: boolean;
  missing?: boolean;
  latest?: string;
  wanted?: string | null;
  behind?: string | null;
}

export interface DeclaredDependency {
  name: string;
  range: string;
  kind: 'prod' | 'peer' | 'optional' | 'dev';
  family: boolean;
  /** A dev dependency declared in `turbowarpPlus.testOnlyDependencies`. */
  testOnly?: true;
}

export interface Dependency extends DeclaredDependency, RangeVerdict {
  error?: string;
}

export interface GitHubSummary {
  name: string;
  description: string | null;
  url: string;
  homepageUrl: string | null;
  isArchived: boolean;
  isPrivate: boolean;
  isFork: boolean;
  parent?: { nameWithOwner: string; defaultBranchRef?: { name: string; target: Commit | null } | null } | null;
  pushedAt: string | null;
  stars: number;
  license: string | null;
  openIssues: number;
  openPullRequests: number;
  defaultBranch: string | null;
}

export interface DashboardPackage {
  repo: string;
  label: string;
  category: string;
  dashboardGroup?: DashboardGroup;
  availability?: ExtensionAvailability;
  startupLink?: StartupLink;
  /** A deployed app; legacy snapshots use the apps category instead. */
  application?: true;
  note: string | null;
  /** Why the Editor catalog deliberately leaves this extension out for now. */
  editorCatalogHold?: string;
  /** Why a dependency release must not bump and publish this repository; its owner releases it. */
  releaseHold?: string;
  errors: string[];
  /** The entries of `errors` about how dependencies are declared; the package itself was collected. */
  dependencyIssues?: string[];
  github?: GitHubSummary;
  descriptions?: {
    en: string | null;
    ja: string | null;
    enSource: string | null;
    jaSource: string | null;
  };
  icon?: string | null;
  unsandboxed?: UnsandboxedRequirement;
  /** package.json names the extensions this package publishes (`turbowarpExtension.catalog`). */
  extensionCatalog?: true;
  /**
   * Declared extension dependency IDs (default branch) that the official catalog does not list.
   * A warning, not a collection error: a new extension published alongside is not listed yet.
   */
  extensionDependencyWarnings?: string[];
  /** Repositories whose required declarations are inherited by this app or extension. */
  unsandboxedRequiredBy?: string[];
  demo?: DemoProject | null;
  revision?: RevisionStatus | null;
  pages?: PagesStatus;
  manifest?: {
    name: string | null;
    version: string | null;
    private: boolean;
    license: string | null;
  } | null;
  dependencies?: Dependency[];
  buildDependencies?: BuildDependency[];
  buildSourceError?: string;
  workspacePackages?: DashboardWorkspacePackage[];
  workPageUrl?: string;
  practiceFor?: string;
  workTitle?: { en: string; ja: string };
  npm?: NpmStatus;
}

export interface BuildDependency {
  repo: string;
  revision: string;
  sourceRevision: string;
  sourcePath: 'site/source.json';
  contractPaths: ['scripts/site/source.ts', 'scripts/site/build.ts'];
}

export interface DemoProject {
  projectUrl: string;
  title: string;
  workRuntime?: WorkRuntimeVersions;
}

export interface WorkRuntimeVersions {
  sb3?: string;
  web?: string;
}

export type UnsandboxedRequirement = 'required' | 'optional' | 'not-needed' | 'unknown';

export interface DashboardReport {
  generatedAt: string;
  collectionStartedAt?: string;
  catalog?: { sha256: string; revision: string | null };
  owner: string;
  scope: string;
  site: SiteConfig;
  categories: Category[];
  packages: DashboardPackage[];
}
