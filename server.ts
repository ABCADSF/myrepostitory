import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 7_500_000;

interface EstimateDistanceBody {
  imageBase64?: unknown;
  mimeType?: unknown;
  focalLengthMm?: unknown;
  phoneHeightCm?: unknown;
  pitchDeg?: unknown;
}

function getApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return apiKey;
}

function createGeminiClient(apiKey: string, vertexai: boolean): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    vertexai,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(getApiKey()) });
  });

  app.post('/api/estimate-distance', async (req, res) => {
    const apiKey = getApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'Klucz GEMINI_API_KEY nie jest skonfigurowany. Dodaj go w panelu Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as EstimateDistanceBody;
    const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';

    if (!rawBase64 || rawBase64.length > MAX_BASE64_LENGTH) {
      res.status(400).json({ error: 'Nieprawidłowy lub zbyt duży obraz do analizy.' });
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: 'Obsługiwane formaty obrazu to JPEG, PNG lub WebP.' });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    const focalLengthMm =
      typeof body.focalLengthMm === 'number' && Number.isFinite(body.focalLengthMm)
        ? Math.min(100, Math.max(12, body.focalLengthMm))
        : 26;
    const phoneHeightCm =
      typeof body.phoneHeightCm === 'number' && Number.isFinite(body.phoneHeightCm)
        ? Math.min(250, Math.max(30, body.phoneHeightCm))
        : 140;
    const pitchDeg =
      typeof body.pitchDeg === 'number' && Number.isFinite(body.pitchDeg)
        ? Math.min(90, Math.max(-90, body.pitchDeg))
        : 0;

    const promptText = [
      'Przeanalizuj to zdjęcie z kamery smartfona i oszacuj rzeczywistą odległość od aparatu do głównego obiektu w centrum kadru (np. stojącej osoby, mebla, drzwi lub ściany).',
      `Parametry pomocnicze aparatu: ekwiwalent ogniskowej ~${focalLengthMm.toFixed(0)} mm (pełna klatka 35mm), wysokość trzymania telefonu ~${phoneHeightCm.toFixed(0)} cm, nachylenie od poziomu ${pitchDeg.toFixed(1)}°.`,
      'Wykorzystaj znane proporcje obiektów (np. wzrost dorosłej osoby ~170 cm, wysokość drzwi ~205 cm, wysokość krzesła/stołu, perspektywę podłogi).',
      'Odpowiedz wyłącznie po polsku w zadanym schemacie JSON.',
    ].join('\n');

    const isVertexExpressKey = apiKey.startsWith('AQ.');
    const attempts: Array<{ vertexai: boolean; model: string }> = isVertexExpressKey
      ? [
          { vertexai: true, model: 'gemini-4-hydrogen' },
          { vertexai: true, model: 'gemini-3.1-flash-lite' },
          { vertexai: false, model: 'gemini-4-hydrogen' },
        ]
      : [{ vertexai: false, model: 'gemini-4-hydrogen' }];

    try {
      let response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>> | null = null;
      let lastError: unknown = null;

      for (const attempt of attempts) {
        try {
          const ai = createGeminiClient(apiKey, attempt.vertexai);
          response = await ai.models.generateContent({
            model: attempt.model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
                { text: promptText },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  subject: {
                    type: Type.STRING,
                    description: 'Krótka nazwa rozpoznanego obiektu lub osoby w kadrze (np. Stojąca osoba).',
                  },
                  distanceMeters: {
                    type: Type.NUMBER,
                    description: 'Oszacowana odległość od kamery do obiektu w metrach (np. 3.1).',
                  },
                  distanceCm: {
                    type: Type.INTEGER,
                    description: 'Oszacowana odległość od kamery w centymetrach (np. 310).',
                  },
                  estimatedSubjectHeightCm: {
                    type: Type.INTEGER,
                    description: 'Przyjęta referencyjna wysokość lub rozmiar obiektu w cm (np. 170).',
                  },
                  confidence: {
                    type: Type.STRING,
                    description: 'Poziom pewności oszacowania: Wysoka, Średnia lub Niska.',
                  },
                  explanation: {
                    type: Type.STRING,
                    description: 'Zwięzłe wyjaśnienie po polsku (1-2 zdania), na podstawie jakich wskazówek oszacowano dystans.',
                  },
                },
                required: [
                  'subject',
                  'distanceMeters',
                  'distanceCm',
                  'estimatedSubjectHeightCm',
                  'confidence',
                  'explanation',
                ],
              },
            },
          });
          break;
        } catch (attemptErr) {
          lastError = attemptErr;
        }
      }

      if (!response) {
        throw lastError ?? new Error('Brak odpowiedzi z modelu Gemini.');
      }

      const cleaned = (response.text ?? '{}')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      const rawJson =
        firstBrace !== -1 && lastBrace > firstBrace
          ? cleaned.slice(firstBrace, lastBrace + 1)
          : cleaned;
      const parsed = JSON.parse(rawJson) as {
        subject?: string;
        distanceMeters?: number;
        distanceCm?: number;
        estimatedSubjectHeightCm?: number;
        confidence?: string;
        explanation?: string;
      };

      const distanceMeters =
        typeof parsed.distanceMeters === 'number' && Number.isFinite(parsed.distanceMeters)
          ? Math.max(0.1, Math.min(200, Number(parsed.distanceMeters.toFixed(2))))
          : 0;
      const distanceCm =
        typeof parsed.distanceCm === 'number' && Number.isFinite(parsed.distanceCm)
          ? Math.round(parsed.distanceCm)
          : Math.round(distanceMeters * 100);

      res.json({
        subject: parsed.subject || 'Obiekt w kadrze',
        distanceMeters,
        distanceCm,
        estimatedSubjectHeightCm: parsed.estimatedSubjectHeightCm ?? 170,
        confidence: parsed.confidence || 'Średnia',
        explanation: parsed.explanation || 'Oszacowanie na podstawie proporcji obiektu i perspektywy kadru.',
      });
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err ?? '');
      const upper = rawMessage.toUpperCase();

      if (
        upper.includes('API_KEY_INVALID') ||
        upper.includes('API KEY NOT VALID') ||
        upper.includes('UNAUTHENTICATED') ||
        upper.includes('PERMISSION_DENIED') ||
        upper.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
        upper.includes('"CODE":401') ||
        upper.includes('"CODE":403')
      ) {
        res.status(401).json({
          error: 'Klucz GEMINI_API_KEY jest nieprawidłowy lub nieaktywny. Zaktualizuj go w Settings > Secrets, aby włączyć pomiar AI.',
        });
        return;
      }

      if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('"CODE":429') || upper.includes('QUOTA')) {
        res.status(429).json({
          error: 'Przekroczono limit zapytań Gemini AI. Spróbuj ponownie za chwilę.',
        });
        return;
      }

      res.status(502).json({
        error: 'Nie udało się przeanalizować obrazu przez AI. Sprawdź połączenie sieciowe i spróbuj ponownie.',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Nie znaleziono punktu końcowego API.' });
  });

  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 400;
    const message =
      status === 413
        ? 'Przesłany obraz jest zbyt duży. Spróbuj ponownie z mniejszym zdjęciem.'
        : 'Nieprawidłowe żądanie API.';
    res.status(status).json({ error: message });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Brak zbudowanej aplikacji.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
