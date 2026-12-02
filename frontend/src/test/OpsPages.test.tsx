/**
 * Structural regression for the operational-page redesign:
 * - each owned page has exactly one clear h1 heading
 * - wide tables scroll only inside named, keyboard-focusable regions
 * - guard semantics survive the restructure: in-use volumes and protected
 *   networks keep their destructive actions disabled; restore needs a file
 * - Marketplace separates Installed Apps from the Catalog
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../api/dockerResourcesApi', () => ({
  createVolume: vi.fn(),
  deleteImage: vi.fn(),
  deleteNetwork: vi.fn(),
  deleteVolume: vi.fn(),
  fetchDisks: vi.fn(),
  fetchImages: vi.fn().mockResolvedValue([]),
  fetchNetworks: vi.fn(),
  fetchVolumes: vi.fn(),
  pruneImages: vi.fn(),
}));
vi.mock('../api/backupApi', () => ({
  downloadBackup: vi.fn(),
  exportConfigBackup: vi.fn(),
  exportFullBackup: vi.fn(),
  fetchBackups: vi.fn(),
  fetchBackupSchedule: vi.fn().mockResolvedValue({
    enabled: false,
    mode: 'config',
    frequency: 'daily',
    day_of_week: 'sun',
    hour_utc: 3,
    retention_count: 7,
    last_run_at: null,
    last_status: null,
  }),
  importConfigBackup: vi.fn(),
  removeBackup: vi.fn(),
  updateBackupSchedule: vi.fn(),
}));
vi.mock('../api/domainsApi', () => ({
  fetchDomainsOverview: vi.fn(),
  syncDomainRoutes: vi.fn(),
}));
vi.mock('../api/marketplaceApi', () => ({
  deployCustomCompose: vi.fn(),
  deployMarketplaceTemplate: vi.fn(),
  fetchInstalledApps: vi.fn(),
  fetchMarketplaceTemplates: vi.fn(),
  preflightMarketplaceTemplate: vi.fn(),
  removeInstalledApp: vi.fn(),
  updateInstalledApp: vi.fn(),
}));

import { fetchDisks, fetchNetworks, fetchVolumes } from '../api/dockerResourcesApi';
import { fetchBackups } from '../api/backupApi';
import { fetchDomainsOverview } from '../api/domainsApi';
import { fetchInstalledApps, fetchMarketplaceTemplates } from '../api/marketplaceApi';
import type {
  DockerDisk,
  DockerNetwork,
  DockerVolume,
} from '../types/dockerResources';
import type { DomainRouteStatus, DomainsOverview } from '../types/domains';
import type { BackupItem } from '../types/backup';
import type { InstalledApp, MarketplaceTemplate } from '../types/marketplace';
import DockerResources from '../pages/DockerResources';
import Backup from '../pages/Backup';
import Domains from '../pages/Domains';
import Marketplace from '../pages/Marketplace';

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Storage Panel structure and guards', () => {
  it('renders one h1, three named scroll regions, and keeps guarded deletes disabled', async () => {
    const volume: DockerVolume = {
      name: 'media_data',
      driver: 'local',
      mountpoint: '/var/lib/docker/volumes/media_data/_data',
      scope: 'local',
      labels: {},
      created_at: '2026-01-01T00:00:00Z',
      size_bytes: 1024,
      ref_count: 1,
      in_use: true,
      app_hint: '',
      used_by: ['gitea'],
    };
    const disk: DockerDisk = {
      device: '/dev/sda1',
      mountpoint: '/',
      fstype: 'ext4',
      opts: 'rw',
      total_bytes: 2,
      used_bytes: 1,
      free_bytes: 1,
      percent: 50,
    };
    const network: DockerNetwork = {
      id: 'net1',
      name: 'bridge',
      driver: 'bridge',
      scope: 'local',
      containers: 0,
      labels: {},
      protected: true,
    };
    vi.mocked(fetchVolumes).mockResolvedValue([volume]);
    vi.mocked(fetchDisks).mockResolvedValue([disk]);
    vi.mocked(fetchNetworks).mockResolvedValue([network]);

    render(<DockerResources />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Storage Panel' })).toBeInTheDocument();
    const volumesRegion = await screen.findByRole('region', { name: 'Volumes table' });
    expect(volumesRegion).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('region', { name: 'Disks table' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('region', { name: 'Networks table' })).toHaveAttribute('tabindex', '0');
    // Guards survive the restructure (awaited: the rows arrive with the data).
    expect(await screen.findByRole('button', { name: 'In Use' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Protected' })).toBeDisabled();
  });
});

describe('Backup structure and restore guard', () => {
  it('renders one h1, a named backups region, and Restore stays disabled until a file is chosen', async () => {
    const backups: BackupItem[] = [
      { filename: 'config-backup.tar.gz', size_bytes: 2048, updated_at: '2026-01-02T10:00:00Z' },
      { filename: 'full-backup.tar.gz', size_bytes: 4096, updated_at: '2026-01-03T10:00:00Z' },
    ];
    vi.mocked(fetchBackups).mockResolvedValue(backups);

    render(<Backup />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Backup' })).toBeInTheDocument();
    const region = await screen.findByRole('region', { name: 'Backups table' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(await screen.findByText('config-backup.tar.gz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Backup' })).toBeDisabled();
  });
});

describe('Domains structure', () => {
  it('shows configuration facts and routes in a named region', async () => {
    const route: DomainRouteStatus = {
      host: 'app.example.com',
      source: 'marketplace',
      target: 'gitea:3000',
      app_name: 'gitea',
      dns_resolves: true,
      resolved_ips: ['203.0.113.10'],
      ssl_status: 'active',
      cert_expiry: '2026-12-01T00:00:00Z',
      cert_days_remaining: 7,
      cert_issuer: "Let's Encrypt",
      cert_subject: 'CN=app.example.com',
      check_message: 'ok',
    };
    const overview: DomainsOverview = {
      configured: true,
      domain: 'example.com',
      https_enabled: true,
      acme_email: 'admin@example.com',
      acme_staging: false,
      routes: [route],
      caddy_runtime: {
        generated_globals_exists: true,
        generated_site_exists: true,
        marketplace_routes_exists: true,
        marketplace_route_count: 1,
      },
    };
    vi.mocked(fetchDomainsOverview).mockResolvedValue(overview);

    renderWithQuery(<Domains />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Domains & SSL' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('example.com')).toBeInTheDocument();
    const region = await screen.findByRole('region', { name: 'Routes table' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('link', { name: 'app.example.com' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync Caddy Routes' })).toBeEnabled();
  });
});

describe('Marketplace structure', () => {
  it('keeps Installed Apps and the Catalog as clearly separate sections', async () => {
    const templates: MarketplaceTemplate[] = [
      {
        id: 'gitea',
        name: 'Gitea',
        description: 'Self-hosted Git service',
        category: 'dev',
        image: 'gitea/gitea:1',
        version: '1',
        homepage: 'https://docs.gitea.com',
        default_port: 3000,
        container_port: 3000,
        default_env: {},
      },
      {
        id: 'jellyfin',
        name: 'Jellyfin',
        description: 'Media server',
        category: 'media',
        image: 'jellyfin/jellyfin:10',
        version: '10',
        homepage: 'https://jellyfin.org/docs',
        default_port: 8096,
        container_port: 8096,
        default_env: {},
      },
    ];
    const installed: InstalledApp[] = [
      {
        id: 1,
        template_id: 'gitea',
        app_name: 'gitea',
        container_name: 'gitea',
        host_port: 3000,
        app_url: 'http://localhost:3000',
        app_dir: '/opt/gitea',
        compose_path: '/opt/gitea/compose.yml',
        status: 'running',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ];
    vi.mocked(fetchMarketplaceTemplates).mockResolvedValue(templates);
    vi.mocked(fetchInstalledApps).mockResolvedValue(installed);

    renderWithQuery(<Marketplace />);

    // The Installed head is static; the Catalog section and rows arrive with data.
    expect(await screen.findByRole('heading', { level: 2, name: 'Installed Apps' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Catalog' })).toBeInTheDocument();
    expect(await screen.findByText('gitea on port 3000 (running)')).toBeInTheDocument();
    expect(screen.getByText('2 templates')).toBeInTheDocument();
    // Actions name their template: repeated Docs/Deploy labels stay
    // distinguishable (whitespace-tolerant: browsers compute the inner
    // edge space, jsdom's name algorithm drops it).
    expect(screen.getByRole('button', { name: /Deploy\s*Gitea$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Deploy\s*Jellyfin$/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Docs\s*for\s*Gitea$/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Docs\s*for\s*Jellyfin$/ })).toBeInTheDocument();
  });

  it('folds load and no-match states into the Catalog, and a failed load never reads as zero results', async () => {
    // Loading lives inside the Catalog section until the query settles.
    let resolveTemplates: (value: MarketplaceTemplate[]) => void = () => {};
    vi.mocked(fetchMarketplaceTemplates).mockImplementation(
      () => new Promise<MarketplaceTemplate[]>((resolve) => {
        resolveTemplates = resolve;
      }),
    );

    renderWithQuery(<Marketplace />);

    expect(await screen.findByRole('heading', { level: 2, name: 'Catalog' })).toBeInTheDocument();
    expect(screen.getByText('Loading templates...')).toBeInTheDocument();
    resolveTemplates([]);

    // Unfiltered empty says the catalogue is empty; it also carries the count.
    expect(await screen.findByText('No templates are available.')).toBeInTheDocument();
    expect(screen.getByText('0 templates')).toBeInTheDocument();
    expect(screen.queryByText('No templates match the current filters.')).toBeNull();

    // A filtered empty distinguishes a real no-match; the active chip
    // carries its state as aria-pressed, not color alone.
    expect(screen.getByRole('button', { name: 'all' })).toHaveAttribute('aria-pressed', 'true');
    vi.mocked(fetchMarketplaceTemplates).mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'media' }));
    expect(await screen.findByText('No templates match the current filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'media' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'all' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText('No templates are available.')).toBeNull();

    // A failed load keeps the Catalog head, reports inside the section,
    // and claims nothing about counts.
    cleanup();
    vi.mocked(fetchMarketplaceTemplates).mockRejectedValue(new Error('Catalogue unreachable'));
    renderWithQuery(<Marketplace />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Catalogue unreachable');
    const catalogHead = screen.getByRole('heading', { name: 'Catalog' });
    expect(alert.closest('section')).toBe(catalogHead.closest('section'));
    expect(screen.queryByText(/No templates/)).toBeNull();
    expect(screen.queryByText('Loading templates...')).toBeNull();
    expect(screen.queryByText('0 templates')).toBeNull();
  });
});
