/**
 * Zero-dependency browser MQTT 3.1.1 over WebSocket client.
 * Connects directly over WSS (no STUN/TURN/NAT/WebRTC failures, no Node polyfills)
 * so phones connect instantly on Vercel, AI Studio, Wi-Fi, and mobile 4G/5G networks.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const RELAY_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

function encodeRemainingLength(len: number): number[] {
  const bytes: number[] = [];
  let x = len;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 128;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function encodeString(str: string): Uint8Array<ArrayBuffer> {
  const utf8 = textEncoder.encode(str);
  const out = new Uint8Array(2 + utf8.length);
  out[0] = (utf8.length >> 8) & 0xff;
  out[1] = utf8.length & 0xff;
  out.set(utf8, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildPacket(fixedHeader: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const rem = new Uint8Array(encodeRemainingLength(body.length));
  const out = new Uint8Array(1 + rem.length + body.length);
  out[0] = fixedHeader;
  out.set(rem, 1);
  out.set(body, 1 + rem.length);
  return out;
}

function buildConnectPacket(
  clientId: string,
  keepAliveSec: number,
  will?: { topic: string; payload: string; retain?: boolean }
): Uint8Array<ArrayBuffer> {
  const protocolName = encodeString('MQTT');
  const protocolLevel = new Uint8Array([4]); // MQTT 3.1.1
  let flags = 0x02; // Clean session
  const payloadParts: Uint8Array[] = [encodeString(clientId)];

  if (will) {
    flags |= 0x04; // Will flag
    if (will.retain) flags |= 0x20; // Will retain
    payloadParts.push(encodeString(will.topic));
    payloadParts.push(encodeString(will.payload));
  }

  const connectFlags = new Uint8Array([flags]);
  const keepAlive = new Uint8Array([(keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]);
  const body = concatBytes([protocolName, protocolLevel, connectFlags, keepAlive, ...payloadParts]);
  return buildPacket(0x10, body);
}

function buildSubscribePacket(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const body = concatBytes([idBytes, encodeString(topic), new Uint8Array([0])]);
  return buildPacket(0x82, body);
}

function buildUnsubscribePacket(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const body = concatBytes([idBytes, encodeString(topic)]);
  return buildPacket(0xa2, body);
}

function buildPublishPacket(topic: string, payload: string, retain = false): Uint8Array<ArrayBuffer> {
  const header = retain ? 0x31 : 0x30; // QoS 0
  const topicBytes = encodeString(topic);
  const payloadBytes = textEncoder.encode(payload);
  return buildPacket(header, concatBytes([topicBytes, payloadBytes]));
}

function buildPingReq(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0xc0, 0x00]);
}

function buildDisconnect(): Uint8Array<ArrayBuffer> {
  return new Uint8Array([0xe0, 0x00]);
}

export type MqttMessageHandler = (topic: string, payload: string, retained: boolean) => void;

export class MqttRelayClient {
  private ws: WebSocket | null = null;
  private brokerIdx = 0;
  private clientId = `lw-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36).slice(-4)}`;
  private packetId = 1;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private manuallyClosed = false;
  private ready = false;
  private buffer: Uint8Array = new Uint8Array(0);
  private subscriptions = new Set<string>();
  private messageHandlers = new Set<MqttMessageHandler>();
  private statusHandlers = new Set<(ready: boolean, brokerUrl: string) => void>();
  private pendingWill: { topic: string; payload: string; retain?: boolean } | undefined;

  public get isReady() {
    return this.ready;
  }

  public get currentBroker() {
    return RELAY_BROKERS[this.brokerIdx % RELAY_BROKERS.length];
  }

  public onMessage(handler: MqttMessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => {
      this.messageHandlers.delete(handler);
    };
  }

  public onStatus(handler: (ready: boolean, brokerUrl: string) => void): () => void {
    this.statusHandlers.add(handler);
    handler(this.ready, this.currentBroker);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  public setLastWill(will: { topic: string; payload: string; retain?: boolean } | undefined) {
    this.pendingWill = will;
  }

  private emitStatus(ready: boolean) {
    this.ready = ready;
    const broker = this.currentBroker;
    this.statusHandlers.forEach((h) => h(ready, broker));
  }

  public connect() {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manuallyClosed = false;
    this.clearTimers();
    this.buffer = new Uint8Array(0);

    const url = this.currentBroker;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, 'mqtt');
    } catch {
      this.scheduleFailover();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    this.connectTimeoutTimer = window.setTimeout(() => {
      if (!this.ready) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
        this.scheduleFailover();
      }
    }, 5500);

    ws.onopen = () => {
      try {
        ws.send(buildConnectPacket(this.clientId, 25, this.pendingWill));
      } catch {
        this.scheduleFailover();
      }
    };

    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const chunk = new Uint8Array(ev.data);
      this.buffer = concatBytes([this.buffer, chunk]);
      this.parseBuffer();
    };

    ws.onerror = () => {
      // Handled by onclose / timeout
    };

    ws.onclose = () => {
      const wasReady = this.ready;
      this.clearTimers();
      this.ws = null;
      this.emitStatus(false);
      if (!this.manuallyClosed) {
        if (!wasReady) {
          this.brokerIdx = (this.brokerIdx + 1) % RELAY_BROKERS.length;
        }
        this.reconnectTimer = window.setTimeout(() => this.connect(), wasReady ? 700 : 400);
      }
    };
  }

  private scheduleFailover() {
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.emitStatus(false);
    if (!this.manuallyClosed) {
      this.brokerIdx = (this.brokerIdx + 1) % RELAY_BROKERS.length;
      this.reconnectTimer = window.setTimeout(() => this.connect(), 350);
    }
  }

  private clearTimers() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private nextId(): number {
    this.packetId = (this.packetId % 65530) + 1;
    return this.packetId;
  }

  private parseBuffer() {
    let offset = 0;
    while (offset < this.buffer.length) {
      if (offset + 2 > this.buffer.length) break;
      const header = this.buffer[offset];
      let multiplier = 1;
      let remLen = 0;
      let pos = offset + 1;
      let done = false;

      while (pos < this.buffer.length) {
        const encoded = this.buffer[pos++];
        remLen += (encoded & 127) * multiplier;
        multiplier *= 128;
        if ((encoded & 128) === 0) {
          done = true;
          break;
        }
        if (multiplier > 128 * 128 * 128) {
          // Malformed remaining length; reset buffer
          this.buffer = new Uint8Array(0);
          return;
        }
      }

      if (!done || pos + remLen > this.buffer.length) break;

      const body = this.buffer.subarray(pos, pos + remLen);
      offset = pos + remLen;

      const packetType = header >> 4;
      if (packetType === 2) {
        // CONNACK
        const returnCode = body[1];
        if (returnCode === 0) {
          if (this.connectTimeoutTimer !== null) {
            clearTimeout(this.connectTimeoutTimer);
            this.connectTimeoutTimer = null;
          }
          this.emitStatus(true);
          // Re-subscribe all active topics immediately
          for (const topic of this.subscriptions) {
            this.sendRaw(buildSubscribePacket(this.nextId(), topic));
          }
          if (this.pingTimer !== null) clearInterval(this.pingTimer);
          this.pingTimer = window.setInterval(() => {
            if (this.ready) this.sendRaw(buildPingReq());
          }, 18000);
        } else {
          this.scheduleFailover();
        }
      } else if (packetType === 3) {
        // PUBLISH
        const qos = (header >> 1) & 0x03;
        const retained = (header & 0x01) === 1;
        if (body.length < 2) continue;
        const topicLen = (body[0] << 8) | body[1];
        let p = 2 + topicLen;
        if (p > body.length) continue;
        const topic = textDecoder.decode(body.subarray(2, p));
        if (qos > 0) p += 2; // Skip packet ID if broker sends QoS > 0
        if (p > body.length) continue;
        const payload = textDecoder.decode(body.subarray(p));
        this.messageHandlers.forEach((h) => h(topic, payload, retained));
      }
    }

    this.buffer = offset === this.buffer.length ? new Uint8Array(0) : this.buffer.slice(offset);
  }

  private sendRaw(bytes: Uint8Array<ArrayBuffer>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(bytes);
      return true;
    } catch {
      return false;
    }
  }

  public subscribe(topic: string) {
    this.subscriptions.add(topic);
    if (this.ready) {
      this.sendRaw(buildSubscribePacket(this.nextId(), topic));
    } else {
      this.connect();
    }
  }

  public unsubscribe(topic: string) {
    this.subscriptions.delete(topic);
    if (this.ready) {
      this.sendRaw(buildUnsubscribePacket(this.nextId(), topic));
    }
  }

  public publish(topic: string, payload: string, retain = false): boolean {
    if (!this.ready) {
      this.connect();
      return false;
    }
    return this.sendRaw(buildPublishPacket(topic, payload, retain));
  }

  public reconnectNow() {
    this.clearTimers();
    this.brokerIdx = (this.brokerIdx + 1) % RELAY_BROKERS.length;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.emitStatus(false);
    this.connect();
  }

  public disconnect() {
    this.manuallyClosed = true;
    this.clearTimers();
    if (this.ws) {
      try {
        if (this.ready) this.ws.send(buildDisconnect());
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.emitStatus(false);
  }
}
