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

function safeRenderOrders(orders) {
  const container = document.getElementById("ordersContainer");
  if (!container) return;

  const activeSelect = container.querySelector("select:focus");
  if (isSelectingDriver || activeSelect) {
    pendingOrdersSnapshot = orders;
    return;
  }

  // هنا يتم رسم البطاقات كالمعتاد ثم ربط القفل
  renderOrders(orders);
  bindDriverSelectLock(container);
}