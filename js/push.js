const PUSH_SERVER = "https://tawqee-push.hashemrjp99.workers.dev";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

function getAppConfig() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const val = localStorage.getItem(localStorage.key(i));
      if (val && val.includes("workDays")) {
        const parsed = JSON.parse(val);
        if (parsed.config) return parsed.config;
        return parsed;
      }
    }
  } catch (e) {}
  return { refDate: "2026-12-26", workDays: 1, restDays: 2, startTime: "09:00", endTime: "22:00" };
}

async function enablePushNotifications(statusEl) {
  try {
    if (!("Notification" in window) || !("PushManager" in window)) {
      statusEl.textContent = "افتح التطبيق من أيقونة الشاشة الرئيسية أولاً لتفعيل الإشعارات.";
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      statusEl.textContent = "تم رفض إذن الإشعارات من إعدادات الآيفون.";
      return;
    }
    statusEl.textContent = "جاري الربط مع خادم الإشعارات...";
    const reg = await navigator.serviceWorker.ready;
    const keyRes = await fetch(`${PUSH_SERVER}/vapid-public-key`);
    const { publicKey } = await keyRes.json();

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    });

    await fetch(`${PUSH_SERVER}/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub, config: getAppConfig() })
    });
    statusEl.textContent = "✅ تم تفعيل إشعارات التطبيق وربط جدولك بنجاح!";
  } catch (err) {
    statusEl.textContent = "❌ تعذر التفعيل: " + err.message;
  }
}

async function sendTestPush(statusEl) {
  statusEl.textContent = "جاري إرسال إشعار تجريبي...";
  try {
    const res = await fetch(`${PUSH_SERVER}/test-push`, { method: "POST" });
    const data = await res.json();
    statusEl.textContent = data.ok ? "✅ تم الإرسال! سيصلك الإشعار خلال ثوانٍ." : "❌ فعّل الإشعارات أولاً.";
  } catch (err) {
    statusEl.textContent = "❌ فشل الاتصال بالخادم.";
  }
}

window.addEventListener("load", () => {
  const box = document.createElement("div");
  box.style.cssText = "margin:16px;padding:14px;border-radius:14px;background:#162235;border:1px solid #2a3f5f;text-align:center;font-family:inherit;color:#fff;";
  box.innerHTML = `
    <div style="font-weight:700;margin-bottom:8px;">🔔 إشعارات التطبيق المباشرة</div>
    <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
      <button id="btnEnablePush" style="padding:10px 14px;border:none;border-radius:10px;background:#38bdf8;color:#061320;font-weight:700;cursor:pointer;">تفعيل الإشعارات</button>
      <button id="btnTestPush" style="padding:10px 14px;border:none;border-radius:10px;background:#334155;color:#fff;font-weight:700;cursor:pointer;">إشعار تجريبي</button>
    </div>
    <div id="pushStatus" style="margin-top:8px;font-size:13px;color:#94a3b8;"></div>
  `;
  const target = document.querySelector("#settings, [data-tab='settings'], main") || document.body;
  target.appendChild(box);
  const statusEl = box.querySelector("#pushStatus");
  box.querySelector("#btnEnablePush").onclick = () => enablePushNotifications(statusEl);
  box.querySelector("#btnTestPush").onclick = () => sendTestPush(statusEl);
});
