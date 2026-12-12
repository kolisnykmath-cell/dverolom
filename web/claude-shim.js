/*
 * Дверолом: адаптер для окремого сайту.
 *
 * Гра написана для сторінки в Claude і кличе window.claude.use('room'),
 * use('db'), use('assets'), use('user'). Тут цих можливостей немає, тому:
 *   - 'room'  -> спільний стіл між браузерами через WebRTC (PeerJS і його
 *                публічний сервер-зводник 0.peerjs.com, свого сервера немає);
 *   - решта   -> null, і гра сама переходить на localStorage.
 *
 * Модель та сама, що й у кімнаті Claude: кожен учасник має "presence"
 * (об'єкт), і всі бачать presence усіх. Перший, хто відкрив стіл, тримає
 * за кодом столу ідентифікатор "вузла" і пересилає presence між усіма.
 * Хто стане вузлом, неважливо: ведучий гри визначається самою грою
 * (поле host у presence), вузол лише пересилає.
 */
(function () {
  'use strict';
  var PREFIX = 'dverolom-v1-';
  var JOIN_TIMEOUT = 15000;
  var Peer = window.Peer || (window.peerjs && window.peerjs.Peer);

  function later(fn) { setTimeout(fn, 0); }
  function jitter(a, b) { return a + Math.floor(Math.random() * (b - a)); }

  /* ---------- стіл ---------- */
  function Table(name, opts) {
    this.name = name;
    this.hubId = PREFIX + name.replace(/[^a-zA-Z0-9_-]/g, '');
    this.opts = opts || {};
    this.mine = {};          // мій presence
    this.list = [];          // [{id, presence}] усіх за столом (від вузла)
    this.subs = [];          // [{cb, err}]
    this.peer = null;
    this.hub = false;
    this.conns = {};         // лише у вузла: id -> {conn, presence}
    this.up = null;          // лише у клієнта: з'єднання з вузлом
    this.closed = false;
    this.retries = 0;
  }

  Table.prototype.myId = function () { return this.peer && this.peer.id; };

  Table.prototype.emit = function () {
    var me = this.myId(), list;
    if (this.hub) {
      list = [{ id: me, presence: this.mine }];
      for (var k in this.conns) list.push({ id: k, presence: this.conns[k].presence || {} });
    } else {
      list = this.list.filter(function (x) { return x.id !== me; });
      list.push({ id: me || 'me', presence: this.mine });
    }
    var peers = list.map(function (x) {
      var isMe = x.id === me || x.id === 'me';
      return { id: x.id, presence: x.presence, isMe: isMe, sameTab: isMe };
    });
    this.subs.slice().forEach(function (s) { try { s.cb({ peers: peers }); } catch (e) { console.error(e); } });
  };

  Table.prototype.fail = function (why) {
    this.subs.slice().forEach(function (s) { if (s.err) try { s.err(why); } catch (e) {} });
  };

  Table.prototype.broadcast = function () {
    var me = this.myId();
    var list = [{ id: me, presence: this.mine }];
    for (var k in this.conns) list.push({ id: k, presence: this.conns[k].presence || {} });
    var msg = { t: 'l', peers: list };
    for (var j in this.conns) {
      var c = this.conns[j].conn;
      if (c.open) try { c.send(msg); } catch (e) {}
    }
    this.emit();
  };

  Table.prototype.newPeer = function (id) {
    var o = { debug: 0 };
    if (this.opts.peerOptions) for (var k in this.opts.peerOptions) o[k] = this.opts.peerOptions[k];
    return id ? new Peer(id, o) : new Peer(o);
  };

  /* Спробувати стати вузлом; якщо код уже зайнятий, підключитися до вузла. */
  Table.prototype.connect = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () { finish(new Error('timeout')); }, JOIN_TIMEOUT);
      function finish(err) {
        if (done) return; done = true; clearTimeout(timer);
        if (err) reject(err); else resolve();
      }
      var p = self.newPeer(self.hubId);
      p.on('open', function () {
        if (self.closed) return p.destroy();
        self.peer = p; self.hub = true; self.retries = 0;
        self.setupHub(p);
        finish();
        self.broadcast();
      });
      p.on('error', function (e) {
        if (done) return;
        if (e && e.type === 'unavailable-id') {
          p.destroy();
          self.joinAsClient().then(function () { finish(); }, finish);
        } else {
          p.destroy();
          finish(e || new Error('peer error'));
        }
      });
    });
  };

  Table.prototype.setupHub = function (p) {
    var self = this;
    p.on('connection', function (conn) {
      conn.on('open', function () {
        self.conns[conn.peer] = { conn: conn, presence: {} };
      });
      conn.on('data', function (m) {
        if (!m || typeof m !== 'object') return;
        if (m.t === 'p' && m.p && typeof m.p === 'object') {
          if (!self.conns[conn.peer]) self.conns[conn.peer] = { conn: conn, presence: {} };
          self.conns[conn.peer].presence = m.p;
          self.broadcast();
        }
      });
      var gone = function () {
        if (self.conns[conn.peer] && self.conns[conn.peer].conn === conn) {
          delete self.conns[conn.peer];
          self.broadcast();
        }
      };
      conn.on('close', gone);
      conn.on('error', gone);
    });
    p.on('disconnected', function () {
      // втратили сервер-зводник; наявні з'єднання з друзями живуть далі
      if (!self.closed && !p.destroyed) setTimeout(function () { try { p.reconnect(); } catch (e) {} }, 1500);
    });
    p.on('error', function (e) { if (e && e.type !== 'peer-unavailable') console.warn('peer', e.type); });
  };

  Table.prototype.joinAsClient = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var p = self.newPeer(null), settled = false;
      function bad(e) {
        if (settled) return; settled = true;
        p.destroy(); reject(e);
      }
      p.on('error', function (e) {
        if (!settled) {
          // вузол зник саме зараз: спробуємо стати вузлом самі
          if (e && e.type === 'peer-unavailable') {
            settled = true; p.destroy();
            setTimeout(function () { self.connect().then(resolve, reject); }, jitter(200, 900));
            return;
          }
          return bad(e);
        }
        if (e && e.type === 'peer-unavailable') return; // обробить close
      });
      p.on('open', function () {
        if (self.closed) return bad(new Error('closed'));
        var conn = p.connect(self.hubId, { reliable: true, serialization: 'json' });
        conn.on('open', function () {
          if (settled) return;
          settled = true;
          self.peer = p; self.hub = false; self.up = conn; self.retries = 0;
          conn.send({ t: 'p', p: self.mine });
          resolve();
          self.emit();
        });
        conn.on('data', function (m) {
          if (m && m.t === 'l' && Array.isArray(m.peers)) {
            self.list = m.peers.filter(function (x) { return x && typeof x.id === 'string' && x.presence && typeof x.presence === 'object'; });
            self.emit();
          }
        });
        var lost = function () {
          if (!settled) return bad(new Error('closed'));
          if (self.up !== conn || self.closed) return;
          self.up = null; self.list = [];
          self.emit();
          self.rejoin();
        };
        conn.on('close', lost);
        conn.on('error', lost);
      });
    });
  };

  /* Вузол пішов: хтось із решти стає новим вузлом, інші підключаються. */
  Table.prototype.rejoin = function () {
    var self = this;
    if (self.closed) return;
    if (self.peer) { try { self.peer.destroy(); } catch (e) {} self.peer = null; }
    self.retries++;
    if (self.retries > 6) { self.fail('lost'); return; }
    setTimeout(function () {
      if (self.closed) return;
      self.connect().then(function () { self.emit(); }, function () { self.rejoin(); });
    }, jitter(300, 1500) * Math.min(self.retries, 3));
  };

  /* ---------- API, як у кімнати Claude ---------- */
  Table.prototype.presence = function (part) {
    if (part && typeof part === 'object') for (var k in part) this.mine[k] = part[k];
    if (this.hub) this.broadcast();
    else if (this.up && this.up.open) { try { this.up.send({ t: 'p', p: this.mine }); } catch (e) {} this.emit(); }
    else this.emit();
    return Promise.resolve();
  };
  Table.prototype.onPeers = function (cb, err) {
    var s = { cb: cb, err: err }, self = this;
    this.subs.push(s);
    later(function () { self.emit(); });
    return function () { self.subs = self.subs.filter(function (x) { return x !== s; }); };
  };
  Table.prototype.leave = function () {
    this.closed = true; this.subs = [];
    if (this.peer) try { this.peer.destroy(); } catch (e) {}
    this.peer = null; this.conns = {}; this.up = null;
    return Promise.resolve();
  };

  /* Головна "кімната": на сайті немає спільного списку столів, лише вхід за кодом. */
  function Lobby(opts) { this.opts = opts; this.mine = {}; this.subs = []; }
  Lobby.prototype.presence = function (p) { if (p) for (var k in p) this.mine[k] = p[k]; return Promise.resolve(); };
  Lobby.prototype.onPeers = function (cb) {
    var self = this; this.subs.push(cb);
    later(function () { cb({ peers: [{ id: 'me', presence: self.mine, isMe: true, sameTab: true }] }); });
    return function () {};
  };
  Lobby.prototype.join = function (name) {
    var t = new Table(String(name), this.opts);
    return t.connect().then(function () { return t; }, function (e) { t.leave(); throw e; });
  };

  var opts = window.DVEROLOM_NET || {};
  var lobby = Peer ? new Lobby(opts) : null;

  window.claude = {
    standalone: true,
    use: function (cap) {
      if (cap === 'room') return Promise.resolve(lobby);
      return Promise.resolve(null);
    }
  };
  window.DverolomNet = { Table: Table, Lobby: Lobby, PREFIX: PREFIX };
})();
