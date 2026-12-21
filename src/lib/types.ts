export type NavSection =
  | 'monitor'
  | 'vpn'
  | 'crypto'
  | 'deploy'
  | 'apps'
  | 'remote'
  | 'bundle';

export interface AuthStatus {
  claimed: boolean;
  envConfigured: boolean;
  authenticated: boolean;
  serverName: string;
}

export interface SystemMetricPoint {
  timestamp: string;
  cpuPercent: number;
  memoryPercent: number;
  networkRxKbps: number;
  networkTxKbps: number;
}

export interface SystemSnapshot {
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  uptimeSeconds: number;
  cpuModel: string;
  cpuCores: number;
  cpuPercent: number;
  loadAvg: [number, number, number];
  memoryTotalBytes: number;
  memoryUsedBytes: number;
  memoryFreeBytes: number;
  memoryPercent: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  diskPercent: number;
  interfaces: Array<{
    name: string;
    address: string;
    family: string;
    internal: boolean;
  }>;
  history: SystemMetricPoint[];
  servicesCount: { active: number; total: number };
  vpnPeersCount: number;
  deployedSitesCount: number;
  alertLevel: 'normal' | 'warning' | 'critical';
  telemetrySource?: 'pc-agent' | 'phone-agent' | 'local-host';
  deviceKind?: 'windows-pc' | 'android-phone' | 'linux';
  batteryPercent?: number;
  isCharging?: boolean;
}

export interface VpnServerConfig {
  endpoint: string;
  listenPort: number;
  subnet: string;
  serverIp: string;
  dns: string;
  publicKey: string;
  mtu: number;
}

export interface VpnPeer {
  id: string;
  name: string;
  deviceType: string;
  assignedIp: string;
  publicKey: string;
  presharedKey: string;
  allowedIps: string;
  enabled: boolean;
  createdAt: string;
}

export interface FirewallRule {
  id: string;
  name: string;
  port: number;
  protocol: 'TCP' | 'UDP' | 'TCP/UDP';
  source: string;
  action: 'ALLOW' | 'DENY';
  enabled: boolean;
}

export interface ServerService {
  id: string;
  name: string;
  description: string;
  port: number;
  protocol: string;
  enabled: boolean;
  restarts: number;
  lastUpdated: string;
}

export interface DeployTokenMeta {
  id: string;
  label: string;
  prefix: string;
  scope: 'deploy:write' | 'deploy:full';
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

export interface DeployedSite {
  id: string;
  slug: string;
  title: string;
  description: string;
  url: string;
  filesCount: number;
  totalBytes: number;
  deployedBy: string;
  deployedAt: string;
  files: string[];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  result: 'ok' | 'blocked' | 'error';
}

export interface BundleFilePreview {
  path: string;
  language: string;
  description: string;
  content: string;
  sizeBytes: number;
}

export interface EncryptedPayload {
  algorithm: 'AES-256-GCM';
  kdf: 'scrypt';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  sha256: string;
}

export type Ipv4Classification = 'public' | 'private' | 'cgnat' | 'loopback' | 'invalid';

export interface PublicNetworkInfo {
  publicIp: string | null;
  ipType: Ipv4Classification;
  localIps: string[];
  configuredDomain: string;
  lookupError: string | null;
  ports: Array<{
    port: number;
    protocol: 'TCP' | 'UDP';
    purpose: string;
  }>;
}

export interface DnsCheckResult {
  domain: string;
  resolvedIps: string[];
  publicIp: string | null;
  matchesPublicIp: boolean;
  error: string | null;
}

export interface RelayAgentStatus {
  hostname: string;
  platform: string;
  arch?: string;
  nodeVersion?: string;
  cpuModel?: string;
  cpuCores?: number;
  uptimeSeconds?: number;
  cpuPercent: number;
  memoryPercent: number;
  memoryTotalBytes?: number;
  memoryUsedBytes?: number;
  memoryFreeBytes?: number;
  diskPercent: number;
  diskTotalBytes?: number;
  diskUsedBytes?: number;
  diskFreeBytes?: number;
  interfaces?: Array<{
    name: string;
    address: string;
    family: string;
    internal: boolean;
  }>;
  localUrl: string;
  lastSeenAt: string;
  online: boolean;
  deviceKind?: 'windows-pc' | 'android-phone' | 'linux';
  batteryPercent?: number;
  isCharging?: boolean;
}

export interface RelayJobMeta {
  id: string;
  type: 'deploy' | 'delete' | 'app-deploy' | 'app-delete' | 'app-control';
  slug: string;
  title: string;
  filesCount: number;
  status: 'pending' | 'syncing' | 'synced' | 'failed';
  createdAt: string;
  pulledAt: string | null;
  syncedAt: string | null;
  localUrl: string | null;
  error: string | null;
}

export interface RelayStatusResponse {
  agent: RelayAgentStatus | null;
  jobs: RelayJobMeta[];
}

export interface RelayLocalConfig {
  configured: boolean;
  relayUrl: string;
  tokenPrefix: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

export type AppRuntime = 'node-web' | 'node-bot' | 'python-web' | 'python-bot';

export type AppRunState = 'running' | 'stopped' | 'error' | 'queued' | 'synced';

export interface ManagedAppMeta {
  id: string;
  slug: string;
  title: string;
  description: string;
  runtime: AppRuntime;
  entry: string;
  port: number | null;
  url: string | null;
  filesCount: number;
  totalBytes: number;
  files: string[];
  envKeys: string[];
  autoStart: boolean;
  failoverEnabled?: boolean;
  activeHost?: 'pc-agent' | 'render-cloud' | null;
  manuallyStopped?: boolean;
  status: AppRunState;
  lastError: string | null;
  deployedBy: string;
  deployedAt: string;
  updatedAt: string;
  logs?: string[];
  restarts?: number;
}
