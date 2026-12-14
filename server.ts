import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';
import { getVoiceById } from './src/data/voices';
import { extractArticleFromUrl } from './server/articleExtractor';
import { buildExtensionBundle } from './server/extensionFiles';
import { buildPortableZip, DEFAULT_CLOUD_APP_URL } from './server/portableBuilder';
import { createZipArchive } from './server/zipBuilder';

const PORT = Number(process.env.PORT) || 3000;

// Dedicated v1beta client required for speechMetadata and speechConfig on Gemini 3.8 TTS
const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Allow extension content/background scripts to call TTS and article endpoints
  app.use('/api', (req, res, next) => {
    const requestOrigin = req.headers.origin;
    if (requestOrigin) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>();

  async function synthesizeWithGeminiModel(
    model: string,
    trimmed: string,
    style: string,
    voiceName: string,
    voiceSeed?: number
  ): Promise<{ audioBase64: string; mimeType: string } | null> {
    const callModel = async (includeSeedAndTemp: boolean) => {
      const config: Record<string, unknown> = {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      };
      if (includeSeedAndTemp) {
        config.temperature = 0.25;
        if (typeof voiceSeed === 'number') {
          config.seed = voiceSeed;
        }
      }
      return ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: trimmed,
                speechMetadata: {
                  style,
                },
              },
            ],
          },
        ],
        config,
      });
    };

    let response;
    try {
      response = await callModel(true);
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const isSeedOrTempUnsupported =
        msg.includes('seed') || msg.includes('temperature') || msg.includes('INVALID_ARGUMENT');
      if (!isSeedOrTempUnsupported) throw firstErr;
      response = await callModel(false);
    }

    const part = response.candidates?.[0]?.content?.parts?.[0];
    const base64Audio = part?.inlineData?.data;
    const mimeType = part?.inlineData?.mimeType || 'audio/wav';
    if (!base64Audio) return null;
    return { audioBase64: base64Audio, mimeType };
  }

  app.post('/api/tts', async (req, res) => {
    try {
      const { text, voiceId, preferredModel } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Vui lòng cung cấp đoạn văn bản để đọc.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Bạn có thể chuyển sang giọng Trình duyệt (Offline) để tiếp tục nghe.',
          code: 'MISSING_API_KEY',
        });
        return;
      }

      const trimmed = text.trim().slice(0, 2500);
      const voice = getVoiceById(typeof voiceId === 'string' ? voiceId : 'mai-linh');
      const lockedModel =
        preferredModel === 'gemini-3.8-flash-lite-tts' || preferredModel === 'gemini-3.8-flash-tts'
          ? preferredModel
          : '';
      const cacheKey = `${voice.id}::${lockedModel || 'primary'}::${trimmed}`;
      const cached = ttsCache.get(cacheKey);
      if (cached) {
        res.json({
          audioBase64: cached.audioBase64,
          mimeType: cached.mimeType,
          voiceId: voice.id,
          modelUsed: lockedModel || 'gemini-3.8-flash-lite-tts',
        });
        return;
      }

      const models = lockedModel
        ? [lockedModel]
        : ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
      let lastError: unknown = null;
      let result: { audioBase64: string; mimeType: string } | null = null;
      let modelUsed = models[0];

      for (const model of models) {
        try {
          result = await synthesizeWithGeminiModel(
            model,
            trimmed,
            voice.speechStyle,
            voice.geminiVoice,
            voice.voiceSeed
          );
          if (result) {
            modelUsed = model;
            break;
          }
        } catch (err) {
          lastError = err;
          const msg = err instanceof Error ? err.message : String(err);
          const isQuota = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
          if (!isQuota) break;
        }
      }

      if (!result) {
        const errMsg = lastError instanceof Error ? lastError.message : '';
        if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('quota')) {
          res.status(429).json({
            error:
              'Đã chạm giới hạn lượt tạo giọng AI miễn phí trong ngày. Vui lòng chuyển sang "Trình duyệt (Offline)" để tiếp tục.',
            code: 'QUOTA_EXCEEDED',
          });
          return;
        }
        res.status(502).json({
          error: errMsg || 'Không nhận được dữ liệu âm thanh từ Gemini TTS.',
          code: 'EMPTY_AUDIO',
        });
        return;
      }

      if (ttsCache.size >= 120) {
        const oldest = ttsCache.keys().next().value;
        if (oldest) ttsCache.delete(oldest);
      }
      ttsCache.set(cacheKey, result);

      res.json({
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        voiceId: voice.id,
        modelUsed,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi không xác định khi tạo giọng đọc AI.';
      res.status(500).json({
        error: message,
        code: 'TTS_FAILED',
      });
    }
  });

  app.post('/api/ocr', async (req, res) => {
    try {
      const { mimeType, data, prompt } = req.body ?? {};
      if (!data || typeof data !== 'string') {
        res.status(400).json({ error: 'Vui lòng cung cấp dữ liệu hình ảnh hoặc tài liệu.' });
        return;
      }
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'Chưa cấu hình GEMINI_API_KEY trên máy chủ.' });
        return;
      }
      const generalAi = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const ocrPrompt =
        typeof prompt === 'string' && prompt.trim()
          ? prompt.trim()
          : 'Trích xuất toàn bộ văn bản tiếng Việt từ tài liệu hoặc hình ảnh này một cách chính xác, giữ nguyên cấu trúc đoạn văn, không thêm bớt lời bình.';
      const ocrModels = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
      let extractedText = '';
      let lastErr: unknown = null;

      for (const model of ocrModels) {
        try {
          const response = await generalAi.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: typeof mimeType === 'string' && mimeType ? mimeType : 'image/png',
                    data,
                  },
                },
                {
                  text: ocrPrompt,
                },
              ],
            },
          });
          extractedText = response.text || '';
          if (extractedText.trim()) break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!extractedText.trim() && lastErr) {
        const msg = lastErr instanceof Error ? lastErr.message : 'Lỗi OCR từ Gemini AI.';
        res.status(502).json({ error: msg });
        return;
      }

      res.json({ text: extractedText });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi OCR không xác định.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/extract-url', async (req, res) => {
    try {
      const { url } = req.body ?? {};
      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập đường dẫn URL bài viết.' });
        return;
      }
      const extracted = await extractArticleFromUrl(url);
      res.json(extracted);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không trích xuất được bài viết.';
      res.status(400).json({ error: message });
    }
  });

  const resolveExtensionOrigin = (req: express.Request): string => {
    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '');
    const sharedEnv =
      process.env.SHARED_APP_URL && !process.env.SHARED_APP_URL.includes('ais-dev-')
        ? process.env.SHARED_APP_URL
        : '';
    const envUrl =
      sharedEnv ||
      (process.env.APP_URL && !process.env.APP_URL.includes('ais-dev-') ? process.env.APP_URL : '');
    const isLocalOrDev =
      !host || host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('ais-dev-');
    return (envUrl || (isLocalOrDev ? DEFAULT_CLOUD_APP_URL : `${protocol}://${host}`)).replace(
      /\/+$/,
      ''
    );
  };

  const getLatestMtimeMs = (targetPath: string): number => {
    try {
      const stat = fs.statSync(targetPath);
      if (!stat.isDirectory()) return stat.mtimeMs;
      let latest = stat.mtimeMs;
      for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
          continue;
        }
        latest = Math.max(latest, getLatestMtimeMs(path.join(targetPath, entry.name)));
      }
      return latest;
    } catch {
      return 0;
    }
  };

  app.get('/api/extension/files', (req, res) => {
    const origin = resolveExtensionOrigin(req);
    const { previews, binaryAssets } = buildExtensionBundle(origin);
    res.json({ origin, files: previews, binaryAssets, version: '1.8.0' });
  });

  app.get('/api/extension/download', async (req, res) => {
    try {
      const origin = resolveExtensionOrigin(req);
      const { entries } = buildExtensionBundle(origin);
      const zipBytes = await createZipArchive(entries);

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="voice-vn-reader-extension.zip"');
      res.setHeader('Content-Length', String(zipBytes.length));
      res.send(Buffer.from(zipBytes));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không tạo được tệp ZIP.';
      res.status(500).json({ error: message });
    }
  });

  let pendingPortableBuild: Promise<void> | null = null;

  app.get('/api/portable/info', (req, res) => {
    const cloudAppUrl = resolveExtensionOrigin(req);
    const distDir = path.resolve(process.cwd(), 'dist');
    res.json({
      cloudAppUrl,
      mobileOnlineUrl: `${cloudAppUrl}/?mode=online`,
      hasBuiltDist: fs.existsSync(path.join(distDir, 'index.html')),
      fileName: 'VoiceVN-Portable.zip',
      extensionFileName: 'voice-vn-reader-extension.zip',
      extensionVersion: '1.8.0',
    });
  });

  app.get('/api/portable/download', async (req, res) => {
    try {
      const cloudAppUrl = resolveExtensionOrigin(req);
      const distDir = path.resolve(process.cwd(), 'dist');
      const distIndex = path.join(distDir, 'index.html');
      const distMtime = fs.existsSync(distIndex) ? fs.statSync(distIndex).mtimeMs : 0;
      const srcMtime = Math.max(
        getLatestMtimeMs(path.resolve(process.cwd(), 'src')),
        getLatestMtimeMs(path.resolve(process.cwd(), 'index.html')),
        getLatestMtimeMs(path.resolve(process.cwd(), 'vite.config.ts'))
      );
      const needsBuild = !distMtime || (process.env.NODE_ENV !== 'production' && srcMtime > distMtime);

      if (needsBuild) {
        if (!pendingPortableBuild) {
          pendingPortableBuild = (async () => {
            const { build } = await import('vite');
            await build();
          })().finally(() => {
            pendingPortableBuild = null;
          });
        }
        await pendingPortableBuild;
      }

      const { zipBytes } = await buildPortableZip({ distDir, cloudAppUrl });

      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="VoiceVN-Portable.zip"');
      res.setHeader('Content-Length', String(zipBytes.length));
      res.send(Buffer.from(zipBytes));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không đóng gói được bản Portable PC.';
      res.status(500).json({ error: message });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy endpoint API.' });
  });

  app.use(
    '/api',
    (
      err: { status?: number; statusCode?: number; type?: string; message?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status = err?.status || err?.statusCode || 500;
      const message =
        err?.type === 'entity.too.large' || status === 413
          ? 'Dữ liệu tệp vượt quá giới hạn tải lên của máy chủ (50MB).'
          : err?.message || 'Lỗi máy chủ API.';
      res.status(status).json({ error: message });
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patchedCode = result.code.replace(
          /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
          'let wsTransport = { async connect() {}, async disconnect() {}, send() {} };'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patchedCode);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`@Voice VN server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
