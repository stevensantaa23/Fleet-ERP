const taskStatuses = ["مطلوبة", "شغالة", "خلصت"];
const shipStatuses = ["في رحلة", "في الميناء", "في الصيانة"];

let auth = { logged_in: false, user: null, permissions: [] };
let pubState = { ships: [], items: [], requests: [] };
let panelState = { ships: [], items: [], tasks: [], revenues: [], requests: [], users: [], logs: [] };
let flashMsg = null;
let editingReq = null;

const hasPerm = p => auth.permissions.includes(p);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const table = (head, rows) =>
  `<table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
const card = (label, value) => `<div class="card"><span>${label}</span><b>${value}</b></div>`;

const reqBadge = status => {
  if (status === "تم الصرف") return `<span class="badge ok">${status}</span>`;
  if (status === "مرفوض") return `<span class="badge low">${status}</span>`;
  return `<span class="badge wait">${status}</span>`;
};

const roleBadge = role => role === "admin"
  ? `<span class="badge admin">مدير عام (Admin)</span>`
  : `<span class="badge assist">مساعد مدير (Assistant)</span>`;

const renderSidebar = () => {
  const badgeBox = document.getElementById("user-badge");
  const nav = document.getElementById("nav-links");

  if (!auth.logged_in) {
    badgeBox.innerHTML = "";
    nav.innerHTML = `
      <div class="nav-section">بوابة الموظفين والطاقم</div>
      <a href="#order">📝 طلب قطع غيار</a>
      <div class="nav-section">الإدارة والمشرفين</div>
      <a href="#login">🔐 تسجيل دخول الإدارة</a>
    `;
    return;
  }

  badgeBox.innerHTML = `
    <div class="user-card">
      <strong>${esc(auth.user.display_name)}</strong>
      <div style="margin-top:4px;">${roleBadge(auth.user.role)}</div>
    </div>
  `;

  const pendingCount = panelState.requests.filter(r => r.status === "قيد المراجعة").length;
  let links = `<div class="nav-section">لوحة التحكم</div>`;

  if (hasPerm("view_dashboard")) links += `<a href="#dashboard">📊 لوحة التحليلات</a>`;
  if (hasPerm("manage_requests")) links += `<a href="#requests">📥 طلبات الصرف ${pendingCount ? `(${pendingCount})` : ""}</a>`;
  if (hasPerm("manage_inventory")) links += `<a href="#warehouses">📦 المخازن والقطع</a>`;
  if (hasPerm("manage_fleet")) links += `<a href="#fleet">🚢 الأسطول البحري</a>`;
  if (hasPerm("manage_maintenance")) links += `<a href="#maintenance">🔧 الصيانة والمكن</a>`;

  if (hasPerm("manage_users") || hasPerm("view_logs")) {
    links += `<div class="nav-section">الأمان والصلاحيات</div>`;
    if (hasPerm("manage_users")) links += `<a href="#users">👥 الحسابات والصلاحيات</a>`;
    if (hasPerm("view_logs")) links += `<a href="#logs">📜 سجل المراقبة (Logs)</a>`;
  }

  links += `
    <div class="nav-section">روابط عامة</div>
    <a href="#order">📝 بوابة طلبات الطاقم</a>
    <button class="nav-btn logout-btn" id="logout-btn">🚪 تسجيل خروج</button>
  `;
  nav.innerHTML = links;
};

const pages = {
  // 1. بوابة الطلبات للناس (تقديم + تعديل + إلغاء بكود PIN)
  order: () => `
    <div class="page-head">
      <div>
        <h1>بوابة طلبات قطع الغيار والمستلزمات</h1>
        <p class="sub">اعمل طلبك واحفظ كود الـ PIN عشان تقدر تعدل عليه أو تلغيه قبل ما الإدارة تصرفه</p>
      </div>
    </div>
    ${flashMsg ? `<div class="alert ${flashMsg.err ? "err" : ""}">${esc(flashMsg.text)}</div>` : ""}

    ${editingReq ? `
      <div class="panel edit-panel">
        <h3>✏️ تعديل الطلب رقم #${editingReq.id} (${esc(editingReq.requester_name)})</h3>
        <form data-type="edit-user-request" data-id="${editingReq.id}">
          <select name="ship_name" required>
            ${pubState.ships.map(s => `<option value="${esc(s.name)}" ${s.name === editingReq.ship_name ? "selected" : ""}>${esc(s.name)}</option>`).join("")}
          </select>
          <select name="item_id" required>
            ${pubState.items.map(i => `<option value="${i.id}" ${i.id === editingReq.item_id ? "selected" : ""}>${esc(i.name)} — متاح: ${i.qty}</option>`).join("")}
          </select>
          <input name="qty" type="number" min="1" value="${editingReq.qty}" placeholder="الكمية" required>
          <input name="notes" value="${esc(editingReq.notes || "")}" placeholder="ملاحظات">
          <input name="pin_code" type="password" maxlength="8" placeholder="اكتب كود الـ PIN للتأكيد" required>
          <button type="submit">حفظ التعديلات ✔</button>
          <button type="button" class="btn-muted" id="cancel-edit-btn">إلغاء</button>
        </form>
      </div>
    ` : `
      <div class="panel">
        <h3>تقديم طلب جديد</h3>
        <form data-type="user-request">
          <input name="requester_name" placeholder="اسمك (مثال: م. كريم)" required>
          <select name="ship_name" required>
            ${pubState.ships.map(s => `<option value="${esc(s.name)}">${esc(s.name)} (${esc(s.status)})</option>`).join("")}
          </select>
          <select name="item_id" required>
            ${pubState.items.map(i => `<option value="${i.id}">${esc(i.name)} — متاح بالمخزن: ${i.qty}</option>`).join("")}
          </select>
          <input name="qty" type="number" min="1" placeholder="الكمية" style="width:120px;" required>
          <input name="pin_code" type="password" minlength="4" maxlength="8" placeholder="كود سري (4 أرقام)" style="width:165px;" required>
          <input name="notes" placeholder="ملاحظات إضافية (اختياري)" style="flex:1; min-width:180px;">
          <button type="submit">إرسال الطلب 🚀</button>
        </form>
      </div>
    `}

    <div class="panel">
      <h3>متابعة وتعديل الطلبات</h3>
      ${pubState.requests.length ? table(
        ["#", "مقدم الطلب", "السفينة", "الصنف", "الكمية", "ملاحظات", "الحالة", "إجراءات الطالب"],
        pubState.requests.map(r => [
          r.id,
          esc(r.requester_name),
          esc(r.ship_name),
          esc(r.item_name),
          r.qty,
          esc(r.notes || "-"),
          reqBadge(r.status),
          r.status === "قيد المراجعة"
            ? `<button class="btn-sm btn-warn" data-start-edit="${r.id}">✏️ تعديل</button>
               <button class="btn-sm btn-danger" data-cancel-req="${r.id}">🗑️ إلغاء</button>`
            : `<small style="color:var(--muted)">تمت المراجعة (${esc(r.handled_by || "-")})</small>`
        ])
      ) : `<p class="sub">مفيش طلبات متسجلة لحد دلوقتي.</p>`}
    </div>
  `,

  // 2. تسجيل الدخول
  login: () => `
    <div class="panel login-box">
      <h2>🔐 تسجيل دخول الإدارة</h2>
      <p class="sub">ادخل بحساب المدير العام أو مساعد المدير</p>
      ${flashMsg ? `<div class="alert err" style="margin-top:14px;">${esc(flashMsg.text)}</div>` : ""}
      <form data-type="login" id="login-form">
        <input name="username" id="login-user" placeholder="اسم المستخدم (admin أو assistant)" required>
        <input type="password" name="password" id="login-pass" placeholder="كلمة المرور" required>
        <button type="submit">دخول النظام</button>
      </form>
      <div class="quick-fill">
        <div class="quick-card" data-fill-user="admin" data-fill-pass="1234">
          <b>حساب المدير العام</b>
          <small>admin / 1234</small>
        </div>
        <div class="quick-card" data-fill-user="assistant" data-fill-pass="1111">
          <b>حساب مساعد المدير</b>
          <small>assistant / 1111</small>
        </div>
      </div>
    </div>
  `,

  // 3. لوحة التحليلات (Admin فقط)
  dashboard: () => {
    const lastRev = panelState.revenues.length ? panelState.revenues[panelState.revenues.length - 1] : { month: "-", amount: 0 };
    const pendingReqs = panelState.requests.filter(r => r.status === "قيد المراجعة").length;
    return `
      <div class="page-head"><h1>لوحة تحليلات الإدارة</h1></div>
      <div class="cards">
        ${card(`إيراد ${esc(lastRev.month)}`, `$${lastRev.amount}M`)}
        ${card("طلبات مستنية موافقة", pendingReqs)}
        ${card("أصناف ناقصة بالمخزن", panelState.items.filter(i => i.qty < i.min_qty).length)}
        ${card("مهام صيانة مفتوحة", panelState.tasks.filter(t => t.status !== "خلصت").length)}
      </div>
      <div class="panel"><h3>الإيرادات الشهرية (مليون $)</h3><div class="bars">
        ${panelState.revenues.map(r => `<div>$${r.amount}M<span style="height:${r.amount * 40}px"></span>${esc(r.month)}</div>`).join("")}
      </div></div>
    `;
  },

  // 4. طلبات الصرف (Admin + Assistant)
  requests: () => `
    <div class="page-head">
      <div>
        <h1>طلبات الصرف الواردة</h1>
        <p class="sub">الموافقة بتخصم الكمية أوتوماتيك من المخزن وبتسجل اسمك في سجل المراقبة</p>
      </div>
    </div>
    ${flashMsg ? `<div class="alert ${flashMsg.err ? "err" : ""}">${esc(flashMsg.text)}</div>` : ""}
    <div class="panel">
      ${panelState.requests.length ? table(
        ["#", "الاسم", "السفينة", "الصنف", "الكمية", "ملاحظات", "الحالة", "بواسطة", "إجراء"],
        panelState.requests.map(r => [
          r.id,
          esc(r.requester_name),
          esc(r.ship_name),
          esc(r.item_name),
          r.qty,
          esc(r.notes || "-"),
          reqBadge(r.status),
          esc(r.handled_by || "-"),
          r.status === "قيد المراجعة"
            ? `<button class="btn-sm btn-ok" data-req-id="${r.id}" data-action="approve">✔ صرف</button>
               <button class="btn-sm btn-danger" data-req-id="${r.id}" data-action="reject">✖ رفض</button>`
            : "-"
        ])
      ) : `<p class="sub">مفيش طلبات حالياً.</p>`}
    </div>
  `,

  // 5. المخازن (Admin + Assistant، والحذف Admin فقط)
  warehouses: () => `
    <div class="page-head">
      <div>
        <h1>المخازن وقطع الغيار</h1>
        <p class="sub">${hasPerm("delete_items") ? "صلاحية كاملة: إضافة، تعديل كميات، وحذف أصناف" : "صلاحية مساعد: إضافة وتعديل كميات فقط (الحذف مقفول للمدير)"}</p>
      </div>
    </div>
    <div class="panel"><form data-type="item">
      <input name="name" placeholder="اسم الصنف الجديد" required>
      <input name="qty" type="number" min="0" placeholder="الكمية" required>
      <input name="min" type="number" min="0" placeholder="حد الطلب" required>
      <button>+ إضافة للمخزن</button>
    </form></div>
    <div class="panel">${table(
      hasPerm("delete_items")
        ? ["الصنف", "الكمية الحالية", "حد الطلب", "الحالة", "حذف"]
        : ["الصنف", "الكمية الحالية", "حد الطلب", "الحالة"],
      panelState.items.map(i => {
        const row = [
          esc(i.name),
          `<button class="btn-qty" data-qty-id="${i.id}" data-delta="-1">-</button> <b>${i.qty}</b> <button class="btn-qty" data-qty-id="${i.id}" data-delta="1">+</button>`,
          i.min_qty,
          i.qty < i.min_qty ? '<span class="badge low">اطلب دلوقتي</span>' : '<span class="badge ok">متوفر</span>',
        ];
        if (hasPerm("delete_items")) {
          row.push(`<button class="btn-sm btn-danger" data-delete="${i.id}">حذف</button>`);
        }
        return row;
      })
    )}</div>
  `,

  // 6. الأسطول (Admin فقط)
  fleet: () => `
    <div class="page-head"><h1>إدارة الأسطول البحري</h1></div>
    ${flashMsg ? `<div class="alert ${flashMsg.err ? "err" : ""}">${esc(flashMsg.text)}</div>` : ""}
    <div class="panel"><form data-type="ship">
      <input name="name" placeholder="اسم السفينة (مثال: سفينة 09)" required>
      <select name="status">${shipStatuses.map(s => `<option>${s}</option>`).join("")}</select>
      <input name="engine_hours" type="number" min="0" placeholder="ساعات المحرك" required>
      <button>+ إضافة سفينة</button>
    </form></div>
    <div class="panel">${table(
      ["السفينة", "الحالة الحالية", "تغيير الحالة", "ساعات المحرك"],
      panelState.ships.map(s => [
        esc(s.name),
        `<span class="badge ${s.status === "في الصيانة" ? "low" : "ok"}">${esc(s.status)}</span>`,
        `<select data-ship-id="${s.id}">${shipStatuses.map(st => `<option ${st === s.status ? "selected" : ""}>${st}</option>`).join("")}</select>`,
        `${s.engine_hours.toLocaleString()} ساعة`
      ])
    )}</div>
  `,

  // 7. الصيانة (Admin + Assistant)
  maintenance: () => `
    <div class="page-head"><h1>الصيانة والمكن</h1></div>
    <div class="panel"><form data-type="task">
      <input name="title" placeholder="وصف مهمة الصيانة" required>
      <select name="ship">${panelState.ships.map(s => `<option>${esc(s.name)}</option>`).join("")}</select>
      <button>+ إضافة مهمة</button>
    </form></div>
    <div class="panel">${table(
      ["المهمة", "السفينة", "الحالة"],
      panelState.tasks.map(t => [
        esc(t.title),
        esc(t.ship),
        `<select data-task="${t.id}">${taskStatuses.map(s => `<option ${s === t.status ? "selected" : ""}>${s}</option>`).join("")}</select>`
      ])
    )}</div>
  `,

  // 8. إدارة الحسابات والصلاحيات (Admin فقط)
  users: () => `
    <div class="page-head">
      <div>
        <h1>إدارة الحسابات والصلاحيات (RBAC)</h1>
        <p class="sub">أضف مساعدين جدد، غيّر الباسوردات، أو أوقف أي حساب بضغطة زر</p>
      </div>
    </div>
    ${flashMsg ? `<div class="alert ${flashMsg.err ? "err" : ""}">${esc(flashMsg.text)}</div>` : ""}

    <div class="perm-grid">
      <div class="perm-box">
        ${roleBadge("admin")}
        <ul>
          <li>مشاهدة لوحة التحليلات والإيرادات المالية</li>
          <li>الموافقة على طلبات الصرف وإدارة المخزن وحذف الأصناف</li>
          <li>إضافة وتعديل السفن وإدارة الصيانة</li>
          <li>إنشاء حسابات المساعدين ومراقبة سجل النشاط (Logs)</li>
        </ul>
      </div>
      <div class="perm-box">
        ${roleBadge("assistant")}
        <ul>
          <li>الموافقة أو رفض طلبات صرف قطع الغيار</li>
          <li>إضافة أصناف للمخزن وتعديل الكميات (+ / -)</li>
          <li>إدارة مهام الصيانة وتحديث حالتها</li>
          <li>محجوب عنه: الإيرادات المالية، حذف الأصناف، السفن، والحسابات</li>
        </ul>
      </div>
    </div>

    <div class="panel">
      <h3>إضافة حساب جديد</h3>
      <form data-type="new-user">
        <input name="display_name" placeholder="الاسم الظاهر (مثال: م. سارة - مساعد)" required>
        <input name="username" placeholder="اسم الدخول (إنجليزي)" required>
        <input name="password" placeholder="كلمة المرور" required>
        <select name="role">
          <option value="assistant">مساعد مدير (Assistant)</option>
          <option value="admin">مدير عام (Admin)</option>
        </select>
        <button type="submit">+ إنشاء الحساب</button>
      </form>
    </div>

    <div class="panel">
      <h3>الحسابات المسجلة بالنظام</h3>
      ${table(
        ["الاسم", "اسم الدخول", "الصلاحية", "حالة الحساب", "تغيير الباسورد", "تحكم"],
        panelState.users.map(u => [
          esc(u.display_name),
          `<code>${esc(u.username)}</code>`,
          roleBadge(u.role),
          u.is_active ? `<span class="badge ok">نشط</span>` : `<span class="badge low">موقوف</span>`,
          `<button class="btn-sm btn-warn" data-reset-pass="${u.id}" data-uname="${esc(u.username)}">🔑 باسورد جديد</button>`,
          u.id === auth.user.id
            ? `<small style="color:var(--muted)">حسابك الحالي</small>`
            : `<button class="btn-sm btn-ok" data-toggle-user="${u.id}">${u.is_active ? "إيقاف" : "تفعيل"}</button>
               <button class="btn-sm btn-danger" data-del-user="${u.id}">حذف</button>`
        ])
      )}
    </div>
  `,

  // 9. سجل المراقبة (Admin فقط)
  logs: () => `
    <div class="page-head">
      <div>
        <h1>سجل المراقبة والنشاط (Audit Log)</h1>
        <p class="sub">كل حركة بيعملها المدير أو المساعد بتتسجل هنا بالوقت والتفاصيل</p>
      </div>
    </div>
    <div class="panel">
      ${panelState.logs.length ? table(
        ["الوقت", "المستخدم", "الصلاحية", "الإجراء", "التفاصيل"],
        panelState.logs.map(l => [
          `<small dir="ltr">${esc(l.created_at)}</small>`,
          esc(l.actor),
          roleBadge(l.role),
          `<b>${esc(l.action)}</b>`,
          esc(l.details)
        ])
      ) : `<p class="sub">مفيش سجلات لحد دلوقتي.</p>`}
    </div>
  `,
};

const view = document.getElementById("view");

const getDefaultHome = () => {
  if (!auth.logged_in) return "order";
  if (hasPerm("view_dashboard")) return "dashboard";
  if (hasPerm("manage_requests")) return "requests";
  return "order";
};

async function syncAll() {
  const authRes = await fetch("/api/auth/status");
  auth = await authRes.json();

  const pubRes = await fetch("/api/public");
  pubState = await pubRes.json();

  if (auth.logged_in) {
    const pRes = await fetch("/api/panel/data");
    if (pRes.ok) panelState = await pRes.json();
  }
  render();
}

function render() {
  renderSidebar();
  const routePerms = {
    dashboard: "view_dashboard",
    requests: "manage_requests",
    warehouses: "manage_inventory",
    fleet: "manage_fleet",
    maintenance: "manage_maintenance",
    users: "manage_users",
    logs: "view_logs",
  };

  let page = location.hash.slice(1) || getDefaultHome();

  if (routePerms[page]) {
    if (!auth.logged_in) page = "login";
    else if (!hasPerm(routePerms[page])) page = getDefaultHome();
  }
  if (!pages[page]) page = getDefaultHome();

  view.innerHTML = pages[page]();
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("active", a.hash === "#" + page));
  flashMsg = null;
}

view.addEventListener("submit", async e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const type = e.target.dataset.type;

  if (type === "login") {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f)
    });
    const data = await res.json();
    if (res.ok) {
      auth = { logged_in: true, user: data.user, permissions: data.permissions };
      location.hash = "#" + getDefaultHome();
      await syncAll();
    } else {
      flashMsg = { text: data.error || "خطأ في تسجيل الدخول", err: true };
      render();
    }
    return;
  }

  if (type === "user-request") {
    const res = await fetch("/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f)
    });
    const data = await res.json();
    flashMsg = res.ok
      ? { text: "تم إرسال طلبك بنجاح! احفظ كود الـ PIN لو حبيت تعدله أو تلغيه." }
      : { text: data.error || "حصلت مشكلة أثناء إرسال الطلب.", err: true };
    await syncAll();
    return;
  }

  if (type === "edit-user-request") {
    const reqId = e.target.dataset.id;
    const res = await fetch(`/api/requests/${reqId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f)
    });
    const data = await res.json();
    if (res.ok) {
      editingReq = null;
      flashMsg = { text: `تم تعديل الطلب #${reqId} بنجاح!` };
    } else {
      flashMsg = { text: data.error || "فشل التعديل", err: true };
    }
    await syncAll();
    return;
  }

  if (type === "new-user") {
    const res = await fetch("/api/panel/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f)
    });
    const data = await res.json();
    flashMsg = res.ok
      ? { text: "تم إنشاء الحساب بنجاح!" }
      : { text: data.error || "حدث خطأ", err: true };
    await syncAll();
    return;
  }

  const endpointMap = {
    item: "/api/panel/items",
    ship: "/api/panel/ships",
    task: "/api/panel/tasks",
  };
  if (endpointMap[type]) {
    const res = await fetch(endpointMap[type], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(f)
    });
    if (!res.ok) {
      const err = await res.json();
      flashMsg = { text: err.error || "غير مسموح", err: true };
    }
    await syncAll();
  }
});

