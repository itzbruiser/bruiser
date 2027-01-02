import crypto from 'node:crypto';
import WebSocket from 'ws';
import type { ObsBridgeStatus, ObsBridgeType } from '../../src/types/bruiser.ts';

export interface ObsBridgeCallbacks {
  onStatusChange: (status: ObsBridgeStatus) => void;
  onSceneChanged: (sceneName: string) => void;
  onStreamStateChanged: (isLive: boolean) => void;
  onReplaySaved?: (savedPath: string) => void;
}

interface PendingObsRequest {
  resolve: (data: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

function isAllowedLocalOrLanHost(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (clean === 'localhost' || clean === '127.0.0.1' || clean === '::1') return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(clean)) return true;
  if (/^[a-z0-9-]+\.local$/.test(clean)) return true;
  return false;
}

export class ObsStreamlabsBridge {
  private ws: WebSocket | null = null;
  private type: ObsBridgeType = 'obs';
  private host = '127.0.0.1';
  private port = 4455;
  private password = '';
  private manualDisconnect = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private rpcIdCounter = 1;
  private pending = new Map<string, PendingObsRequest>();
  private streamlabsSceneMap = new Map<string, string>(); // sceneName -> sceneId

  private status: ObsBridgeStatus = {
    type: 'obs',
    connected: false,
    streaming: false,
    recording: false,
    replayBufferActive: false,
    currentScene: '',
    scenes: [],
    inputs: [],
    host: '127.0.0.1',
    port: 4455,
    hasPassword: false,
    error: null,
  };

  private callbacks: ObsBridgeCallbacks;

  constructor(callbacks: ObsBridgeCallbacks) {
    this.callbacks = callbacks;
  }

  getStatus(): ObsBridgeStatus {
    return {
      ...this.status,
      scenes: [...this.status.scenes],
      inputs: [...this.status.inputs],
    };
  }

  configure(params: {
    type: ObsBridgeType;
    host: string;
    port: number;
    password: string;
  }): void {
    this.type = params.type;
    this.host = params.host.trim() || '127.0.0.1';
    this.port = Math.max(1, Math.min(65535, Math.round(params.port || (params.type === 'streamlabs' ? 59650 : 4455))));
    this.password = params.password || '';
    this.status = {
      ...this.status,
      type: this.type,
      host: this.host,
      port: this.port,
      hasPassword: Boolean(this.password),
    };
  }

  private emitStatus(): void {
    this.callbacks.onStatusChange(this.getStatus());
  }

  private clearPending(reason: string): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  async connect(params?: {
    type?: ObsBridgeType;
    host?: string;
    port?: number;
    password?: string;
  }): Promise<ObsBridgeStatus> {
    if (params) {
      this.configure({
        type: params.type ?? this.type,
        host: params.host ?? this.host,
        port: params.port ?? this.port,
        password: params.password ?? this.password,
      });
    }

    if (!isAllowedLocalOrLanHost(this.host)) {
      const msg = 'OBS / Streamlabs bridge host must be localhost or a local LAN address (127.0.0.1, 192.168.x.x, 10.x.x.x).';
      this.status = { ...this.status, connected: false, error: msg };
      this.emitStatus();
      throw new Error(msg);
    }

    await this.disconnect(false);
    this.manualDisconnect = false;

    if (this.type === 'streamlabs') {
      return this.connectStreamlabs();
    }
    return this.connectObsV5();
  }

  async disconnect(manual = true): Promise<void> {
    this.manualDisconnect = manual;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearPending('OBS bridge disconnected.');
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.status = {
      ...this.status,
      connected: false,
      error: manual ? null : this.status.error,
    };
    this.emitStatus();
  }

