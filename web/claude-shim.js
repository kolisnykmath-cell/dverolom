/*
 * Дверолом: адаптер для окремого сайту.
 *
 * Гра написана для сторінки в Claude і кличе window.claude.use('room'),
 * use('db'), use('assets'), use('user'). Тут цих можливостей немає, тому:
 *   - 'room'  -> спільний стіл між браузерами через WebRTC (PeerJS і його
 *                публічний сервер-зводник 0.peerjs.com, свого сервера немає);
 *                якщо пряме з'єднання між різними мережами не встановлюється
 *                (мобільний інтернет, суворий NAT), гравець іде через
 *                запасний канал: публічний MQTT-сервер по WebSocket
 *                (web/mqtt.min.js вантажиться лише тоді, коли треба);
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
  var JOIN_TIMEOUT = 25000;
  var RTC_WAIT = 6000;      // скільки чекати прямого з'єднання до запасного каналу
  var RELAY_WAIT = 12000;   // скільки чекати відповіді вузла через запасний канал
  var HB = 8000, DEAD = 30000;
  // перший працює через звичайний порт 443, тож проходить і там, де інші порти закриті
  var BROKERS = [
    ['wss://public.cloud.shiftr.io', { username: 'public', password: 'public' }],
    ['wss://broker.hivemq.com:8884/mqtt'],
    ['wss://broker.emqx.io:8084/mqtt']
  ];
  var Peer = window.Peer || (window.peerjs && window.peerjs.Peer);

  var MSG_NET = 'Не вдалося зв’язатися з сервером гри. Перевір інтернет і спробуй ще раз.';
  var MSG_TABLE = 'Не вдалося з’єднатися зі столом. Перевір код і чи відкрита гра в того, хто створив стіл.';
  function uaErr(e, msg) { e = e instanceof Error ? e : new Error(String(e || 'error')); if (!e.uaMsg) e.uaMsg = msg; return e; }

  /* ---------- запасний канал (MQTT через WebSocket) ---------- */
  var mqttP = null;
  // шлях до бібліотеки рахуємо від самого адаптера, а не від сторінки
  var HERE = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  var MQTT_SRC = HERE ? HERE.replace(/[^\/]*$/, '') + 'mqtt.min.js?v=5.17.0' : 'web/mqtt.min.js?v=5.17.0';
  function loadMqtt(opts) {
    if (opts && opts.mqtt) return Promise.resolve(opts.mqtt);
    if (window.mqtt) return Promise.resolve(window.mqtt);
    if (mqttP) return mqttP;
    mqttP = new Promise(function (res, rej) {
      var sc = document.createElement('script');
      sc.src = MQTT_SRC;
      sc.onload = function () { if (window.mqtt) res(window.mqtt); else { mqttP = null; rej(new Error('mqtt')); } };
      sc.onerror = function () { mqttP = null; rej(new Error('mqtt load')); };
      document.head.appendChild(sc);
    });
    return mqttP;
  }
  function brokerConnect(M, b, will) {
    return new Promise(function (res, rej) {
      var c, o = { clientId: 'dv' + Math.random().toString(36).slice(2, 12), clean: true,
        connectTimeout: 8000, reconnectPeriod: 3000, keepalive: 20, will: will };
      if (b[1]) for (var k in b[1]) o[k] = b[1][k];
      try {
        c = M.connect(b[0], o);
      } catch (e) { return rej(e); }
      var t = setTimeout(function () { endC(c); rej(new Error('broker timeout')); }, 9000);
      c.once('connect', function () { clearTimeout(t); res(c); });
      c.on('error', function () {});
    });
  }
  function endC(c) { try { c.end(true); } catch (e) {} }
  function parse(buf) {
    try { var m = JSON.parse(typeof buf === 'string' ? buf : buf.toString()); return m && typeof m === 'object' ? m : null; }
    catch (e) { return null; }
  }
  function pub(c, topic, obj) { try { if (c.connected) c.publish(topic, JSON.stringify(obj)); } catch (e) {} }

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
    this.relay = {};         // лише у вузла: id -> {presence, seen} гравців із запасного каналу
    this.mq = [];            // лише у вузла: з'єднання із сервером запасного каналу
    this.pending = null;     // клієнт, що ще підключається
  }

  Table.prototype.topic = function (d) { return 'dverolom/v1/' + this.hubId + '/' + d; };

  /* Усі за столом очима вузла: я, прямі з'єднання, запасний канал (без повторів). */
  Table.prototype.listAll = function () {
    var me = this.myId(), out = [{ id: me, presence: this.mine }], at = {}, k;
    at[me] = 0;
    var add = function (id, pr) {
      pr = pr || {};
      if (id in at) { if (!Object.keys(out[at[id]].presence).length) out[at[id]].presence = pr; return; }
      at[id] = out.length; out.push({ id: id, presence: pr });
    };
    for (k in this.conns) add(k, this.conns[k].presence);
    for (k in this.relay) add(k, this.relay[k].presence);
    return out;
  };

  Table.prototype.myId = function () { return this.peer && this.peer.id; };

  Table.prototype.emit = function () {
    var me = this.myId(), list;
    if (this.hub) {
      list = this.listAll();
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
    var msg = { t: 'l', peers: this.listAll() };
    for (var j in this.conns) {
      var c = this.conns[j].conn;
      if (c.open) try { c.send(msg); } catch (e) {}
    }
    if (Object.keys(this.relay).length) this.relayPub(msg);
    this.emit();
  };

  Table.prototype.relayPub = function (msg) {
    var tp = this.topic('d');
    this.mq.forEach(function (c) { pub(c, tp, msg); });
  };

  /* Вузол слухає запасний канал на всіх серверах, до яких дотягнеться. */
  Table.prototype.startRelay = function () {
    var self = this, up = self.topic('u');
    if (self.sweep) clearInterval(self.sweep);
    loadMqtt(self.opts).then(function (M) {
      if (self.closed || !self.hub) return;
      BROKERS.forEach(function (url) {
        brokerConnect(M, url, { topic: self.topic('d'), payload: JSON.stringify({ t: 'bye' }), qos: 0, retain: false }).then(function (c) {
          if (self.closed || !self.hub) return endC(c);
          self.mq.push(c);
          c.subscribe(up);
          c.on('connect', function () { c.subscribe(up); });
          c.on('message', function (tp, buf) { if (tp === up) self.onRelayUp(buf); });
        }, function () {});
      });
    }, function (e) { console.warn('relay', e && e.message); });
    self.sweep = setInterval(function () {
      var now = Date.now(), ch = false;
      for (var k in self.relay) if (now - self.relay[k].seen > DEAD) { delete self.relay[k]; ch = true; }
      if (ch) self.broadcast();
      else if (Object.keys(self.relay).length) self.relayPub({ t: 'hb' });
    }, HB);
  };

  Table.prototype.onRelayUp = function (buf) {
    var m = parse(buf);
    if (!m || typeof m.f !== 'string' || !m.f || m.f.length > 80) return;
    var e = this.relay[m.f];
    if (m.bye) { if (e) { delete this.relay[m.f]; this.broadcast(); } return; }
    if (!e) {
      if (!(m.p && typeof m.p === 'object')) { this.relayPub({ t: 'who', f: m.f }); return; }
      e = this.relay[m.f] = { presence: {}, seen: 0 };
    }
    e.seen = Date.now();
    if (m.p && typeof m.p === 'object') { e.presence = m.p; this.broadcast(); }
  };

  Table.prototype.stopRelay = function () {
    var self = this;
    if (self.sweep) { clearInterval(self.sweep); self.sweep = null; }
    self.mq.forEach(function (c) { pub(c, self.topic('d'), { t: 'bye' }); setTimeout(function () { endC(c); }, 300); });
    self.mq = []; self.relay = {};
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
      var timer = setTimeout(function () { finish(uaErr(new Error('timeout'), MSG_TABLE)); }, JOIN_TIMEOUT);
      function finish(err) {
        if (done) return; done = true; clearTimeout(timer);
        if (err) reject(err); else resolve();
      }
      var p = self.newPeer(self.hubId);
      p.on('open', function () {
        if (self.closed) return p.destroy();
        self.peer = p; self.hub = true; self.retries = 0;
        self.setupHub(p);
        self.startRelay();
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
          finish(uaErr(e || new Error('peer error'), MSG_NET));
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
      var p = self.newPeer(null), settled = false, rtcTimer = null;
      self.pending = p;
      function bad(e) {
        if (settled) return; settled = true;
        clearTimeout(rtcTimer);
        p.destroy(); reject(e);
      }
      p.on('error', function (e) {
        if (!settled) {
          // вузол зник саме зараз: спробуємо стати вузлом самі
          if (e && e.type === 'peer-unavailable') {
            settled = true; clearTimeout(rtcTimer); p.destroy();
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
        // пряме з'єднання не встановилося вчасно: пробуємо запасний канал
        rtcTimer = setTimeout(function () {
          if (settled || self.closed) return;
          self.tryRelay(p).then(function () {
            if (settled || self.closed) { self.dropUp(); return; }
            settled = true; self.pending = null;
            try { conn.close(); } catch (e) {}
            resolve();
            self.emit();
          }, function (e) { console.warn('relay join', e && e.message); });
        }, RTC_WAIT);
        conn.on('open', function () {
          if (settled) { try { conn.close(); } catch (e) {} return; }
          settled = true; clearTimeout(rtcTimer); self.pending = null;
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

  /* Клієнт через запасний канал: на всіх серверах одразу, перемагає той, звідки першим відповів вузол. */
  Table.prototype.tryRelay = function (p) {
    var self = this, id = p.id, up = self.topic('u'), dn = self.topic('d');
    return loadMqtt(self.opts).then(function (M) {
      return new Promise(function (res, rej) {
        var cs = [], won = null, left = BROKERS.length;
        var t = setTimeout(function () { if (!won) { cs.forEach(endC); rej(new Error('relay timeout')); } }, RELAY_WAIT);
        BROKERS.forEach(function (url) {
          brokerConnect(M, url, { topic: up, payload: JSON.stringify({ f: id, bye: 1 }), qos: 0, retain: false }).then(function (c) {
            if (won || self.closed) return endC(c);
            cs.push(c);
            var hello = function () { c.subscribe(dn, function () { pub(c, up, { f: id, p: self.mine }); }); };
            hello();
            c.on('connect', function () { if (won === c) hello(); });
            c.on('message', function (tp, buf) {
              if (tp !== dn) return;
              var m = parse(buf); if (!m) return;
              if (!won) {
                if (m.t !== 'l' || self.closed) return;
                won = c; clearTimeout(t);
                cs.forEach(function (x) { if (x !== c) endC(x); });
                self.useRelay(c, p);
                res();
              }
              if (won === c && self.up && self.up.relay === c) self.onRelayDown(m);
            });
          }, function () {
            if (--left === 0 && !cs.length && !won) { clearTimeout(t); rej(new Error('no broker')); }
          });
        });
      });
    });
  };

  Table.prototype.useRelay = function (c, p) {
    var self = this, id = p.id, up = self.topic('u');
    self.peer = p; self.hub = false; self.retries = 0;
    self.lastDown = Date.now();
    var hb = setInterval(function () {
      if (Date.now() - self.lastDown > DEAD) return self.relayLost(c);
      pub(c, up, { f: id, hb: 1 });
    }, HB);
    self.up = {
      relay: c, open: true,
      send: function (m) { if (m && m.t === 'p') pub(c, up, { f: id, p: m.p }); },
      close: function () { clearInterval(hb); this.open = false; pub(c, up, { f: id, bye: 1 }); setTimeout(function () { endC(c); }, 300); }
    };
  };

  Table.prototype.onRelayDown = function (m) {
    this.lastDown = Date.now();
    if (m.t === 'l' && Array.isArray(m.peers)) {
      this.list = m.peers.filter(function (x) { return x && typeof x.id === 'string' && x.presence && typeof x.presence === 'object'; });
      this.emit();
    } else if (m.t === 'who' && m.f === this.myId()) {
      this.up.send({ t: 'p', p: this.mine });
    } else if (m.t === 'bye') {
      this.relayLost(this.up.relay);
    }
  };

  Table.prototype.relayLost = function (c) {
    if (!this.up || this.up.relay !== c || this.closed) return;
    this.dropUp(); this.list = [];
    this.emit();
    this.rejoin();
  };

  Table.prototype.dropUp = function () {
    if (this.up && this.up.relay) try { this.up.close(); } catch (e) {}
    this.up = null;
  };

  /* Вузол пішов: хтось із решти стає новим вузлом, інші підключаються. */
  Table.prototype.rejoin = function () {
    var self = this;
    if (self.closed) return;
    self.dropUp();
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
    if (this.hub) this.stopRelay();
    this.dropUp();
    if (this.pending) try { this.pending.destroy(); } catch (e) {}
    if (this.peer) try { this.peer.destroy(); } catch (e) {}
    this.peer = null; this.conns = {}; this.up = null; this.pending = null;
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
