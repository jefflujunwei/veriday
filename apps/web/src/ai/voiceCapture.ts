import {
  buildAiCaptureSystemPrompt,
  normalizeAiCaptureResponse,
  parseCaptureTextLocally,
  type AppSettings,
  type Area,
  type ParsedCaptureTask,
  type Project,
} from '@daybook/core';

export interface VoiceRecordingClip {
  file: File;
  mimeType: string;
  durationMs: number;
}

export interface AnalyzeCaptureInput {
  text?: string;
  audioFile?: File | null;
  today: string;
  areas: Area[];
  projects: Project[];
  settings: AppSettings;
}

export interface AnalyzeCaptureOutput {
  parsed: ParsedCaptureTask;
  usedMode: 'server_ai' | 'direct_ai' | 'local';
  notice?: string;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function base64ToFile(base64: string, filename: string, mimeType: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mimeType || 'application/octet-stream' });
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Cross-platform voice recorder:
 * - On Android Capacitor: uses native DayBookWidget MediaRecorder (.m4a AAC, works reliably on all Chinese ROMs)
 * - On Web / Electron: uses browser MediaRecorder (audio/webm or audio/mp4)
 */
export class CrossPlatformVoiceRecorder {
  private nativeMode = false;
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;

  async start(): Promise<void> {
    this.startedAt = Date.now();
    const nativePlugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (window.Capacitor?.isNativePlatform?.() && nativePlugin?.startVoiceRecording) {
      this.nativeMode = true;
      await nativePlugin.startVoiceRecording();
      return;
    }

    this.nativeMode = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不支持麦克风录音，可直接打字或使用系统语音输入法');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const preferredTypes = [
      'audio/mp4',
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
    ];
    const mimeType = preferredTypes.find(
      (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t),
    );
    this.chunks = [];
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.mediaRecorder.start(250);
  }

  async stop(): Promise<VoiceRecordingClip> {
    if (this.nativeMode) {
      const nativePlugin = window.Capacitor?.Plugins?.DayBookWidget;
      if (!nativePlugin?.stopVoiceRecording) {
        throw new Error('原生录音模块未就绪');
      }
      const res = await nativePlugin.stopVoiceRecording();
      const mime = res.mimeType || 'audio/mp4';
      const filename = res.filename || `voice-${Date.now()}.m4a`;
      const file = base64ToFile(res.audioBase64, filename, mime);
      return { file, mimeType: mime, durationMs: res.durationMs || Date.now() - this.startedAt };
    }

    return new Promise<VoiceRecordingClip>((resolve, reject) => {
      const rec = this.mediaRecorder;
      if (!rec) {
        reject(new Error('录音尚未开始'));
        return;
      }
      rec.onstop = () => {
        const rawMime = rec.mimeType || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(this.chunks, { type: cleanMime });
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: cleanMime });
        this.cleanupWeb();
        resolve({
          file,
          mimeType: cleanMime,
          durationMs: Date.now() - this.startedAt,
        });
      };
      rec.onerror = () => {
        this.cleanupWeb();
        reject(new Error('录音中断'));
      };
      rec.stop();
    });
  }

  async cancel(): Promise<void> {
    if (this.nativeMode) {
      try {
        await window.Capacitor?.Plugins?.DayBookWidget?.cancelVoiceRecording?.();
      } catch {
        // ignore
      }
      return;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    this.cleanupWeb();
  }

  private cleanupWeb(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

async function tryServerAiParse(input: AnalyzeCaptureInput): Promise<AnalyzeCaptureOutput | null> {
  const { settings, text, audioFile, today, areas, projects } = input;
  const serverUrl = settings.syncServerUrl?.trim();
  if (!serverUrl) return null;

  const base = stripTrailingSlash(serverUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.syncAuthToken?.trim()) {
    headers.Authorization = `Bearer ${settings.syncAuthToken.trim()}`;
  }

  const audioBase64 = audioFile ? await blobToBase64(audioFile) : undefined;
  const audioMime = audioFile ? audioFile.type.split(';')[0] || 'audio/mp4' : undefined;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 14_000);
  try {
    const res = await fetch(`${base}/api/ai/parse-capture`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        text: text?.trim() || undefined,
        audioBase64,
        audioMime,
        today,
        areas,
        projects,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      fallback?: boolean;
      parsed?: ParsedCaptureTask;
    };
    if (data.ok && !data.fallback && data.parsed) {
      return { parsed: data.parsed, usedMode: 'server_ai' };
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function tryDirectAiParse(input: AnalyzeCaptureInput): Promise<AnalyzeCaptureOutput | null> {
  const { settings, text, audioFile, today, areas, projects } = input;
  const apiKey = settings.aiApiKey?.trim();
  if (!apiKey) return null;

  const provider = settings.aiProvider ?? 'openai_compat';
  const systemPrompt = buildAiCaptureSystemPrompt(today, areas, projects);
  const inputText = (text ?? '').trim();

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 16_000);
  try {
    if (provider === 'gemini') {
      const base = stripTrailingSlash(
        settings.aiBaseUrl?.trim() || 'https://generativelanguage.googleapis.com/v1beta',
      );
      const model = settings.aiChatModel?.trim() || 'gemini-2.5-flash';
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const parts: Array<Record<string, unknown>> = [];
      if (audioFile) {
        const audioBase64 = await blobToBase64(audioFile);
        const audioMime = audioFile.type.split(';')[0] || 'audio/mp4';
        parts.push({ inline_data: { mime_type: audioMime, data: audioBase64 } });
      }
      parts.push({
        text: inputText
          ? `用户补充或输入内容：${inputText}\n请结合音频（如有）与文本按 JSON 结构返回。`
          : '请先准确听写这段中文语音，再按 JSON 结构归类为待办。',
      });

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
        }),
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawContent = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const parsed = normalizeAiCaptureResponse(
        rawContent,
        inputText || '语音速记事项',
        today,
        areas,
        projects,
      );
      return { parsed, usedMode: 'direct_ai' };
    }

    // OpenAI-compatible (SiliconFlow / DashScope / DeepSeek / OpenAI)
    const base = stripTrailingSlash(settings.aiBaseUrl?.trim() || 'https://api.siliconflow.cn/v1');
    let transcript = inputText;

    if (audioFile && settings.aiAsrModel?.trim()) {
      const form = new FormData();
      form.append('file', audioFile, audioFile.name || 'voice.m4a');
      form.append('model', settings.aiAsrModel.trim());
      const asrRes = await fetch(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
        body: form,
      });
      if (!asrRes.ok) throw new Error(`语音转写 HTTP ${asrRes.status}`);
      const asrData = (await asrRes.json()) as { text?: string };
      const spoken = (asrData.text ?? '').trim();
      if (spoken) {
        transcript = inputText ? `${spoken}（${inputText}）` : spoken;
      }
    }

    if (!transcript) {
      return null;
    }

    const chatModel = settings.aiChatModel?.trim() || 'Qwen/Qwen2.5-7B-Instruct';
    const chatRes = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: chatModel,
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: transcript },
        ],
      }),
    });
    if (!chatRes.ok) throw new Error(`AI 解析 HTTP ${chatRes.status}`);
    const chatData = (await chatRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = chatData.choices?.[0]?.message?.content ?? '';
    const parsed = normalizeAiCaptureResponse(rawContent, transcript, today, areas, projects);
    return { parsed, usedMode: 'direct_ai' };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Hybrid AI capture analyzer:
 * 1) Tries private sync server AI proxy (if syncServerUrl configured & mode permits)
 * 2) Tries direct user-configured AI API (OpenAI-compat / Gemini)
 * 3) Always falls back cleanly to offline Chinese NLP rules (+ keeps audio clip intact!)
 */
