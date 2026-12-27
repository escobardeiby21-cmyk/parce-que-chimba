const FIRESTORE_DOC_URL =
  'https://firestore.googleapis.com/v1/projects/requenago/databases/(default)/documents/parce_que_chimba/store';

let memoryStore = {
  orders: [],
  isOpen: true,
  menuOverrides: {},
  menuUpdatedAt: 0,
  adminPin: '1234',
  adminPinUpdatedAt: 0,
  lastUpdate: new Date().toISOString()
};

async function readStoreFromCloud() {
  try {
    const res = await fetch(FIRESTORE_DOC_URL, { cache: 'no-store' });
    if (!res.ok) return null;
    const doc = await res.json();
    const rawJson = doc?.fields?.payload?.stringValue;
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === 'object') {
      memoryStore = { ...memoryStore, ...parsed };
      return memoryStore;
    }
  } catch (e) {
    console.error('Firestore read error:', e);
  }
  return null;
}

async function writeStoreToCloud(storeObj) {
  try {
    await fetch(FIRESTORE_DOC_URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          payload: { stringValue: JSON.stringify(storeObj) },
          updatedAt: { stringValue: new Date().toISOString() }
        }
      })
    });
  } catch (e) {
    console.error('Firestore write error:', e);
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    // Cargar siempre el estado persistente real desde Firestore
    await readStoreFromCloud();

    if (req.method === 'GET') {
      return res.status(200).json(memoryStore);
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const incomingOrders = Array.isArray(body?.orders)
        ? body.orders
        : (Array.isArray(body?.data?.orders) ? body.data.orders : []);

      const isOpen = typeof body?.isOpen === 'boolean'
        ? body.isOpen
        : (typeof body?.data?.isOpen === 'boolean' ? body.data.isOpen : memoryStore.isOpen);

      if (incomingOrders.length > 0) {
        const existingMap = new Map(
          (memoryStore.orders || [])
            .filter(o => o && o.id && typeof o.total === 'number' && !Number.isNaN(o.total))
            .map(o => [o.id, o])
        );
        incomingOrders.forEach(o => {
          if (o && o.id && typeof o.total === 'number' && !Number.isNaN(o.total)) {
            existingMap.set(o.id, o);
          }
        });
        memoryStore.orders = Array.from(existingMap.values());
      } else if (body?.forceReset === true) {
        memoryStore.orders = [];
      }

      memoryStore.isOpen = isOpen;

      const incomingMenu = body?.menuOverrides || body?.data?.menuOverrides;
      const incomingMenuUpdatedAt = Number(body?.menuUpdatedAt || body?.data?.menuUpdatedAt || 0);
      if (incomingMenu && typeof incomingMenu === 'object') {
        if (incomingMenuUpdatedAt >= (memoryStore.menuUpdatedAt || 0)) {
          memoryStore.menuOverrides = incomingMenu;
          memoryStore.menuUpdatedAt = incomingMenuUpdatedAt || Date.now();
        }
      }

      const incomingPin = body?.adminPin || body?.data?.adminPin;
      const incomingPinUpdatedAt = Number(body?.adminPinUpdatedAt || body?.data?.adminPinUpdatedAt || 0);
      if (incomingPin && typeof incomingPin === 'string' && incomingPinUpdatedAt >= (memoryStore.adminPinUpdatedAt || 0)) {
        memoryStore.adminPin = incomingPin;
        memoryStore.adminPinUpdatedAt = incomingPinUpdatedAt || Date.now();
      }

      memoryStore.lastUpdate = new Date().toISOString();

      await writeStoreToCloud(memoryStore);

      return res.status(200).json(memoryStore);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
