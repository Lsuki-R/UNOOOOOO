// apps/pc-host/src/network.ts
import os from 'node:os';
import QRCode from 'qrcode';
import { LanEndpoint } from '@uno-party/game-core';

const VIRTUAL_ADAPTER_REGEX = /(vethernet|wsl|hyper-v|docker|vmware|vbox|virtualbox|tailscale|zerotier|loopback)/i;
const HOTSPOT_IP_REGEX = /^192\.168\.(137|43|42)\./;

export interface ScannedNetwork {
  lanEndpoints: LanEndpoint[];
  ipv6Urls: string[];
}

export async function generateQrSvg(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'svg',
    margin: 1,
    width: 220,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export async function generateTerminalQr(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: 'terminal',
    small: true,
  });
}

export async function scanLocalNetwork(port: number): Promise<ScannedNetwork> {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; priority: number }> = [];
  const ipv6Urls: string[] = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    const isVirtual = VIRTUAL_ADAPTER_REGEX.test(name);

    for (const info of addrs) {
      if (info.internal) continue;

      if (info.family === 'IPv4') {
        if (info.address.startsWith('169.254.')) continue; // Skip link-local APIPA
        let priority = 10;
        if (isVirtual) {
          priority = 50;
        } else if (HOTSPOT_IP_REGEX.test(info.address)) {
          priority = 1; // Windows / Mobile Hotspot gateway IP
        } else if (info.address.startsWith('192.168.')) {
          priority = 2;
        } else if (info.address.startsWith('10.') || info.address.startsWith('172.')) {
          priority = 5;
        }
        candidates.push({ name, address: info.address, priority });
      } else if (info.family === 'IPv6') {
        const lower = info.address.toLowerCase();
        // Global unicast IPv6 (2xxx:: or 3xxx::), skip link-local fe80:: and ULA fc/fd
        if ((lower.startsWith('2') || lower.startsWith('3')) && !isVirtual) {
          ipv6Urls.push(`http://[${info.address}]:${port}`);
        }
      }
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);

  // Fallback to localhost if completely disconnected from all networks
  if (candidates.length === 0) {
    candidates.push({ name: '本机回环 (Localhost)', address: '127.0.0.1', priority: 99 });
  }

  const lanEndpoints: LanEndpoint[] = [];
  for (const item of candidates) {
    const url = `http://${item.address}:${port}`;
    const isHotspot = HOTSPOT_IP_REGEX.test(item.address);
    const label = isHotspot
      ? `移动热点 (${item.address})`
      : `${item.name} (${item.address})`;
    const qrSvg = await generateQrSvg(url);
    lanEndpoints.push({ label, url, qrSvg });
  }

  return { lanEndpoints, ipv6Urls };
}