export async function analyzeCapture(input: AnalyzeCaptureInput): Promise<AnalyzeCaptureOutput> {
  const mode = input.settings.aiMode ?? 'auto';

  if (mode === 'auto' || mode === 'server') {
    const serverRes = await tryServerAiParse(input);
    if (serverRes) return serverRes;
  }

  if (mode === 'auto' || mode === 'direct') {
    const directRes = await tryDirectAiParse(input);
    if (directRes) return directRes;
  }

  const text = (input.text ?? '').trim();
  if (!text && input.audioFile) {
    const fallbackParsed = parseCaptureTextLocally('语音速记（待整理）', input.today, input.areas, input.projects);
    return {
      parsed: {
        ...fallbackParsed,
        title: `语音速记 ${new Date().toTimeString().slice(0, 5)}`,
        bucket: 'inbox',
        startDate: null,
        dueDate: null,
        recurrence: null,
        bucketLabel: '收件箱（无日期）',
        notesMd: '> 🎙 已离线保存原声录音附件，配置 AI 后或随时点开即可补充整理。',
      },
      usedMode: 'local',
      notice: '未配置云端语音 AI 或当前离线：已自动保留原声录音并存入收件箱',
    };
  }

  const localParsed = parseCaptureTextLocally(text || '速记事项', input.today, input.areas, input.projects);
  return {
    parsed: localParsed,
    usedMode: 'local',
    notice:
      input.audioFile && mode !== 'local'
        ? '已使用本地规则整理并保留原始录音附件'
        : undefined,
  };
}
