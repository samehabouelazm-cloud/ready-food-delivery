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

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getDriverLabel(driver) {
  const name = driver?.name || driver?.fullName || driver?.driverName || "كابتن بدون اسم";
  const count = typeof driver?.activeOrdersCount === "number" ? ` (${driver.activeOrdersCount})` : "";
  const status = driver?.statusText ? ` - ${driver.statusText}` : driver?.isOnline ? " (متاح)" : "";
  return `${name}${count}${status}`.trim();
}

function closeDriverPickerMenu({ rerenderIfPending = true } = {}) {
  activePickerOrderId = null;
  if (pickerMenuEl) {
    pickerMenuEl.remove();
    pickerMenuEl = null;
  }
  if (rerenderIfPending && latestOrdersCache.length) {
    renderOrders(latestOrdersCache, { force: true });
  }
}

function positionPickerMenu(inputEl, menuEl) {
  const rect = inputEl.getBoundingClientRect();
  const menuHeight = Math.min(260, menuEl.scrollHeight || 260);
  const spaceBelow = window.innerHeight - rect.bottom;
  const openAbove = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;

  menuEl.style.width = `${Math.max(rect.width, 280)}px`;
  menuEl.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 280) - 8))}px`;
  menuEl.style.top = openAbove ? `${Math.max(8, rect.top - menuHeight - 6)}px` : `${rect.bottom + 6}px`;
}

function openDriverPickerMenu(orderId, inputEl, drivers = []) {
  closeDriverPickerMenu({ rerenderIfPending: false });
  activePickerOrderId = orderId;

  const menu = document.createElement("div");
  menu.className = "driver-picker-menu";
  menu.setAttribute("role", "listbox");

  // منع أي حدث hover أو blur من إغلاق القائمة أثناء تحريك الماوس فوق الأسماء
  menu.addEventListener("mousedown", (e) => e.preventDefault());

  const queryText = (inputEl.value || "").trim().toLowerCase();
  const filtered = (Array.isArray(drivers) ? drivers : []).filter((d) => {
    if (!queryText) return true;
    const hay = `${d.name || ""} ${d.fullName || ""} ${d.phone || ""} ${d.statusText || ""}`.toLowerCase();
    return hay.includes(queryText);
  });

  if (!filtered.length) {
    menu.innerHTML = `<div class="driver-picker-item" style="cursor:default;opacity:.75;">لا يوجد كابتن مطابق للبحث</div>`;
  } else {
    filtered.forEach((driver) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "driver-picker-item";
      btn.textContent = getDriverLabel(driver);

      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const driverId = driver.id ?? driver.driverId ?? "";
        inputEl.value = driver.name || driver.fullName || "";
        inputEl.dataset.selectedDriverId = driverId;

        closeDriverPickerMenu({ rerenderIfPending: false });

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
  positionPickerMenu(inputEl, menu);
}

function renderOrders(orders = [], { force = false } = {}) {
  latestOrdersCache = Array.isArray(orders) ? orders : [];

  // لا تعِد بناء البطاقات أثناء فتح قائمة البحث حتى لا تختفي عند تحريك الماوس
  if (!force && activePickerOrderId) {
    return;
  }

  const container =
    document.getElementById("ordersContainer") ||
    document.getElementById("incomingOrdersList") ||
    document.querySelector("[data-orders-container]");

  if (!container) return;

  const drivers = Array.isArray(window.DRIVERS_LIST)
    ? window.DRIVERS_LIST
    : Array.isArray(window.drivers)
      ? window.drivers
      : [];

  if (!latestOrdersCache.length) {
    container.innerHTML = `<div class="p-6 text-center text-slate-400">لا توجد طلبات حالياً.</div>`;
    return;
  }

  container.innerHTML = latestOrdersCache
    .map((order) => {
      const orderId = String(order.id ?? order.orderId ?? "");
      const code = escapeHtml(order.orderCode || order.code || orderId);
      const customerName = escapeHtml(order.customerName || order.customer?.name || "عميل");
      const customerPhone = escapeHtml(order.customerPhone || order.phone || "");
      const area = escapeHtml(order.area || order.deliveryZone || "داخل بلطيم");
      const address = escapeHtml(order.address || "");
      const total = Number(order.total ?? order.amount ?? 0);
      const status = escapeHtml(order.status || "new");
      const assignedDriver = drivers.find(
        (d) => String(d.id ?? d.driverId) === String(order.driverId ?? order.captainId ?? "")
      );
      const selectedName = escapeHtml(assignedDriver?.name || order.driverName || "");
      const selectedId = escapeHtml(order.driverId || order.captainId || "");

      return `
        <div class="order-card rounded-2xl border border-slate-700 bg-slate-900/90 p-4 mb-3 text-slate-100" data-order-id="${escapeHtml(orderId)}">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div class="font-bold text-sky-300">طلب رقم #${code}</div>
            <span class="px-2.5 py-1 rounded-full text-xs bg-emerald-900/60 text-emerald-300">${status}</span>
          </div>

          <div class="text-sm space-y-1 text-slate-300 mb-3">
            <div>العميل: <strong class="text-white">${customerName}</strong> — ${customerPhone}</div>
            <div>نطاق التوصيل: ${area} | العنوان: ${address}</div>
            <div>الإجمالي: <strong class="text-amber-300">${total} جنيه</strong></div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="driver-picker" data-driver-picker="${escapeHtml(orderId)}">
              <input
                type="text"
                class="driver-search-input w-full rounded-xl bg-slate-800 border border-slate-600 px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-400"
                placeholder="ابحث باسم الكابتن أو رقمه..."
                value="${selectedName}"
                data-selected-driver-id="${selectedId}"
                autocomplete="off"
              />
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".order-card").forEach((card) => {
    const orderId = card.dataset.orderId;
    const input = card.querySelector(".driver-search-input");
    if (!orderId || !input) return;

    const showList = () => openDriverPickerMenu(orderId, input, drivers);

    input.addEventListener("focus", showList);
    input.addEventListener("click", (e) => {
      e.stopPropagation();
      showList();
    });
    input.addEventListener("input", showList);
  });
}

// إغلاق القائمة فقط عند النقر خارجها أو الضغط على Escape
document.addEventListener("click", (e) => {
  if (!activePickerOrderId) return;
  const clickedInsidePicker = e.target.closest?.(".driver-picker");
  const clickedInsideMenu = e.target.closest?.(".driver-picker-menu");
  if (!clickedInsidePicker && !clickedInsideMenu) {
    closeDriverPickerMenu({ rerenderIfPending: true });
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && activePickerOrderId) {
    closeDriverPickerMenu({ rerenderIfPending: true });
  }
});

window.addEventListener("scroll", () => {
  if (!activePickerOrderId || !pickerMenuEl) return;
  const input = document.querySelector(`.order-card[data-order-id="${CSS.escape(activePickerOrderId)}"] .driver-search-input`);
  if (input) positionPickerMenu(input, pickerMenuEl);
}, true);
window.renderOrders = renderOrders;