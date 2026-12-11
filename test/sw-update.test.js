import { expect } from '@esm-bundle/chai';
import { initServiceWorkerUpdate } from '../js/sw-update.js';

function createMockWorker(initialState = 'installing') {
  const listeners = new Map();
  const messages = [];
  return {
    state: initialState,
    messages,
    postMessage(msg) {
      messages.push(msg);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    setState(nextState) {
      this.state = nextState;
      for (const fn of listeners.get('statechange') || []) {
        fn();
      }
    },
  };
}

function createMockSWEnvironment({ controller = null, waiting = null } = {}) {
  const swListeners = new Map();
  const regListeners = new Map();
  let reloadCount = 0;

  const registration = {
    waiting,
    installing: null,
    addEventListener(type, fn) {
      if (!regListeners.has(type)) regListeners.set(type, []);
      regListeners.get(type).push(fn);
    },
    triggerUpdateFound(installingWorker) {
      this.installing = installingWorker;
      for (const fn of regListeners.get('updatefound') || []) {
        fn();
      }
    },
  };

  const navigatorObj = {
    serviceWorker: {
      controller,
      async register() {
        return registration;
      },
      addEventListener(type, fn) {
        if (!swListeners.has(type)) swListeners.set(type, []);
        swListeners.get(type).push(fn);
      },
      triggerControllerChange() {
        for (const fn of swListeners.get('controllerchange') || []) {
          fn();
        }
      },
    },
  };

  const locationObj = {
    hostname: 'copio-cards.netlify.app',
    reload() {
      reloadCount += 1;
    },
    get reloadCount() {
      return reloadCount;
    },
  };

  return { registration, navigatorObj, locationObj };
}

describe('Offline-Only Service Worker & Passive Update Flow', () => {
  let buttonEl;

  beforeEach(() => {
    buttonEl = document.createElement('button');
    buttonEl.hidden = true;
    document.body.appendChild(buttonEl);
  });

  afterEach(() => {
    buttonEl.remove();
  });

  it('keeps the update button hidden when no update is waiting', async () => {
    const { navigatorObj, locationObj } = createMockSWEnvironment({
      controller: createMockWorker('activated'),
    });

    const ctrl = await initServiceWorkerUpdate({
      buttonEl,
      navigatorObj,
      locationObj,
      isDev: false,
    });

    expect(ctrl).to.exist;
    expect(buttonEl.hidden).to.be.true;
  });

  it('shows the update button immediately when a waiting worker is already present', async () => {
    const waitingWorker = createMockWorker('installed');
    const { navigatorObj, locationObj } = createMockSWEnvironment({
      controller: createMockWorker('activated'),
      waiting: waitingWorker,
    });

    await initServiceWorkerUpdate({
      buttonEl,
      navigatorObj,
      locationObj,
      isDev: false,
    });

    expect(buttonEl.hidden).to.be.false;

    buttonEl.click();
    expect(buttonEl.disabled).to.be.true;
    expect(waitingWorker.messages).to.deep.equal([{ type: 'SKIP_WAITING' }]);
  });

  it('reveals the update button passively when a new SW finishes installing while controlled', async () => {
    const { registration, navigatorObj, locationObj } = createMockSWEnvironment({
      controller: createMockWorker('activated'),
    });

    await initServiceWorkerUpdate({
      buttonEl,
      navigatorObj,
      locationObj,
      isDev: false,
    });

    expect(buttonEl.hidden).to.be.true;

    const nextWorker = createMockWorker('installing');
    registration.triggerUpdateFound(nextWorker);
    expect(buttonEl.hidden).to.be.true;

    nextWorker.setState('installed');
    expect(buttonEl.hidden).to.be.false;

    buttonEl.click();
    expect(nextWorker.messages).to.deep.equal([{ type: 'SKIP_WAITING' }]);

    navigatorObj.serviceWorker.triggerControllerChange();
    navigatorObj.serviceWorker.triggerControllerChange();
    expect(locationObj.reloadCount).to.equal(1);
  });

  it('does not show the update button or reload on first-ever install', async () => {
    const { registration, navigatorObj, locationObj } = createMockSWEnvironment({
      controller: null,
    });

    await initServiceWorkerUpdate({
      buttonEl,
      navigatorObj,
      locationObj,
      isDev: false,
    });

    const firstWorker = createMockWorker('installing');
    registration.triggerUpdateFound(firstWorker);
    firstWorker.setState('installed');

    expect(buttonEl.hidden).to.be.true;

    navigatorObj.serviceWorker.triggerControllerChange();
    expect(locationObj.reloadCount).to.equal(0);
  });

  it('configures sw.js for cache-only fetches and manual SKIP_WAITING', async () => {
    const [swRes, cacheListRes] = await Promise.all([
      fetch('/sw.js'),
      fetch('/files-to-cache.json'),
    ]);

    expect(swRes.ok).to.be.true;
    expect(cacheListRes.ok).to.be.true;

    const swSource = await swRes.text();
    const filesToCache = await cacheListRes.json();

    expect(filesToCache).to.include('js/sw-update.js');
    expect(swSource).to.include("event.data.type === 'SKIP_WAITING'");

    const installBlock = swSource.slice(
      swSource.indexOf("addEventListener('install'"),
      swSource.indexOf("addEventListener('message'"),
    );
    expect(installBlock).to.not.include('skipWaiting');

    const fetchBlock = swSource.slice(swSource.indexOf("addEventListener('fetch'"));
    expect(fetchBlock).to.not.include('fetch(');
    expect(fetchBlock).to.include('cache.match(');
  });
});
