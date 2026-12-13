// In-memory stand-in for PeerJS: same events and calls the adapter uses,
// with a shared "broker" so several pages in one Node process can connect.
'use strict';
const ids = new Map(); // id -> FakePeer
let auto = 0;
const tick = (fn, ms) => setTimeout(fn, ms == null ? 5 : ms);

class Emitter {
  constructor() { this._h = {}; }
  on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); return this; }
  _emit(ev, ...a) { (this._h[ev] || []).slice().forEach(f => f(...a)); }
}

class Conn extends Emitter {
  constructor(local, remoteId, opts) { super(); this.local = local; this.peer = remoteId; this.open = false; this.other = null; this.opts = opts || {}; }
  send(m) {
    if (!this.open || !this.other) throw new Error('not open');
    const data = JSON.parse(JSON.stringify(m));
    const o = this.other; tick(() => { if (o.open) o._emit('data', data); });
  }
  close() { this._drop(); }
  _drop() {
    if (!this.open && !this.other) return;
    const o = this.other; this.open = false; this.other = null;
    tick(() => this._emit('close'));
    if (o) { o.open = false; o.other = null; tick(() => o._emit('close')); }
  }
}

class FakePeer extends Emitter {
  constructor(id, opts) {
    super();
    if (typeof id !== 'string') { opts = id; id = null; }
    this.destroyed = false; this.conns = [];
    const want = id || ('auto' + (++auto));
    tick(() => {
      if (this.destroyed) return;
      if (ids.has(want)) return this._emit('error', Object.assign(new Error('taken'), { type: 'unavailable-id' }));
      ids.set(want, this); this.id = want; this._emit('open', want);
    });
  }
  connect(remote, opts) {
    const c = new Conn(this, remote, opts); this.conns.push(c);
    tick(() => {
      if (FakePeer.noRtc) return; // as across strict NATs: the connection never opens
      const r = ids.get(remote);
      if (!r || r.destroyed) return this._emit('error', Object.assign(new Error('no peer'), { type: 'peer-unavailable' }));
      const back = new Conn(r, this.id, opts); r.conns.push(back);
      c.other = back; back.other = c;
      r._emit('connection', back);
      tick(() => { c.open = back.open = true; back._emit('open'); c._emit('open'); });
    });
    return c;
  }
  reconnect() {}
  destroy() {
    if (this.destroyed) return; this.destroyed = true;
    if (this.id && ids.get(this.id) === this) ids.delete(this.id);
    this.conns.forEach(c => c._drop());
  }
}
FakePeer.reset = () => ids.clear();
FakePeer.ids = ids;
module.exports = FakePeer;