  private scheduleReconnect(): void {
    if (this.manualDisconnect || this.reconnectTimer) return;
    const delayMs = Math.min(30_000, 2500 * 2 ** Math.min(this.reconnectAttempts, 4));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(() => {
        // Handled by close/error
      });
    }, delayMs);
  }

  // =========================================================================
  // OBS STUDIO WEBSOCKET v5 (Built into OBS Studio 28+)
  // =========================================================================
  private connectObsV5(): Promise<ObsBridgeStatus> {
    const url = `ws://${this.host}:${this.port}`;

    return new Promise<ObsBridgeStatus>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url, { handshakeTimeout: 6000 });
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          const err = new Error(
            `Could not reach OBS WebSocket at ${url}. In OBS Studio, open Tools → WebSocket Server Settings and enable the server on port ${this.port}.`,
          );
          this.status = { ...this.status, connected: false, error: err.message };
          this.emitStatus();
          ws.close();
          reject(err);
        }
      }, 7000);

      ws.on('message', (raw) => {
        let msg: { op?: number; d?: Record<string, unknown> };
        try {
          msg = JSON.parse(raw.toString('utf8')) as { op?: number; d?: Record<string, unknown> };
        } catch {
          return;
        }

        // Op 0: Hello -> send Op 1 Identify
        if (msg.op === 0 && msg.d) {
          const auth = msg.d['authentication'] as
            | { challenge?: string; salt?: string }
            | undefined;
          let authentication: string | undefined;
          if (auth?.challenge && auth?.salt) {
            if (!this.password) {
              clearTimeout(timeout);
              if (!settled) {
                settled = true;
                const err = new Error('OBS WebSocket requires a password — enter it in OBS Studio Bridge settings.');
                this.status = { ...this.status, connected: false, error: err.message };
                this.emitStatus();
                ws.close();
                reject(err);
              }
              return;
            }
            const secret = crypto
              .createHash('sha256')
              .update(this.password + auth.salt)
              .digest('base64');
            authentication = crypto
              .createHash('sha256')
              .update(secret + auth.challenge)
              .digest('base64');
          }

          ws.send(
            JSON.stringify({
              op: 1,
              d: {
                rpcVersion: 1,
                ...(authentication ? { authentication } : {}),
                eventSubscriptions: 0b1111111111, // General + Config + Scenes + Inputs + Transitions + Filters + Outputs
              },
            }),
          );
          return;
        }

        // Op 2: Identified
        if (msg.op === 2) {
          clearTimeout(timeout);
          this.reconnectAttempts = 0;
          this.status = { ...this.status, connected: true, error: null };
          void this.hydrateObsState().finally(() => {
            this.emitStatus();
            if (!settled) {
              settled = true;
              resolve(this.getStatus());
            }
          });
          return;
        }

        // Op 7: RequestResponse
        if (msg.op === 7 && msg.d) {
          const reqId = String(msg.d['requestId'] || '');
          const pending = this.pending.get(reqId);
          if (pending) {
            this.pending.delete(reqId);
            clearTimeout(pending.timer);
            const reqStatus = msg.d['requestStatus'] as
              | { result?: boolean; comment?: string; code?: number }
              | undefined;
            if (reqStatus?.result) {
              pending.resolve((msg.d['responseData'] as Record<string, unknown>) || {});
            } else {
              pending.reject(
                new Error(reqStatus?.comment || `OBS request failed (code ${reqStatus?.code ?? 'unknown'}).`),
              );
            }
          }
          return;
        }

        // Op 5: Event
        if (msg.op === 5 && msg.d) {
          this.handleObsEvent(
            String(msg.d['eventType'] || ''),
            (msg.d['eventData'] as Record<string, unknown>) || {},
          );
        }
      });

      ws.on('close', (code) => {
        clearTimeout(timeout);
        const wasConnected = this.status.connected;
        this.clearPending('OBS WebSocket closed.');
        let closeErr = this.manualDisconnect ? null : 'OBS WebSocket disconnected.';
        if (code === 4009) {
          closeErr = 'OBS WebSocket authentication failed — double-check your server password.';
          this.manualDisconnect = true;
        }
        this.status = { ...this.status, connected: false, error: closeErr };
        this.emitStatus();
        if (!settled) {
          settled = true;
          reject(new Error(closeErr || 'OBS WebSocket connection closed.'));
        }
        if (wasConnected && !this.manualDisconnect) {
          this.scheduleReconnect();
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timeout);
        const message =
          err.message.includes('ECONNREFUSED')
            ? `OBS WebSocket not reachable on ${this.host}:${this.port}. Make sure OBS Studio is open and WebSocket Server is enabled.`
            : err.message;
        this.status = { ...this.status, connected: false, error: message };
        this.emitStatus();
        if (!settled) {
          settled = true;
          reject(new Error(message));
        }
      });
    });
  }

  private obsRequest(requestType: string, requestData?: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.status.connected) {
      return Promise.reject(new Error('OBS Studio is not connected.'));
    }
    const requestId = `obs-${this.rpcIdCounter++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`OBS request ${requestType} timed out.`));
      }, 6000);
      this.pending.set(requestId, { resolve, reject, timer });
      this.ws!.send(
        JSON.stringify({
          op: 6,
          d: {
            requestType,
            requestId,
            ...(requestData ? { requestData } : {}),
          },
        }),
      );
    });
  }

  private async hydrateObsState(): Promise<void> {
    try {
      const sceneList = await this.obsRequest('GetSceneList');
      const scenes = Array.isArray(sceneList['scenes'])
        ? (sceneList['scenes'] as Array<{ sceneName?: string }>)
            .map((s) => s.sceneName || '')
            .filter(Boolean)
            .reverse()
        : [];
      this.status.scenes = scenes;
      this.status.currentScene = String(sceneList['currentProgramSceneName'] || scenes[0] || '');
    } catch {
      // Optional
    }

    try {
      const stream = await this.obsRequest('GetStreamStatus');
      this.status.streaming = Boolean(stream['outputActive']);
    } catch {
      // Optional
    }

    try {
      const rec = await this.obsRequest('GetRecordStatus');
      this.status.recording = Boolean(rec['outputActive']);
    } catch {
      // Optional
    }

    try {
      const replay = await this.obsRequest('GetReplayBufferStatus');
      this.status.replayBufferActive = Boolean(replay['outputActive']);
    } catch {
      this.status.replayBufferActive = false;
    }

    try {
      const inputs = await this.obsRequest('GetInputList');
      this.status.inputs = Array.isArray(inputs['inputs'])
        ? (inputs['inputs'] as Array<{ inputName?: string }>)
            .map((i) => i.inputName || '')
            .filter(Boolean)
        : [];
    } catch {
      // Optional
    }
  }

  private handleObsEvent(eventType: string, data: Record<string, unknown>): void {
    if (eventType === 'CurrentProgramSceneChanged') {
      const sceneName = String(data['sceneName'] || '');
      if (sceneName) {
        this.status.currentScene = sceneName;
        this.emitStatus();
        this.callbacks.onSceneChanged(sceneName);
      }
      return;
    }

    if (eventType === 'SceneListChanged' && Array.isArray(data['scenes'])) {
      this.status.scenes = (data['scenes'] as Array<{ sceneName?: string }>)
        .map((s) => s.sceneName || '')
        .filter(Boolean)
        .reverse();
      this.emitStatus();
      return;
    }

    if (eventType === 'StreamStateChanged') {
      const active = Boolean(data['outputActive']);
      const changed = this.status.streaming !== active;
      this.status.streaming = active;
      this.emitStatus();
      if (changed) {
        this.callbacks.onStreamStateChanged(active);
      }
      return;
    }

    if (eventType === 'RecordStateChanged') {
      this.status.recording = Boolean(data['outputActive']);
      this.emitStatus();
      return;
    }

    if (eventType === 'ReplayBufferStateChanged') {
      this.status.replayBufferActive = Boolean(data['outputActive']);
      this.emitStatus();
      return;
    }

    if (eventType === 'ReplayBufferSaved') {
      const savedPath = String(data['savedReplayPath'] || '');
      if (savedPath && this.callbacks.onReplaySaved) {
        this.callbacks.onReplaySaved(savedPath);
      }
    }
  }

  // =========================================================================
  // STREAMLABS DESKTOP REMOTE CONTROL API (ws://127.0.0.1:59650/api/websocket)
  // =========================================================================
  private connectStreamlabs(): Promise<ObsBridgeStatus> {
    const url = `ws://${this.host}:${this.port}/api/websocket`;

    return new Promise<ObsBridgeStatus>((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url, { handshakeTimeout: 6000 });
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          const err = new Error(
            `Could not reach Streamlabs Desktop Remote Control at ${url}. Open Streamlabs → Settings → Remote Control and verify port ${this.port}.`,
          );
          this.status = { ...this.status, connected: false, error: err.message };
          this.emitStatus();
          ws.close();
          reject(err);
        }
      }, 7000);

      ws.on('open', async () => {
        try {
          if (this.password) {
            await this.slobsRequest('auth', 'TcpServerService', [this.password]);
          }
          clearTimeout(timeout);
          this.reconnectAttempts = 0;
          this.status = { ...this.status, connected: true, error: null };
          await this.hydrateStreamlabsState();
          this.emitStatus();
          if (!settled) {
            settled = true;
            resolve(this.getStatus());
          }
        } catch (err) {
          clearTimeout(timeout);
          const msg = err instanceof Error ? err.message : 'Streamlabs Remote Control auth failed.';
          this.status = { ...this.status, connected: false, error: msg };
          this.emitStatus();
          ws.close();
          if (!settled) {
            settled = true;
            reject(new Error(msg));
          }
        }
      });

      ws.on('message', (raw) => {
        let parsed: Record<string, unknown>;
        try {
          const text = raw.toString('utf8');
          // Handle SockJS frame wrapper if present
          const cleaned = text.startsWith('a[') ? JSON.parse(text.slice(1))[0] : text;
          parsed = typeof cleaned === 'string' ? JSON.parse(cleaned) : cleaned;
        } catch {
          return;
        }

        const id = parsed['id'] !== undefined ? String(parsed['id']) : '';
        if (id && this.pending.has(id)) {
          const pending = this.pending.get(id)!;
          this.pending.delete(id);
          clearTimeout(pending.timer);
          if (parsed['error']) {
            const errObj = parsed['error'] as { message?: string };
            pending.reject(new Error(errObj.message || 'Streamlabs RPC error'));
          } else {
            pending.resolve({ result: parsed['result'] });
          }
          return;
        }

        // Subscription event
        const result = parsed['result'] as
          | { _type?: string; resourceId?: string; data?: Record<string, unknown> }
          | undefined;
        if (result?._type === 'EVENT') {
          if (result.resourceId === 'ScenesService.sceneSwitched') {
            const sceneName = String(result.data?.['name'] || '');
            if (sceneName) {
              this.status.currentScene = sceneName;
              this.emitStatus();
              this.callbacks.onSceneChanged(sceneName);
            }
          } else if (result.resourceId === 'StreamingService.streamingStatusChange') {
            const active = result.data === ('live' as unknown) || String(result.data) === 'live';
            const changed = this.status.streaming !== active;
            this.status.streaming = active;
            this.emitStatus();
            if (changed) {
              this.callbacks.onStreamStateChanged(active);
            }
          }
        }
      });

      ws.on('close', () => {
        clearTimeout(timeout);
        const wasConnected = this.status.connected;
        this.clearPending('Streamlabs WebSocket closed.');
        this.status = {
          ...this.status,
          connected: false,
          error: this.manualDisconnect ? null : 'Streamlabs Desktop disconnected.',
        };
        this.emitStatus();
        if (!settled) {
          settled = true;
          reject(new Error('Streamlabs Desktop WebSocket closed before ready.'));
        }
        if (wasConnected && !this.manualDisconnect) {
          this.scheduleReconnect();
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timeout);
        this.status = { ...this.status, connected: false, error: err.message };
        this.emitStatus();
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    });
  }

  private slobsRequest(method: string, resource: string, args: unknown[] = []): Promise<Record<string, unknown>> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Streamlabs Desktop is not connected.'));
    }
    const id = this.rpcIdCounter++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(String(id));
        reject(new Error(`Streamlabs RPC ${resource}.${method} timed out.`));
      }, 6000);
      this.pending.set(String(id), { resolve, reject, timer });
      this.ws!.send(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params: { resource, args },
        }),
      );
    });
  }

  private async hydrateStreamlabsState(): Promise<void> {
    try {
      const scenesRes = await this.slobsRequest('getScenes', 'ScenesService');
      const list = Array.isArray(scenesRes['result'])
        ? (scenesRes['result'] as Array<{ id?: string; name?: string }>)
        : [];
      this.streamlabsSceneMap.clear();
      this.status.scenes = [];
      for (const s of list) {
        if (s.id && s.name) {
          this.streamlabsSceneMap.set(s.name, s.id);
          this.status.scenes.push(s.name);
        }
      }
      const activeRes = await this.slobsRequest('activeScene', 'ScenesService');
      const active = activeRes['result'] as { name?: string } | undefined;
      if (active?.name) this.status.currentScene = active.name;

      // Subscribe to live scene & stream changes
      void this.slobsRequest('sceneSwitched', 'ScenesService').catch(() => {});
      void this.slobsRequest('streamingStatusChange', 'StreamingService').catch(() => {});
    } catch {
      // Optional
    }
  }

  // =========================================================================
  // UNIFIED STREAMER CONTROL ACTIONS
  // =========================================================================
  async setCurrentScene(sceneName: string): Promise<void> {
    if (!this.status.connected) {
      throw new Error('Connect OBS Studio or Streamlabs Desktop first.');
    }
    if (this.type === 'streamlabs') {
      const sceneId = this.streamlabsSceneMap.get(sceneName);
      if (!sceneId) throw new Error(`Streamlabs scene "${sceneName}" not found.`);
      await this.slobsRequest('makeSceneActive', 'ScenesService', [sceneId]);
      this.status.currentScene = sceneName;
      this.emitStatus();
      return;
    }
    await this.obsRequest('SetCurrentProgramScene', { sceneName });
    this.status.currentScene = sceneName;
    this.emitStatus();
  }

  async toggleInputMute(inputName: string): Promise<{ muted: boolean }> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('Audio input mute toggle requires an active OBS Studio WebSocket connection.');
    }
    const res = await this.obsRequest('ToggleInputMute', { inputName });
    return { muted: Boolean(res['inputMuted']) };
  }

  async toggleRecording(): Promise<{ recording: boolean }> {
    if (!this.status.connected) {
      throw new Error('Connect OBS Studio or Streamlabs Desktop first.');
    }
    if (this.type === 'streamlabs') {
      await this.slobsRequest('toggleRecording', 'StreamingService');
      this.status.recording = !this.status.recording;
      this.emitStatus();
      return { recording: this.status.recording };
    }
    const res = await this.obsRequest('ToggleRecord');
    this.status.recording = Boolean(res['outputActive']);
    this.emitStatus();
    return { recording: this.status.recording };
  }

  async saveReplayBuffer(): Promise<void> {
    if (!this.status.connected) {
      throw new Error('Connect OBS Studio or Streamlabs Desktop first.');
    }
    if (this.type === 'streamlabs') {
      await this.slobsRequest('saveReplay', 'StreamingService');
      return;
    }
    await this.obsRequest('SaveReplayBuffer');
  }

  /** Capture a single low-bandwidth JPEG snapshot of the current OBS scene for Gemini Vision. */
  async captureSceneScreenshot(sceneName?: string): Promise<{ base64: string; mimeType: string }> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('OBS scene screenshot requires an active OBS Studio WebSocket connection.');
    }
    const sourceName = sceneName || this.status.currentScene;
    if (!sourceName) {
      throw new Error('No active OBS scene available to capture.');
    }
    const res = await this.obsRequest('GetSourceScreenshot', {
      sourceName,
      imageFormat: 'jpg',
      imageWidth: 960,
      imageHeight: 540,
      imageCompressionQuality: 72,
    });
    const raw = String(res['imageData'] || '');
    const match = /^data:(image\/[a-z]+);base64,(.+)$/i.exec(raw);
    if (!match) {
      throw new Error('OBS did not return a valid screenshot frame.');
    }
    return { mimeType: match[1], base64: match[2] };
  }

  /** List scene items (sources) in the given or current OBS scene. */
  async getSceneItems(sceneName?: string): Promise<Array<{ sceneItemId: number; sourceName: string; enabled: boolean }>> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('Listing scene sources requires an active OBS Studio WebSocket connection.');
    }
    const targetScene = sceneName || this.status.currentScene;
    if (!targetScene) return [];
    const res = await this.obsRequest('GetSceneItemList', { sceneName: targetScene });
    const items = Array.isArray(res['sceneItems'])
      ? (res['sceneItems'] as Array<{ sceneItemId?: number; sourceName?: string; sceneItemEnabled?: boolean }>)
      : [];
    return items
      .filter((i) => typeof i.sceneItemId === 'number' && typeof i.sourceName === 'string')
      .map((i) => ({
        sceneItemId: Number(i.sceneItemId),
        sourceName: String(i.sourceName),
        enabled: Boolean(i.sceneItemEnabled),
      }));
  }

  /** Explicitly set a scene item's visibility in OBS Studio. */
  async setSceneItemEnabled(sceneName: string, sceneItemId: number, enabled: boolean): Promise<void> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('Source visibility control requires an active OBS Studio WebSocket connection.');
    }
    await this.obsRequest('SetSceneItemEnabled', {
      sceneName,
      sceneItemId,
      sceneItemEnabled: enabled,
    });
  }

  /** Toggle or explicitly show/hide a source by name in the current (or target) OBS scene. */
  async toggleSourceByName(
    sourceName: string,
    enabled?: boolean,
    sceneName?: string,
  ): Promise<{ sceneName: string; sourceName: string; enabled: boolean }> {
    const targetScene = sceneName || this.status.currentScene;
    if (!targetScene) throw new Error('No active OBS scene found.');
    const items = await this.getSceneItems(targetScene);
    const match = items.find((i) => i.sourceName.toLowerCase() === sourceName.trim().toLowerCase());
    if (!match) {
      throw new Error(`Source "${sourceName}" was not found in OBS scene "${targetScene}".`);
    }
    const nextEnabled = typeof enabled === 'boolean' ? enabled : !match.enabled;
    await this.setSceneItemEnabled(targetScene, match.sceneItemId, nextEnabled);
    return { sceneName: targetScene, sourceName: match.sourceName, enabled: nextEnabled };
  }

  /** Show a source temporarily (e.g. jump-scare meme or celebration graphic), then hide it automatically. */
  async triggerTimedSourceToggle(
    sourceName: string,
    durationSec = 5,
    sceneName?: string,
  ): Promise<void> {
    const res = await this.toggleSourceByName(sourceName, true, sceneName);
    const ms = Math.max(1000, Math.min(30_000, Math.round(durationSec * 1000)));
    const timer = setTimeout(() => {
      void this.toggleSourceByName(res.sourceName, false, res.sceneName).catch(() => {});
    }, ms);
    timer.unref?.();
  }

  /** Enable or disable a source filter (camera LUT, blur, shake, color grade) in OBS Studio. */
  async setSourceFilterEnabled(
    sourceName: string,
    filterName: string,
    enabled: boolean,
  ): Promise<void> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('Source filter control requires an active OBS Studio WebSocket connection.');
    }
    await this.obsRequest('SetSourceFilterEnabled', {
      sourceName: sourceName.trim(),
      filterName: filterName.trim(),
      filterEnabled: enabled,
    });
  }

  /** One-click auto-add a 1920x1080 or 2560x1440 Browser Source for the Bruiser AI overlay into the active OBS scene. */
  async addBruiserBrowserSource(
    overlayUrl: string,
    sourceName = 'Bruiser AI Overlay',
    sceneName?: string,
    width = 1920,
    height = 1080,
  ): Promise<{ sceneName: string; sourceName: string; created: boolean; width: number; height: number }> {
    if (!this.status.connected || this.type !== 'obs') {
      throw new Error('Connect OBS Studio WebSocket first to auto-add the Browser Source.');
    }
    const targetScene = sceneName || this.status.currentScene || this.status.scenes[0];
    if (!targetScene) {
      throw new Error('OBS Studio has no active scene available.');
    }
    const safeW = width === 2560 && height === 1440 ? 2560 : 1920;
    const safeH = safeW === 2560 ? 1440 : 1080;

    const existingItems = await this.getSceneItems(targetScene);
    const alreadyExists = existingItems.find(
      (i) => i.sourceName.toLowerCase() === sourceName.toLowerCase(),
    );
    if (alreadyExists) {
      await this.obsRequest('SetInputSettings', {
        inputName: alreadyExists.sourceName,
        inputSettings: {
          url: overlayUrl,
          width: safeW,
          height: safeH,
          reroute_audio: true,
        },
        overlay: true,
      });
      await this.setSceneItemEnabled(targetScene, alreadyExists.sceneItemId, true);
      return { sceneName: targetScene, sourceName: alreadyExists.sourceName, created: false, width: safeW, height: safeH };
    }

    await this.obsRequest('CreateInput', {
      sceneName: targetScene,
      inputName: sourceName,
      inputKind: 'browser_source',
      inputSettings: {
        url: overlayUrl,
        width: safeW,
        height: safeH,
        fps_custom: false,
        shutdown: false,
        restart_when_active: false,
        reroute_audio: true,
      },
      sceneItemEnabled: true,
    });
    return { sceneName: targetScene, sourceName, created: true, width: safeW, height: safeH };
  }
}

