'use strict';

const path = require('node:path');

const upstream = require(path.join(__dirname, 'sdk'));
const cfpump = require(path.join(__dirname, 'cfpump.node'));

module.exports = {
  isSupported() {
    return upstream.isSupported();
  },
  getLoadError() {
    return upstream.getLoadError();
  },
  configure(...args) {
    return upstream.configure(...args);
  },
  fetchDeviceToken(options) {
    // TuringShield on macOS dispatches NSURLSession/GCD completion onto the main CFRunLoop,
    // which plain Node's libuv kqueue loop does not pump. Pump CFRunLoop while awaiting.
    const timer = setInterval(() => {
      try { cfpump.pump(); } catch {}
    }, 15);
    if (typeof timer.unref === 'function') timer.unref();
    return Promise.resolve()
      .then(() => upstream.fetchDeviceToken(options))
      .finally(() => clearInterval(timer));
  },
};
