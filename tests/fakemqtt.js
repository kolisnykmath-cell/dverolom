// In-memory stand-in for mqtt.js: one shared broker per URL, topics, wills.
'use strict';
const brokers = new Map(); // url -> Set(client)
const tick = fn => setTimeout(fn, 5);
class Client {
  constructor(url, o) { this.url = url; this.o = o || {}; this.h = {}; this.subs = new Set(); this.connected = false;
    const set = brokers.get(url); tick(() => { if (!set || FakeMqtt.down.has(url)) return; set.add(this); this.connected = true; this._emit('connect'); }); }
  on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; }
  once(e, f) { const g = (...a) => { this.h[e] = this.h[e].filter(x => x !== g); f(...a); }; return this.on(e, g); }
  _emit(e, ...a) { (this.h[e] || []).slice().forEach(f => f(...a)); }
  subscribe(t, cb) { this.subs.add(t); if (cb) tick(() => cb(null)); }
  publish(t, payload) { FakeMqtt.sent += payload.length; const set = brokers.get(this.url); if (!set || !this.connected) return;
    set.forEach(c => { if (c.subs.has(t)) tick(() => c.connected && c._emit('message', t, Buffer.from(payload))); }); }
  end(force) { this.connected = false; brokers.get(this.url)?.delete(this); }
  kill() { const w = this.o.will; this.end(); if (w) { const tmp = new Client(this.url); tmp.connected = true; brokers.get(this.url).add(tmp); tmp.publish(w.topic, w.payload); tmp.end(); } }
}
const FakeMqtt = { connect: (url, o) => new Client(url, o), down: new Set(), sent: 0,
  setup(urls) { urls.forEach(u => brokers.set(u, new Set())); }, brokers };
module.exports = FakeMqtt;
