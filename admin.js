let pendingOrdersSnapshot = null;
let isSelectingDriver = false;
let latestOrdersCache = [];
let activePickerOrderId = null;
let pickerMenuEl = null;

/* ==========================================
   1) دوال التطبيع والمزامنة مع Firestore
   ========================================== */
function normalizeDriverPhone(phone = "") {
  const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
  let out = String(phone).replace(/[٠-٩]/g, (d) => arabicDigits.indexOf(d));
  out = out.replace(/\D/g, "");
  if (out.startsWith("20") && out.length === 12) out = out.slice(2);
  return out;
}

function normalizeDriverName(name = "") {
  return String(name)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}

function resolveFirestoreDb() {
  if (window.db && typeof window.db.collection === "function") return window.db;
  if (window.firestore && typeof window.firestore.collection === "function") return window.firestore;
  if (window.firebase?.firestore) return window.firebase.firestore();
  return null;
}

async function ensureAuthReady() {
  try {
    const auth = window.auth || window.firebase?.auth?.();
    if (!auth) return;
    if (!auth.currentUser && typeof auth.signInAnonymously === "function") {
      await auth.signInAnonymously();
    }
  } catch (err) {
    console.warn("Auth check warning:", err);
  }
}

async function syncDriversToFirestore(drivers = null, db = null) {
  const firestoreDb = db || resolveFirestoreDb();
  const sourceList = Array.isArray(drivers) ? drivers : getDriversCollection();
  if (!firestoreDb || !sourceList.length) return { synced: 0, skipped: 0 };

  await ensureAuthReady();

  let synced = 0;
  let skipped = 0;

  for (const raw of sourceList) {
    const phone = normalizeDriverPhone(raw?.phone || raw?.mobile || raw?.id || raw?.driverId || "");
    const name = String(raw?.name || raw?.fullName || raw?.driverName || "").trim();
    if (!phone || !name) {
      skipped += 1;
      continue;
    }

    const payload = {
      id: phone,
      driverId: phone,
      name,
      nameNormalized: normalizeDriverName(name),
      phone,
      status: raw?.status || "active",
      verified: raw?.verified !== false,
      isOnline: Boolean(raw?.isOnline),
      activeOrdersCount: Number(raw?.activeOrdersCount || 0),
      updatedAt: new Date().toISOString()
    };

    await firestoreDb.collection("drivers").doc(phone).set(payload, { merge: true });
    synced += 1;
  }

  return { synced, skipped };
}

async function hydrateDriversFromFirestore(db = null) {
  const firestoreDb = db || resolveFirestoreDb();
  if (!firestoreDb) return getDriversCollection();

  await ensureAuthReady();
  const snap = await firestoreDb.collection("drivers").get();
  const list = snap.docs.map((doc) => {
    const data = doc.data() || {};
    const phone = normalizeDriverPhone(data.phone || doc.id);
    const name = String(data.name || data.fullName || data.driverName || "").trim();
    return {
      ...data,
      id: phone,
      driverId: phone,
      name,
      nameNormalized: data.nameNormalized || normalizeDriverName(name),
      phone
    };
  });

  window.DRIVERS_LIST = list;
  window.drivers = list;

  if (latestOrdersCache.length) {
    renderOrders(latestOrdersCache, { force: true });
  }
  return list;
}

/* ==========================================
   2) إدارة قائمة الكباتن والبحث والاختيار
   ========================================== */
function getDriversCollection() {
  if (Array.isArray(window.DRIVERS_LIST)) return window.DRIVERS_LIST;
  if (Array.isArray(window.drivers)) return window.drivers;
  return [];
}

function escapeAdminHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDriverOption(driver) {
  const name = driver?.name || driver?.fullName || driver?.driverName || "كابتن بدون اسم";
  const count = typeof driver?.activeOrdersCount === "number" ? ` (${driver.activeOrdersCount})` : "";
  const status = driver?.statusText ? ` - ${driver.statusText}` : driver?.isOnline ? " (متاح)" : "";
  return `${name}${count}${status}`.trim();
}