/** Build a ready-to-import OBS Studio Scene Collection JSON containing the pre-configured 1080p or 1440p overlay. */
export function buildObsSceneCollectionJson(
  baseUrl: string,
  botName = 'Bruiser',
  width = 1920,
  height = 1080,
): Record<string, unknown> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const safeBot = (botName || 'Bruiser').trim();
  const safeW = width === 2560 && height === 1440 ? 2560 : 1920;
  const safeH = safeW === 2560 ? 1440 : 1080;
  return {
    name: `Bruiser AI — ${safeBot} Stage`,
    current_scene: 'Live Stage',
    current_program_scene: 'Live Stage',
    scene_order: [{ name: 'Live Stage' }, { name: 'Just Chatting' }, { name: 'BRB / Intermission' }],
    sources: [
      {
        id: 'scene',
        name: 'Live Stage',
        settings: {
          id_counter: 2,
          items: [
            {
              name: `${safeBot} Full Overlay`,
              id: 1,
              visible: true,
              pos: { x: 0, y: 0 },
              scale: { x: 1, y: 1 },
              bounds_type: 0,
            },
          ],
        },
      },
      {
        id: 'scene',
        name: 'Just Chatting',
        settings: {
          id_counter: 2,
          items: [
            {
              name: `${safeBot} Full Overlay`,
              id: 1,
              visible: true,
              pos: { x: 0, y: 0 },
              scale: { x: 1, y: 1 },
              bounds_type: 0,
            },
          ],
        },
      },
      {
        id: 'scene',
        name: 'BRB / Intermission',
        settings: { id_counter: 1, items: [] },
      },
      {
        id: 'browser_source',
        name: `${safeBot} Full Overlay`,
        settings: {
          url: `${cleanBase}/?overlay=all`,
          width: safeW,
          height: safeH,
          reroute_audio: true,
          shutdown: false,
        },
      },
    ],
  };
}

