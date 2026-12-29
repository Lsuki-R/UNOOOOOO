// packages/web-client/src/components/InvitePanel.tsx
import React, { useState } from 'react';
import { HostControlCommand, HostNetworkInfo } from '@uno-party/game-core';
import { UiStyleMode } from '../utils/appearanceTheme';
import { copyTextSafe } from '../utils/storage';
import { FlatCopyIcon, FlatInviteIcon } from './FlatIcons';

interface InvitePanelProps {
  hostInfo: HostNetworkInfo | null;
  isHost: boolean;
  uiStyle?: UiStyleMode;
  onHostControl: (cmd: HostControlCommand) => void;
  onToast: (msg: string) => void;
}

export const InvitePanel: React.FC<InvitePanelProps> = ({
  hostInfo,
  isHost,
  uiStyle = 'original',
  onHostControl,
  onToast,
}) => {
  const [selectedLanIdx, setSelectedLanIdx] = useState(0);
  const [modeTab, setModeTab] = useState<'LAN' | 'TUNNEL'>('LAN');
  const isFlat = uiStyle === 'flat';

  if (!hostInfo) {
    return (
      <div className="invite-panel glass-panel">
        <p className="muted-text">正在获取房间联机地址...</p>
      </div>
    );
  }

  const lanList = hostInfo.lanEndpoints;
  const activeLan = lanList[selectedLanIdx] ?? lanList[0];

  const handleCopyInvite = async (url: string, tag: string) => {
    const shareText = `🎴 来一起打【${hostInfo.modName}】！点开链接直接免安装入座：${url}`;
    const ok = await copyTextSafe(shareText);
    onToast(ok ? `✅ 已复制${tag}邀请口令，快发到微信/QQ群吧！` : `请手动复制地址: ${url}`);
  };

  return (
    <div className="invite-panel glass-panel">
      <div className="panel-header-row">
        <h3 className="inline-icon-heading">
          {isFlat ? <FlatInviteIcon size={16} /> : null}
          <span>{isFlat ? '邀请朋友进房' : '📡 邀请朋友进房'}</span>
        </h3>
        <span className="room-code-pill">房间 {hostInfo.roomId}</span>
      </div>

      <div className="segmented-tabs">
        <button
          type="button"
          className={`seg-tab ${modeTab === 'LAN' ? 'is-active' : ''}`}
          onClick={() => setModeTab('LAN')}
        >
          {isFlat ? '同 Wi-Fi / 热点扫码' : '📶 同 Wi-Fi / 热点扫码'}
        </button>
        <button
          type="button"
          className={`seg-tab ${modeTab === 'TUNNEL' ? 'is-active' : ''}`}
          onClick={() => setModeTab('TUNNEL')}
        >
          {isFlat ? '异地公网远程' : '🌐 异地公网远程'}
          {hostInfo.tunnelStatus === 'RUNNING' ? <span className="dot-online" /> : null}
        </button>
      </div>

      {modeTab === 'LAN' ? (
        <div className="invite-tab-body">
          {lanList.length > 1 ? (
            <div className="lan-chip-list">
              {lanList.map((ep, idx) => (
                <button
                  key={ep.url}
                  type="button"
                  className={`chip-btn ${idx === selectedLanIdx ? 'is-active' : ''}`}
                  onClick={() => setSelectedLanIdx(idx)}
                >
                  {ep.label}
                </button>
              ))}
            </div>
          ) : null}

          {activeLan ? (
            <>
              <div
                className="qr-box"
                dangerouslySetInnerHTML={{ __html: activeLan.qrSvg }}
              />
              <div className="url-copy-box">
                <code>{activeLan.url}</code>
                <button
                  type="button"
                  className="secondary-btn inline-icon-btn"
                  onClick={() => handleCopyInvite(activeLan.url, '局域网')}
                >
                  {isFlat ? <FlatCopyIcon size={14} /> : null}
                  <span>复制链接</span>
                </button>
              </div>
              <p className="helper-note">
                无外网环境下，朋友连接同一路由器或手机热点，直接用系统浏览器扫码即可免安装入座。
              </p>
            </>
          ) : null}
        </div>
      ) : (
        <div className="invite-tab-body">
          {hostInfo.tunnelStatus === 'RUNNING' && hostInfo.tunnelUrl ? (
            <>
              {hostInfo.tunnelQrSvg ? (
                <div
                  className="qr-box"
                  dangerouslySetInnerHTML={{ __html: hostInfo.tunnelQrSvg }}
                />
              ) : null}
              <div className="url-copy-box">
                <code>{hostInfo.tunnelUrl}</code>
              </div>
              <div className="tunnel-actions">
                <button
                  type="button"
                  className="primary-btn inline-icon-btn"
                  onClick={() => handleCopyInvite(hostInfo.tunnelUrl!, '公网远程')}
                >
                  {isFlat ? <FlatCopyIcon size={14} /> : null}
                  <span>
                    {isFlat ? '一键复制微信群邀请口令' : '📋 一键复制微信群邀请口令'}
                  </span>
                </button>
                {isHost ? (
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => onHostControl({ command: 'STOP_TUNNEL' })}
                  >
                    关闭穿透
                  </button>
                ) : null}
              </div>
            </>
          ) : hostInfo.tunnelStatus === 'STARTING' ? (
            <div className="tunnel-empty-state">
              <div className="spinner" />
              <p>正在建立 Cloudflare 免费加密公网隧道（约需 3~8 秒）...</p>
            </div>
          ) : (
            <div className="tunnel-empty-state">
              <p>
                开启内置 Cloudflare Tunnel 后，将生成一条免配置的{' '}
                <code>https://*.trycloudflare.com</code> 加密链接，异地手机/电脑点开即玩。
              </p>
              {hostInfo.tunnelError ? (
                <div className="error-banner">{hostInfo.tunnelError}</div>
              ) : null}
              {isHost ? (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => onHostControl({ command: 'START_TUNNEL' })}
                >
                  {isFlat
                    ? '一键开启 Cloudflare 公网穿透'
                    : '🚀 一键开启 Cloudflare 公网穿透'}
                </button>
              ) : (
                <p className="muted-text">请等待房主开启公网远程穿透链接</p>
              )}
            </div>
          )}

          {hostInfo.ipv6Urls.length > 0 ? (
            <div className="ipv6-fallback">
              <span>{isFlat ? '备选本机 IPv6 低延迟直连：' : '⚡ 备选本机 IPv6 低延迟直连：'}</span>
              <button
                type="button"
                className="chip-btn inline-icon-btn"
                onClick={() => handleCopyInvite(hostInfo.ipv6Urls[0], 'IPv6 直连')}
              >
                {isFlat ? <FlatCopyIcon size={13} /> : null}
                <span>复制 IPv6 链接</span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