function bindDriverSelectLock(container) {
  container.querySelectorAll("select[data-driver-select]").forEach((sel) => {
    sel.addEventListener("focus", () => {
      isSelectingDriver = true;
    });
    sel.addEventListener("mousedown", () => {
      isSelectingDriver = true;
    });
    sel.addEventListener("change", async (e) => {
      isSelectingDriver = false;
      const orderId = e.target.dataset.orderId;
      const driverId = normalizeDriverPhone(e.target.value) || e.target.value;
      if (!orderId || !driverId) return;
      if (typeof window.assignDriverToOrder === "function") {
        await window.assignDriverToOrder(orderId, driverId);
      }
      if (pendingOrdersSnapshot) {
        const snap = pendingOrdersSnapshot;
        pendingOrdersSnapshot = null;
        renderOrders(snap);
      }
    });
    sel.addEventListener("blur", () => {
      setTimeout(() => {
        const stillFocused =
          container.contains(document.activeElement) && document.activeElement.tagName === "SELECT";
        if (!stillFocused) {
          isSelectingDriver = false;
          if (pendingOrdersSnapshot) {
            const snap = pendingOrdersSnapshot;
            pendingOrdersSnapshot = null;
            renderOrders(snap);
          }
        }
      }, 200);
    });
  });
}

function closeDriverPickerMenu({ flushCache = true } = {}) {
  activePickerOrderId = null;
  if (pickerMenuEl) {
    pickerMenuEl.remove();
    pickerMenuEl = null;
  }
  if (flushCache && latestOrdersCache.length) {
    renderOrders(latestOrdersCache, { force: true });
  }
}

function positionDriverPickerMenu(inputEl, menuEl) {
  const rect = inputEl.getBoundingClientRect();
  const width = Math.max(rect.width, 280);
  const height = Math.min(260, menuEl.scrollHeight || 260);
  const openAbove = window.innerHeight - rect.bottom < height + 12 && rect.top > height + 12;

  menuEl.style.width = `${width}px`;
  menuEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
  menuEl.style.top = openAbove ? `${Math.max(8, rect.top - height - 6)}px` : `${rect.bottom + 6}px`;
}

function openDriverPickerMenu(orderId, inputEl) {
  closeDriverPickerMenu({ flushCache: false });
  activePickerOrderId = String(orderId);

  const menu = document.createElement("div");
  menu.className = "driver-picker-menu";
  menu.setAttribute("role", "listbox");
  menu.addEventListener("mousedown", (e) => e.preventDefault());

  const queryRaw = (inputEl.value || "").trim().toLowerCase();
  const queryName = normalizeDriverName(queryRaw);
  const queryPhone = normalizeDriverPhone(queryRaw);

  const drivers = getDriversCollection().filter((d) => {
    if (!queryRaw) return true;
    const rawHaystack = `${d.name || ""} ${d.fullName || ""} ${d.phone || ""} ${d.statusText || ""}`.toLowerCase();
    const normName = normalizeDriverName(d.name || d.fullName || "");
    const normPhone = normalizeDriverPhone(d.phone || d.id || "");
    return (
      rawHaystack.includes(queryRaw) ||
      (queryName && normName.includes(queryName)) ||
      (queryPhone && normPhone.includes(queryPhone))
    );
  });

  if (!drivers.length) {
    menu.innerHTML = `<div class="driver-picker-item" style="cursor:default;opacity:.75;">لا يوجد كابتن مطابق</div>`;
  } else {
    drivers.forEach((driver) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "driver-picker-item";
      btn.textContent = formatDriverOption(driver);
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const driverId = normalizeDriverPhone(driver.phone || driver.id || driver.driverId || "");
        const driverName = driver.name || driver.fullName || "";
        inputEl.value = driverName;
        inputEl.dataset.selectedDriverId = driverId;
        closeDriverPickerMenu({ flushCache: false });

        if (typeof window.assignDriverToOrder === "function") {
          await window.assignDriverToOrder(orderId, driverId, driver);
        }
        renderOrders(latestOrdersCache, { force: true });
      });
      menu.appendChild(btn);
    });
  }

  document.body.appendChild(menu);
  pickerMenuEl = menu;
  positionDriverPickerMenu(inputEl, menu);
}

/* ==========================================
   3) عرض الطلبات وتحديث المؤقتات
   ========================================== */
