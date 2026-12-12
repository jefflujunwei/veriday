import {
  buildAiCaptureSystemPrompt,
  normalizeAiCaptureResponse,
  parseCaptureTextLocally,
  type AiProvider,
  type Area,
  type ParsedCaptureTask,
  type Project,
} from '@daybook/core';

export interface ServerAiConfig {
  provider: AiProvider;
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  asrModel: string;
}

export interface ParseCaptureRequestBody {
  text?: string;
  audioBase64?: string;
  audioMime?: string;
  today?: string;
  areas?: Area[];
  projects?: Project[];
}

export interface ParseCaptureResponseBody {
  ok: boolean;
  fallback: boolean;
  transcript: string;
  parsed: ParsedCaptureTask;
  error?: string;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function guessAudioExt(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'm4a';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  return 'webm';
}

export async function runServerAiParseCapture(
  body: ParseCaptureRequestBody,
  aiConfig: ServerAiConfig | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<ParseCaptureResponseBody> {
  const today =
    typeof body.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.today)
      ? body.today
      : new Date().toISOString().slice(0, 10);
  const areas = Array.isArray(body.areas) ? body.areas : [];
  const projects = Array.isArray(body.projects) ? body.projects : [];
  const inputText = (body.text ?? '').trim();
  const hasAudio = Boolean(body.audioBase64 && body.audioBase64.trim().length > 0);
  const audioMime = (body.audioMime ?? 'audio/mp4').split(';')[0].trim() || 'audio/mp4';

  if (!aiConfig?.apiKey?.trim()) {
    const parsed = parseCaptureTextLocally(inputText || '语音速记待整理', today, areas, projects);
    return {
      ok: true,
      fallback: true,
      transcript: inputText,
      parsed,
    };
  }

  const systemPrompt = buildAiCaptureSystemPrompt(today, areas, projects);

  try {
    if (aiConfig.provider === 'gemini') {
      const base = stripTrailingSlash(
        aiConfig.baseUrl || 'https://generativelanguage.googleapis.com/v1beta',
      );
      const model = aiConfig.chatModel || 'gemini-2.5-flash';
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}`;

      const parts: Array<Record<string, unknown>> = [];
      if (hasAudio && body.audioBase64) {
        parts.push({
          inline_data: {
            mime_type: audioMime,
            data: body.audioBase64,
          },
        });
      }
      parts.push({
        text: inputText
          ? `用户补充或输入内容：${inputText}\n请结合音频（如有）与文本按 JSON 结构返回。`
          : '请先准确听写这段中文语音，再按 JSON 结构归类为待办。',
      });

      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!res.ok) {
        throw new Error(`Gemini HTTP ${res.status}`);
      }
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
      return {
        ok: true,
        fallback: false,
        transcript: parsed.rawTranscript || inputText,
        parsed,
      };
    }

    // OpenAI-compatible (SiliconFlow / DashScope / DeepSeek / OpenAI / OneAPI)
    const base = stripTrailingSlash(aiConfig.baseUrl || 'https://api.siliconflow.cn/v1');
    let transcript = inputText;

    if (hasAudio && body.audioBase64 && aiConfig.asrModel?.trim()) {
      const audioBuf = Buffer.from(body.audioBase64, 'base64');
      const form = new FormData();
      const ext = guessAudioExt(audioMime);
      form.append('file', new Blob([audioBuf], { type: audioMime }), `voice.${ext}`);
      form.append('model', aiConfig.asrModel.trim());
      const asrRes = await fetchImpl(`${base}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aiConfig.apiKey}` },
        body: form,
      });
      if (!asrRes.ok) {
        throw new Error(`ASR HTTP ${asrRes.status}`);
      }
      const asrData = (await asrRes.json()) as { text?: string };
      const spoken = (asrData.text ?? '').trim();
      if (spoken) {
        transcript = inputText ? `${spoken}（${inputText}）` : spoken;
      }
    }

    if (!transcript) {
      const parsed = parseCaptureTextLocally('语音速记待整理', today, areas, projects);
      return {
        ok: true,
        fallback: true,
        transcript: '',
        parsed,
      };
    }

    if (!aiConfig.chatModel?.trim()) {
      const parsed = parseCaptureTextLocally(transcript, today, areas, projects);
      return {
        ok: true,
        fallback: true,
        transcript,
        parsed,
      };
    }

    const chatRes = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.chatModel.trim(),
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: transcript },
        ],
      }),
    });
    if (!chatRes.ok) {
      throw new Error(`Chat HTTP ${chatRes.status}`);
    }
    const chatData = (await chatRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = chatData.choices?.[0]?.message?.content ?? '';
    const parsed = normalizeAiCaptureResponse(rawContent, transcript, today, areas, projects);
    return {
      ok: true,
      fallback: false,
      transcript: parsed.rawTranscript || transcript,
      parsed,
    };
  } catch (err) {
    const parsed = parseCaptureTextLocally(inputText || '语音速记待整理', today, areas, projects);
    return {
      ok: true,
      fallback: true,
      transcript: inputText,
      parsed,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
