import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import {
  createApiApp,
  getAiClient,
  isAllowedOrigin,
  verifyFirebaseIdTokenString,
} from './server/apiApp.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApiApp();

  // Vite middlewares in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Real-time Gemini Live API WebSocket bridge (/api/live) with Origin & Firebase ID Token verification
  const wss = new WebSocketServer({ server, path: '/api/live' });
  wss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!isAllowedOrigin(origin, req.headers.host)) {
      try {
        clientWs.send(JSON.stringify({ error: 'Origin not permitted.' }));
      } catch {
        // ignore
      }
      clientWs.close(1008, 'Origin not allowed');
      return;
    }

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let authenticated = false;
    let authenticating = false;

    const authTimeout = setTimeout(() => {
      if (!authenticated && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({ error: 'Authentication timeout. Sign in to use Live Voice.' })
        );
        clientWs.close(1008, 'Authentication required');
      }
    }, 6000);

    const openLiveSession = async () => {
      try {
        const ai = getAiClient();
        liveSession = await ai.live.connect({
          model: 'gemini-3.8-live',
          config: {
            responseModalities: [Modality.AUDIO],
            outputAudioTranscription: {},
            inputAudioTranscription: {},
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
            },
            systemInstruction:
              'You are the Wings Enterprises real-time voice operations assistant. Help the user draft industrial quotations, calculate LKR pricing, check CRM clients, and manage A4 templates concisely.',
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
              }
              if (content?.outputTranscription?.text) {
                clientWs.send(
                  JSON.stringify({ outputTranscript: content.outputTranscription.text })
                );
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
              if (content?.interrupted) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
            },
            onerror: (err) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ error: String(err) }));
              }
            },
            onclose: () => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ closed: true }));
              }
            },
          },
        });
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ ready: true }));
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to connect Live Voice API';
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: msg }));
          clientWs.close();
        }
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          idToken?: string;
          audio?: string;
          text?: string;
        };

        if (!authenticated) {
          if (msg.type !== 'auth' || typeof msg.idToken !== 'string' || !msg.idToken.trim()) {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({ error: 'Authentication required before starting Live Voice.' })
              );
              clientWs.close(1008, 'Authentication required');
            }
            return;
          }
          if (authenticating) return;
          authenticating = true;
          const verified = await verifyFirebaseIdTokenString(msg.idToken);
          clearTimeout(authTimeout);
          if (!verified) {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: 'Invalid or expired authentication token.' }));
              clientWs.close(1008, 'Unauthorized');
            }
            return;
          }
          authenticated = true;
          await openLiveSession();
          return;
        }

        if (msg.audio && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && liveSession) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed packets
      }
    });

    clientWs.on('close', () => {
      clearTimeout(authTimeout);
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Wings Enterprises server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
