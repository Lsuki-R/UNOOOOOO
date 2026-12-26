// apps/pc-host/src/tunnel.ts
import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TunnelStatus } from '@uno-party/game-core';
import { generateQrSvg } from './network.js';

const TRYCLOUDFLARE_URL_REGEX = /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/;

export interface TunnelSnapshot {
  status: TunnelStatus;
  url: string | null;
  qrSvg: string | null;
  error: string | null;
}

function resolveCloudflaredBinary(): string {
  if (process.env.CLOUDFLARED_PATH && fs.existsSync(process.env.CLOUDFLARED_PATH)) {
    return process.env.CLOUDFLARED_PATH;
  }

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const programFiles = process.env.ProgramFiles ?? 'C:\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\Program Files (x86)';

    const winCandidates = [
      path.join(programFiles, 'cloudflared', 'cloudflared.exe'),
      path.join(programFilesX86, 'cloudflared', 'cloudflared.exe'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    ];

    for (const candidate of winCandidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return 'cloudflared';
}

export class CloudflareTunnelManager {
  private proc: ChildProcess | null = null;
  private status: TunnelStatus = 'STOPPED';
  private url: string | null = null;
  private qrSvg: string | null = null;
  private error: string | null = null;
  private onUpdate: (snapshot: TunnelSnapshot) => void;

  constructor(onUpdate: (snapshot: TunnelSnapshot) => void) {
    this.onUpdate = onUpdate;
  }

  public getSnapshot(): TunnelSnapshot {
    return {
      status: this.status,
      url: this.url,
      qrSvg: this.qrSvg,
      error: this.error,
    };
  }

  /** 供安全关服流程彻底清理 cloudflared 子进程树 */
  public getChildProcess(): ChildProcess | null {
    return this.proc;
  }

  public start(localPort: number): void {
    if (this.proc && (this.status === 'STARTING' || this.status === 'RUNNING')) {
      return;
    }

    this.stop();
    this.status = 'STARTING';
    this.url = null;
    this.qrSvg = null;
    this.error = null;
    this.notify();

    const bin = resolveCloudflaredBinary();
    const child = spawn(
      bin,
      ['tunnel', '--url', `http://127.0.0.1:${localPort}`, '--no-autoupdate'],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );
    this.proc = child;

    const handleChunk = async (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const match = text.match(TRYCLOUDFLARE_URL_REGEX);
      if (match && this.url !== match[0]) {
        this.url = match[0];
        this.status = 'RUNNING';
        this.error = null;
        try {
          this.qrSvg = await generateQrSvg(this.url);
        } catch {
          this.qrSvg = null;
        }
        console.log(`\n🌐 [Cloudflare 公网穿透已就绪] 微信/浏览器点开即玩: ${this.url}\n`);
        this.notify();
      }
    };

    child.stdout?.on('data', (d: Buffer) => {
      void handleChunk(d);
    });
    child.stderr?.on('data', (d: Buffer) => {
      void handleChunk(d);
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      this.proc = null;
      this.status = 'ERROR';
      if (err.code === 'ENOENT') {
        this.error =
          '未检测到 cloudflared。Windows 可在终端执行 `winget install Cloudflare.cloudflared` 一键免费安装后重试（局域网/热点扫码不受影响）。';
      } else {
        this.error = `启动 cloudflared 失败: ${err.message}`;
      }
      console.warn(`⚠️ [Cloudflare Tunnel] ${this.error}`);
      this.notify();
    });

    child.on('close', (code) => {
      if (this.proc === child) {
        this.proc = null;
        if (this.status !== 'ERROR' && this.status !== 'STOPPED') {
          this.status = 'STOPPED';
          this.url = null;
          this.qrSvg = null;
          if (code && code !== 0) {
            this.status = 'ERROR';
            this.error = `cloudflared 隧道进程已退出 (退出码 ${code})`;
          }
          this.notify();
        }
      }
    });
  }

  public stop(): void {
    if (this.proc) {
      const target = this.proc;
      this.proc = null;
      target.kill();
    }
    this.status = 'STOPPED';
    this.url = null;
    this.qrSvg = null;
    this.error = null;
    this.notify();
  }

  private notify(): void {
    this.onUpdate(this.getSnapshot());
  }
}