view.addEventListener("click", async e => {
  const fillCard = e.target.closest("[data-fill-user]");
  if (fillCard) {
    document.getElementById("login-user").value = fillCard.dataset.fillUser;
    document.getElementById("login-pass").value = fillCard.dataset.fillPass;
    return;
  }

  // تعديل أو إلغاء طلب المستخدم
  if (e.target.dataset.startEdit !== undefined) {
    const id = Number(e.target.dataset.startEdit);
    editingReq = pubState.requests.find(r => r.id === id) || null;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  if (e.target.id === "cancel-edit-btn") {
    editingReq = null;
    render();
    return;
  }
  if (e.target.dataset.cancelReq !== undefined) {
    const id = e.target.dataset.cancelReq;
    const pin = prompt(`اكتب كود الـ PIN الخاص بالطلب #${id} لتأكيد الإلغاء:`);
    if (pin === null) return;
    const res = await fetch(`/api/requests/${id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin_code: pin })
    });
    const data = await res.json();
    if (res.ok) {
      if (editingReq && editingReq.id === Number(id)) editingReq = null;
      flashMsg = { text: `تم إلغاء وحذف الطلب #${id} بنجاح.` };
    } else {
      flashMsg = { text: data.error || "فشل إلغاء الطلب", err: true };
    }
    await syncAll();
    return;
  }

  // إجراءات الإدارة
  if (e.target.dataset.delete !== undefined) {
    await fetch(`/api/panel/items/${e.target.dataset.delete}`, { method: "DELETE" });
    await syncAll();
  }
  if (e.target.dataset.qtyId !== undefined) {
    await fetch(`/api/panel/items/${e.target.dataset.qtyId}/qty`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delta: Number(e.target.dataset.delta) })
    });
    await syncAll();
  }
  if (e.target.dataset.reqId !== undefined) {
    const res = await fetch(`/api/panel/requests/${e.target.dataset.reqId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: e.target.dataset.action })
    });
    if (!res.ok) {
      const err = await res.json();
      flashMsg = { text: err.error || "خطأ", err: true };
    } else {
      flashMsg = { text: e.target.dataset.action === "approve" ? "تم الصرف وخصم الكمية من المخزن!" : "تم رفض الطلب." };
    }
    await syncAll();
  }
  if (e.target.dataset.resetPass !== undefined) {
    const newPass = prompt(`اكتب الباسورد الجديد للحساب (${e.target.dataset.uname}):`);
    if (newPass && newPass.trim()) {
      await fetch(`/api/panel/users/${e.target.dataset.resetPass}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: newPass.trim() })
      });
      flashMsg = { text: `تم تغيير باسورد (${e.target.dataset.uname}) بنجاح!` };
      await syncAll();
    }
  }
  if (e.target.dataset.toggleUser !== undefined) {
    await fetch(`/api/panel/users/${e.target.dataset.toggleUser}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toggle_active: true })
    });
    await syncAll();
  }
  if (e.target.dataset.delUser !== undefined) {
    await fetch(`/api/panel/users/${e.target.dataset.delUser}`, { method: "DELETE" });
    await syncAll();
  }
});

view.addEventListener("change", async e => {
  if (e.target.dataset.task !== undefined) {
    await fetch(`/api/panel/tasks/${e.target.dataset.task}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: e.target.value })
    });
    await syncAll();
  }
  if (e.target.dataset.shipId !== undefined) {
    await fetch(`/api/panel/ships/${e.target.dataset.shipId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: e.target.value })
    });
    await syncAll();
  }
});

document.addEventListener("click", async e => {
  if (e.target.id === "logout-btn") {
    await fetch("/api/auth/logout", { method: "POST" });
    location.hash = "#order";
    await syncAll();
  }
});

window.addEventListener("hashchange", render);
syncAll();
