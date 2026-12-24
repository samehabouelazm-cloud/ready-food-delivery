let pendingOrdersSnapshot = null;
let isSelectingDriver = false;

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
      const driverId = e.target.value;
      if (!orderId || !driverId) return;
      await assignDriverToOrder(orderId, driverId);
      if (pendingOrdersSnapshot) {
        const snap = pendingOrdersSnapshot;
        pendingOrdersSnapshot = null;
        renderOrders(snap);
      }
    });
    sel.addEventListener("blur", () => {
      setTimeout(() => {
        const stillFocused = container.contains(document.activeElement) && document.activeElement.tagName === "SELECT";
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

let latestOrdersCache = [];
let activePickerOrderId = null;
let pickerMenuEl = null;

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
  const openAbove = (window.innerHeight - rect.bottom) < height + 12 && rect.top > height + 12;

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

  const query = (inputEl.value || "").trim().toLowerCase();
  const drivers = getDriversCollection().filter((d) => {
    if (!query) return true;
    const haystack = `${d.name || ""} ${d.fullName || ""} ${d.phone || ""} ${d.statusText || ""}`.toLowerCase();
    return haystack.includes(query);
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
        const driverId = String(driver.id ?? driver.driverId ?? "");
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
  if (!force && activePickerOrderId) return;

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
      const assigned = drivers.find(
        (d) => String(d.id ?? d.driverId) === String(order.driverId ?? order.captainId ?? "")
      );
      const selectedName = escapeAdminHtml(assigned?.name || order.driverName || "");
      const selectedId = escapeAdminHtml(order.driverId || order.captainId || "");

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
}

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

window.addEventListener("scroll", () => {
  if (!activePickerOrderId || !pickerMenuEl) return;
  const input = document.querySelector(
    `.order-card[data-order-id="${CSS.escape(activePickerOrderId)}"] .driver-search-input`
  );
  if (input) positionDriverPickerMenu(input, pickerMenuEl);
}, true);