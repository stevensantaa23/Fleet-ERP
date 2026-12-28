import sqlite3
from functools import wraps
from flask import Flask, jsonify, request, send_from_directory, session

app = Flask(__name__, static_folder="static")
app.secret_key = "fleet_erp_rbac_final_secret_key"
DB_FILE = "fleet_erp.db"

ROLE_PERMISSIONS = {
    "admin": [
        "view_dashboard",
        "manage_requests",
        "manage_inventory",
        "delete_items",
        "manage_fleet",
        "manage_maintenance",
        "manage_users",
        "view_logs",
    ],
    "assistant": [
        "manage_requests",
        "manage_inventory",
        "manage_maintenance",
    ],
}

def get_db():
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def log_action(conn, actor, role, action, details):
    conn.execute(
        "INSERT INTO audit_logs (actor, role, action, details) VALUES (?, ?, ?, ?)",
        (actor, role, action, details),
    )

def init_db():
    conn = get_db()
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password TEXT NOT NULL,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('admin', 'assistant')),
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor TEXT NOT NULL,
            role TEXT NOT NULL,
            action TEXT NOT NULL,
            details TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS ships (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL,
            engine_hours INTEGER NOT NULL CHECK(engine_hours >= 0)
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            qty INTEGER NOT NULL CHECK(qty >= 0),
            min_qty INTEGER NOT NULL CHECK(min_qty >= 0)
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            ship TEXT NOT NULL,
            status TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS revenues (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            month TEXT NOT NULL,
            amount REAL NOT NULL
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requester_name TEXT NOT NULL,
            ship_name TEXT NOT NULL,
            item_id INTEGER,
            item_name TEXT NOT NULL,
            qty INTEGER NOT NULL CHECK(qty > 0),
            notes TEXT,
            pin_code TEXT NOT NULL DEFAULT '0000',
            status TEXT NOT NULL DEFAULT 'قيد المراجعة',
            handled_by TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE SET NULL
        )
    """)

    if cur.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO users (username, password, display_name, role, is_active) VALUES (?, ?, ?, ?, 1)",
            [
                ("admin", "1234", "المدير العام (Admin)", "admin"),
                ("assistant", "1111", "مساعد المدير (Assistant)", "assistant"),
            ],
        )

    if cur.execute("SELECT COUNT(*) FROM ships").fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO ships (name, status, engine_hours) VALUES (?, ?, ?)",
            [
                ("سفينة 01", "في رحلة", 4120),
                ("سفينة 03", "في الصيانة", 6875),
                ("سفينة 07", "في الميناء", 2940),
            ],
        )

    if cur.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO items (name, qty, min_qty) VALUES (?, ?, ?)",
            [
                ("فلتر زيت", 8, 20),
                ("مفارش سرير", 640, 200),
                ("طلمبة مياه", 5, 4),
            ],
        )

    if cur.execute("SELECT COUNT(*) FROM tasks").fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO tasks (title, ship, status) VALUES (?, ?, ?)",
            [
                ("تغيير فلاتر المولد", "سفينة 01", "مطلوبة"),
                ("إصلاح طلمبة التبريد", "سفينة 03", "شغالة"),
            ],
        )

    if cur.execute("SELECT COUNT(*) FROM revenues").fetchone()[0] == 0:
        cur.executemany(
            "INSERT INTO revenues (month, amount) VALUES (?, ?)",
            [
                ("يوليو", 2.9),
                ("أغسطس", 3.4),
                ("سبتمبر", 3.1),
                ("أكتوبر", 3.9),
                ("نوفمبر", 3.6),
                ("ديسمبر", 4.2),
            ],
        )

    if cur.execute("SELECT COUNT(*) FROM requests").fetchone()[0] == 0:
        cur.execute(
            "INSERT INTO requests (requester_name, ship_name, item_id, item_name, qty, notes, pin_code, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            ("م. أحمد علي", "سفينة 01", 1, "فلتر زيت", 2, "مطلوب قبل الرحلة الجاية (كود التجربة: 1234)", "1234", "قيد المراجعة"),
        )

    conn.commit()
    conn.close()

def require_perm(perm):
    def decorator(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            user = session.get("user")
            if not user:
                return jsonify({"error": "يجب تسجيل الدخول أولاً"}), 401
            perms = ROLE_PERMISSIONS.get(user.get("role"), [])
            if perm not in perms:
                return jsonify({"error": "ليس لديك صلاحية لتنفيذ هذا الإجراء"}), 403
            return f(*args, **kwargs)
        return wrapper
    return decorator

@app.route("/")
def index():
    return send_from_directory("static", "index.html")

@app.route("/<path:path>")
def static_files(path):
    return send_from_directory("static", path)

# --- Auth ---
@app.route("/api/auth/status", methods=["GET"])
def auth_status():
    user = session.get("user")
    if not user:
        return jsonify({"logged_in": False, "user": None, "permissions": []})
    perms = ROLE_PERMISSIONS.get(user["role"], [])
    return jsonify({"logged_in": True, "user": user, "permissions": perms})

@app.route("/api/auth/login", methods=["POST"])
def login():
    body = request.json or {}
    username = (body.get("username") or "").strip().lower()
    password = body.get("password") or ""
    conn = get_db()
    row = conn.execute(
        "SELECT id, username, display_name, role, is_active FROM users WHERE LOWER(username) = ? AND password = ?",
        (username, password),
    ).fetchone()
    if not row:
        conn.close()
        return jsonify({"error": "اسم المستخدم أو الباسورد غير صحيح!"}), 401
    if not row["is_active"]:
        conn.close()
        return jsonify({"error": "هذا الحساب موقوف حالياً من الإدارة!"}), 403

    user_data = {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "role": row["role"],
    }
    session["user"] = user_data
    log_action(conn, row["display_name"], row["role"], "تسجيل دخول", f"دخول الحساب ({row['username']})")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok", "user": user_data, "permissions": ROLE_PERMISSIONS[row["role"]]})

@app.route("/api/auth/logout", methods=["POST"])
def logout():
    user = session.pop("user", None)
    if user:
        conn = get_db()
        log_action(conn, user["display_name"], user["role"], "تسجيل خروج", f"خروج الحساب ({user['username']})")
        conn.commit()
        conn.close()
    return jsonify({"status": "ok"})

# --- Public Portal (Create / Edit / Cancel Requests) ---
@app.route("/api/public", methods=["GET"])
def get_public_data():
    conn = get_db()
    ships = [dict(r) for r in conn.execute("SELECT id, name, status FROM ships").fetchall()]
    items = [dict(r) for r in conn.execute("SELECT id, name, qty FROM items").fetchall()]
    # Never expose pin_code in public API response
    requests_list = [
        dict(r) for r in conn.execute(
            "SELECT id, requester_name, ship_name, item_id, item_name, qty, notes, status, handled_by, created_at FROM requests ORDER BY id DESC"
        ).fetchall()
    ]
    conn.close()
    return jsonify({"ships": ships, "items": items, "requests": requests_list})

@app.route("/api/requests", methods=["POST"])
def create_request():
    body = request.json or {}
    pin_code = (body.get("pin_code") or "").strip()
    if len(pin_code) < 4:
        return jsonify({"error": "يرجى إدخال كود سري من 4 أرقام لحماية طلبك"}), 400

    conn = get_db()
    cur = conn.cursor()
    item_row = cur.execute("SELECT id, name FROM items WHERE id = ?", (int(body["item_id"]),)).fetchone()
    if not item_row:
        conn.close()
        return jsonify({"error": "الصنف غير موجود"}), 400
    cur.execute(
        "INSERT INTO requests (requester_name, ship_name, item_id, item_name, qty, notes, pin_code) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (body["requester_name"], body["ship_name"], item_row["id"], item_row["name"], int(body["qty"]), body.get("notes", ""), pin_code),
    )
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"}), 201

@app.route("/api/requests/<int:req_id>", methods=["PUT"])
def edit_user_request(req_id):
    body = request.json or {}
    pin_code = (body.get("pin_code") or "").strip()
    conn = get_db()
    cur = conn.cursor()
    req = cur.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
    if not req:
        conn.close()
        return jsonify({"error": "الطلب غير موجود"}), 404
    if req["status"] != "قيد المراجعة":
        conn.close()
        return jsonify({"error": "لا يمكن تعديل الطلب بعد مراجعته من الإدارة!"}), 400
    if req["pin_code"] != pin_code:
        conn.close()
        return jsonify({"error": "كود التعديل (PIN) غير صحيح!"}), 403

    item_row = cur.execute("SELECT id, name FROM items WHERE id = ?", (int(body["item_id"]),)).fetchone()
    if not item_row:
        conn.close()
        return jsonify({"error": "الصنف غير موجود"}), 400

    cur.execute(
        "UPDATE requests SET ship_name = ?, item_id = ?, item_name = ?, qty = ?, notes = ? WHERE id = ?",
        (body["ship_name"], item_row["id"], item_row["name"], int(body["qty"]), body.get("notes", ""), req_id),
    )
    conn.commit()
    conn.close()
    return jsonify({"status": "updated"})

@app.route("/api/requests/<int:req_id>", methods=["DELETE"])
def cancel_user_request(req_id):
    body = request.json or {}
    pin_code = (body.get("pin_code") or "").strip()
    conn = get_db()
    cur = conn.cursor()
    req = cur.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
    if not req:
        conn.close()
        return jsonify({"error": "الطلب غير موجود"}), 404
    if req["status"] != "قيد المراجعة":
        conn.close()
        return jsonify({"error": "لا يمكن إلغاء الطلب بعد مراجعته من الإدارة!"}), 400
    if req["pin_code"] != pin_code:
        conn.close()
        return jsonify({"error": "كود الإلغاء (PIN) غير صحيح!"}), 403

    cur.execute("DELETE FROM requests WHERE id = ?", (req_id,))
    conn.commit()
    conn.close()
    return jsonify({"status": "cancelled"})

# --- Staff / Admin Panel Data ---
@app.route("/api/panel/data", methods=["GET"])
def get_panel_data():
    user = session.get("user")
    if not user:
        return jsonify({"error": "غير مصرح"}), 401
    perms = ROLE_PERMISSIONS.get(user["role"], [])
    conn = get_db()

    data = {
        "ships": [dict(r) for r in conn.execute("SELECT * FROM ships").fetchall()],
        "items": [dict(r) for r in conn.execute("SELECT * FROM items").fetchall()],
        "tasks": [dict(r) for r in conn.execute("SELECT * FROM tasks ORDER BY id DESC").fetchall()],
        "requests": [dict(r) for r in conn.execute("SELECT * FROM requests ORDER BY id DESC").fetchall()],
        "revenues": [],
        "users": [],
        "logs": [],
    }

    if "view_dashboard" in perms:
        data["revenues"] = [dict(r) for r in conn.execute("SELECT * FROM revenues").fetchall()]
    if "manage_users" in perms:
        data["users"] = [
            dict(r) for r in conn.execute("SELECT id, username, display_name, role, is_active, created_at FROM users ORDER BY id ASC").fetchall()
        ]
    if "view_logs" in perms:
        data["logs"] = [
            dict(r) for r in conn.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 40").fetchall()
        ]

    conn.close()
    return jsonify(data)

# --- Requests Approval (Admin & Assistant) ---
@app.route("/api/panel/requests/<int:req_id>", methods=["PUT"])
@require_perm("manage_requests")
def handle_request(req_id):
    user = session["user"]
    action = (request.json or {}).get("action")
    conn = get_db()
    cur = conn.cursor()
    req = cur.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
    if not req:
        conn.close()
        return jsonify({"error": "الطلب غير موجود"}), 404

    if action == "approve" and req["status"] == "قيد المراجعة":
        if req["item_id"]:
            item = cur.execute("SELECT qty FROM items WHERE id = ?", (req["item_id"],)).fetchone()
            if not item or item["qty"] < req["qty"]:
                conn.close()
                return jsonify({"error": "الكمية في المخزن لا تكفي لصرف الطلب!"}), 400
            cur.execute("UPDATE items SET qty = qty - ? WHERE id = ?", (req["qty"], req["item_id"]))
        cur.execute(
            "UPDATE requests SET status = 'تم الصرف', handled_by = ? WHERE id = ?",
            (user["display_name"], req_id),
        )
        log_action(conn, user["display_name"], user["role"], "صرف طلب", f"الموافقة على طلب #{req_id} ({req['item_name']} × {req['qty']}) لـ {req['ship_name']}")
    elif action == "reject" and req["status"] == "قيد المراجعة":
        cur.execute(
            "UPDATE requests SET status = 'مرفوض', handled_by = ? WHERE id = ?",
            (user["display_name"], req_id),
        )
        log_action(conn, user["display_name"], user["role"], "رفض طلب", f"رفض طلب #{req_id} ({req['item_name']} × {req['qty']})")

    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})

# --- Inventory (Admin & Assistant, Delete = Admin Only) ---
@app.route("/api/panel/items", methods=["POST"])
@require_perm("manage_inventory")
def add_item():
    user = session["user"]
    body = request.json
    conn = get_db()
    conn.execute(
        "INSERT INTO items (name, qty, min_qty) VALUES (?, ?, ?)",
        (body["name"], int(body["qty"]), int(body["min"])),
    )
    log_action(conn, user["display_name"], user["role"], "إضافة صنف", f"إضافة ({body['name']}) بكمية {body['qty']}")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"}), 201

@app.route("/api/panel/items/<int:item_id>/qty", methods=["PUT"])
@require_perm("manage_inventory")
def adjust_item_qty(item_id):
    user = session["user"]
    delta = int(request.json.get("delta", 0))
    conn = get_db()
    item = conn.execute("SELECT name, qty FROM items WHERE id = ?", (item_id,)).fetchone()
    if item:
        new_qty = max(0, item["qty"] + delta)
        conn.execute("UPDATE items SET qty = ? WHERE id = ?", (new_qty, item_id))
        sign = f"+{delta}" if delta > 0 else str(delta)
        log_action(conn, user["display_name"], user["role"], "تعديل كمية", f"تعديل ({item['name']}) بمقدار {sign} لتصبح {new_qty}")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})

@app.route("/api/panel/items/<int:item_id>", methods=["DELETE"])
@require_perm("delete_items")
def delete_item(item_id):
    user = session["user"]
    conn = get_db()
    item = conn.execute("SELECT name FROM items WHERE id = ?", (item_id,)).fetchone()
    conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
    if item:
        log_action(conn, user["display_name"], user["role"], "حذف صنف", f"حذف الصنف ({item['name']}) نهائياً من المخزن")
    conn.commit()
    conn.close()
    return jsonify({"status": "deleted"})

# --- Fleet (Admin Only) ---
@app.route("/api/panel/ships", methods=["POST"])
@require_perm("manage_fleet")
def add_ship():
    user = session["user"]
    body = request.json
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO ships (name, status, engine_hours) VALUES (?, ?, ?)",
            (body["name"], body["status"], int(body["engine_hours"])),
        )
        log_action(conn, user["display_name"], user["role"], "إضافة سفينة", f"إضافة ({body['name']}) بحالة {body['status']}")
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"error": "اسم السفينة موجود بالفعل"}), 400
    conn.close()
    return jsonify({"status": "ok"}), 201

@app.route("/api/panel/ships/<int:ship_id>", methods=["PUT"])
@require_perm("manage_fleet")
def update_ship(ship_id):
    user = session["user"]
    body = request.json
    conn = get_db()
    ship = conn.execute("SELECT name FROM ships WHERE id = ?", (ship_id,)).fetchone()
    conn.execute("UPDATE ships SET status = ? WHERE id = ?", (body["status"], ship_id))
    if ship:
        log_action(conn, user["display_name"], user["role"], "تحديث سفينة", f"تغيير حالة ({ship['name']}) إلى {body['status']}")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})

# --- Maintenance (Admin & Assistant) ---
@app.route("/api/panel/tasks", methods=["POST"])
@require_perm("manage_maintenance")
def add_task():
    user = session["user"]
    body = request.json
    conn = get_db()
    conn.execute(
        "INSERT INTO tasks (title, ship, status) VALUES (?, ?, ?)",
        (body["title"], body["ship"], "مطلوبة"),
    )
    log_action(conn, user["display_name"], user["role"], "مهمة صيانة", f"إضافة مهمة ({body['title']}) لـ {body['ship']}")
    conn.commit()
    conn.close()
    return jsonify({"status": "ok"}), 201

@app.route("/api/panel/tasks/<int:task_id>", methods=["PUT"])
@require_perm("manage_maintenance")
def update_task(task_id):
    user = session["user"]
    body = request.json
    conn = get_db()
    task = conn.execute("SELECT title FROM tasks WHERE id = ?", (task_id,)).fetchone()
    conn.execute("UPDATE tasks SET status = ? WHERE id = ?", (body["status"], task_id))
    if task:
        log_action(conn, user["display_name"], user["role"], "تحديث صيانة", f"تغيير حالة ({task['title']}) إلى {body['status']}")
    conn.commit()
    conn.close()
    return jsonify({"status": "updated"})

# --- Users & Roles Management (Admin Only) ---
@app.route("/api/panel/users", methods=["POST"])
@require_perm("manage_users")
def create_user():
    admin_user = session["user"]
    body = request.json or {}
    username = (body.get("username") or "").strip().lower()
    password = (body.get("password") or "").strip()
    display_name = (body.get("display_name") or "").strip()
    role = body.get("role") if body.get("role") in ("admin", "assistant") else "assistant"

    if not username or not password or not display_name:
        return jsonify({"error": "يرجى ملء جميع الحقول"}), 400

    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO users (username, password, display_name, role, is_active) VALUES (?, ?, ?, ?, 1)",
            (username, password, display_name, role),
        )
        log_action(conn, admin_user["display_name"], admin_user["role"], "إضافة حساب", f"إنشاء حساب ({display_name}) بصلاحية {role}")
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"error": "اسم المستخدم مستخدم بالفعل!"}), 400
    conn.close()
    return jsonify({"status": "ok"}), 201

@app.route("/api/panel/users/<int:uid>", methods=["PUT"])
@require_perm("manage_users")
def update_user(uid):
    admin_user = session["user"]
    body = request.json or {}
    conn = get_db()
    target = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if not target:
        conn.close()
        return jsonify({"error": "الحساب غير موجود"}), 404

    if "password" in body and body["password"].strip():
        conn.execute("UPDATE users SET password = ? WHERE id = ?", (body["password"].strip(), uid))
        log_action(conn, admin_user["display_name"], admin_user["role"], "تغيير باسورد", f"تغيير كلمة مرور الحساب ({target['username']})")

    if "toggle_active" in body:
        if target["id"] == admin_user["id"]:
            conn.close()
            return jsonify({"error": "لا يمكنك إيقاف حسابك الشخصي!"}), 400
        new_state = 0 if target["is_active"] else 1
        conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (new_state, uid))
        state_txt = "تفعيل" if new_state else "إيقاف"
        log_action(conn, admin_user["display_name"], admin_user["role"], f"{state_txt} حساب", f"{state_txt} حساب ({target['username']})")

    conn.commit()
    conn.close()
    return jsonify({"status": "ok"})

@app.route("/api/panel/users/<int:uid>", methods=["DELETE"])
@require_perm("manage_users")
def delete_user(uid):
    admin_user = session["user"]
    if uid == admin_user["id"]:
        return jsonify({"error": "لا يمكنك حذف حسابك الشخصي!"}), 400
    conn = get_db()
    target = conn.execute("SELECT username FROM users WHERE id = ?", (uid,)).fetchone()
    conn.execute("DELETE FROM users WHERE id = ?", (uid,))
    if target:
        log_action(conn, admin_user["display_name"], admin_user["role"], "حذف حساب", f"حذف حساب ({target['username']})")
    conn.commit()
    conn.close()
    return jsonify({"status": "deleted"})

if __name__ == "__main__":
    init_db()
    print("Server running on http://127.0.0.1:5000")
    app.run(debug=True, port=5000)