function updateOrderStageTimers(orders = []) {
  orders.forEach((order) => {
    const orderId = String(order.id ?? order.orderId ?? "");
    const el = document.querySelector(`[data-order-timer="${CSS.escape(orderId)}"]`);
    if (el && order.stageElapsedText) {
      el.textContent = order.stageElapsedText;
    }
  });
}

function renderOrders(orders = [], { force = false } = {}) {
  latestOrdersCache = Array.isArray(orders) ? orders : [];
  if (!force && (activePickerOrderId || isSelectingDriver)) {
    pendingOrdersSnapshot = latestOrdersCache;
    return;
  }

  const container =
    document.getElementById("ordersContainer") ||
    document.getElementById("incomingOrdersList") ||
    document.querySelector("[data-orders-container]");
  if (!container) return;

  const drivers = getDriversCollection();
  if (!latestOrdersCache.length) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400">لا توجد طلبات حالياً.</div>`;
    return;
  }

  container.innerHTML = latestOrdersCache
    .map((order) => {
      const orderId = String(order.id ?? order.orderId ?? "");
      const rawOrderDriverId = String(order.driverId ?? order.captainId ?? "");
      const normOrderDriverId = normalizeDriverPhone(rawOrderDriverId) || rawOrderDriverId;

      const assigned = drivers.find((d) => {
        const dId = normalizeDriverPhone(d.phone || d.id || d.driverId || "");
        return dId === normOrderDriverId || String(d.id ?? d.driverId) === rawOrderDriverId;
      });

      const selectedName = escapeAdminHtml(assigned?.name || order.driverName || "");
      const selectedId = escapeAdminHtml(normOrderDriverId);

      return `
        <div class="order-card rounded-2xl border border-slate-700 bg-slate-900/90 p-4 mb-3 text-slate-100" data-order-id="${escapeAdminHtml(orderId)}">
          <div class="flex items-center justify-between gap-2 mb-2">
            <div class="font-bold text-sky-300">طلب رقم #${escapeAdminHtml(order.orderCode || order.code || orderId)}</div>
            <span class="text-xs text-amber-300" data-order-timer="${escapeAdminHtml(orderId)}">${escapeAdminHtml(order.stageElapsedText || "")}</span>
          </div>
          <div class="driver-picker" data-driver-picker="${escapeAdminHtml(orderId)}">
            <input
              type="text"
              class="driver-search-input w-full rounded-xl bg-slate-800 border border-slate-600 px-3 py-2 text-sm text-white"
              placeholder="ابحث باسم الكابتن أو رقمه..."
              value="${selectedName}"
              data-selected-driver-id="${selectedId}"
              autocomplete="off"
            />
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".order-card").forEach((card) => {
    const orderId = card.dataset.orderId;
    const input = card.querySelector(".driver-search-input");
    if (!orderId || !input) return;
    const open = () => openDriverPickerMenu(orderId, input);
    input.addEventListener("focus", open);
    input.addEventListener("click", (e) => {
      e.stopPropagation();
      open();
    });
    input.addEventListener("input", open);
  });

  bindDriverSelectLock(container);
}

/* ==========================================
   4) التصدير العالمي وأحداث الصفحة
   ========================================== */
window.normalizeDriverPhone = normalizeDriverPhone;
window.normalizeDriverName = normalizeDriverName;
window.syncDriversToFirestore = syncDriversToFirestore;
window.hydrateDriversFromFirestore = hydrateDriversFromFirestore;
window.renderOrders = renderOrders;
window.updateOrderStageTimers = updateOrderStageTimers;

document.addEventListener("click", (e) => {
  if (!activePickerOrderId) return;
  if (!e.target.closest?.(".driver-picker") && !e.target.closest?.(".driver-picker-menu")) {
    closeDriverPickerMenu({ flushCache: true });
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && activePickerOrderId) {
    closeDriverPickerMenu({ flushCache: true });
  }
});

window.addEventListener(
  "scroll",
  () => {
    if (!activePickerOrderId || !pickerMenuEl) return;
    const input = document.querySelector(
      `.order-card[data-order-id="${CSS.escape(activePickerOrderId)}"] .driver-search-input`
    );
    if (input) positionDriverPickerMenu(input, pickerMenuEl);
  },
  true
);