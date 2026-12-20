import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import type { GoogleGenAI, LiveServerMessage } from '@google/genai';
import {
  consumeLiveVoiceTicket,
  createApiApp,
  isAllowedOrigin,
  openGemini4LiveSession,
  runWorkspaceGoogleSearch,
  verifyFirebaseIdTokenString,
  type LiveVoiceTicketPayload,
} from './server/apiApp.js';
import {
  sanitizeControlUiSteps,
  sanitizeLiveToolActions,
  sanitizeSearchWebQuery,
  sanitizeSetAiVoiceArgs,
  WORKSPACE_CONTROL_UI_TOOL_NAME,
  WORKSPACE_LIVE_TOOL_NAME,
  WORKSPACE_SEARCH_TOOL_NAME,
  WORKSPACE_SET_VOICE_TOOL_NAME,
} from './server/liveTools.js';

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

  // Real-time Gemini 4 Live API server-side WebSocket bridge (/api/live)
  // Authorizes via single-use server tickets issued by /api/ai/live-token or /api/ai/public-live-token
  // so browser clients never open direct iframe-proxied sockets to generativelanguage.googleapis.com.
  const wss = new WebSocketServer({
    server,
    path: '/api/live',
    maxPayload: 2 * 1024 * 1024,
  });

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
    let sessionMode: 'workspace' | 'public' = 'public';
    let readySent = false;
    let setupFallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // ignore write errors during teardown
        }
      }
    };

    const markReadyOnce = () => {
      if (readySent) return;
      readySent = true;
      if (setupFallbackTimer) {
        clearTimeout(setupFallbackTimer);
        setupFallbackTimer = null;
      }
      sendJson({ ready: true });
    };

    const authTimeout = setTimeout(() => {
      if (!authenticated && clientWs.readyState === WebSocket.OPEN) {
        sendJson({ error: 'Authentication timeout. Please reconnect Live Voice.' });
        clientWs.close(1008, 'Authentication required');
      }
    }, 6000);

    const openLiveSession = async (ticketPayload: LiveVoiceTicketPayload) => {
      let setupCompleted = false;
      sessionMode = ticketPayload.mode;
      try {
        liveSession = await openGemini4LiveSession({
          mode: ticketPayload.mode,
          customApiKey: ticketPayload.customApiKey,
          systemInstruction: ticketPayload.systemInstruction,
          voiceName: ticketPayload.voiceName,
          language: ticketPayload.language,
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              if (clientWs.readyState !== WebSocket.OPEN) return;

              if (message.setupComplete) {
                setupCompleted = true;
                if (liveSession) {
                  markReadyOnce();
                }
              }

              // Forward NON_BLOCKING workspace tool calls strictly for signed-in workspace sessions
              if (
                ticketPayload.mode === 'workspace' &&
                message.toolCall?.functionCalls &&
                message.toolCall.functionCalls.length > 0
              ) {
                for (const call of message.toolCall.functionCalls) {
                  if (!call?.id) continue;
                  if (call.name === WORKSPACE_LIVE_TOOL_NAME) {
                    const actions = sanitizeLiveToolActions(call.args);
                    sendJson({
                      toolCall: {
                        id: call.id,
                        name: call.name,
                        actions,
                      },
                    });
                  } else if (call.name === WORKSPACE_CONTROL_UI_TOOL_NAME) {
                    const steps = sanitizeControlUiSteps(call.args);
                    sendJson({
                      toolCall: {
                        id: call.id,
                        name: call.name,
                        steps,
                      },
                    });
                  } else if (call.name === WORKSPACE_SEARCH_TOOL_NAME) {
                    const rawArgs = (call.args || {}) as Record<string, unknown>;
                    const query = sanitizeSearchWebQuery(rawArgs.query);
                    const callId = call.id;
                    const callName = call.name;
                    void runWorkspaceGoogleSearch({
                      query,
                      language: ticketPayload.language,
                      customApiKey: ticketPayload.customApiKey,
                    })
                      .then((searchRes) => {
                        sendJson({ searchResult: searchRes });
                        if (liveSession) {
                          liveSession.sendToolResponse({
                            functionResponses: [
                              {
                                id: callId,
                                name: callName,
                                response: {
                                  ok: true,
                                  query: searchRes.query,
                                  answer: searchRes.answer,
                                  citations: searchRes.citations.map((c) => ({
                                    title: c.title,
                                    url: c.url,
                                    isYouTube: Boolean(c.isYouTube),
                                  })),
                                },
                              },
                            ],
                          });
                        }
                      })
                      .catch((err) => {
                        const errMsg = err instanceof Error ? err.message : 'Web search failed.';
                        if (liveSession) {
                          liveSession.sendToolResponse({
                            functionResponses: [
                              {
                                id: callId,
                                name: callName,
                                response: { ok: false, error: errMsg },
                              },
                            ],
                          });
                        }
                      });
                  } else if (call.name === WORKSPACE_SET_VOICE_TOOL_NAME) {
                    const resolved = sanitizeSetAiVoiceArgs(call.args);
                    if (resolved) {
                      sendJson({
                        toolCall: {
                          id: call.id,
                          name: call.name,
                          voiceName: resolved.voiceName,
                          voiceGender: resolved.gender,
                        },
                      });
                    } else if (liveSession) {
                      liveSession.sendToolResponse({
                        functionResponses: [
                          {
                            id: call.id,
                            name: call.name,
                            response: {
                              ok: false,
                              appliedSummary: 'Requested voice name was not recognized.',
                            },
                          },
                        ],
                      });
                    }
                  }
                }
              }

              const content = message.serverContent;
              if (!content) return;

              if (content.interrupted) {
                sendJson({ interrupted: true });
              }
              if (content.inputTranscription?.text) {
                sendJson({ inputTranscript: content.inputTranscription.text });
              }
              if (content.outputTranscription?.text) {
                sendJson({ outputTranscript: content.outputTranscription.text });
              }
              for (const part of content.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ audio: part.inlineData.data });
                }
              }
              if (content.turnComplete) {
                sendJson({ turnComplete: true });
              }
            },
            onerror: (err) => {
              const message =
                typeof err?.message === 'string' && err.message.trim()
                  ? err.message
                  : 'Gemini 4 Live upstream error.';
              sendJson({ error: message });
            },
            onclose: (ev) => {
              if (setupFallbackTimer) {
                clearTimeout(setupFallbackTimer);
                setupFallbackTimer = null;
              }
              const reason =
                typeof ev?.reason === 'string' && ev.reason.trim()
                  ? ev.reason
                  : ev?.code
                    ? `Live upstream closed (${ev.code})`
                    : 'Live session closed';
              if (!readySent) {
                sendJson({ error: reason });
              } else {
                sendJson({ closed: true, reason });
              }
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.close(1000, reason.slice(0, 120));
              }
            },
          },
        });

        if (setupCompleted) {
          markReadyOnce();
        } else {
          // Safety fallback in case upstream opens without emitting setupComplete
          setupFallbackTimer = setTimeout(() => {
            markReadyOnce();
          }, 1200);
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Failed to connect Gemini 4 Live API';
        sendJson({ error: msg });
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, msg.slice(0, 120));
        }
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          ticket?: string;
          idToken?: string;
          audio?: string;
          text?: string;
          id?: string;
          name?: string;
          response?: Record<string, unknown>;
        };

        if (!authenticated) {
          if (msg.type !== 'auth') {
            sendJson({ error: 'Authentication required before starting Live Voice.' });
            clientWs.close(1008, 'Authentication required');
            return;
          }
          if (authenticating) return;
          authenticating = true;

          let ticketPayload: LiveVoiceTicketPayload | null = null;
          if (typeof msg.ticket === 'string' && msg.ticket.trim()) {
            ticketPayload = consumeLiveVoiceTicket(msg.ticket);
          } else if (typeof msg.idToken === 'string' && msg.idToken.trim()) {
            const verified = await verifyFirebaseIdTokenString(msg.idToken);
            if (verified) {
              ticketPayload = {
                mode: 'workspace',
                voiceName: 'Zephyr',
                language: 'auto',
                systemInstruction:
                  'You are Wings AI Live, the real-time voice operations assistant for Wings Enterprises. Help draft industrial quotations, calculate LKR pricing, check CRM clients, and manage A4 templates calmly and concisely.',
                expiresAt: Date.now() + 60_000,
              };
            }
          }

          clearTimeout(authTimeout);
          if (!ticketPayload) {
            sendJson({ error: 'Invalid or expired Live voice session ticket.' });
            clientWs.close(1008, 'Unauthorized');
            return;
          }

          authenticated = true;
          await openLiveSession(ticketPayload);
          return;
        }

        if (
          msg.type === 'toolResponse' &&
          sessionMode === 'workspace' &&
          liveSession &&
          typeof msg.id === 'string' &&
          msg.id.trim() &&
          (msg.name === WORKSPACE_LIVE_TOOL_NAME ||
            msg.name === WORKSPACE_CONTROL_UI_TOOL_NAME ||
            msg.name === WORKSPACE_SET_VOICE_TOOL_NAME)
        ) {
          const safeResponse =
            msg.response && typeof msg.response === 'object'
              ? msg.response
              : { ok: true, appliedSummary: 'Actions executed.' };
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: msg.id,
                name: msg.name,
                response: safeResponse,
              },
            ],
          });
          return;
        }

        if (msg.audio && typeof msg.audio === 'string' && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text && typeof msg.text === 'string' && liveSession) {
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed packets
      }
    });

    clientWs.on('close', () => {
      clearTimeout(authTimeout);
      if (setupFallbackTimer) {
        clearTimeout(setupFallbackTimer);
        setupFallbackTimer = null;
      }
      try {
        liveSession?.close();
      } catch {
        // Ignore close errors
      }
      liveSession = null;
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
