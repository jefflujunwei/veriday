import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Laptop,
  Link2,
  QrCode,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import type { DesktopLanSyncStatus } from '../storage/adapter';
import { buildPairingUri, parsePairingCode } from '../utils/pairingCode';

interface LanSyncPairPanelProps {
  adapterKind: 'electron' | 'capacitor' | 'indexeddb';
  onApplyPairing: (serverUrl: string, authToken: string, hostName?: string) => Promise<void>;
  showToast: (msg: string) => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export const LanSyncPairPanel: React.FC<LanSyncPairPanelProps> = ({
  adapterKind,
  onApplyPairing,
  showToast,
}) => {
  // Desktop embedded LAN host state
  const [lanStatus, setLanStatus] = useState<DesktopLanSyncStatus | null>(null);
  const [lanBusy, setLanBusy] = useState(false);
  const [portInput, setPortInput] = useState('8787');
  const [selectedUrl, setSelectedUrl] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  // Mobile / Client pairing state
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairNotice, setPairNotice] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);

  const loadDesktopStatus = async () => {
    const fn = window.daybookDesktop?.getLanSyncStatus;
    if (!fn) return;
    try {
      const st = await fn();
      setLanStatus(st);
      setPortInput(String(st.port));
      setSelectedUrl((prev) => {
        if (prev && st.addresses.some((a) => a.url === prev)) return prev;
        return st.primaryUrl;
      });
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (adapterKind === 'electron') {
      void loadDesktopStatus();
    }
    return () => {
      stopScanner();
    };
  }, [adapterKind]);

  // Regenerate crisp QR code whenever selected LAN URL or secret changes
  useEffect(() => {
    if (!lanStatus?.running || !selectedUrl || !lanStatus.secret) {
      setQrDataUrl('');
      return;
    }
    const uri = buildPairingUri(selectedUrl, lanStatus.secret, lanStatus.deviceName);
    let active = true;
    QRCode.toDataURL(uri, {
      width: 220,
      margin: 2,
      color: { dark: '#17231E', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [lanStatus?.running, lanStatus?.secret, lanStatus?.deviceName, selectedUrl]);

  const stopScanner = () => {
    if (scanRafRef.current !== null) {
      window.cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  };

  const handleConfigureLan = async (opts: {
    enabled: boolean;
    port?: number;
    regenerateSecret?: boolean;
  }) => {
    const fn = window.daybookDesktop?.configureLanSync;
    if (!fn) return;
    setLanBusy(true);
    try {
      const st = await fn(opts);
      setLanStatus(st);
      setPortInput(String(st.port));
      setSelectedUrl(st.primaryUrl);
      if (st.error) {
        showToast(st.error);
      } else if (st.running) {
        showToast(`✓ 局域网同步主机已启动（端口 ${st.port}）`);
      } else {
        showToast('已关闭局域网同步主机');
      }
    } finally {
      setLanBusy(false);
    }
  };

  const handleCopyPairUri = async () => {
    if (!lanStatus || !selectedUrl) return;
    const uri = buildPairingUri(selectedUrl, lanStatus.secret, lanStatus.deviceName);
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
      showToast('已复制配对码，可直接发给手机粘贴配对');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('复制失败，请手动长按复制');
    }
  };

  const applyRawPairString = async (raw: string) => {
    const parsed = parsePairingCode(raw);
    if (!parsed) {
      setPairNotice('配对码格式无效，请确认粘贴了完整的 veriday-pair:// 配对码');
      return;
    }
    setPairNotice(`正在连接 ${parsed.hostName ?? parsed.serverUrl}...`);
    await onApplyPairing(parsed.serverUrl, parsed.authToken, parsed.hostName);
    setPairCodeInput('');
    setPairNotice(`✓ 已完成配对：${parsed.hostName ?? parsed.serverUrl}`);
  };

  const handleStartQrScan = async () => {
    setScanError('');
    setPairNotice('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('当前环境不支持调用摄像头，请直接复制粘贴配对码连接');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);

      const nativeDetector =
        typeof window.BarcodeDetector !== 'undefined'
          ? new window.BarcodeDetector({ formats: ['qr_code'] })
          : null;
      const canvas = nativeDetector ? null : document.createElement('canvas');
      const ctx = canvas ? canvas.getContext('2d', { willReadFrequently: true }) : null;
      let lastDecodeAt = 0;

      window.setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        void video.play();

        const loop = async () => {
          if (!streamRef.current || !videoRef.current) return;
          const v = videoRef.current;
          const now = Date.now();
          if (v.readyState >= 2 && now - lastDecodeAt >= 140) {
            lastDecodeAt = now;
            try {
              let foundUri: string | null = null;
              if (nativeDetector) {
                const codes = await nativeDetector.detect(v);
                foundUri =
                  codes.find((c) => c.rawValue?.startsWith('veriday-pair://'))?.rawValue ?? null;
              } else if (canvas && ctx && v.videoWidth > 0 && v.videoHeight > 0) {
                const maxSide = 480;
                const scale = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
                const w = Math.max(1, Math.round(v.videoWidth * scale));
                const h = Math.max(1, Math.round(v.videoHeight * scale));
                if (canvas.width !== w || canvas.height !== h) {
                  canvas.width = w;
                  canvas.height = h;
                }
                ctx.drawImage(v, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (decoded?.data?.startsWith('veriday-pair://')) {
                  foundUri = decoded.data;
                }
              }
              if (foundUri) {
                stopScanner();
                await applyRawPairString(foundUri);
                return;
              }
            } catch {
              // continue scanning
            }
          }
          scanRafRef.current = window.requestAnimationFrame(() => void loop());
        };
        scanRafRef.current = window.requestAnimationFrame(() => void loop());
      }, 80);
    } catch (err) {
      stopScanner();
      setScanError(
        err instanceof Error
          ? `无法开启摄像头（${err.message}），请授予相机权限或直接粘贴配对码`
          : '无法开启摄像头，请直接粘贴配对码',
      );
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Windows Desktop Embedded LAN Host Card */}
      {adapterKind === 'electron' && (
        <section className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/35 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent)] text-white">
                <Laptop className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  本机局域网同步主机（电脑 ↔ 手机直连）
                </h3>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  免买云服务器、免敲命令行，开启后手机扫码或粘配对码即可同步文字、截图与录音
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={lanBusy}
              onClick={() =>
                void handleConfigureLan({
                  enabled: !(lanStatus?.running ?? false),
                  port: Number(portInput) || 8787,
                })
              }
              className={`rounded-xl px-3.5 py-1.5 font-semibold transition ${
                lanStatus?.running
                  ? 'bg-[var(--rose-soft)] text-[var(--rose)] hover:brightness-95'
                  : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
              }`}
            >
              {lanBusy ? '处理中...' : lanStatus?.running ? '关闭同步主机' : '一键开启同步主机'}
            </button>
          </div>

          {lanStatus?.error && (
            <div className="rounded-xl bg-[var(--rose-soft)] px-3 py-2 text-[11px] text-[var(--rose)]">
              {lanStatus.error}
            </div>
          )}

          {lanStatus?.running && (
            <div className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-card)] p-3.5 space-y-3">
              {/* Network interface switcher (Wi-Fi / Ethernet / Tailscale) */}
              {lanStatus.addresses.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
                    <Wifi className="h-3.5 w-3.5 text-[var(--sage)]" />
                    选择配对网卡：
                  </span>
                  {lanStatus.addresses.map((addr) => {
                    const active = selectedUrl === addr.url;
                    return (
                      <button
                        key={addr.url}
                        type="button"
                        onClick={() => setSelectedUrl(addr.url)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                          active
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {addr.ip} · {addr.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-center gap-4">
                {/* Crisp Scannable QR Code */}
                <div className="shrink-0 rounded-2xl border border-[var(--border-warm)] bg-white p-2 shadow-2xs">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="派序手机端同步配对二维码"
                      className="h-40 w-40 block"
                    />
                  ) : (
                    <div className="flex h-40 w-40 items-center justify-center text-[var(--ink-muted)]">
                      <QrCode className="h-10 w-10 opacity-40" />
                    </div>
                  )}
                </div>

                {/* Pairing info + Actions */}
                <div className="flex-1 min-w-0 space-y-2.5 w-full">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--sage-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--sage)]">
                      <span className="h-2 w-2 rounded-full bg-[var(--sage)] animate-pulse" />
                      同步主机运行中 · 端口 {lanStatus.port}
                    </div>
                    <p className="font-mono text-[11.5px] text-[var(--ink-primary)] break-all">
                      {selectedUrl}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyPairUri()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)] transition"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? '已复制配对码' : '复制配对码'}
                    </button>

                    <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2 py-1">
                      <span className="text-[11px] text-[var(--ink-muted)]">端口</span>
                      <input
                        type="number"
                        min={1024}
                        max={65535}
                        value={portInput}
                        onChange={(e) => setPortInput(e.target.value)}
                        className="w-14 bg-transparent text-xs font-mono text-[var(--ink-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={lanBusy}
                        onClick={() =>
                          void handleConfigureLan({
                            enabled: true,
                            port: Number(portInput) || 8787,
                          })
                        }
                        className="rounded-lg bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--ink-primary)] hover:text-[var(--accent)]"
                      >
                        应用
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={lanBusy}
                      onClick={() =>
                        void handleConfigureLan({
                          enabled: true,
                          port: lanStatus.port,
                          regenerateSecret: true,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      title="重新生成配对密钥（旧手机需重新配对）"
                    >
                      <RefreshCw className="h-3 w-3" />
                      重置密钥
                    </button>
                  </div>

                  <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    打开手机端「派序 → 设置 → 私有同步」点击 <b>扫码配对</b> 或粘贴配对码即可秒连。
                    首次开启如遇系统防火墙或局域网权限提示，点允许即可。
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Android / Client Quick Pair Card (Scan QR or Paste Pair Code) */}
      {adapterKind !== 'electron' && (
        <section className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/35 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent)] text-white">
                <Smartphone className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                  一键配对电脑端（扫码 / 配对码）
                </h3>
                <p className="text-[11px] text-[var(--ink-muted)]">
                  在桌面端（Windows / macOS）开启「局域网同步主机」后，扫描二维码或粘贴配对码即可免手填连接
                </p>
              </div>
            </div>

            {scanning ? (
              <button
                type="button"
                onClick={stopScanner}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--rose-soft)] px-3 py-1.5 font-semibold text-[var(--rose)]"
              >
                <X className="h-3.5 w-3.5" /> 关闭扫码
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartQrScan()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)] transition"
              >
                <Camera className="h-3.5 w-3.5" /> 扫码配对
              </button>
            )}
          </div>

          {scanning && (
            <div className="overflow-hidden rounded-2xl border border-[var(--accent)] bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-56 w-full object-cover"
              />
              <div className="bg-black/80 py-1.5 text-center text-[11px] text-white/90">
                请将取景框对准电脑端派序的配对二维码...
              </div>
            </div>
          )}

          {scanError && (
            <div className="rounded-xl bg-[var(--amber-soft)] px-3 py-2 text-[11px] text-[var(--amber)]">
              {scanError}
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5">
              <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={pairCodeInput}
                onChange={(e) => setPairCodeInput(e.target.value)}
                placeholder="粘贴电脑端复制的 veriday-pair:// 配对码..."
                className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
              />
            </div>
            <button
              type="button"
              disabled={!pairCodeInput.trim()}
              onClick={() => void applyRawPairString(pairCodeInput)}
              className="shrink-0 rounded-xl bg-[var(--ink-primary)] px-3.5 py-1.5 font-semibold text-[var(--bg-card)] disabled:opacity-40"
            >
              一键连接
            </button>
          </div>

          {pairNotice && (
            <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-warm)] px-3 py-1.5 text-[11px] text-[var(--ink-secondary)]">
              {pairNotice}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
