import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import ReactDOM from "react-dom";
import { createClient } from "@supabase/supabase-js";
import * as XLSX from "xlsx";
import emailjs from "@emailjs/browser";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import {
  LayoutDashboard, Users, LogOut, Plus, Trash2, Calendar, CheckCircle, Archive, ArchiveRestore,
  Clock, Search, Edit3, ShieldCheck, Download, Loader2,
  ArrowUpRight, CalendarDays, X, UserPlus, Upload, Bell, MessageSquare,
  FileDown, BarChart3, Building2, TrendingUp,
  AlertCircle, RefreshCw, PieChart, BarChart2,
  History, Mail, Briefcase, Smartphone, Wifi, WifiOff,
  Award, Target, Flame, Eye, KeyRound, Printer, Share2, Sparkles, Moon, Sun,
} from "lucide-react";

// ==================== SUPABASE CONFIG ====================
const supabaseUrl = process.env.REACT_APP_SUPABASE_URL || "https://rxeminlotawcfqalxoqy.supabase.co";
const supabaseKey = process.env.REACT_APP_SUPABASE_ANON_KEY || "sb_publishable_nExTWl7CRubKfDuiqbX1Sw_EwyMdUoX";
const rawSupabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });

// ==================== SECURE API LAYER ====================
// كل القراءة/الكتابة بتعدي على دالة api_query في Supabase، والسيرفر هو اللي بيتحقق من الجلسة والصلاحيات.
// المفتاح العام وحده مبقاش يقدر يقرا أو يكتب أي جدول مباشرة (RLS مقفول).
const TOKEN_KEY = "vms_session_token";
const getToken = (): string | null => { try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; } };
const setToken = (t: string | null) => { try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch {} };
let onSessionExpired: (() => void) | null = null;
const secureLogout = () => {
  const t = getToken();
  setToken(null);
  try { localStorage.removeItem("vms_currentUser"); } catch {}
  if (t) { try { rawSupabase.rpc("app_logout", { p_token: t }).then(() => {}, () => {}); } catch {} }
};

class SecureQuery {
  spec: any;
  mode: "" | "single" | "maybe" = "";
  explicitOp = false;
  constructor(table: string) { this.spec = { table, op: "select", columns: "*", filters: [], order: [] }; }
  select(cols: string = "*") { if (!this.explicitOp) { this.spec.op = "select"; this.spec.columns = cols; } return this; }
  insert(values: any) { this.spec.op = "insert"; this.spec.values = values; this.explicitOp = true; return this; }
  update(values: any) { this.spec.op = "update"; this.spec.values = values; this.explicitOp = true; return this; }
  upsert(values: any, opts?: { onConflict?: string }) { this.spec.op = "upsert"; this.spec.values = values; if (opts?.onConflict) this.spec.onConflict = opts.onConflict; this.explicitOp = true; return this; }
  delete() { this.spec.op = "delete"; this.explicitOp = true; return this; }
  private f(c: string, o: string, v: any) { this.spec.filters.push({ c, o, v }); return this; }
  eq(c: string, v: any) { return this.f(c, "eq", v); }
  neq(c: string, v: any) { return this.f(c, "neq", v); }
  in(c: string, v: any[]) { return this.f(c, "in", v); }
  gt(c: string, v: any) { return this.f(c, "gt", v); }
  gte(c: string, v: any) { return this.f(c, "gte", v); }
  lt(c: string, v: any) { return this.f(c, "lt", v); }
  lte(c: string, v: any) { return this.f(c, "lte", v); }
  is(c: string, v: any) { return this.f(c, "is", v); }
  order(c: string, opts?: { ascending?: boolean }) { this.spec.order.push({ c, asc: opts?.ascending !== false }); return this; }
  limit(n: number) { this.spec.limit = n; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }
  async run(): Promise<any> {
    const token = getToken();
    try {
      const { data, error }: any = await rawSupabase.rpc("api_query", { p_token: token, p_spec: this.spec });
      if (error) {
        if (token && /unauthorized/i.test(error.message || "")) { setToken(null); if (onSessionExpired) onSessionExpired(); }
        return { data: null, error, count: null };
      }
      const rows: any[] = Array.isArray(data) ? data : [];
      if (this.mode === "single") {
        if (rows.length !== 1) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" }, count: null };
        return { data: rows[0], error: null, count: null };
      }
      if (this.mode === "maybe") return { data: rows[0] ?? null, error: null, count: null };
      return { data: rows, error: null, count: rows.length };
    } catch (e: any) {
      return { data: null, error: { message: e?.message || "network error" }, count: null };
    }
  }
  then(res: any, rej: any) { return this.run().then(res, rej); }
}
const supabase: any = {
  from: (table: string) => new SecureQuery(table),
  rpc: (name: string, args?: any) => rawSupabase.rpc(name, args),
  storage: rawSupabase.storage,
};

// منع حقن HTML في التقارير والطباعة
const esc = (v: any): string =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

// ==================== EMAILJS CONFIG ====================
const EMAILJS_SERVICE_ID  = process.env.REACT_APP_EMAILJS_SERVICE_ID  || "service_1fmr5dt";
const EMAILJS_PUBLIC_KEY  = process.env.REACT_APP_EMAILJS_PUBLIC_KEY  || "huxXo8btK5U4v1zQd";
const EMAILJS_TEMPLATES = {
  approved:          "template_s3qqrew",
  rejected:          "template_aigwzle",
  return_reminder:   "template_return_reminder",
  new_request_admin: "template_new_request",
  pin_reset:         "template_pin_reset",
};

const ADMIN_EMAIL = "mohamedgamal199681945@gmail.com";

// ==================== EMAIL SENDER ====================
// منع تكرار إيميلات تلقائية (return_reminder) بس - مش إيميلات الموافقة/الرفض
const autoEmailCache = new Set<string>();

const sendEmail = async (templateId: string, toEmail: string, params: Record<string, any>, preventDuplicate = false) => {
  if (!toEmail || !templateId) return;

  // منع التكرار فقط للإيميلات التلقائية (زي return_reminder)
  if (preventDuplicate) {
    const key = `${templateId}|${toEmail}|${params.request_id || params.start_date || ""}`;
    if (autoEmailCache.has(key)) return;
    autoEmailCache.add(key);
  }

  try {
    await emailjs.send(
      EMAILJS_SERVICE_ID,
      templateId,
      { to_email: toEmail, ...params },
      EMAILJS_PUBLIC_KEY
    );
    console.log(`✅ إيميل أُرسل لـ ${toEmail} - ${templateId}`);
  } catch (err: any) {
    console.error(`❌ فشل إرسال الإيميل:`, err?.text || err?.message || err);
  }
};

// ==================== HELPER FUNCTIONS ====================
const formatDate = (dateStr: string) => {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleDateString("ar-EG", {
    year: "numeric", month: "2-digit", day: "2-digit",
  });
};

const formatDateTime = (dateStr: string) => {
  if (!dateStr) return "-";
  return new Date(dateStr).toLocaleString("ar-EG", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  });
};

// ملحوظة مهمة: كل حسابات التاريخ هنا تتم بتوقيت UTC صراحةً (setUTCDate/getUTCDate) وليس بالتوقيت المحلي
// للمتصفح. التاريخ هنا "تاريخ تقويمي" (مفيهوش وقت يوم محدد) ولازم يُحسب بنفس الطريقة بغض النظر عن
// المنطقة الزمنية لجهاز اللي فاتح النظام - فلو استخدمنا setDate/getDate (محلي) هنا، أي مستخدم جهازه
// مظبوط على منطقة زمنية غير منطقة مصر ممكن ياخد نتيجة تزيح يوم كامل.
const DARK_MODE_CSS = `
html.vms-dark{filter:invert(1) hue-rotate(180deg);background:#fff;color-scheme:dark}
html.vms-dark img,html.vms-dark video,html.vms-dark canvas,html.vms-dark [style*="gradient"],html.vms-dark [class*="bg-gradient"],html.vms-dark [data-vms-keep]{filter:invert(1) hue-rotate(180deg)}
html.vms-dark [data-vms-shell]{filter:none !important}
html.vms-dark [style*="gradient"]:not([data-vms-shell]) [style*="gradient"],html.vms-dark [style*="gradient"]:not([data-vms-shell]) [class*="bg-gradient"],html.vms-dark [class*="bg-gradient"] [style*="gradient"],html.vms-dark [class*="bg-gradient"] [class*="bg-gradient"],html.vms-dark [style*="gradient"]:not([data-vms-shell]) img,html.vms-dark [class*="bg-gradient"] img,html.vms-dark [data-vms-keep] img,html.vms-dark [data-vms-keep] [style*="gradient"],html.vms-dark [data-vms-keep] [class*="bg-gradient"]{filter:none}
`;

// أول يوم في الشهر بالتوقيت المحلي (من غير toISOString اللي بيرجّع اليوم اللي قبله في مصر لأنها قدام UTC)
const monthStartKey = (date: Date = new Date()): string => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;
// النسخ القديمة كانت بتخزن "أول الشهر" مُزاحًا يوم لورا (آخر يوم في الشهر اللي قبله)، فبنرجّعه لأول الشهر الصح عشان ما يحصلش خصم/إضافة مرتين
const normalizeAccrualKey = (value: any): string => {
  const key = normalizeDateKey(value);
  if (!key) return "";
  const next = new Date(key + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return next.getUTCDate() === 1 ? next.toISOString().slice(0, 10) : key;
};

const getCalculatedDates = (startDate: string, days: number) => {
  if (!startDate || !days) return { end: "", back: "" };
  const start = new Date(startDate + "T00:00:00Z");
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + (Number(days) - 1));
  const back = new Date(end);
  back.setUTCDate(end.getUTCDate() + 1);
  return {
    end: end.toISOString().split("T")[0],
    back: back.toISOString().split("T")[0],
  };
};

// حساب أول يوم إجازة فعلي بناءً على موعد النزول (بتوقيت UTC صراحةً - انظر الملحوظة أعلاه)
const getActualStartDate = (startDate: string, departureTime: string): string => {
  if (!startDate) return "";
  const d = new Date(startDate + "T00:00:00Z");
  if (departureTime === "after_work") d.setUTCDate(d.getUTCDate() + 2); // عمل + سفر + إجازة
  else if (departureTime === "morning") d.setUTCDate(d.getUTCDate() + 1); // سفر + إجازة
  // 'actual' = نفس اليوم
  return d.toISOString().split("T")[0];
};

const getLocalISODate = (date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

// علامة التعديل: أي طلب اتعدّل بيتسجل في ملاحظات الإدارة بنص يبدأ بالبادئة دي
const EDIT_NOTE_PREFIX = "تعديل بواسطة";
const isEditedRequest = (r: any) => String(r?.admin_notes || "").startsWith(EDIT_NOTE_PREFIX);

// توحيد أي صيغة تاريخ إلى YYYY-MM-DD حتى تعمل فلاتر input[type=date] بثبات.
const normalizeDateKey = (value: any): string => {
  if (!value) return "";
  const text = String(value);
  const direct = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) return direct[1];
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : getLocalISODate(parsed);
};


// ==================== سجل التعديلات بشكل مقروء ====================
// تحويل سجلات audit_log الخام إلى عربي واضح: مين عمل إيه، من كام لكام، وإمتى.

const AUDIT_TABLE_LABELS: Record<string, string> = {
  employees: "الموظفين",
  vacation_requests: "طلبات الإجازات",
  departments: "الأقسام",
  public_holidays: "العطلات الرسمية",
  branches: "الفروع",
  attendance_records: "سجلات الحضور",
  department_managers: "مديري الأقسام",
  notification_integrations: "إعدادات الإشعارات",
  notification_preferences: "إعدادات الإشعارات",
  seasonal_login_events: "إعدادات الظهور",
  users: "المستخدمين",
};
const auditTableLabel = (table: string) => AUDIT_TABLE_LABELS[table] || table || "";

const AUDIT_ACTION_LABELS: Record<string, string> = {
  login: "🔑 تسجيل دخول",
  create: "➕ إضافة",
  update: "✏️ تعديل",
  delete: "🗑️ حذف",
  archive: "📦 أرشفة",
  restore: "♻️ استرجاع",
  approved: "✅ موافقة على طلب",
  rejected: "❌ رفض طلب",
  withdraw: "↩️ سحب الطلب",
  edit_return: "✏️ تعديل بيانات العودة",
  return_from_vacation: "🏠 عودة من إجازة",
  late_return_deduction: "⏰ خصم تأخير العودة",
  classify_lateness_and_return: "⏰ تسجيل تأخير وعودة",
  leave_plan_create: "🗓️ إنشاء خطة إجازات",
  leave_plan_edit: "🗓️ تعديل خطة إجازات",
  leave_plan_delete: "🗓️ حذف خطة إجازات",
  monthly_balance_update: "💰 تحديث رصيد شهري",
  password_change: "🔑 تغيير كلمة المرور",
  reset_pin: "🔑 إعادة تعيين الرقم السري",
  bulk_import: "📥 استيراد ملف موظفين",
  manager_edit: "✏️ تعديل إداري",
  manual_status: "🔄 تغيير الحالة يدوياً",
  direct_vacation: "📝 تسجيل إجازة مباشرة",
  calendar_move: "📅 تحريك في التقويم",
  attendance_update: "🕒 تسجيل حضور",
  update_location: "📍 تحديث موقع الفرع",
  delete_approved_vacation: "🗑️ حذف إجازة معتمدة",
};
const auditActionLabel = (action: string, table: string) => {
  const base = AUDIT_ACTION_LABELS[action] || action || "";
  if ((action === "create" || action === "update" || action === "delete") && AUDIT_TABLE_LABELS[table]) {
    return base + " - " + AUDIT_TABLE_LABELS[table];
  }
  return base;
};

const AUDIT_FIELD_LABELS: Record<string, string> = {
  status: "الحالة",
  start_date: "تاريخ البداية",
  effective_start_date: "تاريخ البداية الفعلي",
  end_date: "تاريخ النهاية",
  return_date: "تاريخ العودة",
  actual_return_date: "تاريخ العودة الفعلي",
  days: "عدد الأيام",
  newDays: "عدد الأيام الجديد",
  newStart: "تاريخ البداية الجديد",
  balance: "الرصيد",
  new_balance: "الرصيد الجديد",
  balance_before: "الرصيد قبل",
  balance_after: "الرصيد بعد",
  lateness_days: "أيام التأخير",
  deduction_days: "أيام الخصم",
  restored_days: "أيام مسترجعة",
  deducted_days: "أيام مُخصومة",
  reason: "السبب",
  name: "الاسم",
  code: "الكود",
  position: "الوظيفة",
  department: "القسم",
  email: "البريد الإلكتروني",
  phone: "الهاتف",
  type: "النوع",
  employee: "الموظف",
  employee_name: "الموظف",
  approved_by: "وافق عليه",
  rejected_by: "رفضه",
  count: "العدد",
  added: "أُضيف",
  updated: "حُدّث",
  admin_reset: "إعادة تعيين إدارية",
  rest_day: "يوم راحة",
  mission_day: "يوم مأمورية",
  closed_at: "أُغلق بتاريخ",
  latitude: "خط العرض",
  longitude: "خط الطول",
  is_recurring: "متكررة سنوياً",
  is_extension: "تمديد لطلب سابق",
  date: "التاريخ",
  admin_notes: "ملاحظات الإدارة",
  notes: "ملاحظات",
  departure_time: "موعد النزول",
  vacation_type: "نوع الإجازة",
  branch: "الفرع",
  manager: "المدير",
  remaining_balance: "الرصيد المتبقي",
  annual_balance: "الرصيد السنوي",
  hire_date: "تاريخ التعيين",
};

// مفاتيح داخلية لا تعني شيئاً للمستخدم (معرفات تقنية وأسرار)
const AUDIT_HIDDEN_KEYS = new Set([
  "id", "request_id", "employee_id", "user_id", "original_request_id", "new_request_id",
  "edited_by", "created_at", "updated_at", "pin", "password", "password_hash", "token",
  "manager_id", "dept_id", "role",
]);

const AUDIT_STATUS_LABELS: Record<string, string> = {
  approved: "موافق عليه",
  rejected: "مرفوض",
  pending: "قيد الانتظار",
};

const formatAuditValue = (key: string, value: any): string => {
  if (value === null || value === undefined || value === "") return "فارغ";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  if (key === "status" && AUDIT_STATUS_LABELS[String(value)]) return AUDIT_STATUS_LABELS[String(value)];
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(text)) {
    const key10 = normalizeDateKey(text);
    return key10 ? formatDate(key10) : text;
  }
  return text;
};

const buildAuditChanges = (log: any): { label: string; from: string | null; to: string | null }[] => {
  const oldData = log.old_data && typeof log.old_data === "object" ? log.old_data : null;
  const newData = log.new_data && typeof log.new_data === "object" ? log.new_data : null;
  const keys: string[] = [];
  [oldData, newData].forEach(d => {
    if (d) Object.keys(d).forEach(k => { if (!AUDIT_HIDDEN_KEYS.has(k) && !keys.includes(k)) keys.push(k); });
  });
  const changes: { label: string; from: string | null; to: string | null }[] = [];
  keys.forEach(k => {
    const oldV = oldData ? oldData[k] : undefined;
    const newV = newData ? newData[k] : undefined;
    const same = JSON.stringify(oldV ?? null) === JSON.stringify(newV ?? null);
    if (oldData && newData) {
      // new_data هو "الرقعة" بعد التعديل: مفتاح مش موجود فيها يعني إنه ما اتلمسش، مش إنه اتمسح
      if (!(k in newData)) return;
      if (!same) changes.push({ label: AUDIT_FIELD_LABELS[k] || k, from: formatAuditValue(k, oldV), to: formatAuditValue(k, newV) });
    } else if (newData) {
      changes.push({ label: AUDIT_FIELD_LABELS[k] || k, from: null, to: formatAuditValue(k, newV) });
    } else if (oldData) {
      changes.push({ label: AUDIT_FIELD_LABELS[k] || k, from: formatAuditValue(k, oldV), to: null });
    }
  });
  return changes;
};

const auditRecordName = (log: any): string => {
  const d = log.new_data || log.old_data || {};
  return d.employee || d.employee_name || d.name || "";
};

const renderAuditChanges = (log: any) => {
  if (log.new_data?.description) return null;
  const changes = buildAuditChanges(log);
  if (changes.length === 0) return null;
  return (
    <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "6px" }}>
      {changes.map((c, i) => (
        <div key={i} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", background: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "7px 12px", fontSize: "13px" }}>
          <span style={{ fontWeight: 800, color: "#334155" }}>{c.label}:</span>
          {c.from !== null && <span style={{ color: "#9f1239", background: "#fff1f2", borderRadius: "6px", padding: "1px 8px", fontWeight: 700 }}>{c.from}</span>}
          {c.from !== null && c.to !== null && <span style={{ color: "#94a3b8", fontWeight: 900 }}>←</span>}
          {c.to !== null && <span style={{ color: "#047857", background: "#ecfdf5", borderRadius: "6px", padding: "1px 8px", fontWeight: 700 }}>{c.to}</span>}
        </div>
      ))}
    </div>
  );
};

const normalizeSearchText = (value: any): string => {
  const arabicDigits = "٠١٢٣٤٥٦٧٨٩";
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("ar")
    .replace(/[٠-٩]/g, digit => String(arabicDigits.indexOf(digit)));
};

// يحوّل أي أرقام إنجليزية داخل نص/رقم إلى أرقام عربية (هندية) — لتوحيد شكل الأرقام في الطباعة
const toArabicDigits = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || value === "") return "";
  const arabicDigits = ["٠","١","٢","٣","٤","٥","٦","٧","٨","٩"];
  return String(value).replace(/[0-9]/g, (d) => arabicDigits[Number(d)]);
};

const getDepartureLabel = (dep: string) => {
  if (dep === "after_work") return "بعد العمل (+يومان)";
  if (dep === "morning")    return "صباحاً (+يوم)";
  return "بداية الإجازة الفعلي";
};

// حساب الأيام المنقضية من تاريخ بداية الفترة الحالية حتى اليوم.
// في العمل: البداية هي تاريخ العودة. في الإجازة: البداية هي تاريخ بداية الإجازة الفعلية.
const calculateWorkedDays = (returnDate: string, isOnVacation: boolean = false) => {
  if (!returnDate || isOnVacation) return 0;
  const start = new Date(returnDate);
  start.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (start > today) return 0;
  return Math.floor((today.getTime() - start.getTime()) / 86400000) + 1;
};

// خلفيات تسجيل الدخول الموسمية: القيم الافتراضية قابلة للتعديل من صفحة المالك.

// خلفية المناسبة: تتكيف مع أي نسبة أبعاد للصورة والشاشة (موبايل/كمبيوتر).
// تلقائي: لو نسبة الصورة قريبة من نسبة الشاشة تتملي الشاشة (cover)، غير كده تظهر الصورة كاملة فوق نسخة مغبّشة منها (بدون قص أو تكبير).
const SeasonalBackdrop = ({ url, fit, pos, overlay, base }: { url: string; fit?: string; pos?: string; overlay: string; base: string }) => {
  const [ratio, setRatio] = useState(0);
  const [vp, setVp] = useState(() => ({ w: window.innerWidth || 1, h: window.innerHeight || 1 }));
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth || 1, h: window.innerHeight || 1 });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  useEffect(() => {
    setRatio(0);
    if (!url) return;
    let alive = true;
    const im = new Image();
    im.onload = () => { if (alive && im.naturalWidth && im.naturalHeight) setRatio(im.naturalWidth / im.naturalHeight); };
    im.src = url;
    return () => { alive = false; };
  }, [url]);
  const vr = vp.w / vp.h;
  const mode = fit === "cover" || fit === "contain" ? fit : (ratio && Math.abs(Math.log(ratio / vr)) > 0.25 ? "contain" : "cover");
  const posCss = ({ top: "center top", bottom: "center bottom", left: "left center", right: "right center" } as any)[String(pos || "")] || "center center";
  const u = `url("${String(url).replace(/"/g, "%22")}")`;
  const fill: React.CSSProperties = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 };
  return (
    <div aria-hidden="true" style={{ position: "fixed", top: 0, right: 0, bottom: 0, left: 0, zIndex: -1, pointerEvents: "none", overflow: "hidden", background: base }}>
      {mode === "contain" && <div style={{ ...fill, backgroundImage: u, backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat", filter: "blur(28px)", transform: "scale(1.15)" }} />}
      <div style={{ ...fill, backgroundImage: u, backgroundSize: mode, backgroundPosition: mode === "cover" ? posCss : "center center", backgroundRepeat: "no-repeat" }} />
      <div style={{ ...fill, background: overlay }} />
    </div>
  );
};

const DEFAULT_SEASONAL_LOGIN_EVENTS = [
  { id:"ramadan-2026", name:"رمضان", event_key:"ramadan", start_date:"2027-02-08", end_date:"2027-03-08", background_url:"/seasonal-login-ramadan.jpg", accent:"#fbbf24", enabled:true, priority:10 },
  { id:"eid-fitr-2026", name:"عيد الفطر", event_key:"eid_fitr", start_date:"2027-03-09", end_date:"2027-03-11", background_url:"/seasonal-login-eid-fitr.jpg", accent:"#fbbf24", enabled:true, priority:20 },
  { id:"eid-adha-2026", name:"عيد الأضحى", event_key:"eid_adha", start_date:"2027-05-16", end_date:"2027-05-19", background_url:"/seasonal-login-eid-adha.jpg", accent:"#2dd4bf", enabled:true, priority:20 },
  { id:"mawlid-2026", name:"المولد النبوي الشريف", event_key:"mawlid", start_date:"2027-08-13", end_date:"2027-08-15", background_url:"/seasonal-login-mawlid.jpg", accent:"#34d399", enabled:true, priority:20 },
  { id:"jan25", name:"ذكرى ثورة 25 يناير", event_key:"jan25", start_date:"2026-01-23", end_date:"2026-01-27", background_url:"/seasonal-login-jan25.jpg", accent:"#ef4444", enabled:true, priority:5, annual:true },
];
const getSeasonalLoginEvent = (events: any[] = DEFAULT_SEASONAL_LOGIN_EVENTS, date = new Date()) => {
  const dateKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return events
    .filter((event: any) => event?.enabled !== false)
    .map((event: any) => {
      if (!event.annual) return event.start_date <= dateKey && dateKey <= event.end_date ? event : null;
      const year = date.getFullYear();
      const start = `${year}-${String(event.start_date).slice(5, 10)}`;
      const end = `${year}-${String(event.end_date).slice(5, 10)}`;
      return start <= dateKey && dateKey <= end ? { ...event, start_date:start, end_date:end } : null;
    })
    .filter(Boolean)
    .sort((a: any, b: any) => Number(b.priority || 0) - Number(a.priority || 0))[0] || null;
};

// نوع «راحة» يخصم الرصيد فقط ولا يغيّر حالة الموظف ولا يدخل ضمن الإجازات الفعلية.
const isRestVacationType = (vacationType: any): boolean => String(vacationType?.name || vacationType || "").trim() === "راحة";
const isRestVacationRequest = (request: any, vacationTypes: any[] = []): boolean => {
  const type = vacationTypes.find(vt => String(vt.id) === String(request?.vacation_type_id));
  return isRestVacationType(type) || isRestVacationType(request?.vacation_type_name);
};

// نوع «مأمورية»: لا يخصم من الرصيد، ولا يغيّر حالة الموظف، ولا يؤثر على عدد أيام العمل - لكنه يظهر في السجلات وفي الإجازات الفعلية.
const isMissionVacationType = (vacationType: any): boolean => String(vacationType?.name || vacationType || "").trim() === "مأمورية";
const isMissionVacationRequest = (request: any, vacationTypes: any[] = []): boolean => {
  const type = vacationTypes.find(vt => String(vt.id) === String(request?.vacation_type_id));
  return isMissionVacationType(type) || isMissionVacationType(request?.vacation_type_name);
};

// الطلب المقبول الجاري للموظف، مع احترام تاريخ البداية الفعلي وعدم احتساب الطلبات المستقبلية.
const getCurrentApprovedVacationRequest = (employee: any, employeeRequests: any[] = [], vacationTypes: any[] = [], today = getLocalISODate()) => {
  if (!employee) return null;
  return employeeRequests
    .filter(r => r.employee_id === employee.id && r.status === "approved" && !r.actual_return_date && !isRestVacationRequest(r, vacationTypes) && !isMissionVacationRequest(r, vacationTypes))
    .map(r => {
      const effectiveStart = r.effective_start_date || r.start_date || getActualStartDate(r.departure_date || r.start_date, r.departure_time || "actual");
      const { back } = getCalculatedDates(effectiveStart, Number(r.days || 0));
      return { ...r, __effectiveStart: effectiveStart, __back: back };
    })
    .filter(r => r.__effectiveStart && today >= r.__effectiveStart && today < r.__back)
    .sort((a, b) => String(b.__effectiveStart).localeCompare(String(a.__effectiveStart)))[0] || null;
};

// مدة الإجازة الممنوحة ثابتة من الطلب، وليست عدادًا يوميًا.
// عمود أيام العمل هو المسؤول عن العد من بداية الفترة الحالية حتى اليوم.
const calculateCurrentLeaveDays = (employee: any, employeeRequests: any[] = [], vacationTypes: any[] = []) => {
  if (!employee || employee.status !== "إجازة") return 0;

  const openReq = getCurrentApprovedVacationRequest(employee, employeeRequests, vacationTypes);
  const hasRestRequest = employeeRequests.some(r => r.employee_id === employee.id && r.status === "approved" && isRestVacationRequest(r, vacationTypes));
  const hasNonRestRequest = employeeRequests.some(r => r.employee_id === employee.id && r.status === "approved" && !isRestVacationRequest(r, vacationTypes));
  if (!openReq && hasRestRequest && !hasNonRestRequest) return 0;
  const plannedDays = Number(openReq?.days || 0);
  if (plannedDays > 0) return plannedDays;

  // للإجازة المباشرة التي لم تُحفظ كطلب: مدة ثابتة من البداية حتى تاريخ العودة.
  const startDate = employee.leave_start_date || "";
  const returnDate = employee.return_date || "";
  if (!startDate || !returnDate) return 0;
  const start = new Date(startDate);
  const back = new Date(returnDate);
  start.setHours(0, 0, 0, 0);
  back.setHours(0, 0, 0, 0);
  return Math.max(0, Math.floor((back.getTime() - start.getTime()) / 86400000));
};

// أيام الفترة الحالية: في العمل من تاريخ العودة، وفي الإجازة من تاريخ بدايتها الفعلية.
const calculateCurrentPeriodDays = (employee: any, employeeRequests: any[] = [], vacationTypes: any[] = []) => {
  if (!employee) return 0;
  const hasRestRequest = employeeRequests.some(r => r.employee_id === employee.id && r.status === "approved" && isRestVacationRequest(r, vacationTypes));
  const hasNonRestRequest = employeeRequests.some(r => r.employee_id === employee.id && r.status === "approved" && !isRestVacationRequest(r, vacationTypes));
  const restOnlyStatus = employee.status === "إجازة" && hasRestRequest && !hasNonRestRequest;
  const isOnVacation = employee.status === "إجازة" && !restOnlyStatus;
  const openReq = isOnVacation ? getCurrentApprovedVacationRequest(employee, employeeRequests, vacationTypes) : null;
  const startDate = isOnVacation
    ? (employee.leave_start_date || openReq?.__effectiveStart || "")
    : (employee.return_date || "");
  if (!startDate) return 0;
  const start = new Date(startDate);
  const today = new Date();
  start.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  if (start > today) return 0;
  return Math.floor((today.getTime() - start.getTime()) / 86400000) + 1;
};

// أيام العمل بين تاريخين (من تاريخ العودة حتى تاريخ النزول) — تحسب جميع الأيام بدون استثناء
const calculateWorkDaysBetween = (fromDate: string, toDate: string, holidays: string[] = []) => {
  if (!fromDate || !toDate) return 0;
  const start = new Date(fromDate);
  const end = new Date(toDate);
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  if (start >= end) return 0;
  const diffTime = end.getTime() - start.getTime();
  return Math.floor(diffTime / (1000 * 60 * 60 * 24));
};

// أيام العمل قبل إجازة مسجلة: من آخر عودة قبل بدايتها حتى يوم بدايتها (كل الأيام بدون استثناء).
// يعتمد على سجل إجازات الموظف نفسه — العودة الفعلية أو المتوقعة لآخر إجازة سابقة — لأن تاريخ
// العودة في بيانات الموظف يتغيّر إلى تاريخ العودة المتوقع فور تسجيل الإجازة الجديدة.
// لو لا توجد إجازة سابقة مسجلة، يستخدم تاريخ العودة المحفوظ في بيانات الموظف لو كان قبل بداية الإجازة.
const getWorkDaysBeforeLeave = (employee: any, leaveStart: string, allRequests: any[] = [], vacationTypes: any[] = [], excludeId: any = null) => {
  if (!employee || !leaveStart) return 0;
  const startKey = String(leaveStart).slice(0, 10);
  if (!startKey) return 0;
  let anchor = "";
  (allRequests || []).forEach(r => {
    if (String(r.employee_id) !== String(employee.id)) return;
    if (excludeId !== null && excludeId !== undefined && String(r.id) === String(excludeId)) return;
    if (r.status !== "approved") return;
    if (isRestVacationRequest(r, vacationTypes) || isMissionVacationRequest(r, vacationTypes)) return;
    const rStart = String(r.effective_start_date || r.start_date || "").slice(0, 10);
    if (!rStart || rStart >= startKey) return;
    const rBack = String(r.actual_return_date || getCalculatedDates(rStart, Number(r.days || 0)).back || "").slice(0, 10);
    if (rBack && rBack <= startKey && rBack > anchor) anchor = rBack;
  });
  if (!anchor) {
    const rd = String(employee.return_date || "").slice(0, 10);
    if (rd && rd < startKey) anchor = rd;
  }
  if (!anchor) return 0;
  return calculateWorkDaysBetween(anchor, startKey);
};

// ==================== PRINT HELPER (IFRAME — بدون نافذة منبثقة) ====================
// يحل مشكلة الشاشة السوداء/الرعشة عند الطباعة من الموبايل/التابلت (خصوصاً كتطبيق PWA مثبّت):
// فتح نافذة جديدة (window.open) واستدعاء print() عليها مباشرة غير مستقر على متصفحات
// الموبايل، فبدلنا الأسلوب لاستخدام iframe مخفي داخل نفس الصفحة — بدون نافذة ثانية إطلاقاً.
const printHTMLContent = (html: string) => {
  const old = document.getElementById("__vms_print_frame__");
  if (old) old.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "__vms_print_frame__";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      const f = document.getElementById("__vms_print_frame__");
      if (f) f.remove();
    }, 1000);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) { cleanup(); return; }
      win.focus();
      // تأخير بسيط ضروري على متصفحات الموبايل قبل استدعاء print
      setTimeout(() => {
        try { win.print(); } catch (e) { console.error("Print error:", e); }
      }, 250);
      win.onafterprint = cleanup;
      cleanup(); // نسخة احتياطية للتنظيف حتى لو لم يُطلق onafterprint
    } catch (e) {
      console.error("Print iframe error:", e);
      cleanup();
    }
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) { alert("تعذر تجهيز الطباعة، حاول مرة أخرى"); iframe.remove(); return; }
  doc.open();
  doc.write(html);
  doc.close();
};

// ==================== قالب طباعة "بيان اجازات يومي" الرسمي (لينة) ====================
// دالة عامة تُستخدم من أي مكان في التطبيق (الإجازات الفعلية + سجل الإجازات) لإنتاج نفس شكل الطباعة الرسمي.
// كل عنصر في selectedRows لازم يكون على الشكل: { emp: {code,name,position,balance}, lastReq: {start_date,days}, end, vacType: {name} }
const buildLinahTemplateHTML = (selectedRows: any[]) => {
  const todayStr = toArabicDigits(new Date().toLocaleDateString("ar-EG", { year:"numeric", month:"2-digit", day:"2-digit" }));
  const dataRows = [...selectedRows];
  // لو المحدد 5 موظفين أو أقل، اعرض 5 سطور بحد أقصى في الورقة (كامل أو فاضي)
  // لو أكتر من 5، اعرض عددهم بالظبط من غير سطور فاضية زيادة
  if (dataRows.length <= 5) {
    while (dataRows.length < 5) dataRows.push(null as any);
  }

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8"/>
<title>بيان اجازات يومي</title>
<style>
  @page { size:A4 portrait; margin:8mm; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:'Segoe UI', Arial, sans-serif; direction:rtl; background:#fff; width:793px; padding:30px; margin:0; }
  
  .container { width:100%; padding:0; }
  
  /* صف الشركة والعنوان والتاريخ */
  .header-top { display:flex; border:1px solid #333; }
  
  .logo-section { flex:0 0 240px; background:#fff; display:flex; align-items:center; justify-content:center; border-left:1px solid #333; padding:6px; }
  .logo-section-content { text-align:center; }
  .logo-section-content .company-name { font-size:14px; font-weight:bold; color:#1B3B7F; line-height:1.3; }
  .logo-section-content .company-desc { font-size:8px; color:#666; }
  
  .title-section { flex:1; display:flex; align-items:center; justify-content:center; padding:8px; border-left:1px solid #333; }
  .title-section h1 { font-size:17px; font-weight:bold; color:#000; text-align:center; line-height:1.4; }
  
  .date-section { flex:0 0 150px; display:flex; align-items:center; justify-content:center; padding:8px; }
  .date-section .label { font-size:13px; font-weight:bold; }
  
  /* الجدول */
  table { width:100%; border-collapse:collapse; margin:0; border:1px solid #333; }
  thead { background:#F4B36A; }
  th { padding:8px 3px; border:1px solid #333; font-weight:bold; font-size:11.5px; text-align:center; color:#000; }
  td { padding:7px 3px; border:1px solid #333; text-align:center; font-size:11.5px; font-family:'Segoe UI', Arial, sans-serif; }
  tbody tr { border:1px solid #333; }
  tbody td { border:1px solid #333; }
  
  .col-num { background:#F4B36A; font-weight:bold; width:4%; }
  .col-code { width:7%; }
  .col-name { width:24%; text-align:right; padding-right:8px; white-space:nowrap; }
  .col-position { width:11%; }
  .col-balance { width:7%; font-weight:bold; }
  .col-date { width:9%; }
  .col-date-end { width:9%; }
  .col-days { width:5%; }
  .col-type { width:11%; }
  .col-record { width:13%; }
  
  tfoot { border:none; }
  tfoot td { padding:22px 6px 55px; font-weight:bold; font-size:12.5px; border:none; }
  
  @media print {
    body { width:auto; margin:0; padding:0; }
  }
</style>
</head>
<body>
<div class="container">
  <!-- صف العنوان والتاريخ -->
  <div class="header-top">
    <div class="logo-section">
      <div class="logo-section-content">
        <div class="company-name">شركة لينة للتنمية السياحية والعمرانية</div>
        <div class="company-desc">LINAH TOURISTIC & URBAN DEVELOPMENT</div>
      </div>
    </div>
    <div class="title-section">
      <h1>بيان اجازات يومي قسم : الإدارة الفنية</h1>
    </div>
    <div class="date-section">
      <div class="label">تاريخ اليوم: ${todayStr}</div>
    </div>
  </div>

  <!-- جدول البيانات -->
  <table>
    <thead>
      <tr>
        <th class="col-num">م</th>
        <th class="col-code">الكود</th>
        <th class="col-name">اسم الموظف</th>
        <th class="col-position">الوظيفه</th>
        <th class="col-balance">رصيد الاجازات</th>
        <th class="col-date">تاريخ بدايه الاجازة</th>
        <th class="col-date-end">تاريخ نهايه الاجازة</th>
        <th class="col-days">مدة الاجازة</th>
        <th class="col-type">نوع الاجازة</th>
        <th class="col-record">تسجيل اودوو</th>
      </tr>
    </thead>
    <tbody>
      ${dataRows.map((row, i) => {
        const originalBalance = row ? Math.round((row.emp?.balance || 0) + (row.lastReq?.days || 0)) : "";
        return `
      <tr>
        <td class="col-num">${toArabicDigits(i+1)}</td>
        <td class="col-code">${toArabicDigits(row?.emp?.code)}</td>
        <td class="col-name">${esc(row?.emp?.name)}</td>
        <td class="col-position">${esc(row?.emp?.position)}</td>
        <td class="col-balance">${row ? toArabicDigits(originalBalance) : ""}</td>
        <td class="col-date">${row?.lastReq?.start_date ? toArabicDigits(new Date(row.lastReq.start_date).toLocaleDateString("ar-EG")) : ""}</td>
        <td class="col-date-end">${row?.end ? toArabicDigits(new Date(row.end).toLocaleDateString("ar-EG")) : ""}</td>
        <td class="col-days">${row?.lastReq?.days ? toArabicDigits(row.lastReq.days) : ""}</td>
        <td class="col-type">${esc(row?.vacType?.name)}</td>
        <td class="col-record"></td>
      </tr>`;
      }).join("")}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="10" style="padding:25px 6px; text-align:center; border:none;">
          <div style="display:flex; justify-content:space-around; font-size:10px; font-weight:bold;">
            <div>مدير القسم/</div>
            <div>شئون العاملين/</div>
            <div>اعتماد نهائي/</div>
          </div>
        </td>
      </tr>
    </tfoot>
  </table>
</div>
</body>
</html>`;
};

// ==================== PDF EXPORT HELPER ====================
// يحوّل أي HTML جاهز (نفس اللي بنطبعه) لصورة عالية الدقة ثم يحطها في ملف PDF قابل للتحميل.
// هذا الأسلوب يتجاوز مشاكل الخطوط العربية في jsPDF (لأنه بيصدّر كصورة).
const exportHTMLToPDF = async (html: string, fileName: string) => {
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed;top:-9999px;left:-9999px;background:#fff;";
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  // لو الـ html بيحتوي على body كامل نستخدمه، وإلا الـ wrap نفسه
  const target = (wrap.querySelector("body") as HTMLElement) || wrap;
  try {
    const canvas = await html2canvas(target, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
    document.body.removeChild(wrap);
    const imgData = canvas.toDataURL("image/png");

    // نقسم الصورة على صفحات A4 لو طويلة جداً بدل ما تنضغط في صفحة واحدة مشوّهة
    const pageWidth = 595.28;  // A4 width in pt
    const pageHeight = 841.89; // A4 height in pt
    const imgWidthPt = pageWidth;
    const imgHeightPt = (canvas.height * imgWidthPt) / canvas.width;

    const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });

    if (imgHeightPt <= pageHeight) {
      pdf.addImage(imgData, "PNG", 0, 0, imgWidthPt, imgHeightPt);
    } else {
      // تقسيم لعدة صفحات
      let heightLeft = imgHeightPt;
      let position = 0;
      pdf.addImage(imgData, "PNG", 0, position, imgWidthPt, imgHeightPt);
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        position = heightLeft - imgHeightPt;
        pdf.addPage();
        pdf.addImage(imgData, "PNG", 0, position, imgWidthPt, imgHeightPt);
        heightLeft -= pageHeight;
      }
    }

    pdf.save(`${fileName}.pdf`);
  } catch (e: any) {
    document.body.removeChild(wrap);
    alert("خطأ في إنشاء PDF: " + (e?.message || e));
  }
};

const buildOfficialReportHTML = (title: string, bodyHTML: string) => `<div dir="rtl" style="font-family:Arial,sans-serif;background:#fff;color:#172033;padding:28px;min-width:760px"><header style="border-bottom:3px solid #4338ca;padding-bottom:14px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:flex-start"><div><div style="font-size:22px;font-weight:900;color:#312e81">منصة الموارد البشرية</div><div style="font-size:12px;color:#64748b;margin-top:4px">نظام إدارة الموظفين والإجازات</div></div><div style="text-align:left;font-size:11px;color:#64748b">تاريخ الإصدار<br/><strong style="color:#1e293b">${new Date().toLocaleString("ar-EG")}</strong></div></header><h1 style="font-size:20px;margin:0 0 16px;color:#1e1b4b">${title}</h1>${bodyHTML}<footer style="border-top:1px solid #e2e8f0;margin-top:22px;padding-top:10px;color:#94a3b8;font-size:10px">وثيقة صادرة من منصة الموارد البشرية — للاستخدام الإداري الداخلي</footer></div>`;

// ==================== MAIN COMPONENT ====================
// ===== SortTh - عنوان عمود قابل للفرز بقائمة Excel =====
const SortTh = ({ label, field, sortField, sortDir, sortDropdown, onSort, onClear, onToggle, align="center" }: {
  label: string; field: string;
  sortField: string; sortDir: "asc"|"desc"; sortDropdown: string;
  onSort: (f: string, d: "asc"|"desc") => void;
  onClear: () => void;
  onToggle: (f: string) => void;
  align?: string;
  key?: React.Key;
}) => {
  const active = sortField === field;
  const open = sortDropdown === field;
  const thRef = useRef<HTMLTableCellElement>(null);
  const [dropPos, setDropPos] = useState<{ top: number; left: number; transform: string } | null>(null);

  // نحسب الموضع مباشرة لما نفتح الـ dropdown
  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && thRef.current) {
      const rect = thRef.current.getBoundingClientRect();
      const dropW = 165;
      const centered = rect.left + rect.width / 2;
      const vw = window.innerWidth;
      let left = centered;
      let transform = "translateX(-50%)";
      if (centered - dropW / 2 < 8) {
        left = rect.left;
        transform = "none";
      } else if (centered + dropW / 2 > vw - 8) {
        left = rect.right;
        transform = "translateX(-100%)";
      }
      setDropPos({ top: rect.bottom + 4, left, transform });
    }
    onToggle(field);
  };

  const dropdown = open && dropPos ? ReactDOM.createPortal(
    <div
      style={{
        position: "fixed",
        top: dropPos.top,
        left: dropPos.left,
        transform: dropPos.transform,
        background: "white",
        border: "1px solid #e2e8f0",
        borderRadius: "10px",
        boxShadow: "0 8px 24px rgba(0,0,0,0.2)",
        zIndex: 99999,
        minWidth: "165px",
        overflow: "hidden",
        direction: "rtl",
      }}
      onMouseDown={e => e.stopPropagation()}
      onClick={e => e.stopPropagation()}
    >
      <button
        onMouseDown={e => { e.stopPropagation(); onSort(field, "desc"); }}
        style={{ display:"flex", alignItems:"center", gap:"8px", width:"100%", padding:"10px 14px", background: active && sortDir==="desc" ? "#eef2ff" : "white", border:"none", borderBottom:"1px solid #f1f5f9", cursor:"pointer", fontSize:"13px", fontWeight:"700", color:"#1e293b", fontFamily:"inherit" }}>
        ↓ من الأعلى للأقل
      </button>
      <button
        onMouseDown={e => { e.stopPropagation(); onSort(field, "asc"); }}
        style={{ display:"flex", alignItems:"center", gap:"8px", width:"100%", padding:"10px 14px", background: active && sortDir==="asc" ? "#eef2ff" : "white", border:"none", borderBottom: active ? "1px solid #f1f5f9" : "none", cursor:"pointer", fontSize:"13px", fontWeight:"700", color:"#1e293b", fontFamily:"inherit" }}>
        ↑ من الأقل للأعلى
      </button>
      {active && (
        <button
          onMouseDown={e => { e.stopPropagation(); onClear(); }}
          style={{ display:"flex", alignItems:"center", gap:"8px", width:"100%", padding:"9px 14px", background:"#fff1f2", border:"none", cursor:"pointer", fontSize:"12px", fontWeight:"700", color:"#dc2626", fontFamily:"inherit" }}>
          ✕ إلغاء الفرز
        </button>
      )}
    </div>,
    document.body
  ) : null;

  return (
    <th
      ref={thRef}
      style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", position:"relative" }}
    >
      <div
        style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:"8px", cursor:"pointer", userSelect:"none" }}
        onClick={handleToggle}
      >
        <span style={{ fontSize:"13px" }}>{label}</span>
        <span style={{
            background: active ? "#ffffff33" : "transparent",
            padding:"2px 4px", borderRadius:"4px", fontSize:"10px",
            border: active ? "1px solid white" : "1px solid #ffffff66"
        }}>
          {active ? (sortDir === "desc" ? "↓" : "↑") : "⇅"}
        </span>
      </div>
      {dropdown}
    </th>
  );
};

// ===== EmpEditModal - مودال تعديل طلب الموظف =====
const EmpEditModal = ({ req, vacationTypes, onClose, onChange, onSave }: {
  req: any;
  vacationTypes: any[];
  onClose: () => void;
  onChange: (updated: any) => void;
  onSave: () => void;
}) => {
  const created = new Date(req.created_at || Date.now());
  const daysOld = Math.floor((Date.now() - created.getTime()) / 86400000);
  const canEdit = daysOld <= 3 && req.status === "pending";
  const inp: React.CSSProperties = {
    width:"100%", padding:"11px 14px", border:"1px solid #e2e8f0",
    borderRadius:"12px", outline:"none", boxSizing:"border-box",
    fontSize:"13px", background:"white", direction:"rtl",
  };
  return (
    <div style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"rgba(0, 0, 0, 0.65)", backdropFilter:"blur(6px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:9999 }}
      onClick={onClose}>
      <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"430px", padding:"24px", boxShadow:"0 32px 80px rgba(0, 0, 0, 0.3)" }}
        dir="rtl" onClick={e => e.stopPropagation()}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"18px" }}>
          <h3 style={{ margin:0, fontWeight:"900", fontSize:"17px" }}>✏️ تعديل طلبي</h3>
          <button onClick={onClose} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"6px 12px", cursor:"pointer", background:"white", fontSize:"16px", fontWeight:"700" }}>✕</button>
        </div>
        {!canEdit ? (
          <div style={{ padding:"20px", textAlign:"center", background:"#fff1f2", borderRadius:"14px", color:"#dc2626", fontWeight:"700" }}>
            {daysOld > 3 ? "⏰ انتهت مهلة التعديل (3 أيام)" : "❌ لا يمكن تعديل طلب تمت مراجعته"}
          </div>
        ) : (
          <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
            <div style={{ background:"#fffbeb", borderRadius:"12px", padding:"10px 14px", fontSize:"12px", color:"#d97706", fontWeight:"700", border:"1px solid #fde68a" }}>
              ⏰ متبقي {3 - daysOld} يوم للتعديل
            </div>
            <div>
              <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>تاريخ البداية</label>
              <input type="date" style={inp} value={req.start_date || ""} onChange={e => onChange({...req, start_date: e.target.value})} />
            </div>
            <div>
              <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>عدد الأيام</label>
              <input type="number" step="0.5" min="0.5" style={inp} value={req.days || ""} onChange={e => onChange({...req, days: Number(e.target.value)})} />
            </div>
            <div>
              <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>نوع الإجازة</label>
              <select style={inp} value={req.vacation_type_id || ""} onChange={e => onChange({...req, vacation_type_id: e.target.value})}>
                <option value="">اختر النوع</option>
                {vacationTypes.map((vt: any) => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
              </select>
            </div>
            <div>
              <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>ملاحظات</label>
              <textarea style={{ ...inp, resize:"none" } as any} rows={2} value={req.notes || ""} onChange={e => onChange({...req, notes: e.target.value})} />
            </div>
            <button onClick={onSave} style={{ padding:"13px", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:"pointer", fontSize:"14px" }}>
              💾 حفظ التعديل
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ==================== SUCCESS ANIMATION (Lottie) ====================
// أنيميشن نجاح (Lottie) بيتحمل من CDN مرة واحدة فقط عند أول استخدام - بدون أي تثبيت إضافي (npm install).
const LOTTIE_SUCCESS_ANIMATION: any = {"v":"5.3.4","fr":25,"ip":0,"op":73,"w":1000,"h":1000,"nm":"page scroll","ddd":0,"assets":[],"layers":[{"ddd":0,"ind":1,"ty":4,"nm":"Layer 23/icons_pack1_v1 Outlines - Group 1","td":1,"sr":1,"ks":{"o":{"a":0,"k":100,"ix":11},"r":{"a":0,"k":0,"ix":10},"p":{"a":0,"k":[515.08,484.08,0],"ix":2},"a":{"a":0,"k":[553,553.738,0],"ix":1},"s":{"a":0,"k":[100,100,100],"ix":6}},"ao":0,"shapes":[{"ty":"gr","it":[{"ind":0,"ty":"sh","ix":1,"ks":{"a":0,"k":{"i":[[0,0],[0,0],[0,0]],"o":[[0,0],[0,0],[0,0]],"v":[[-280.16,-35.74],[-68.44,175.98],[250,-144.139]],"c":false},"ix":2},"nm":"Path 1","mn":"ADBE Vector Shape - Group","hd":false},{"ty":"st","c":{"a":0,"k":[0,0,0,1],"ix":3},"o":{"a":0,"k":100,"ix":4},"w":{"a":0,"k":80,"ix":5},"lc":2,"lj":1,"ml":10,"ml2":{"a":0,"k":10,"ix":8},"nm":"Stroke 1","mn":"ADBE Vector Graphic - Stroke","hd":false},{"ty":"tm","s":{"a":1,"k":[{"i":{"x":[0],"y":[1]},"o":{"x":[0.333],"y":[0]},"n":["0_1_0p333_0"],"t":51,"s":[0],"e":[0]},{"i":{"x":[0.833],"y":[1]},"o":{"x":[0.333],"y":[0]},"n":["0p833_1_0p333_0"],"t":67,"s":[0],"e":[0]},{"i":{"x":[0.667],"y":[1]},"o":{"x":[1],"y":[0]},"n":["0p667_1_1_0"],"t":119,"s":[0],"e":[100]},{"t":144}],"ix":1},"e":{"a":1,"k":[{"i":{"x":[0],"y":[1]},"o":{"x":[0.333],"y":[0]},"n":["0_1_0p333_0"],"t":51,"s":[0],"e":[100]},{"i":{"x":[0.833],"y":[1]},"o":{"x":[0.333],"y":[0]},"n":["0p833_1_0p333_0"],"t":67,"s":[100],"e":[100]},{"t":119}],"ix":2},"o":{"a":0,"k":0,"ix":3},"m":1,"ix":3,"nm":"Trim Paths 1","mn":"ADBE Vector Filter - Trim","hd":false},{"ty":"tr","p":{"a":0,"k":[553,553.738],"ix":2},"a":{"a":0,"k":[0,0],"ix":1},"s":{"a":0,"k":[100,100],"ix":3},"r":{"a":0,"k":0,"ix":6},"o":{"a":0,"k":100,"ix":7},"sk":{"a":0,"k":0,"ix":4},"sa":{"a":0,"k":0,"ix":5},"nm":"Transform"}],"nm":"Group 1","np":3,"cix":2,"ix":1,"mn":"ADBE Vector Group","hd":false}],"ip":51,"op":73,"st":63,"bm":0},{"ddd":0,"ind":2,"ty":4,"nm":"\u0421\u043b\u043e\u0439 23","tt":2,"sr":1,"ks":{"o":{"a":0,"k":100,"ix":11},"r":{"a":0,"k":0,"ix":10},"p":{"a":0,"k":[500,500,0],"ix":2},"a":{"a":0,"k":[0,0,0],"ix":1},"s":{"a":0,"k":[100,100,100],"ix":6}},"ao":0,"shapes":[{"ty":"gr","it":[{"ind":0,"ty":"sh","ix":1,"ks":{"a":0,"k":{"i":[[0,-272],[272,0],[0,272],[-272,0]],"o":[[0,272],[-272,0],[0,-272],[272,0]],"v":[[492.5,0],[0,492.5],[-492.5,0],[0,-492.5]],"c":true},"ix":2},"nm":"Path 1","mn":"ADBE Vector Shape - Group","hd":false},{"ty":"st","c":{"a":0,"k":[0,0,0,1],"ix":3},"o":{"a":0,"k":100,"ix":4},"w":{"a":0,"k":10,"ix":5},"lc":1,"lj":1,"ml":10,"ml2":{"a":0,"k":10,"ix":8},"nm":"Stroke 1","mn":"ADBE Vector Graphic - Stroke","hd":false},{"ty":"fl","c":{"a":0,"k":[0.058823529631,0.058823529631,0.066666670144,1],"ix":4},"o":{"a":0,"k":100,"ix":5},"r":1,"nm":"Fill 1","mn":"ADBE Vector Graphic - Fill","hd":false},{"ty":"tr","p":{"a":0,"k":[0,0],"ix":2},"a":{"a":0,"k":[0,0],"ix":1},"s":{"a":0,"k":[100,100],"ix":3},"r":{"a":0,"k":0,"ix":6},"o":{"a":0,"k":100,"ix":7},"sk":{"a":0,"k":0,"ix":4},"sa":{"a":0,"k":0,"ix":5},"nm":"Transform"}],"nm":"Group 1","np":3,"cix":2,"ix":1,"mn":"ADBE Vector Group","hd":false}],"ip":51,"op":107,"st":0,"bm":0},{"ddd":0,"ind":3,"ty":4,"nm":"\u0421\u043b\u043e\u0439 1","td":1,"sr":1,"ks":{"o":{"a":0,"k":100,"ix":11},"r":{"a":0,"k":0,"ix":10},"p":{"a":1,"k":[{"i":{"x":0.377,"y":0.777},"o":{"x":0.392,"y":0},"n":"0p377_0p777_0p392_0","t":0,"s":[1004.777,1284.866,0],"e":[-1472.007,165.793,0],"to":[-398.159637451172,-179.65739440918,0],"ti":[592.980346679688,267.564300537109,0]},{"i":{"x":0.61,"y":1},"o":{"x":0.281,"y":0.634},"n":"0p61_1_0p281_0p634","t":51,"s":[-1472.007,165.793,0],"e":[-1619.223,100.866,0],"to":[-58.3415184020996,-26.3248310089111,0],"ti":[39.1737022399902,17.6759395599365,0]},{"t":70}],"ix":2},"a":{"a":0,"k":[0,0,0],"ix":1},"s":{"a":0,"k":[102.772,325.567,100],"ix":6}},"ao":0,"shapes":[{"ty":"gr","it":[{"ind":0,"ty":"sh","ix":1,"ks":{"a":0,"k":{"i":[[-155.117,-143.655],[-143.237,56.356],[-283.741,23.501],[-276.622,35.167],[-216.826,6.709],[-209.218,-7.619],[-120.314,-0.16],[-282.045,-19.206],[-130.264,7.855],[130.819,269.606],[20.548,-261.74],[4.063,-97.548],[0,0],[0,0]],"o":[[76.172,70.543],[183.018,-72.007],[403.228,-33.397],[369.879,-47.023],[106.981,-3.31],[130.885,4.766],[101.105,0.134],[168.571,11.48],[199.978,-12.059],[-48.548,-100.053],[-0.895,11.392],[-13.038,313.02],[0,0],[0,0]],"v":[[-2054.127,-447.998],[-1436.161,-71.009],[-701.091,-77.856],[-21.649,-59.315],[600.629,-52.244],[1071.024,-77.521],[1489.113,-44.217],[1956.909,-51.546],[2343.215,-49.734],[2825.029,-483.18],[3016.071,-42.136],[2803.461,248.636],[1871.221,728.086],[-1876.153,725.086]],"c":true},"ix":2},"nm":"Path 1","mn":"ADBE Vector Shape - Group","hd":false},{"ty":"fl","c":{"a":0,"k":[0,0,0,1],"ix":4},"o":{"a":0,"k":100,"ix":5},"r":2,"nm":"Fill 1","mn":"ADBE Vector Graphic - Fill","hd":false},{"ty":"tr","p":{"a":0,"k":[0,0],"ix":2},"a":{"a":0,"k":[0,0],"ix":1},"s":{"a":0,"k":[100,100],"ix":3},"r":{"a":0,"k":0,"ix":6},"o":{"a":0,"k":100,"ix":7},"sk":{"a":0,"k":0,"ix":4},"sa":{"a":0,"k":0,"ix":5},"nm":"Transform"}],"nm":"Group 1","np":2,"cix":2,"ix":1,"mn":"ADBE Vector Group","hd":false},{"ty":"st","c":{"a":0,"k":[0,0,0,1],"ix":3},"o":{"a":0,"k":100,"ix":4},"w":{"a":0,"k":2,"ix":5},"lc":1,"lj":1,"ml":4,"ml2":{"a":0,"k":4,"ix":8},"nm":"Stroke 1","mn":"ADBE Vector Graphic - Stroke","hd":false}],"ip":0,"op":51,"st":0,"bm":0},{"ddd":0,"ind":4,"ty":4,"nm":"\u0421\u043b\u043e\u0439 22","tt":1,"sr":1,"ks":{"o":{"a":0,"k":100,"ix":11},"r":{"a":0,"k":0,"ix":10},"p":{"a":0,"k":[500,500,0],"ix":2},"a":{"a":0,"k":[0,0,0],"ix":1},"s":{"a":0,"k":[100,100,100],"ix":6}},"ao":0,"shapes":[{"ty":"gr","it":[{"ind":0,"ty":"sh","ix":1,"ks":{"a":0,"k":{"i":[[0,-272],[272,0],[0,272],[-272,0]],"o":[[0,272],[-272,0],[0,-272],[272,0]],"v":[[492.5,0],[0,492.5],[-492.5,0],[0,-492.5]],"c":true},"ix":2},"nm":"Path 1","mn":"ADBE Vector Shape - Group","hd":false},{"ty":"st","c":{"a":0,"k":[0,0,0,1],"ix":3},"o":{"a":0,"k":100,"ix":4},"w":{"a":0,"k":10,"ix":5},"lc":1,"lj":1,"ml":10,"ml2":{"a":0,"k":10,"ix":8},"nm":"Stroke 1","mn":"ADBE Vector Graphic - Stroke","hd":false},{"ty":"fl","c":{"a":0,"k":[0.058823529631,0.058823529631,0.066666670144,1],"ix":4},"o":{"a":0,"k":100,"ix":5},"r":1,"nm":"Fill 1","mn":"ADBE Vector Graphic - Fill","hd":false},{"ty":"tr","p":{"a":0,"k":[0,0],"ix":2},"a":{"a":0,"k":[0,0],"ix":1},"s":{"a":0,"k":[100,100],"ix":3},"r":{"a":0,"k":0,"ix":6},"o":{"a":0,"k":100,"ix":7},"sk":{"a":0,"k":0,"ix":4},"sa":{"a":0,"k":0,"ix":5},"nm":"Transform"}],"nm":"Group 1","np":3,"cix":2,"ix":1,"mn":"ADBE Vector Group","hd":false}],"ip":0,"op":107,"st":0,"bm":0}],"markers":[]};

let lottieLibraryPromise: Promise<any> | null = null;
const loadLottieLibrary = (): Promise<any> => {
  if (typeof window === "undefined") return Promise.resolve(null);
  if ((window as any).lottie) return Promise.resolve((window as any).lottie);
  if (lottieLibraryPromise) return lottieLibraryPromise;
  lottieLibraryPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-lottie-lib="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve((window as any).lottie));
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://unpkg.com/lottie-web@5.12.2/build/player/lottie_svg.min.js";
    script.async = true;
    script.dataset.lottieLib = "true";
    script.onload = () => resolve((window as any).lottie);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return lottieLibraryPromise;
};

// نافذة تأكيد نجاح جميلة بأنيميشن، بديلة عن alert() العادي.
const SuccessToast = ({ visible, message, onClose }: { visible: boolean; message: string; onClose: () => void }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<any>(null);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    loadLottieLibrary().then(lottie => {
      if (cancelled || !lottie || !containerRef.current) return;
      if (animRef.current) { animRef.current.destroy(); animRef.current = null; }
      containerRef.current.innerHTML = "";
      animRef.current = lottie.loadAnimation({
        container: containerRef.current,
        renderer: "svg",
        loop: false,
        autoplay: true,
        animationData: LOTTIE_SUCCESS_ANIMATION,
      });
    }).catch(() => {});
    const timer = setTimeout(onClose, 2800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (animRef.current) { animRef.current.destroy(); animRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, message]);

  if (!visible) return null;
  return (
    <div
      style={{ position:"fixed", inset:0, zIndex:99999, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(15,23,42,0.4)", backdropFilter:"blur(6px)", animation:"successFadeIn 0.2s ease-out" }}
      onClick={onClose}
    >
      <style>{`
        @keyframes successFadeIn { from { opacity:0; } to { opacity:1; } }
        @keyframes successPop { from { transform:scale(0.85); opacity:0; } to { transform:scale(1); opacity:1; } }
      `}</style>
      <div
        style={{ background:"white", borderRadius:"28px", padding:"36px 44px", boxShadow:"0 30px 70px rgba(15,23,42,0.35)", display:"flex", flexDirection:"column", alignItems:"center", gap:"8px", minWidth:"300px", maxWidth:"92vw", animation:"successPop 0.28s cubic-bezier(0.34,1.56,0.64,1)" }}
        onClick={e => e.stopPropagation()}
        dir="rtl"
      >
        <div ref={containerRef} style={{ width:"130px", height:"130px" }} />
        <p style={{ margin:"4px 0 0", fontWeight:900, fontSize:"16px", color:"#1e293b", textAlign:"center", whiteSpace:"pre-line", lineHeight:1.6 }}>{message}</p>
        <button onClick={onClose} style={{ marginTop:"10px", padding:"8px 24px", background:"#f1f5f9", color:"#475569", border:"none", borderRadius:"10px", fontWeight:"800", fontSize:"13px", cursor:"pointer" }}>تم</button>
      </div>
    </div>
  );
};

// ==================== خريطة GPS تفاعلية للفروع (Leaflet + OpenStreetMap) ====================
// بتتحمل من CDN مرة واحدة فقط (بدون npm install) — خرائط OpenStreetMap مجانية وبدون مفتاح API.
let leafletLibraryPromise: Promise<any> | null = null;
const loadLeafletLibrary = (): Promise<any> => {
  if (typeof window === "undefined") return Promise.resolve(null);
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (leafletLibraryPromise) return leafletLibraryPromise;
  leafletLibraryPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet-css="true"]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      link.dataset.leafletCss = "true";
      document.head.appendChild(link);
    }
    const existing = document.querySelector('script[data-leaflet-lib="true"]');
    if (existing) {
      existing.addEventListener("load", () => resolve((window as any).L));
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.dataset.leafletLib = "true";
    script.onload = () => resolve((window as any).L);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return leafletLibraryPromise;
};

// رابط صورة خريطة ثابتة (بدون مكتبة) — تُستخدم في معاينات صغيرة وفي المشاركة كصورة.
const buildStaticMapUrl = (lat: number, lng: number, zoom = 15, size = "640x420") =>
  `https://staticmap.openstreetmap.de/staticmap.php?center=${lat},${lng}&zoom=${zoom}&size=${size}&maptype=mapnik&markers=${lat},${lng},red-pushpin`;

// نافذة تحديد موقع الفرع على خريطة تفاعلية: بحث عن مكان، ضغط على الخريطة لتثبيت الدبوس، تحديد موقعي الحالي، حفظ، ومشاركة كصورة.
const BranchLocationMap = ({ branch, onClose, onSave }: { branch: any; onClose: () => void; onSave: (lat: number, lng: number) => Promise<void> }) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    branch?.latitude != null && branch?.longitude != null ? { lat: Number(branch.latitude), lng: Number(branch.longitude) } : null
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  const placeMarker = (L: any, lat: number, lng: number, fly = true) => {
    if (!mapRef.current) return;
    if (markerRef.current) { markerRef.current.setLatLng([lat, lng]); }
    else { markerRef.current = L.marker([lat, lng], { draggable: true }).addTo(mapRef.current); markerRef.current.on("dragend", () => { const p = markerRef.current.getLatLng(); setCoords({ lat: p.lat, lng: p.lng }); }); }
    if (fly) mapRef.current.flyTo([lat, lng], Math.max(mapRef.current.getZoom(), 14), { duration: 0.6 });
    setCoords({ lat, lng });
  };

  useEffect(() => {
    let cancelled = false;
    loadLeafletLibrary().then(L => {
      if (cancelled || !L || !mapContainerRef.current || mapRef.current) return;
      const startLat = coords?.lat ?? 30.0444;
      const startLng = coords?.lng ?? 31.2357;
      const map = L.map(mapContainerRef.current, { zoomControl: true }).setView([startLat, startLng], coords ? 15 : 6);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      mapRef.current = map;
      if (coords) placeMarker(L, coords.lat, coords.lng, false);
      map.on("click", (e: any) => placeMarker(L, e.latlng.lat, e.latlng.lng, false));
      setTimeout(() => map.invalidateSize(), 150);
      setReady(true);
    }).catch(() => {});
    return () => {
      cancelled = true;
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; markerRef.current = null; }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(searchQuery.trim())}`);
      const data = await res.json();
      setSearchResults(Array.isArray(data) ? data : []);
    } catch { setSearchResults([]); }
    setSearching(false);
  };

  const pickSearchResult = (result: any) => {
    const lat = Number(result.lat), lng = Number(result.lon);
    const L = (window as any).L;
    if (L) placeMarker(L, lat, lng, true);
    setSearchResults([]);
    setSearchQuery(result.display_name || "");
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) return alert("المتصفح لا يدعم تحديد الموقع الحالي");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => { const L = (window as any).L; if (L) placeMarker(L, pos.coords.latitude, pos.coords.longitude, true); setLocating(false); },
      () => { alert("تعذر الوصول لموقعك الحالي — تأكد من إذن الموقع في المتصفح"); setLocating(false); },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = async () => {
    if (!coords) return alert("حدد نقطة على الخريطة أولًا");
    setSaving(true);
    await onSave(coords.lat, coords.lng);
    setSaving(false);
  };

  const shareAsImage = async () => {
    if (!coords) return alert("حدد نقطة على الخريطة أولًا");
    const url = buildStaticMapUrl(coords.lat, coords.lng);
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const file = new File([blob], `موقع-${branch?.name || "الفرع"}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `موقع ${branch?.name || "الفرع"}` });
      } else {
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = dlUrl; a.download = `موقع-${branch?.name || "الفرع"}.png`; a.click();
        URL.revokeObjectURL(dlUrl);
      }
    } catch { alert("تعذر تجهيز صورة الموقع للمشاركة"); }
  };

  const copyGoogleMapsLink = () => {
    if (!coords) return alert("حدد نقطة على الخريطة أولًا");
    const link = `https://www.google.com/maps?q=${coords.lat},${coords.lng}`;
    navigator.clipboard.writeText(link).then(() => alert("✅ تم نسخ رابط الموقع"));
  };

  return (
    <div style={{ position:"fixed", inset:0, zIndex:2000, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px" }} onClick={onClose}>
      <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"720px", maxHeight:"92vh", display:"flex", flexDirection:"column", overflow:"hidden" }} dir="rtl" onClick={e => e.stopPropagation()}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"18px 22px", borderBottom:"1px solid #e2e8f0" }}>
          <div>
            <h3 style={{ margin:0, fontWeight:900, fontSize:"17px" }}>📍 تحديد موقع {branch?.name || "الفرع"}</h3>
            <p style={{ margin:"4px 0 0", fontSize:"12px", color:"#64748b" }}>ابحث عن مكان، أو اضغط على الخريطة، أو اسحب الدبوس لتحديد الموقع بدقة</p>
          </div>
          <button onClick={onClose} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"6px 10px", cursor:"pointer", background:"white" }}>✕</button>
        </div>

        <div style={{ padding:"14px 22px 0", display:"flex", gap:"8px", position:"relative" }}>
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } }}
            placeholder="ابحث عن مكان (اسم مدينة، شارع، منطقة...)"
            style={{ flex:1, padding:"11px 14px", border:"1px solid #e2e8f0", borderRadius:"12px", fontFamily:"inherit", outline:"none" }}
          />
          <button onClick={runSearch} disabled={searching} style={{ padding:"11px 16px", background:"#4f46e5", color:"white", border:"none", borderRadius:"12px", fontWeight:800, cursor:"pointer", fontFamily:"inherit" }}>
            {searching ? "..." : "🔍 بحث"}
          </button>
          <button onClick={useMyLocation} disabled={locating} title="استخدام موقعي الحالي" style={{ padding:"11px 14px", background:"#f0f9ff", color:"#0284c7", border:"1px solid #bae6fd", borderRadius:"12px", fontWeight:800, cursor:"pointer", fontFamily:"inherit", whiteSpace:"nowrap" }}>
            {locating ? "..." : "🧭 موقعي"}
          </button>
          {searchResults.length > 0 && (
            <div style={{ position:"absolute", top:"52px", right:"22px", left:"110px", background:"white", border:"1px solid #e2e8f0", borderRadius:"14px", boxShadow:"0 12px 28px rgba(15,23,42,0.15)", zIndex:10, maxHeight:"220px", overflowY:"auto" }}>
              {searchResults.map((r, i) => (
                <div key={i} onClick={() => pickSearchResult(r)} style={{ padding:"10px 14px", cursor:"pointer", fontSize:"12px", borderBottom: i < searchResults.length-1 ? "1px solid #f1f5f9" : "none" }}
                  onMouseEnter={e => (e.currentTarget.style.background = "#f8fafc")} onMouseLeave={e => (e.currentTarget.style.background = "white")}>
                  {r.display_name}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ padding:"14px 22px" }}>
          <div ref={mapContainerRef} style={{ width:"100%", height:"340px", borderRadius:"16px", overflow:"hidden", border:"1px solid #e2e8f0", background:"#f1f5f9" }} />
          {!ready && <div style={{ textAlign:"center", fontSize:"12px", color:"#94a3b8", marginTop:"8px" }}>جاري تحميل الخريطة...</div>}
          {coords && (
            <div style={{ marginTop:"10px", fontSize:"12px", color:"#475569", background:"#f8fafc", borderRadius:"10px", padding:"9px 12px", display:"flex", justifyContent:"space-between", flexWrap:"wrap", gap:"8px" }}>
              <span>📍 {coords.lat.toFixed(6)}, {coords.lng.toFixed(6)}</span>
              <button onClick={copyGoogleMapsLink} style={{ border:"none", background:"transparent", color:"#4f46e5", fontWeight:800, cursor:"pointer", fontFamily:"inherit", fontSize:"12px" }}>نسخ رابط Google Maps</button>
            </div>
          )}
        </div>

        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px", padding:"0 22px 22px" }}>
          <button onClick={shareAsImage} disabled={!coords} style={{ padding:"13px", background: coords ? "linear-gradient(135deg, #0ea5e9, #0284c7)" : "#f1f5f9", color: coords ? "white" : "#94a3b8", border:"none", borderRadius:"12px", fontWeight:800, cursor: coords ? "pointer" : "not-allowed", fontFamily:"inherit" }}>
            📤 مشاركة الموقع كصورة
          </button>
          <button onClick={handleSave} disabled={!coords || saving} style={{ padding:"13px", background: coords ? "linear-gradient(135deg, #4f46e5, #7c3aed)" : "#f1f5f9", color: coords ? "white" : "#94a3b8", border:"none", borderRadius:"12px", fontWeight:900, cursor: coords ? "pointer" : "not-allowed", fontFamily:"inherit" }}>
            {saving ? "جاري الحفظ..." : "💾 حفظ الموقع"}
          </button>
        </div>
      </div>
    </div>
  );
};

const MultiSelectDropdown = ({
  options, selected, onChange, label = "الأقسام", minWidth = "220px",
}: {
  options: any[]; selected: string[]; onChange: (ids: string[]) => void; label?: string; minWidth?: string;
}) => {
  const [open, setOpen] = useState(false);
  const allSelected = selected.length === 0;
  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  };
  const summary = allSelected ? `كل ${label}` : selected.length === 1
    ? (options.find(o => String(o.id) === selected[0])?.name || `قسم واحد`)
    : `${selected.length} أقسام محددة`;
  return (
    <div style={{ position:"relative", minWidth }}>
      <button type="button" onClick={() => setOpen(v => !v)}
        style={{ width:"100%", minWidth, padding:"10px 13px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none", color:"#475569", display:"flex", justifyContent:"space-between", alignItems:"center", gap:"8px", cursor:"pointer", fontFamily:"inherit" }}>
        <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{summary}</span><span style={{ fontSize:"11px" }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && <div onClick={e => e.stopPropagation()} style={{ position:"absolute", zIndex:80, top:"calc(100% + 5px)", right:0, width:"min(320px, 90vw)", maxHeight:"280px", overflowY:"auto", background:"white", border:"1px solid #cbd5e1", borderRadius:"12px", boxShadow:"0 12px 30px rgba(15,23,42,.18)", padding:"7px" }}>
        <label style={{ display:"flex", alignItems:"center", gap:"8px", padding:"9px 10px", borderBottom:"1px solid #f1f5f9", cursor:"pointer", fontWeight:"800", fontSize:"13px" }}>
          <input type="checkbox" checked={allSelected} onChange={() => onChange([])} /> كل {label}
        </label>
        {options.map(option => {
          const id = String(option.id);
          return <label key={id} style={{ display:"flex", alignItems:"center", gap:"8px", padding:"8px 10px", cursor:"pointer", fontSize:"13px" }}>
            <input type="checkbox" checked={selected.includes(id)} onChange={() => toggle(id)} />
            <span>{option.name}</span>
          </label>;
        })}
      </div>}
    </div>
  );
};


const DashboardPlus = ({ employees, requests, vacationTypes, departments, getStatus, onNewEmp, onDirect, onExport, onGo }: any) => {
  const now = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const todayS = iso(now);
  const in7 = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const approved = requests.filter((r: any) => r.status === "approved");
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 3 + i, 1); return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("ar-EG", { month: "short" }), cur: i === 3 }; });
  const perMonth = months.map(m => ({ ...m, days: approved.filter((r: any) => String(r.effective_start_date || r.start_date).slice(0, 7) === m.key).reduce((s: number, r: any) => s + (Number(r.days) || 0), 0), count: approved.filter((r: any) => String(r.effective_start_date || r.start_date).slice(0, 7) === m.key).length })).reverse();
  const maxD = Math.max(1, ...perMonth.map(m => m.days));
  const upcoming = approved.map((r: any) => ({ r, s: String(r.effective_start_date || r.start_date).slice(0, 10) })).filter((x: any) => x.s >= todayS && x.s <= in7).sort((a: any, b: any) => a.s.localeCompare(b.s));
  const depts = departments.map((d: any) => { const es = employees.filter((e: any) => e.department_id === d.id); const on = es.filter((e: any) => getStatus(e) === "إجازة").length; const avg = es.length ? Math.round(es.reduce((s: number, e: any) => s + (Number(e.balance) || 0), 0) / es.length * 10) / 10 : 0; return { d, n: es.length, on, avg }; }).filter((x: any) => x.n > 0);
  const card = { background: "white", borderRadius: "20px", border: "1px solid #eef0f6", boxShadow: "0 10px 28px rgba(30, 41, 59, 0.06)", padding: "22px" } as any;
  const title = (t: string, sub: string, g: string[]) => (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
      <div style={{ width: 40, height: 40, borderRadius: 12, background: `linear-gradient(135deg, ${g[0]}, ${g[1]})`, boxShadow: `0 8px 18px ${g[0]}55`, flexShrink: 0 }} />
      <div><div style={{ fontWeight: 900, fontSize: 16, color: "#1e293b" }}>{t}</div><div style={{ fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>{sub}</div></div>
    </div>
  );
  const qa = (label: string, g: string[], fn: any, icon: string) => (
    <button onClick={fn} style={{ flex: "1 1 190px", display: "flex", alignItems: "center", gap: 12, background: `linear-gradient(135deg, ${g[0]}, ${g[1]})`, color: "white", border: "none", borderRadius: 18, padding: "16px 20px", fontWeight: 900, fontSize: 15, cursor: "pointer", fontFamily: "inherit", boxShadow: `0 10px 24px ${g[0]}55`, transition: "transform .2s" }} onMouseEnter={e => (e.currentTarget.style.transform = "translateY(-3px)")} onMouseLeave={e => (e.currentTarget.style.transform = "none")}>
      <span style={{ width: 36, height: 36, borderRadius: 11, background: "rgba(255,255,255,.22)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>{icon}</span>{label}
    </button>
  );
  const BW = 54, GAP = 26, H = 170, W = months.length * (BW + GAP) + GAP;
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
        {qa("موظف جديد", ["#4f46e5", "#7c3aed"], onNewEmp, "＋")}
        {qa("إضافة إجازة مباشرة", ["#f59e0b", "#d97706"], onDirect, "☀")}
        {qa("تصدير الموظفين Excel", ["#10b981", "#059669"], onExport, "⇩")}
        {qa("مراجعة الطلبات", ["#0ea5e9", "#2563eb"], () => onGo("requests"), "✓")}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 20 }}>
        <div style={card}>
          {title("الإجازات المعتمدة شهريًا", "عدد أيام الإجازة حسب شهر البداية (٣ شهور سابقة · الحالي · شهرين قادمين)", ["#6366f1", "#4f46e5"])}
          <svg viewBox={`0 0 ${W} ${H + 46}`} style={{ width: "100%", height: "auto", maxHeight: 260 }}>
            <defs><linearGradient id="dpBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#818cf8" /><stop offset="100%" stopColor="#4f46e5" /></linearGradient><linearGradient id="dpCur" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#fbbf24" /><stop offset="100%" stopColor="#d97706" /></linearGradient></defs>
            {[0, .25, .5, .75, 1].map(f => <line key={f} x1="0" x2={W} y1={H - H * f + 20} y2={H - H * f + 20} stroke="#eef0f6" strokeWidth="1" />)}
            {perMonth.map((m, i) => { const h = Math.round(m.days / maxD * (H - 10)); const x = GAP + i * (BW + GAP); return (
              <g key={m.key}>
                <title>{`${m.label}: ${m.days} يوم في ${m.count} طلب`}</title>
                <rect x={x} y={H + 20 - Math.max(h, 3)} width={BW} height={Math.max(h, 3)} rx="10" fill={m.cur ? "url(#dpCur)" : "url(#dpBar)"} opacity={m.days ? 1 : .25} />
                <text x={x + BW / 2} y={H + 14 - Math.max(h, 3)} textAnchor="middle" fontSize="14" fontWeight="900" fill="#1e293b">{m.days}</text>
                <text x={x + BW / 2} y={H + 42} textAnchor="middle" fontSize="13" fontWeight="800" fill={m.cur ? "#d97706" : "#64748b"}>{m.label}</text>
              </g>); })}
          </svg>
        </div>
        <div style={card}>
          {title("إجازات قادمة خلال ٧ أيام", `${upcoming.length} إجازة معتمدة تبدأ قريبًا`, ["#f59e0b", "#d97706"])}
          <div style={{ display: "grid", gap: 8, maxHeight: 250, overflowY: "auto" }}>
            {upcoming.length === 0 && <div style={{ textAlign: "center", color: "#94a3b8", fontWeight: 700, padding: 24, fontSize: 13 }}>لا توجد إجازات تبدأ خلال الأسبوع القادم</div>}
            {upcoming.map(({ r, s }: any) => { const emp = employees.find((e: any) => String(e.id) === String(r.employee_id)); const dept = departments.find((d: any) => d.id === emp?.department_id); const vt = vacationTypes.find((v: any) => String(v.id) === String(r.vacation_type_id)); const diff = Math.round((new Date(s + "T00:00:00").getTime() - new Date(todayS + "T00:00:00").getTime()) / 86400000);
              return (
                <div key={r.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, background: "#f8fafc", borderRadius: 14, padding: "10px 14px", border: "1px solid #eef0f6" }}>
                  <div><div style={{ fontWeight: 800, fontSize: 13, color: "#1e293b" }}>{emp?.name || r.employee_name}</div><div style={{ fontSize: 11, color: "#94a3b8", fontWeight: 700 }}>{dept?.name || ""}{vt ? ` · ${vt.name}` : ""} · {r.days} يوم</div></div>
                  <span style={{ background: diff === 0 ? "#fef3c7" : "#eef2ff", color: diff === 0 ? "#92400e" : "#4338ca", padding: "4px 12px", borderRadius: 99, fontSize: 11, fontWeight: 900, whiteSpace: "nowrap" }}>{diff === 0 ? "اليوم" : diff === 1 ? "غدًا" : `بعد ${diff} أيام`}</span>
                </div>); })}
          </div>
        </div>
      </div>
      <div style={card}>
        {title("ملخص الأقسام", "الموظفون في إجازة الآن ومتوسط الرصيد لكل قسم", ["#a855f7", "#9333ea"])}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14 }}>
          {depts.map(({ d, n, on, avg }: any) => { const pct = Math.round(on / n * 100); const bc = avg < 5 ? "#ef4444" : avg < 10 ? "#f59e0b" : "#10b981"; return (
            <div key={d.id} style={{ border: "1px solid #eef0f6", borderRadius: 16, padding: 16, background: "#fcfcff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}><b style={{ color: "#1e293b", fontSize: 14 }}>{d.name}</b><span style={{ fontSize: 11, color: "#64748b", fontWeight: 800, background: "#eef2ff", padding: "2px 10px", borderRadius: 99 }}>{n} موظف</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 800, color: "#64748b", marginBottom: 6 }}><span>في إجازة الآن</span><span style={{ color: on ? "#d97706" : "#10b981" }}>{on} ({pct}%)</span></div>
              <div style={{ height: 7, background: "#eef0f6", borderRadius: 99, overflow: "hidden", marginBottom: 12 }}><div style={{ height: "100%", width: `${Math.max(pct, on ? 4 : 0)}%`, background: "linear-gradient(90deg,#f59e0b,#d97706)", borderRadius: 99 }} /></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 800, color: "#64748b", marginBottom: 6 }}><span>متوسط الرصيد</span><span style={{ color: bc }}>{avg} يوم</span></div>
              <div style={{ height: 7, background: "#eef0f6", borderRadius: 99, overflow: "hidden" }}><div style={{ height: "100%", width: `${Math.min(100, avg / 30 * 100)}%`, background: bc, borderRadius: 99 }} /></div>
            </div>); })}
          {depts.length === 0 && <div style={{ color: "#94a3b8", fontWeight: 700, fontSize: 13 }}>لا توجد أقسام بها موظفون</div>}
        </div>
      </div>
    </div>
  );
};

// ==================== خطة الإجازات: المنطق ====================
// القاعدة (حسب محمد): الموظف يحتسب أيام عمله من تاريخ عودته، كل الأيام (بدون ويك إند أو عطلات رسمية) حتى ينزل إجازة.
// آخر يوم عمل D، اليوم التالي يوم سفر، وتبدأ الإجازة (start_date في الطلب) في D+2، وتاريخ العودة = آخر يوم إجازة + 1.
// أيام العمل المتواصلة قبل الإجازة = start - العودة - 1، ويجب ألا تزيد عن الحد (20 أو 25).
type LPCfg = { maxDays: number; overlap: "all" | "any" };
const LP_NEAR = 5; // أقل من أو يساوي 5 أيام على الحد = لون أصفر
const LP_DEFAULT: LPCfg = { maxDays: 20, overlap: "all" };
type LPItem = { key: string; employee_id: string; start: string; days: number; back?: string; pending?: boolean };
const lpAddCache = new Map<string, string>();
const lpAdd = (iso: string, n: number) => { const ck = iso + "|" + n; const hit = lpAddCache.get(ck); if (hit) return hit; const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); const out = d.toISOString().slice(0, 10); if (lpAddCache.size > 200000) lpAddCache.clear(); lpAddCache.set(ck, out); return out; };
const lpDiff = (a: string, b: string) => Math.round((new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000);
const lpBack = (it: { start: string; days: number; back?: string }) => it.back || lpAdd(it.start, Number(it.days) || 0);
// أيام الغياب = أيام الإجازة فقط (يوم السفر قبل البداية ليس عمل ولا غياب)
const lpAbsent = (it: { start: string; days: number; back?: string }) => { const n = Math.max(0, lpDiff(it.start, lpBack(it))); return Array.from({ length: n }, (_, i) => lpAdd(it.start, i)); };
const lpParseCfg = (rows: any[]): LPCfg => {
  const m: any = {}; (rows || []).forEach(r => { m[r.key] = r.value; });
  const n = Number(m.max_work_days);
  return { maxDays: n > 0 ? n : LP_DEFAULT.maxDays, overlap: m.overlap_mode === "any" ? "any" : "all" };
};
const lpDate = (v: any) => (v ? String(v).slice(0, 10) : "");
// عناصر الإجازات: كل الطلبات المعتمدة والمعلّقة (بدون الراحة والمأمورية لأنها لا تقطع فترة العمل)
const lpItemsFromRequests = (requests: any[], vacationTypes: any[] = []): LPItem[] => requests
  .filter(r => (r.status === "approved" || r.status === "pending") && !isRestVacationRequest(r, vacationTypes) && !isMissionVacationRequest(r, vacationTypes))
  .map(r => {
    const start = lpDate(r.effective_start_date || r.start_date);
    return { key: "r" + r.id, employee_id: String(r.employee_id), start, days: Number(r.days) || 0, back: r.actual_return_date ? lpDate(r.actual_return_date) : undefined, pending: r.status === "pending" };
  }).filter(it => it.start && it.days > 0);
// إجازات مسجلة على الموظف مباشرة (حالة إجازة + بداية + عودة) بدون طلب مقابل لها
const lpItemsFromEmployees = (emps: any[], items: LPItem[], today: string): LPItem[] => (emps || []).filter(e => e.status === "إجازة" && lpDate(e.leave_start_date) && lpDate(e.return_date) > today)
  .filter(e => !items.some(it => it.employee_id === String(e.id) && lpAbsent(it).includes(today)))
  .map(e => ({ key: "e" + e.id, employee_id: String(e.id), start: lpDate(e.leave_start_date), days: Math.max(1, lpDiff(lpDate(e.leave_start_date), lpDate(e.return_date))), back: lpDate(e.return_date) }));
// تاريخ آخر عودة قبل تاريخ معيّن: أحدث (تاريخ عودة الموظف / نهاية إجازة سابقة)، وإلا تاريخ التعيين
const lpReturnBefore = (emp: any, items: LPItem[], start: string, excludeKey = ""): string => {
  const c: string[] = [];
  const ret = lpDate(emp?.return_date); const hire = lpDate(emp?.hire_date);
  if (ret && ret <= lpAdd(start, -1)) c.push(ret);
  items.forEach(it => { if (it.key !== excludeKey && it.start < start) { const b = lpBack(it); if (b <= lpAdd(start, -1)) c.push(b); } });
  if (!c.length && hire && hire <= lpAdd(start, -1)) c.push(hire);
  return c.sort().pop() || "";
};
type LPWarn = { type: "limit" | "over" | "due" | "overlap" | "nocover"; employee_id: string; msg: string; key?: string };
const lpCheck = (items: LPItem[], subs: any[], cfg: LPCfg, nameOf: (id: string) => string, emps: any[], today: string): LPWarn[] => {
  const out: LPWarn[] = [];
  const byEmp: Record<string, LPItem[]> = {}; items.forEach(it => { (byEmp[it.employee_id] = byEmp[it.employee_id] || []).push(it); });
  const empMap: Record<string, any> = {}; (emps || []).forEach((e: any) => { empMap[String(e.id)] = e; });
  const empOf = (id: string) => empMap[id];
  // 1) حد أيام العمل المتواصلة قبل كل إجازة قادمة
  items.forEach(it => {
    if (it.start < today) return;
    const emp = empOf(it.employee_id); if (!emp) return;
    const r = lpReturnBefore(emp, byEmp[it.employee_id] || [], it.start, it.key); if (!r) return;
    const stint = lpDiff(r, it.start) - 1;
    if (stint > cfg.maxDays) out.push({ type: "limit", employee_id: it.employee_id, key: it.key, msg: `${nameOf(it.employee_id)}: هيشتغل ${stint} يوم متواصل (من عودته ${r}) قبل إجازة ${it.start} (الحد ${cfg.maxDays}، آخر موعد للنزول ${lpAdd(r, cfg.maxDays + 1)})` });
  });
  // 2) موظفين شغالين الآن بدون إجازة قادمة: تجاوز أو اقتراب من الحد
  (emps || []).forEach((emp: any) => {
    const id = String(emp.id); const mine = byEmp[id] || [];
    if (mine.some(it => it.start >= today)) return;
    if (mine.some(it => lpAbsent(it).includes(today))) return;
    const r = lpReturnBefore(emp, mine, lpAdd(today, 1)); if (!r) return;
    const stint = lpDiff(r, today) + 1; const deadline = lpAdd(r, cfg.maxDays + 1);
    if (stint > cfg.maxDays) out.push({ type: "over", employee_id: id, msg: `${nameOf(id)}: شغال ${stint} يوم متواصل من ${r} بدون إجازة مجدولة (الحد ${cfg.maxDays})` });
    else if (cfg.maxDays - stint <= LP_NEAR) out.push({ type: "due", employee_id: id, msg: `${nameOf(id)}: شغال ${stint} يوم من ${r} وباقي ${cfg.maxDays - stint} يوم على الحد. آخر موعد لبدء الإجازة ${deadline}` });
  });
  // 3) تداخل الموظف مع البدلاء (أيام الإجازة فقط)
  const abs: Record<string, Set<string>> = {};
  items.forEach(it => { const s = (abs[it.employee_id] = abs[it.employee_id] || new Set()); lpAbsent(it).forEach(d => s.add(d)); });
  const subMap: Record<string, string[]> = {};
  subs.forEach(s => { const e = String(s.employee_id), b = String(s.substitute_id); (subMap[e] = subMap[e] || []).push(b); });
  const rng = (days: string[]) => { if (days.length === 1) return days[0]; return lpDiff(days[0], days[days.length - 1]) + 1 === days.length ? `${days[0]} → ${days[days.length - 1]} (${days.length} يوم)` : `${days.length} يوم متفرقة بين ${days[0]} و ${days[days.length - 1]}`; };
  if (cfg.overlap === "any") {
    const seen = new Set<string>();
    Object.keys(subMap).forEach(e => subMap[e].forEach(b => {
      const pk = [e, b].sort().join("|"); if (seen.has(pk)) return; seen.add(pk);
      const A = abs[e], B = abs[b]; if (!A || !B) return;
      const common = Array.from(A).filter(d => B.has(d) && d >= today).sort();
      if (common.length) out.push({ type: "overlap", employee_id: e, msg: `${nameOf(e)} و بديله ${nameOf(b)} غايبين معًا: ${rng(common)}` });
    }));
  } else {
    Object.keys(subMap).forEach(e => {
      const A = abs[e]; if (!A) return;
      const uncovered = Array.from(A).filter(d => d >= today && subMap[e].every(b => abs[b] && abs[b].has(d))).sort();
      if (uncovered.length) out.push({ type: "nocover", employee_id: e, msg: `${nameOf(e)}: كل البدلاء (${subMap[e].map(nameOf).join("، ")}) غايبين معه: ${rng(uncovered)}` });
    });
  }
  return out;
};
// قائمة اختيار بديل مع بحث: نفس الشكل (select) + خانة بحث بالاسم أو الكود تفلتر القائمة، وعند بقاء نتيجة واحدة بتتحدد تلقائيًا
const LPSubPicker = ({ options, value, onChange, inputStyle, dataLp }: { options: { id: string; name: string; code?: string; mark?: boolean }[]; value: string; onChange: (v: string) => void; inputStyle: any; dataLp?: string }) => {
  const [q, setQ] = React.useState("");
  const prevVal = React.useRef(value);
  React.useEffect(() => { if (prevVal.current && !value) setQ(""); prevVal.current = value; }, [value]);
  const norm = (t: any) => String(t ?? "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[\u064B-\u0652]/g, "").trim();
  const nq = norm(q);
  const shown = nq ? options.filter(o => norm(o.name).includes(nq) || norm(o.code).includes(nq)) : options;
  const list = value && !shown.some(o => o.id === value) ? [...shown, ...options.filter(o => o.id === value)] : shown;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
      <input data-lp={dataLp ? dataLp + "-q" : undefined} type="search" placeholder="🔍 ابحث بالاسم أو الكود" value={q}
        onChange={ev => { const v = ev.target.value; setQ(v); const n = norm(v); if (n) { const m = options.filter(o => norm(o.name).includes(n) || norm(o.code).includes(n)); if (m.length === 1) onChange(m[0].id); } }}
        style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }} />
      <select data-lp={dataLp} style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }} value={value} onChange={ev => onChange(ev.target.value)}>
        <option value="">{nq ? `اختر بديل... (${shown.length} نتيجة)` : "اختر بديل..."}</option>
        {list.map(o => <option key={o.id} value={o.id}>{o.name}{o.mark ? " ·" : ""}</option>)}
      </select>
    </div>
  );
};
// تخطيط بالدفعات: الموظفون (الأقرب لحد الأيام أولاً) يتقسموا على دفعات، وكل دفعة بتنزل خلال "نافذة" أيام قليلة (مش في نفس اليوم)،
// والدفعة اللي بعدها تبدأ لما آخر واحد في الدفعة اللي قبلها يرجع (+ فاصل اختياري). الحد 20 والتداخل مع البدلاء تحذيرات بس.
const lpBatchPlan = (opts: { employees: any[]; items: LPItem[]; cfg: LPCfg; from: string; daysEach: number; batchSize: number; windowDays: number; gap: number; assign?: Record<string, number>; fixed?: Record<string, { start: string; days: number }> }) => {
  const { employees, items, cfg, from, daysEach } = opts; const assign = opts.assign || {}; const fixed = opts.fixed || {};
  const size = Math.max(1, Math.floor(opts.batchSize) || 1); const W = Math.max(1, Math.floor(opts.windowDays) || 1); const gap = Math.max(0, Math.floor(opts.gap) || 0);
  const byEmp: Record<string, LPItem[]> = {}; items.forEach(it => { (byEmp[it.employee_id] = byEmp[it.employee_id] || []).push(it); });
  const ready: any[] = []; const skipped: any[] = [];
  employees.forEach(e => {
    const id = String(e.id); const r = lpReturnBefore(e, byEmp[id] || [], lpAdd(from, 3650));
    const L = Math.min(daysEach, Math.floor(Number(e.balance) || 0));
    if (!r) skipped.push({ employee_id: id, r: "", start: "", days: L, note: "لا يوجد تاريخ عودة أو تعيين للموظف" });
    else if (L < 1) skipped.push({ employee_id: id, r, start: "", days: 0, note: "الرصيد لا يكفي" });
    else ready.push({ id, r, L, latest: lpAdd(r, cfg.maxDays + 1), minS: lpAdd(r, 2), name: String(e.name || "") });
  });
  ready.sort((a, b) => a.latest.localeCompare(b.latest) || a.name.localeCompare(b.name));
  const out: any[] = []; let base = from;
  // توزيع الموظفين على الدفعات: التلقائي بالترتيب، أو حسب اختيار المستخدم (assign) مع الإبقاء على ترقيم الدفعات
  const groups: Record<number, any[]> = {};
  ready.forEach((m, idx) => { const bn = assign[m.id] > 0 ? Math.floor(assign[m.id]) : Math.floor(idx / size) + 1; (groups[bn] = groups[bn] || []).push(m); });
  Object.keys(groups).map(Number).sort((a, b) => a - b).forEach(bn => {
    const members = groups[bn]; let lastBack = base;
    members.forEach((m, j) => {
      const fx = fixed[m.id];
      const want = lpAdd(base, Math.floor((j * W) / members.length)); const start = fx ? fx.start : (want < m.minS ? m.minS : want); const L = fx ? fx.days : m.L;
      const notes: string[] = [];
      if (fx) notes.push("تاريخ معدّل يدويًا");
      else if (start > want) notes.push("اتأخر عن موعده في الدفعة لأن هذا أقرب موعد مسموح بعد عودته");
      if (start > m.latest) notes.push(`⚠ يتجاوز الحد بـ ${lpDiff(m.latest, start)} يوم (تحذير فقط، آخر موعد ${m.latest})`);
      if (L < daysEach && !fx) notes.push(`المدة ${L} يوم (حسب الرصيد)`);
      const back = lpAdd(start, L); if (back > lastBack) lastBack = back;
      out.push({ employee_id: m.id, r: m.r, start, days: L, batch: bn, manual: !!fx, note: notes.join(" · ") });
    });
    base = lpAdd(lastBack, gap);
  });
  return [...out, ...skipped];
};
const LP_BATCH_COLORS = [{ bg: "#e0e7ff", fg: "#3730a3" }, { bg: "#d1fae5", fg: "#065f46" }, { bg: "#fef3c7", fg: "#92400e" }, { bg: "#fce7f3", fg: "#9d174d" }, { bg: "#cffafe", fg: "#155e75" }, { bg: "#ede9fe", fg: "#5b21b6" }];
const lpSuggest = (opts: { employees: any[]; items: LPItem[]; subs: any[]; cfg: LPCfg; from: string; to: string; daysEach: number; nameOf: (id: string) => string; today: string }) => {
  const { employees, subs, cfg, from, to, daysEach, nameOf, today } = opts;
  const items: LPItem[] = [...opts.items]; const result: any[] = [];
  const subCount = (id: string) => subs.filter(s => String(s.employee_id) === id).length;
  const rOf = (emp: any) => lpReturnBefore(emp, items.filter(x => x.employee_id === String(emp.id)), lpAdd(to, 3650));
  // الأكثر استعجالاً (أقرب آخر موعد للنزول) يتجدول أولاً
  const pool = employees.map(e => ({ e, r: rOf(e) })).sort((a, b) => (a.r ? lpAdd(a.r, cfg.maxDays + 1) : "9999").localeCompare(b.r ? lpAdd(b.r, cfg.maxDays + 1) : "9999") || subCount(String(a.e.id)) - subCount(String(b.e.id)));
  // فحص محدود: فقط الموظف وبدلاؤه ومن هو بديل لهم (بدل فحص كل الموظفين لكل تاريخ، وده كان بيجمّد الصفحة)
  const subsBy: Record<string, string[]> = {}; const coveredBy: Record<string, string[]> = {};
  subs.forEach(s => { const e = String(s.employee_id), b = String(s.substitute_id); (subsBy[e] = subsBy[e] || []).push(b); (coveredBy[b] = coveredBy[b] || []).push(e); });
  const empById: Record<string, any> = {}; employees.forEach(e => { empById[String(e.id)] = e; });
  let scope = new Set<string>(); let scopedItems: LPItem[] = []; let scopedEmps: any[] = []; let scopedSubs: any[] = [];
  const setScope = (id: string) => {
    scope = new Set<string>([id]); (subsBy[id] || []).forEach(b => scope.add(b));
    (coveredBy[id] || []).forEach(e => { scope.add(e); (subsBy[e] || []).forEach(b => scope.add(b)); });
    scopedItems = items.filter(x => scope.has(x.employee_id)); scopedEmps = Array.from(scope).map(i => empById[i]).filter(Boolean);
    scopedSubs = subs.filter(s => scope.has(String(s.employee_id)));
  };
  const scopedWarn = (extra?: LPItem) => lpCheck(extra ? [...scopedItems, extra] : scopedItems, scopedSubs, cfg, nameOf, scopedEmps, today).filter(w => w.type === "overlap" || w.type === "nocover" || w.type === "limit");
  const baseMsgs = () => new Set(scopedWarn().map(w => w.msg));
  const deptOf = (id: string) => empById[id]?.department_id;
  // عدد الغائبين في كل يوم لكل قسم (محسوب مرة واحدة ويتحدث عند إضافة إجازة)
  const deptMaps: Record<string, Record<string, number>> = {};
  const addToDept = (it: LPItem) => { const k = String(deptOf(it.employee_id)); const m = (deptMaps[k] = deptMaps[k] || {}); lpAbsent(it).forEach(d => { m[d] = (m[d] || 0) + 1; }); };
  items.forEach(addToDept);
  const deptAbs = (dep: any) => deptMaps[String(dep)] || {};
  for (const { e: emp, r } of pool) {
    const id = String(emp.id);
    const L = Math.min(daysEach, Math.floor(Number(emp.balance) || 0));
    if (!r) { result.push({ employee_id: id, r: "", start: "", days: L, note: "لا يوجد تاريخ عودة أو تعيين للموظف" }); continue; }
    if (L < 1) { result.push({ employee_id: id, r, start: "", days: 0, note: "الرصيد لا يكفي" }); continue; }
    setScope(id);
    const base = baseMsgs();
    const minS = lpAdd(r, 2); const latest = lpAdd(r, cfg.maxDays + 1);
    const lo = from > minS ? from : minS;
    const overdue = latest < lo;
    if (!overdue && lo > to) { result.push({ employee_id: id, r, start: "", days: L, note: `عودته ${r}، خارج النطاق المحدد (آخر موعد للنزول ${latest})` }); continue; }
    const hi = overdue ? lpAdd(lo, 10) : (latest < to ? latest : to);
    const cands: string[] = [];
    if (overdue) for (let s = lo; s <= hi; s = lpAdd(s, 1)) cands.push(s);
    else for (let s = hi; s >= lo; s = lpAdd(s, -1)) cands.push(s);
    let best: { start: string; score: number } | null = null;
    for (const s of cands) {
      const cand: LPItem = { key: "p" + id, employee_id: id, start: s, days: L };
      const w = scopedWarn(cand).filter(x => !base.has(x.msg));
      if (w.length && !(overdue && w.every(x => x.type === "limit"))) continue;
      let score = 0; const dm = deptAbs(emp.department_id);
      lpAbsent(cand).forEach(d => { score += dm[d] || 0; });
      if (!best || score < best.score) best = { start: s, score };
      if (score === 0) break;
    }
    if (best) {
      { const added: LPItem = { key: "p" + id, employee_id: id, start: best.start, days: L }; items.push(added); addToDept(added); }
      result.push({ employee_id: id, r, start: best.start, days: L, note: [overdue ? "متأخر عن الحد بالفعل" : "", L < daysEach ? `المدة ${L} يوم (حسب الرصيد)` : "", best.score ? `يتقاطع مع ${best.score} يوم غياب لزملاء من نفس القسم` : ""].filter(Boolean).join(" · ") });
    } else result.push({ employee_id: id, r, start: "", days: L, note: `لا توجد بداية مناسبة (آخر موعد للنزول ${latest}) بدون تداخل مع البدلاء` });
  }
  return result;
};

// ==================== خطة الإجازات: تصدير / طباعة / مشاركة ====================
const lpEsc = (v: any) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
const lpHTML = (title: string, headers: string[], rows: any[][]) =>
  `<html dir="rtl"><head><meta charset="utf-8"><title>${lpEsc(title)}</title><style>body{font-family:Arial,Tahoma,sans-serif;padding:24px;direction:rtl;background:#fff}h2{color:#1e293b;margin:0 0 4px}p{color:#64748b;font-size:12px;margin:0 0 14px}table{border-collapse:collapse;width:100%;border:2px solid #94a3b8;font-size:13px}th{background:#4f46e5;color:#fff;font-weight:900;border:1px solid #94a3b8;padding:10px 8px;text-align:center}td{border:1px solid #94a3b8;padding:9px 8px;text-align:center;color:#1e293b}tr:nth-child(even) td{background:#fafafa}</style></head><body><h2>${lpEsc(title)}</h2><p>${new Date().toISOString().slice(0, 10)} · ${rows.length} صف</p><table><thead><tr>${headers.map(h => `<th>${lpEsc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${lpEsc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></body></html>`;
const lpExcel = (title: string, headers: string[], rows: any[][]) => {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows.map(r => r.map(c => c ?? ""))]);
  ws["!cols"] = headers.map((h, i) => ({ wch: Math.min(40, Math.max(String(h).length + 4, ...rows.map(r => String(r[i] ?? "").length + 2))) }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 30));
  (wb as any).Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(wb, `${title}-${new Date().toISOString().slice(0, 10)}.xlsx`);
};
const lpPrint = (title: string, headers: string[], rows: any[][]) => printHTMLContent(lpHTML(title, headers, rows));
const lpShareImage = async (title: string, headers: string[], rows: any[][]) => {
  const wrap = document.createElement("div");
  wrap.style.cssText = "position:fixed;top:-9999px;left:-9999px;background:#fff;width:1100px;";
  wrap.innerHTML = lpHTML(title, headers, rows);
  document.body.appendChild(wrap);
  try {
    const canvas = await html2canvas(wrap, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
    document.body.removeChild(wrap);
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], `${title}-${new Date().toISOString().slice(0, 10)}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title }); } catch {} }
      else { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = file.name; a.click(); URL.revokeObjectURL(url); }
    }, "image/png");
  } catch (e: any) { try { document.body.removeChild(wrap); } catch {} alert("تعذر تجهيز الصورة: " + (e?.message || "")); }
};
const lpBtnS = (bg: string, col = "white") => ({ background: bg, color: col, border: "none", borderRadius: 12, padding: "9px 14px", fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit" } as any);
// شريط الأدوات فوق الجداول: تصدير Excel / طباعة / مشاركة صورة / حذف المحدد
const LPBar = ({ count, total, data, title, canDelete, deleteLabel, onDelete }: any) => {
  const get = () => data();
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", margin: "0 0 12px" }}>
      <span style={{ fontSize: 12, fontWeight: 800, color: count ? "#4338ca" : "#94a3b8" }}>{count ? `${count} محدد من ${total}` : `لم يتم تحديد صفوف (الأزرار تعمل على الكل: ${total})`}</span>
      <div style={{ marginRight: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button data-lp="excel" style={lpBtnS("#059669")} onClick={() => { const d = get(); if (!d.rows.length) return alert("لا توجد بيانات"); lpExcel(title, d.headers, d.rows); }}>📊 Excel</button>
        <button data-lp="print" style={lpBtnS("#eef2ff", "#4338ca")} onClick={() => { const d = get(); if (!d.rows.length) return alert("لا توجد بيانات"); lpPrint(title, d.headers, d.rows); }}>🖨️ طباعة</button>
        <button data-lp="share" style={lpBtnS("#eef2ff", "#4338ca")} onClick={() => { const d = get(); if (!d.rows.length) return alert("لا توجد بيانات"); lpShareImage(title, d.headers, d.rows); }}>🖼️ مشاركة كصورة</button>
        {canDelete && <button data-lp="delete" disabled={!count} style={{ ...lpBtnS("#fee2e2", "#dc2626"), opacity: count ? 1 : 0.5 }} onClick={onDelete}>🗑️ {deleteLabel}</button>}
      </div>
    </div>
  );
};

// ==================== خطة الإجازات: الشاشة ====================
const LeavePlanScreen = ({ employees, departments, requests, vacationTypes, subs, settingsRows, canEdit, reload, onCreateRequests, onUpdateRequest, onDeleteRequests }: any) => {
  const [tab, setTab] = React.useState<"view" | "subs" | "settings" | "warn" | "plan">("view");
  const cfg = React.useMemo(() => lpParseCfg(settingsRows), [settingsRows]);
  const nameOf = (id: string) => employees.find((e: any) => String(e.id) === String(id))?.name || id;
  const deptName = (e: any) => departments.find((d: any) => d.id === e.department_id)?.name || "";
  const [q, setQ] = React.useState(""); const [deptF, setDeptF] = React.useState("all");
  const [addFor, setAddFor] = React.useState<Record<string, string>>({});
  const [msg, setMsg] = React.useState("");
  const todayS = new Date().toISOString().slice(0, 10);
  const [local, setLocal] = React.useState<LPCfg>(cfg); const [customMax, setCustomMax] = React.useState("");
  React.useEffect(() => { setLocal(cfg); }, [cfg]);
  const [pFrom, setPFrom] = React.useState(lpAdd(todayS, 1)); const [pTo, setPTo] = React.useState(lpAdd(todayS, 120)); const [pDays, setPDays] = React.useState(14); const [pMode, setPMode] = React.useState<"auto" | "batch">("auto"); const [pBatchSize, setPBatchSize] = React.useState(4); const [pWindow, setPWindow] = React.useState(3); const [pGap, setPGap] = React.useState(0); const [batchCfg, setBatchCfg] = React.useState<any>(null);
  const [pDept, setPDept] = React.useState("all"); const [pType, setPType] = React.useState<string>("");
  const [rows, setRows] = React.useState<any[]>([]); const [busy, setBusy] = React.useState(false);
  React.useEffect(() => { if (!pType && vacationTypes?.length) setPType(String(vacationTypes[0].id)); }, [vacationTypes]);
  const existing = React.useMemo(() => { const base = lpItemsFromRequests(requests, vacationTypes); return [...base, ...lpItemsFromEmployees(employees, base, new Date().toISOString().slice(0, 10))]; }, [requests, vacationTypes, employees]);
  const warnings = React.useMemo(() => lpCheck(existing, subs, cfg, nameOf, employees, todayS), [existing, subs, cfg, employees]);
  const subsOf = (id: any) => subs.filter((s: any) => String(s.employee_id) === String(id));
  const card = { background: "white", borderRadius: 20, border: "1px solid #eef0f6", boxShadow: "0 10px 28px rgba(30,41,59,0.06)", padding: 22 } as any;
  const btn = (bg: string, col = "white") => ({ background: bg, color: col, border: "none", borderRadius: 12, padding: "10px 16px", fontWeight: 800, fontSize: 13, cursor: "pointer", fontFamily: "inherit" } as any);
  const inp = { padding: "9px 12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, fontSize: 13, fontFamily: "inherit" } as any;
  const th = { border: "1px solid #94a3b8", padding: "12px 8px", backgroundColor: "#4f46e5", color: "white", fontWeight: 900, textAlign: "center" } as any;
  const td = { border: "1px solid #94a3b8", padding: "10px 8px", color: "#1e293b", textAlign: "center" } as any;
  const addSub = async (empId: string) => {
    const sid = addFor[empId]; if (!sid) return;
    if (subsOf(empId).some((s: any) => String(s.substitute_id) === sid)) return;
    const { error } = await supabase.from("employee_substitutes").insert([{ employee_id: String(empId), substitute_id: String(sid) }]);
    if (error) return alert("تعذر إضافة البديل: " + error.message);
    setAddFor({ ...addFor, [empId]: "" }); reload();
  };
  const delSub = async (id: any) => { if (!window.confirm("حذف هذا البديل؟")) return; const { error } = await supabase.from("employee_substitutes").delete().eq("id", id); if (error) return alert("تعذر الحذف: " + error.message); reload(); };
  const saveSettings = async () => {
    const pairs: [string, string][] = [["max_work_days", String(local.maxDays)], ["overlap_mode", local.overlap]];
    for (const [key, value] of pairs) {
      const ex = (settingsRows || []).find((r: any) => r.key === key);
      const res = ex ? await supabase.from("leave_plan_settings").update({ value }).eq("key", key) : await supabase.from("leave_plan_settings").insert([{ key, value }]);
      if (res.error) return alert("تعذر حفظ الإعدادات: " + res.error.message);
    }
    setMsg("تم حفظ الإعدادات ✅"); setTimeout(() => setMsg(""), 2500); reload();
  };
  const tabBtn = (id: any, label: string, badge?: number) => (
    <button onClick={() => setTab(id)} style={{ ...btn(tab === id ? "#4f46e5" : "#eef2ff", tab === id ? "white" : "#4338ca"), display: "flex", gap: 8, alignItems: "center" }}>{label}{badge ? <span style={{ background: tab === id ? "rgba(255,255,255,.25)" : "#fee2e2", color: tab === id ? "white" : "#dc2626", borderRadius: 99, padding: "0 8px", fontSize: 11 }}>{badge}</span> : null}</button>
  );
  const list = employees.filter((e: any) => (deptF === "all" || String(e.department_id) === deptF) && (!q || String(e.name).includes(q) || String(e.code).includes(q)));
  const noSubs = employees.filter((e: any) => subsOf(e.id).length === 0).length;
  // المخطط
  const propItems = rows.filter(r => r.start && r.days > 0).map(r => ({ key: "p" + r.employee_id, employee_id: r.employee_id, start: r.start, days: Number(r.days) }));
  const propWarnAll = React.useMemo(() => lpCheck([...existing, ...propItems], subs, cfg, nameOf, employees, todayS), [rows, existing, subs, cfg, employees]);
  const baseMsgs = new Set(warnings.map(w => w.msg));
  const propWarn = propWarnAll.filter(w => !baseMsgs.has(w.msg));
  const [suggesting, setSuggesting] = React.useState(false); const [planMsg, setPlanMsg] = React.useState("");
  const runSuggest = () => {
    if (suggesting) return;
    if (!pFrom || !pTo) { setPlanMsg("⚠ اختار تاريخ البداية (من) وتاريخ النهاية (إلى) الأول."); return; }
    if (pFrom > pTo) { setPlanMsg("⚠ تاريخ (من) لازم يكون قبل تاريخ (إلى)."); return; }
    const pool = employees.filter((e: any) => pDept === "all" || String(e.department_id) === pDept);
    if (!pool.length) { setPlanMsg("⚠ مفيش موظفين في القسم المختار."); return; }
    setPlanMsg(""); setSuggesting(true);
    // نؤجل الحساب لحظة عشان تظهر رسالة "جاري الحساب" قبل ما الصفحة تشتغل في الحساب
    setTimeout(() => {
      try {
        const t0 = Date.now();
        const res = pMode === "batch"
          ? lpBatchPlan({ employees: pool, items: existing, cfg, from: pFrom, daysEach: Number(pDays) || 1, batchSize: Number(pBatchSize) || 1, windowDays: Number(pWindow) || 1, gap: Number(pGap) || 0 })
          : lpSuggest({ employees: pool, items: existing, subs, cfg, from: pFrom, to: pTo, daysEach: Number(pDays) || 1, nameOf, today: todayS });
        setRows(res); setSelP([]);
        setBatchCfg(pMode === "batch" ? { empIds: pool.map((e: any) => String(e.id)), from: pFrom, daysEach: Number(pDays) || 1, size: Number(pBatchSize) || 1, win: Number(pWindow) || 1, gap: Number(pGap) || 0 } : null);
        const okN = res.filter((r: any) => r.start).length;
        setPlanMsg(res.length === 0 ? "ℹ لا يوجد موظفين لاقتراح إجازات لهم." : okN === 0 ? `ℹ اتحسبت الخطة لكن مفيش موظف اتحدد له موعد (${res.length} موظف). شوف عمود الملاحظات لكل موظف.` : `✓ تم اقتراح ${okN} إجازة من ${res.length} موظف${pMode === "batch" ? ` على ${new Set(res.filter((r: any) => r.batch).map((r: any) => r.batch)).size} دفعة` : ""} (${((Date.now() - t0) / 1000).toFixed(1)} ثانية).`);
      } catch (err: any) { console.error(err); setPlanMsg("❌ حصل خطأ أثناء حساب الخطة: " + (err?.message || "غير معروف")); }
      setSuggesting(false);
    }, 30);
  };
  // إعادة ترتيب الدفعات بعد نقل موظف أو تبديل: المواعيد بتتحسب من جديد حسب قواعد الدفعة، والتواريخ المعدّلة يدويًا بتفضل زي ما هي
  const relayoutBatches = (next: any[], msg: string) => {
    if (!batchCfg) return;
    const assign: Record<string, number> = {}; const fixed: Record<string, { start: string; days: number }> = {};
    next.forEach(r => { if (r.batch) assign[r.employee_id] = r.batch; if (r.manual && r.start) fixed[r.employee_id] = { start: r.start, days: Number(r.days) || 1 }; });
    const pool = employees.filter((e: any) => batchCfg.empIds.includes(String(e.id)));
    setRows(lpBatchPlan({ employees: pool, items: existing, cfg, from: batchCfg.from, daysEach: batchCfg.daysEach, batchSize: batchCfg.size, windowDays: batchCfg.win, gap: batchCfg.gap, assign, fixed }));
    setPlanMsg("✓ " + msg);
  };
  const moveToBatch = (id: string, bn: number) => relayoutBatches(rows.map(r => r.employee_id === id ? { ...r, batch: bn, manual: false } : r), `تم نقل الموظف إلى دفعة ${bn} وإعادة حساب المواعيد (المواعيد المعدّلة يدويًا لباقي الموظفين ثابتة).`);
  const swapSelected = () => {
    if (selP.length !== 2) return setPlanMsg("⚠ حدد موظفين اتنين بالظبط (من مربعات الاختيار) علشان تبدّل بينهم.");
    const [a, b] = selP.map(id => rows.find(r => r.employee_id === id));
    if (!a || !b || !a.batch || !b.batch) return setPlanMsg("⚠ التبديل بين موظفين ليهم دفعات في الخطة بس.");
    if (a.batch === b.batch) {
      const next = rows.map(r => r.employee_id === a.employee_id ? { ...r, start: b.start, manual: true } : r.employee_id === b.employee_id ? { ...r, start: a.start, manual: true } : r);
      setRows(next); setPlanMsg("✓ تم تبديل موعدي النزول بين الاتنين داخل نفس الدفعة."); return;
    }
    relayoutBatches(rows.map(r => r.employee_id === a.employee_id ? { ...r, batch: b.batch, manual: false } : r.employee_id === b.employee_id ? { ...r, batch: a.batch, manual: false } : r), `تم التبديل: كل واحد انتقل لدفعة التاني وإعادة حساب المواعيد.`);
  };
  const approvePlan = async () => {
    const ok = rows.filter(r => r.start && r.days > 0);
    if (!ok.length) return alert("لا توجد إجازات في الخطة");
    if (propWarn.length > 0 && !window.confirm(`الخطة فيها ${propWarn.length} تحذير جديد. هل تريد المتابعة؟`)) return;
    if (!window.confirm(`سيتم إنشاء ${ok.length} طلب إجازة بحالة (معلّق) لتتم الموافقة عليها من شاشة الطلبات. متابعة؟`)) return;
    setBusy(true); const done = await onCreateRequests(ok.map(r => ({ employee_id: r.employee_id, start_date: r.start, days: Number(r.days), vacation_type_id: pType }))); setBusy(false);
    if (done) { setRows([]); setTab("warn"); }
  };
  // ===== المتابعة =====
  const [outWeeks, setOutWeeks] = React.useState(8); const [vDept, setVDept] = React.useState("all");
  const tomorrowS = lpAdd(todayS, 1);
  const statusRows = React.useMemo(() => employees.filter((e: any) => vDept === "all" || String(e.department_id) === vDept).map((e: any) => {
    const id = String(e.id); const mine = existing.filter(it => it.employee_id === id);
    const away = mine.find(it => lpAbsent(it).includes(todayS));
    const next = mine.filter(it => it.start >= todayS).sort((a, b) => a.start.localeCompare(b.start))[0];
    if (away) return { e, kind: "away", until: lpBack(away), sort: 9999 };
    const r = lpReturnBefore(e, mine, tomorrowS);
    if (!r) return { e, kind: "norec", sort: 99999 };
    const worked = lpDiff(r, todayS) + 1; const left = cfg.maxDays - worked;
    return { e, kind: "work", r, worked, left, next, sort: left };
  }).sort((a: any, b: any) => a.sort - b.sort), [employees, existing, cfg, vDept]);
  const urgent = statusRows.filter((x: any) => x.kind === "work" && x.left <= LP_NEAR);
  const stColor = (left: number) => left < 0 ? { bg: "#fef2f2", fg: "#dc2626", label: "تجاوز" } : left <= LP_NEAR ? { bg: "#fffbeb", fg: "#d97706", label: "يقترب" } : { bg: "#ecfdf5", fg: "#059669", label: "تمام" };
  const outlook = React.useMemo(() => {
    const totalOf = (dep: string) => employees.filter((e: any) => dep === "all" || String(e.department_id) === dep);
    const absentSet: Record<string, Set<string>> = {};
    existing.forEach(it => { const s = (absentSet[it.employee_id] = absentSet[it.employee_id] || new Set()); lpAbsent(it).forEach(d => s.add(d)); });
    const days = Array.from({ length: outWeeks * 7 }, (_, i) => lpAdd(todayS, i));
    const calc = (dep: string) => { const emps = totalOf(dep); const perDay = days.map(d => emps.filter((e: any) => !(absentSet[String(e.id)] && absentSet[String(e.id)].has(d))).length); return { total: emps.length, perDay }; };
    const deps = [{ id: "all", name: "الإجمالي" }, ...departments.map((d: any) => ({ id: String(d.id), name: d.name }))];
    return { days, rows: deps.map(d => ({ ...d, ...calc(d.id) })).filter(r => r.id === "all" || r.total > 0) };
  }, [employees, departments, existing, outWeeks]);
  const heat = (present: number, total: number) => { const p = total ? present / total : 1; return p >= 0.8 ? { bg: "#d1fae5", fg: "#065f46" } : p >= 0.6 ? { bg: "#fef3c7", fg: "#92400e" } : { bg: "#fee2e2", fg: "#991b1b" }; };
  // ===== تحديد / تعديل / حذف =====
  const [selV, setSelV] = React.useState<string[]>([]); const [selS, setSelS] = React.useState<string[]>([]); const [selP, setSelP] = React.useState<string[]>([]);
  const tog = (arr: string[], set: any, id: string) => set(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);
  const togAll = (arr: string[], set: any, ids: string[]) => set(ids.length > 0 && ids.every(i => arr.includes(i)) ? arr.filter(x => !ids.includes(x)) : Array.from(new Set([...arr, ...ids])));
  const cbS = { width: 17, height: 17, accentColor: "#4f46e5", cursor: "pointer" } as any;
  const [edit, setEdit] = React.useState<{ id: string; ctx: "view" | "subs" | "plan" } | null>(null);
  const [mStart, setMStart] = React.useState(""); const [mDays, setMDays] = React.useState(1); const [mAdd, setMAdd] = React.useState("");
  const editEmp = edit ? employees.find((e: any) => String(e.id) === edit.id) : null;
  const upcomingReq = (id: string) => requests.filter((r: any) => String(r.employee_id) === id && (r.status === "pending" || r.status === "approved") && String(r.effective_start_date || r.start_date).slice(0, 10) >= todayS).sort((a: any, b: any) => String(a.start_date).localeCompare(String(b.start_date)))[0];
  const editReq = edit ? upcomingReq(edit.id) : null;
  const openEdit = (id: string, ctx: "view" | "subs" | "plan") => {
    const emp = employees.find((e: any) => String(e.id) === id); const row = rows.find(r => r.employee_id === id); const req = upcomingReq(id);
    if (ctx !== "plan" && req) { setMStart(String(req.start_date).slice(0, 10)); setMDays(Number(req.days) || 1); }
    else if (ctx === "plan" && row && row.start) { setMStart(row.start); setMDays(Number(row.days) || 1); }
    else { const r0 = lpReturnBefore(emp, existing.filter(it => it.employee_id === id), lpAdd(todayS, 3650)); const sug = r0 ? lpAdd(r0, cfg.maxDays + 1) : lpAdd(todayS, 2); setMStart(sug < lpAdd(todayS, 2) ? lpAdd(todayS, 2) : sug); setMDays(Math.max(1, Math.min(Number(pDays) || 14, Math.floor(Number(emp?.balance) || 0) || 1))); }
    setMAdd(""); setEdit({ id, ctx });
  };
  const futurePending = (ids: string[]) => requests.filter((r: any) => ids.includes(String(r.employee_id)) && r.status === "pending" && String(r.effective_start_date || r.start_date).slice(0, 10) >= todayS);
  const viewData = () => { const src = selV.length ? statusRows.filter((x: any) => selV.includes(String(x.e.id))) : statusRows; return { headers: ["الموظف", "القسم", "آخر عودة", "أيام العمل", "المتبقي للحد", "الحالة", "الإجازة القادمة"], rows: src.map((x: any) => x.kind === "work" ? [x.e.name, deptName(x.e), x.r, x.worked, x.left, stColor(x.left).label, x.next ? `${x.next.start} (${x.next.days} يوم${x.next.pending ? "، معلّقة" : ""})` : "غير مجدولة"] : x.kind === "away" ? [x.e.name, deptName(x.e), "", "", "", "في إجازة", `عودة ${x.until}`] : [x.e.name, deptName(x.e), "", "", "", "لا يوجد تاريخ عودة/تعيين", ""]) }; };
  const subsData = () => { const src = selS.length ? list.filter((e: any) => selS.includes(String(e.id))) : list; return { headers: ["الموظف", "الكود", "القسم", "البدلاء"], rows: src.map((e: any) => [e.name, e.code, deptName(e), subsOf(e.id).map((s: any) => nameOf(s.substitute_id)).join("، ") || "بدون بديل"]) }; };
  const planData = () => { const src = selP.length ? rows.filter(r => selP.includes(r.employee_id)) : rows; const hb = rows.some(x => x.batch); const d0 = planData0(); return hb ? { headers: [...d0.headers, "الدفعة"], rows: d0.rows.map((x: any[], i: number) => [...x, src[i]?.batch ? "دفعة " + src[i].batch : ""]) } : d0; };
  const planData0 = () => { const src = selP.length ? rows.filter(r => selP.includes(r.employee_id)) : rows; return { headers: ["الموظف", "القسم", "البدلاء", "آخر عودة", "بداية الإجازة", "الأيام", "العودة", "أيام العمل قبل النزول", "ملاحظة"], rows: src.map(r => { const emp = employees.find((e: any) => String(e.id) === r.employee_id); return [emp?.name, emp ? deptName(emp) : "", subsOf(r.employee_id).map((s: any) => nameOf(s.substitute_id)).join("، ") || "بدون", r.r || "", r.start || "", r.start ? r.days : "", r.start ? lpAdd(r.start, Number(r.days) || 0) : "", r.start && r.r ? lpDiff(r.r, r.start) - 1 : "", r.note || ""]; }) }; };
  const deleteViewSel = async () => {
    const pend = futurePending(selV);
    if (!pend.length) return alert("لا توجد طلبات إجازة معلّقة مجدولة للموظفين المحددين. الإجازات المعتمدة لا تُحذف من هنا.");
    if (!window.confirm(`سيتم حذف ${pend.length} طلب إجازة معلّق قادم للموظفين المحددين:\n- ${pend.slice(0, 12).map((r: any) => `${nameOf(r.employee_id)} (${String(r.start_date).slice(0, 10)}, ${r.days} يوم)`).join("\n- ")}\n\nالإجازات المعتمدة لن تتأثر. هل تريد المتابعة؟`)) return;
    if (await onDeleteRequests(pend.map((r: any) => r.id))) setSelV([]);
  };
  const deleteSubsSel = async () => {
    const n = subs.filter((s: any) => selS.includes(String(s.employee_id))).length;
    if (!n) return alert("لا توجد بدائل للموظفين المحددين");
    if (!window.confirm(`سيتم حذف ${n} بديل لـ ${selS.length} موظف. هل تريد المتابعة؟`)) return;
    const { error } = await supabase.from("employee_substitutes").delete().in("employee_id", selS);
    if (error) return alert("تعذر الحذف: " + error.message);
    setSelS([]); reload();
  };
  const deletePlanSel = () => {
    if (!window.confirm(`حذف ${selP.length} صف من الخطة المقترحة؟ (لن يتأثر أي طلب موجود)`)) return;
    setRows(rows.filter(r => !selP.includes(r.employee_id))); setSelP([]);
  };
  const missing = subs === null;
  return (
    <div style={{ display: "grid", gap: 18 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {tabBtn("view", "المتابعة")}{tabBtn("warn", "التحذيرات", warnings.length)}{tabBtn("subs", "البدلاء")}{tabBtn("settings", "الإعدادات")}{tabBtn("plan", "المخطط التلقائي")}
        <span style={{ marginRight: "auto", fontSize: 12, color: "#64748b", fontWeight: 800 }}>الحد: {cfg.maxDays} يوم عمل متواصل · التداخل: {cfg.overlap === "all" ? "كل البدلاء" : "أي بديل"}</span>
      </div>
      {tab === "view" && (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={card}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontWeight: 900, color: "#1e293b" }}>أيام العمل المتواصلة لكل موظف</h3>
              <select style={{ ...inp, marginRight: "auto" }} value={vDept} onChange={e => setVDept(e.target.value)}><option value="all">كل الأقسام</option>{departments.map((d: any) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}</select>
            </div>
            <p style={{ margin: "0 0 12px", fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>الأقرب للحد (أو المتجاوز) في الأول. الحد {cfg.maxDays} يوم، والأصفر = باقي {LP_NEAR} أيام أو أقل. للمتابعة فقط، لا يمنع أي إجراء. {urgent.length > 0 ? `${urgent.length} موظف يحتاجون إجازة قريبًا.` : "لا أحد قريب من الحد."}</p>
            <LPBar count={selV.length} total={statusRows.length} data={viewData} title="متابعة أيام العمل" canDelete={canEdit} deleteLabel="حذف الإجازات المعلّقة للمحدد" onDelete={deleteViewSel} />
            <div style={{ overflowX: "auto", maxHeight: 520, overflowY: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8", fontSize: 13, backgroundColor: "#fff" }}>
                <thead><tr><th style={{ ...th, width: 40 }}><input type="checkbox" style={cbS} checked={statusRows.length > 0 && statusRows.every((x: any) => selV.includes(String(x.e.id)))} onChange={() => togAll(selV, setSelV, statusRows.map((x: any) => String(x.e.id)))} /></th><th style={th}>الموظف</th><th style={th}>القسم</th><th style={th}>آخر عودة</th><th style={th}>أيام العمل</th><th style={th}>المتبقي للحد</th><th style={th}>الحالة</th><th style={th}>الإجازة القادمة</th>{canEdit && <th style={th}>تعديل</th>}</tr></thead>
                <tbody>{statusRows.map((x: any, i: number) => {
                  const c = x.kind === "work" ? stColor(x.left) : null;
                  return (<tr key={x.e.id} style={{ background: i % 2 ? "#fafafa" : "white" }}>
                    <td style={td}><input type="checkbox" style={cbS} checked={selV.includes(String(x.e.id))} onChange={() => tog(selV, setSelV, String(x.e.id))} /></td>
                    <td style={{ ...td, fontWeight: 800 }}>{x.e.name}</td><td style={td}>{deptName(x.e) || "-"}</td>
                    {x.kind === "work" ? (<>
                      <td style={{ ...td, fontSize: 12 }}>{x.r}</td>
                      <td style={{ ...td, fontWeight: 900 }}>{x.worked}</td>
                      <td style={{ ...td, fontWeight: 900, color: c!.fg }}>{x.left >= 0 ? x.left : "+" + (-x.left)}</td>
                      <td style={td}><span style={{ background: c!.bg, color: c!.fg, borderRadius: 99, padding: "3px 12px", fontWeight: 900, fontSize: 12 }}>{c!.label}</span></td>
                      <td style={{ ...td, fontSize: 12 }}>{x.next ? `${x.next.start} (${x.next.days} يوم${x.next.pending ? "، معلّقة" : ""})` : <span style={{ color: "#94a3b8" }}>غير مجدولة</span>}</td>
                    </>) : x.kind === "away" ? (<><td style={td}>-</td><td style={td}>-</td><td style={td}>-</td><td style={td}><span style={{ background: "#eef2ff", color: "#4338ca", borderRadius: 99, padding: "3px 12px", fontWeight: 900, fontSize: 12 }}>في إجازة</span></td><td style={{ ...td, fontSize: 12 }}>عودة {x.until}</td></>)
                    : (<><td style={td} colSpan={5}><span style={{ color: "#94a3b8", fontSize: 12, fontWeight: 700 }}>لا يوجد تاريخ عودة أو تعيين</span></td></>)}
                    {canEdit && <td style={td}><button data-lp="edit" title="تعديل" style={{ background: "#eef2ff", border: "none", borderRadius: 10, padding: "6px 10px", cursor: "pointer", fontSize: 14 }} onClick={() => openEdit(String(x.e.id), "view")}>✏️</button></td>}
                  </tr>);
                })}</tbody>
              </table>
            </div>
          </div>
          <div style={card}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
              <h3 style={{ margin: 0, fontWeight: 900, color: "#1e293b" }}>قوة العمل القادمة (الموجودون / الإجمالي)</h3>
              <div style={{ marginRight: "auto", display: "flex", gap: 6 }}>{[4, 8, 12].map(n => <button key={n} onClick={() => setOutWeeks(n)} style={btn(outWeeks === n ? "#4f46e5" : "#eef2ff", outWeeks === n ? "white" : "#4338ca")}>{n} أسابيع</button>)}</div>
            </div>
            <p style={{ margin: "0 0 12px", fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>كل خلية = أقل عدد موجودين في أي يوم من الأسبوع. من الإجازات المعتمدة والمعلّقة. أخضر 80% فأكثر، أصفر 60%، أحمر أقل.</p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8", fontSize: 12, backgroundColor: "#fff" }}>
                <thead><tr><th style={th}>القسم</th>{Array.from({ length: outWeeks }, (_, w) => <th key={w} style={{ ...th, fontSize: 11, padding: "10px 4px" }}>{lpAdd(todayS, w * 7).slice(5)}</th>)}</tr></thead>
                <tbody>{outlook.rows.map((r: any) => (<tr key={r.id}>
                  <td style={{ ...td, fontWeight: 900, whiteSpace: "nowrap" }}>{r.name}<div style={{ fontSize: 10, color: "#94a3b8" }}>{r.total} موظف</div></td>
                  {Array.from({ length: outWeeks }, (_, w) => { const m = Math.min(...r.perDay.slice(w * 7, w * 7 + 7)); const h = heat(m, r.total); return <td key={w} style={{ ...td, background: h.bg, color: h.fg, fontWeight: 900, padding: "8px 2px" }}>{m}/{r.total}</td>; })}
                </tr>))}</tbody>
              </table>
            </div>
            <div style={{ marginTop: 16, fontWeight: 900, fontSize: 13, color: "#1e293b" }}>الإجمالي يوميًا (أول 28 يوم)</div>
            <div style={{ display: "flex", gap: 3, alignItems: "flex-end", height: 90, marginTop: 8, direction: "ltr" }}>
              {outlook.rows[0].perDay.slice(0, 28).map((n: number, i: number) => { const h = heat(n, outlook.rows[0].total); const tot = outlook.rows[0].total || 1; return <div key={i} title={`${lpAdd(todayS, i)}: ${n}/${tot}`} style={{ flex: 1, height: Math.max(4, (n / tot) * 86), background: h.fg, opacity: 0.75, borderRadius: "4px 4px 0 0" }} />; })}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#94a3b8", fontWeight: 700, direction: "ltr", marginTop: 2 }}><span>{todayS.slice(5)}</span><span>{lpAdd(todayS, 27).slice(5)}</span></div>
          </div>
        </div>)}
      {tab === "warn" && (
        <div style={card}>
          <h3 style={{ margin: "0 0 4px", fontWeight: 900, color: "#1e293b" }}>تحذيرات الخطة الحالية</h3>
          <p style={{ margin: "0 0 14px", fontSize: 12, color: "#94a3b8", fontWeight: 700 }}>أيام العمل تُحسب من تاريخ العودة (كل الأيام)، ويوم السفر قبل الإجازة لا يُحسب عمل ولا غياب. {noSubs > 0 && `${noSubs} موظف بدون بديل (لا يتم فحص التداخل لهم).`}</p>
          {warnings.length === 0 && <div style={{ textAlign: "center", padding: 30, color: "#059669", fontWeight: 800 }}>✓ لا توجد مخالفات</div>}
          <div style={{ display: "grid", gap: 8 }}>
            {warnings.map((w, i) => (
              <div key={i} style={{ display: "flex", gap: 10, alignItems: "center", background: w.type === "limit" || w.type === "due" ? "#fffbeb" : "#fef2f2", border: `1px solid ${w.type === "limit" || w.type === "due" ? "#fde68a" : "#fecaca"}`, borderRadius: 14, padding: "10px 14px", fontSize: 13, fontWeight: 700, color: w.type === "limit" || w.type === "due" ? "#92400e" : "#991b1b" }}>
                <span style={{ fontWeight: 900 }}>{w.type === "limit" ? "⏱ تجاوز الحد" : w.type === "over" ? "⏱ تجاوز الآن" : w.type === "due" ? "⏳ يقترب الحد" : w.type === "nocover" ? "⚠ بدون بديل" : "⚠ تداخل"}</span><span>{w.msg}</span>
              </div>))}
          </div>
        </div>)}
      {tab === "subs" && (
        <div style={card}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
            <input style={{ ...inp, flex: 1, minWidth: 200 }} placeholder="ابحث بالاسم أو الكود..." value={q} onChange={e => setQ(e.target.value)} />
            <select style={inp} value={deptF} onChange={e => setDeptF(e.target.value)}><option value="all">كل الأقسام</option>{departments.map((d: any) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}</select>
            <span style={{ alignSelf: "center", fontSize: 12, fontWeight: 800, color: noSubs ? "#dc2626" : "#059669" }}>{noSubs} بدون بديل</span>
          </div>
          <LPBar count={selS.length} total={list.length} data={subsData} title="البدلاء" canDelete={canEdit} deleteLabel="حذف بدائل المحدد" onDelete={deleteSubsSel} />
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8", fontSize: 13, backgroundColor: "#fff" }}>
              <thead><tr><th style={{ ...th, width: 40 }}><input type="checkbox" style={cbS} checked={list.length > 0 && list.every((e: any) => selS.includes(String(e.id)))} onChange={() => togAll(selS, setSelS, list.map((e: any) => String(e.id)))} /></th><th style={th}>الموظف</th><th style={th}>القسم</th><th style={th}>البدلاء</th>{canEdit && <th style={th}>إضافة بديل</th>}{canEdit && <th style={th}>تعديل</th>}</tr></thead>
              <tbody>{list.map((e: any, i: number) => {
                const mine = subsOf(e.id);
                return (<tr key={e.id} style={{ background: i % 2 ? "#fafafa" : "white" }}>
                  <td style={td}><input type="checkbox" style={cbS} checked={selS.includes(String(e.id))} onChange={() => tog(selS, setSelS, String(e.id))} /></td>
                  <td style={{ ...td, fontWeight: 800 }}>{e.name}<div style={{ fontSize: 10, color: "#94a3b8" }}>#{e.code}</div></td>
                  <td style={td}>{deptName(e) || "-"}</td>
                  <td style={td}>{mine.length === 0 ? <span style={{ color: "#dc2626", fontWeight: 800, fontSize: 12 }}>بدون بديل</span> : <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>{mine.map((s: any) => <span key={s.id} style={{ background: "#eef2ff", color: "#4338ca", borderRadius: 99, padding: "3px 10px", fontSize: 12, fontWeight: 800, display: "inline-flex", gap: 6 }}>{nameOf(s.substitute_id)}{canEdit && <b style={{ cursor: "pointer", color: "#e11d48" }} onClick={() => delSub(s.id)}>✕</b>}</span>)}</div>}</td>
                  {canEdit && <td style={td}><div style={{ display: "flex", gap: 6, justifyContent: "center" }}>
                    <div style={{ width: 190 }}><LPSubPicker inputStyle={{ ...inp, padding: "6px 8px" }} value={addFor[String(e.id)] || ""} onChange={v => setAddFor({ ...addFor, [String(e.id)]: v })}
                      options={employees.filter((x: any) => x.id !== e.id && !mine.some((s: any) => String(s.substitute_id) === String(x.id))).sort((a: any, b: any) => (a.department_id === e.department_id ? 0 : 1) - (b.department_id === e.department_id ? 0 : 1)).map((x: any) => ({ id: String(x.id), name: String(x.name), code: x.code, mark: x.department_id === e.department_id }))} /></div>
                    <button style={{ ...btn("#4f46e5"), padding: "6px 12px" }} onClick={() => addSub(String(e.id))}>＋</button></div></td>}
                  {canEdit && <td style={td}><button data-lp="edit" title="تعديل" style={{ background: "#eef2ff", border: "none", borderRadius: 10, padding: "6px 10px", cursor: "pointer", fontSize: 14 }} onClick={() => openEdit(String(e.id), "subs")}>✏️</button></td>}
                </tr>);
              })}</tbody>
            </table>
          </div>
        </div>)}
      {tab === "settings" && (
        <div style={{ ...card, display: "grid", gap: 18, maxWidth: 760 }}>
          <div>
            <div style={{ fontWeight: 900, marginBottom: 8 }}>الحد الأقصى لأيام العمل المتواصلة (من تاريخ العودة حتى النزول)</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {[20, 25].map(n => <button key={n} disabled={!canEdit} onClick={() => setLocal({ ...local, maxDays: n })} style={btn(local.maxDays === n ? "#4f46e5" : "#eef2ff", local.maxDays === n ? "white" : "#4338ca")}>{n} يوم</button>)}
              <input disabled={!canEdit} style={{ ...inp, width: 110 }} type="number" min={1} placeholder="رقم آخر" value={customMax} onChange={e => { setCustomMax(e.target.value); if (Number(e.target.value) > 0) setLocal({ ...local, maxDays: Number(e.target.value) }); }} />
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 900, marginBottom: 8 }}>تحذير التداخل مع البدلاء</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button disabled={!canEdit} onClick={() => setLocal({ ...local, overlap: "all" })} style={btn(local.overlap === "all" ? "#4f46e5" : "#eef2ff", local.overlap === "all" ? "white" : "#4338ca")}>لما كل البدلاء في إجازة مع الموظف</button>
              <button disabled={!canEdit} onClick={() => setLocal({ ...local, overlap: "any" })} style={btn(local.overlap === "any" ? "#4f46e5" : "#eef2ff", local.overlap === "any" ? "white" : "#4338ca")}>لما أي بديل في إجازة معه</button>
            </div>
          </div>
          <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 14, padding: "12px 16px", fontSize: 12, fontWeight: 700, color: "#475569", lineHeight: 1.9 }}>طريقة الحساب: الموظف يحتسب أيام عمله من تاريخ عودته (كل الأيام بدون ويك إند أو عطلات). آخر يوم عمل، ثم يوم سفر، وتبدأ الإجازة بعده، وتاريخ العودة هو اليوم التالي لآخر يوم إجازة. أيام العمل المتواصلة قبل النزول يجب ألا تزيد عن الحد. يوم السفر ليس عمل ولا غياب.</div>
          {canEdit ? <div style={{ display: "flex", gap: 12, alignItems: "center" }}><button style={btn("#059669")} onClick={saveSettings}>حفظ الإعدادات</button>{msg && <span style={{ color: "#059669", fontWeight: 800, fontSize: 13 }}>{msg}</span>}</div> : <div style={{ color: "#94a3b8", fontSize: 12, fontWeight: 700 }}>التعديل متاح للمالك والأدمن فقط.</div>}
        </div>)}
      {tab === "plan" && (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ ...card, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label style={{ fontSize: 12, fontWeight: 800 }}>طريقة التوزيع<br /><select data-lp="p-mode" style={inp} value={pMode} onChange={e => setPMode(e.target.value as any)}><option value="auto">تلقائي (لكل موظف أنسب موعد)</option><option value="batch">على دفعات</option></select></label>
            <label style={{ fontSize: 12, fontWeight: 800 }}>{pMode === "batch" ? "أول دفعة تبدأ يوم" : "من"}<br /><input style={inp} type="date" value={pFrom} onChange={e => setPFrom(e.target.value)} /></label>
            {pMode === "auto" && <label style={{ fontSize: 12, fontWeight: 800 }}>إلى<br /><input style={inp} type="date" value={pTo} onChange={e => setPTo(e.target.value)} /></label>}
            {pMode === "batch" && <>
              <label style={{ fontSize: 12, fontWeight: 800 }}>عدد موظفي الدفعة<br /><input data-lp="p-bsize" style={{ ...inp, width: 90 }} type="number" min={1} value={pBatchSize} onChange={e => setPBatchSize(Number(e.target.value))} /></label>
              <label style={{ fontSize: 12, fontWeight: 800 }}>نافذة النزول (أيام)<br /><input data-lp="p-win" style={{ ...inp, width: 90 }} type="number" min={1} value={pWindow} onChange={e => setPWindow(Number(e.target.value))} /></label>
              <label style={{ fontSize: 12, fontWeight: 800 }}>فاصل بين الدفعات (أيام)<br /><input data-lp="p-gap" style={{ ...inp, width: 90 }} type="number" min={0} value={pGap} onChange={e => setPGap(Number(e.target.value))} /></label>
            </>}
            <label style={{ fontSize: 12, fontWeight: 800 }}>أقصى أيام إجازة (تقل حسب الرصيد)<br /><input style={{ ...inp, width: 90 }} type="number" min={1} value={pDays} onChange={e => setPDays(Number(e.target.value))} /></label>
            <label style={{ fontSize: 12, fontWeight: 800 }}>القسم<br /><select style={inp} value={pDept} onChange={e => setPDept(e.target.value)}><option value="all">كل الأقسام</option>{departments.map((d: any) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}</select></label>
            <label style={{ fontSize: 12, fontWeight: 800 }}>نوع الإجازة<br /><select style={inp} value={pType} onChange={e => setPType(e.target.value)}>{vacationTypes.map((t: any) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}</select></label>
            <button style={btn("linear-gradient(135deg,#4f46e5,#7c3aed)")} disabled={suggesting} onClick={runSuggest}>{suggesting ? "⏳ جاري حساب الخطة..." : "✨ اقترح خطة"}</button>
            {pMode === "batch" && <div style={{ flexBasis: "100%", fontSize: 12, fontWeight: 700, color: "#64748b" }}>كل دفعة بتنزل على أيام متقاربة خلال "نافذة النزول" (مش نفس اليوم)، والدفعة اللي بعدها تبدأ لما آخر واحد في الدفعة السابقة يرجع (+ الفاصل). تجاوز حد {cfg.maxDays} يوم والتداخل مع البدلاء بيظهروا كتحذير بس، ولا شيء يتحفظ إلا بعد "اعتماد الخطة".</div>}
            {planMsg && <div style={{ flexBasis: "100%", fontSize: 13, fontWeight: 800, color: planMsg.startsWith("✓") ? "#059669" : planMsg.startsWith("ℹ") ? "#475569" : "#dc2626" }}>{planMsg}</div>}
          </div>
          {rows.length > 0 && (
            <div style={card}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
                <div><b style={{ color: "#1e293b" }}>الخطة المقترحة ({rows.filter(r => r.start).length} من {rows.length})</b><div style={{ fontSize: 12, fontWeight: 700, color: propWarn.length > 0 ? "#dc2626" : "#059669" }}>{propWarn.length > 0 ? `⚠ ${propWarn.length} تحذير جديد بعد تعديلاتك` : "✓ لا توجد مخالفات جديدة"}</div></div>
                {canEdit && rows.some(x => x.batch) && <button data-lp="swap" style={btn("#7c3aed")} onClick={swapSelected}>⇄ تبديل بين المحدَّدين</button>}
                {canEdit && <button style={btn("#059669")} disabled={busy} onClick={approvePlan}>{busy ? "..." : "اعتماد الخطة (إنشاء طلبات معلّقة)"}</button>}
              </div>
              <LPBar count={selP.length} total={rows.length} data={planData} title="خطة الإجازات المقترحة" canDelete={canEdit} deleteLabel="حذف المحدد من الخطة" onDelete={deletePlanSel} />
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8", fontSize: 13, backgroundColor: "#fff" }}>
                  <thead><tr><th style={{ ...th, width: 40 }}><input type="checkbox" style={cbS} checked={rows.length > 0 && rows.every(r => selP.includes(r.employee_id))} onChange={() => togAll(selP, setSelP, rows.map(r => r.employee_id))} /></th><th style={th}>الموظف</th>{rows.some(x => x.batch) && <th style={th}>الدفعة</th>}<th style={th}>القسم</th><th style={th}>البدلاء</th><th style={th}>آخر عودة</th><th style={th}>بداية الإجازة</th><th style={th}>الأيام</th><th style={th}>العودة</th><th style={th}>أيام العمل قبل النزول</th><th style={th}>ملاحظة</th>{canEdit && <th style={th}>تعديل</th>}</tr></thead>
                  <tbody>{rows.map((r, i) => {
                    const emp = employees.find((e: any) => String(e.id) === r.employee_id); const wd = r.start && r.r ? lpDiff(r.r, r.start) - 1 : 0;
                    const mine = propWarn.filter(w => w.employee_id === r.employee_id || w.msg.includes(nameOf(r.employee_id)));
                    return (<tr key={r.employee_id} style={{ background: mine.length > 0 ? "#fef2f2" : i % 2 ? "#fafafa" : "white" }}>
                      <td style={td}><input type="checkbox" style={cbS} checked={selP.includes(r.employee_id)} onChange={() => tog(selP, setSelP, r.employee_id)} /></td>
                      <td style={{ ...td, fontWeight: 800 }}>{emp?.name}</td>{rows.some(x => x.batch) && <td style={td}>{r.batch ? (canEdit ? <select data-lp="batch-sel" value={r.batch} onChange={e => moveToBatch(r.employee_id, Number(e.target.value))} style={{ background: LP_BATCH_COLORS[(r.batch - 1) % LP_BATCH_COLORS.length].bg, color: LP_BATCH_COLORS[(r.batch - 1) % LP_BATCH_COLORS.length].fg, border: "none", borderRadius: 99, padding: "4px 8px", fontSize: 12, fontWeight: 900, cursor: "pointer" }}>{Array.from({ length: Math.max(...rows.map(x => x.batch || 0)) + 1 }, (_, n) => n + 1).map(n => <option key={n} value={n}>{n > Math.max(...rows.map(x => x.batch || 0)) ? `دفعة ${n} (جديدة)` : `دفعة ${n}`}</option>)}</select> : <span style={{ background: LP_BATCH_COLORS[(r.batch - 1) % LP_BATCH_COLORS.length].bg, color: LP_BATCH_COLORS[(r.batch - 1) % LP_BATCH_COLORS.length].fg, borderRadius: 99, padding: "3px 12px", fontSize: 12, fontWeight: 900, whiteSpace: "nowrap" }}>دفعة {r.batch}</span>) : "-"}</td>}<td style={td}>{emp ? deptName(emp) : ""}</td>
                      <td style={{ ...td, fontSize: 12 }}>{subsOf(r.employee_id).map((s: any) => nameOf(s.substitute_id)).join("، ") || <span style={{ color: "#dc2626" }}>بدون</span>}</td>
                      <td style={{ ...td, fontSize: 12 }}>{r.r || "-"}</td>
                      <td style={td}><input style={{ ...inp, padding: "5px 8px" }} type="date" disabled={!canEdit} value={r.start} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, start: e.target.value, manual: x.batch ? true : x.manual } : x))} /></td>
                      <td style={td}><input style={{ ...inp, padding: "5px 8px", width: 70 }} type="number" min={1} disabled={!canEdit} value={r.days} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, days: Number(e.target.value), manual: x.batch ? true : x.manual } : x))} /></td>
                      <td style={{ ...td, fontSize: 12 }}>{r.start ? lpAdd(r.start, Number(r.days) || 0) : "-"}</td>
                      <td style={{ ...td, fontWeight: 900, color: wd > cfg.maxDays ? "#dc2626" : "#059669" }}>{r.start ? wd : "-"}</td>
                      <td style={{ ...td, fontSize: 12, color: r.start ? "#64748b" : "#dc2626", fontWeight: 700 }}>{r.note || (r.start ? "✓" : "")}</td>
                      {canEdit && <td style={td}><button data-lp="edit" title="تعديل" style={{ background: "#eef2ff", border: "none", borderRadius: 10, padding: "6px 10px", cursor: "pointer", fontSize: 14 }} onClick={() => openEdit(r.employee_id, "plan")}>✏️</button></td>}
                    </tr>);
                  })}</tbody>
                </table>
              </div>
              {propWarn.length > 0 && <div style={{ marginTop: 12, display: "grid", gap: 6 }}>{propWarn.slice(0, 30).map((w, i) => <div key={i} style={{ fontSize: 12, fontWeight: 700, color: "#991b1b", background: "#fef2f2", borderRadius: 10, padding: "6px 12px" }}>{w.msg}</div>)}</div>}
            </div>)}
        </div>)}
      {edit && editEmp && (
        <div data-lp="modal" style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.55)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={() => setEdit(null)}>
          <div style={{ background: "white", borderRadius: 24, padding: 24, width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", boxShadow: "0 25px 60px rgba(0,0,0,.3)" }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontWeight: 900, color: "#1e293b" }}>✏️ تعديل: {editEmp.name}</h3>
              <button onClick={() => setEdit(null)} style={{ background: "#f1f5f9", border: "none", borderRadius: 10, padding: "6px 12px", cursor: "pointer", fontWeight: 900 }}>✕</button>
            </div>
            <div style={{ fontWeight: 900, fontSize: 13, marginBottom: 8 }}>البدلاء</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              {subsOf(editEmp.id).length === 0 && <span style={{ color: "#dc2626", fontWeight: 800, fontSize: 12 }}>بدون بديل</span>}
              {subsOf(editEmp.id).map((s: any) => <span key={s.id} style={{ background: "#eef2ff", color: "#4338ca", borderRadius: 99, padding: "4px 12px", fontSize: 12, fontWeight: 800, display: "inline-flex", gap: 6, alignItems: "center" }}>{nameOf(s.substitute_id)}<button title="حذف البديل" onClick={() => delSub(s.id)} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontWeight: 900 }}>✕</button></span>)}
            </div>
            <div style={{ display: "flex", gap: 6, marginBottom: 18 }}>
              <LPSubPicker dataLp="m-sub" inputStyle={inp} value={mAdd} onChange={setMAdd}
                options={employees.filter((x: any) => x.id !== editEmp.id && !subsOf(editEmp.id).some((s: any) => String(s.substitute_id) === String(x.id))).sort((a: any, b: any) => (a.department_id === editEmp.department_id ? 0 : 1) - (b.department_id === editEmp.department_id ? 0 : 1)).map((x: any) => ({ id: String(x.id), name: String(x.name), code: x.code }))} />
              <button data-lp="m-subadd" style={btn("#4f46e5")} onClick={async () => { if (!mAdd) return; const { error } = await supabase.from("employee_substitutes").insert([{ employee_id: String(editEmp.id), substitute_id: String(mAdd) }]); if (error) return alert("تعذر إضافة البديل: " + error.message); setMAdd(""); reload(); }}>＋ إضافة</button>
            </div>
            <div style={{ fontWeight: 900, fontSize: 13, marginBottom: 8 }}>{edit.ctx === "plan" ? "إجازة الخطة المقترحة" : "الإجازة القادمة"}</div>
            {edit.ctx !== "plan" && editReq && editReq.status === "approved" ? (
              <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 14, padding: "12px 16px", fontSize: 12, fontWeight: 700, color: "#475569" }}>إجازة معتمدة من {String(editReq.start_date).slice(0, 10)} لمدة {editReq.days} يوم. تعديل المعتمدة يتم من شاشة الطلبات.</div>
            ) : (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                <label style={{ fontSize: 12, fontWeight: 800 }}>بداية الإجازة<br /><input data-lp="m-start" style={inp} type="date" value={mStart} onChange={e => { setMStart(e.target.value); if (edit.ctx === "plan") setRows(rows.map(x => x.employee_id === edit.id ? { ...x, start: e.target.value, manual: x.batch ? true : x.manual } : x)); }} /></label>
                <label style={{ fontSize: 12, fontWeight: 800 }}>الأيام (الرصيد {Math.floor(Number(editEmp.balance) || 0)})<br /><input data-lp="m-days" style={{ ...inp, width: 90 }} type="number" min={1} value={mDays} onChange={e => { setMDays(Number(e.target.value)); if (edit.ctx === "plan") setRows(rows.map(x => x.employee_id === edit.id ? { ...x, days: Number(e.target.value), manual: x.batch ? true : x.manual } : x)); }} /></label>
                {edit.ctx !== "plan" && (editReq
                  ? <button data-lp="m-save" style={btn("#059669")} onClick={async () => { if (await onUpdateRequest(editReq.id, { start_date: mStart, days: Number(mDays) })) setEdit(null); }}>💾 حفظ التعديل</button>
                  : <button data-lp="m-create" style={btn("#059669")} onClick={async () => { if (await onCreateRequests([{ employee_id: String(editEmp.id), start_date: mStart, days: Number(mDays), vacation_type_id: pType || String(vacationTypes?.[0]?.id || "") }])) setEdit(null); }}>إنشاء طلب إجازة معلّق</button>)}
              </div>
            )}
            {(() => { const r0 = lpReturnBefore(editEmp, existing.filter(it => it.employee_id === String(editEmp.id)), mStart || lpAdd(todayS, 1)); return r0 && mStart ? <div style={{ marginTop: 10, fontSize: 12, fontWeight: 800, color: lpDiff(r0, mStart) - 1 > cfg.maxDays ? "#dc2626" : "#059669" }}>أيام العمل قبل النزول: {lpDiff(r0, mStart) - 1} (الحد {cfg.maxDays}، للعلم فقط) · العودة بعد الإجازة: {lpAdd(mStart, Number(mDays) || 0)}</div> : null; })()}
          </div>
        </div>)}
    </div>
  );
};

const DailyFollowupPanel = ({ isOwner, employees, requests, departments, vacationTypes = [], dueReturns, onTab }: any) => {
  if (!isOwner) return null;
  const todayKey = getLocalISODate();
  const startsToday = requests
    .filter((req: any) => req.status === "approved" && !req.actual_return_date && !isRestVacationRequest(req, vacationTypes) && !isMissionVacationRequest(req, vacationTypes))
    .map((req: any) => {
      const start = req.effective_start_date || req.start_date || getActualStartDate(req.departure_date || req.start_date, req.departure_time || "actual");
      return { req, start, emp: employees.find((emp: any) => String(emp.id) === String(req.employee_id)) };
    })
    .filter((item: any) => item.start === todayKey);
  const lowBalanceEmployees = employees
    .filter((emp: any) => Number(emp.balance || 0) <= 5)
    .sort((a: any, b: any) => Number(a.balance || 0) - Number(b.balance || 0))
    .slice(0, 6);
  const conflictMap = new Map<string, any[]>();
  requests.filter((req: any) => req.status === "approved" && !req.actual_return_date && !isRestVacationRequest(req, vacationTypes) && !isMissionVacationRequest(req, vacationTypes)).forEach((req: any) => {
    const emp = employees.find((item: any) => String(item.id) === String(req.employee_id));
    const start = normalizeDateKey(req.effective_start_date || req.start_date || getActualStartDate(req.departure_date || req.start_date, req.departure_time || "actual"));
    if (!emp?.department_id || !start) return;
    const key = `${emp.department_id}|${start}`;
    conflictMap.set(key, [...(conflictMap.get(key) || []), { req, emp, start }]);
  });
  const conflicts = Array.from(conflictMap.values()).filter((group: any[]) => group.length >= 2).slice(0, 5);
  const dailyCards = [
    { label:"عودة مستحقة", value:dueReturns.length, color:"#dc2626", bg:"#fef2f2", icon:"↩", tab:"notifications_center" },
    { label:"إجازات تبدأ اليوم", value:startsToday.length, color:"#d97706", bg:"#fffbeb", icon:"🏖️", tab:"active_vacations" },
    { label:"أرصدة منخفضة", value:lowBalanceEmployees.length, color:"#7c3aed", bg:"#f5f3ff", icon:"⚠️", tab:"employees" },
    { label:"تعارضات محتملة", value:conflicts.length, color:"#0369a1", bg:"#eff6ff", icon:"⚡", tab:"calendar" },
  ];
  return (
    <div style={{ background:"linear-gradient(135deg,#ffffff 0%,#f8fafc 100%)", border:"1px solid #e2e8f0", borderRadius:"24px", padding:"20px", boxShadow:"0 12px 32px rgba(15,23,42,0.06)" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"12px", flexWrap:"wrap", marginBottom:"16px" }}>
        <div><h3 style={{ margin:0, fontSize:"18px", fontWeight:"900", color:"#0f172a" }}>مركز المتابعة اليومية</h3><p style={{ margin:"4px 0 0", color:"#64748b", fontSize:"12px" }}>ملخص تشغيلي فوري يساعد الإدارة على اتخاذ القرار.</p></div>
        <span style={{ background:"#eef2ff", color:"#4f46e5", borderRadius:"12px", padding:"8px 12px", fontSize:"12px", fontWeight:"800" }}>{formatDate(todayKey)}</span>
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))", gap:"10px", marginBottom:"16px" }}>
        {dailyCards.map((card: any) => <button key={card.label} onClick={() => onTab(card.tab)} style={{ border:`1px solid ${card.color}33`, background:card.bg, borderRadius:"16px", padding:"14px", cursor:"pointer", textAlign:"right", fontFamily:"inherit" }}><div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}><span style={{ fontSize:"22px" }}>{card.icon}</span><strong style={{ color:card.color, fontSize:"26px" }}>{card.value}</strong></div><div style={{ marginTop:"7px", color:"#334155", fontWeight:"800", fontSize:"12px" }}>{card.label}</div></button>)}
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))", gap:"12px" }}>
        <div style={{ border:"1px solid #fee2e2", borderRadius:"16px", padding:"14px", background:"#fffafa" }}><div style={{ color:"#b91c1c", fontWeight:"900", fontSize:"13px", marginBottom:"8px" }}>العودة المستحقة الآن</div>{dueReturns.length > 0 ? dueReturns.slice(0,4).map((item: any) => <div key={item.id} style={{ display:"flex", justifyContent:"space-between", gap:"8px", padding:"7px 0", borderBottom:"1px solid #fee2e2", fontSize:"11px" }}><span style={{ fontWeight:"800" }}>{item.employee_name}</span><span style={{ color:"#dc2626", fontWeight:"800" }}>{item.latenessDays > 0 ? `متأخر ${item.latenessDays} يوم` : "اليوم"}</span></div>) : <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد عودة مستحقة.</div>}</div>
        <div style={{ border:"1px solid #fde68a", borderRadius:"16px", padding:"14px", background:"#fffdf5" }}><div style={{ color:"#b45309", fontWeight:"900", fontSize:"13px", marginBottom:"8px" }}>إجازات تبدأ اليوم</div>{startsToday.length > 0 ? startsToday.slice(0,4).map((item: any) => <div key={item.req.id} style={{ padding:"7px 0", borderBottom:"1px solid #fde68a", fontSize:"11px", fontWeight:"800" }}>{item.emp?.name || item.req.employee_name} <span style={{ color:"#92400e", fontWeight:"600" }}>— {item.req.days} يوم</span></div>) : <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد إجازات تبدأ اليوم.</div>}</div>
        <div style={{ border:"1px solid #ddd6fe", borderRadius:"16px", padding:"14px", background:"#fcfbff" }}><div style={{ color:"#6d28d9", fontWeight:"900", fontSize:"13px", marginBottom:"8px" }}>تنبيهات الأرصدة</div>{lowBalanceEmployees.length > 0 ? lowBalanceEmployees.slice(0,4).map((emp: any) => <div key={emp.id} style={{ display:"flex", justifyContent:"space-between", padding:"7px 0", borderBottom:"1px solid #ede9fe", fontSize:"11px" }}><span style={{ fontWeight:"800" }}>{emp.name}</span><strong style={{ color:Number(emp.balance || 0) <= 0 ? "#dc2626" : "#7c3aed" }}>{emp.balance} يوم</strong></div>) : <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد أرصدة منخفضة.</div>}</div>
        <div style={{ border:"1px solid #bae6fd", borderRadius:"16px", padding:"14px", background:"#f8fdff" }}><div style={{ color:"#0369a1", fontWeight:"900", fontSize:"13px", marginBottom:"8px" }}>تعارضات تحتاج مراجعة</div>{conflicts.length > 0 ? conflicts.map((group: any[], index: number) => <div key={`${group[0].start}-${index}`} style={{ padding:"7px 0", borderBottom:"1px solid #e0f2fe", fontSize:"11px" }}><strong>{departments.find((d: any) => String(d.id) === String(group[0].emp.department_id))?.name || "قسم"}</strong><span style={{ color:"#0369a1" }}> — {group.length} موظفين في {formatDate(group[0].start)}</span></div>) : <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد تعارضات ظاهرة.</div>}</div>
      </div>
    </div>
  );
};

// ==================== PHONE FIELD (اختيار رقم من جهات الاتصال / ملف) ====================
// الصق هذا الكود في App.tsx فوق الـ component الرئيسي (قبل function App / export default).
// لا يحتاج أي import جديد: يستخدم React, ReactDOM, XLSX, Users, Upload, X الموجودة بالفعل.

type PhoneCandidate = { name: string; phone: string };

const toLatinDigits = (s: string) =>
  s
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

// تنظيف الرقم: أرقام عربية → إنجليزية، حذف المسافات والشرطات، 00 → +، وأرقام مصر 01x → +201x
const normalizePhone = (raw: any): string => {
  let p = toLatinDigits(String(raw ?? "")).trim().replace(/[\s\-().]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (/^01[0125]\d{8}$/.test(p)) p = "+20" + p.slice(1);
  else if (/^1[0125]\d{8}$/.test(p)) p = "+20" + p; // إكسل بيشيل الصفر الأول أحياناً
  return p;
};
const looksLikePhone = (s: string) => /^\+?\d{8,15}$/.test(s);

const dedupe = (list: PhoneCandidate[]) => {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.phone) ? false : (seen.add(c.phone), true))).slice(0, 5000);
};

// Excel / CSV
const parseSheetFile = async (file: File): Promise<PhoneCandidate[]> => {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const out: PhoneCandidate[] = [];
  wb.SheetNames.forEach((sn) => {
    const rows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: "" });
    rows.forEach((row) => {
      const cells = row.map((c) => String(c ?? "").trim()).filter(Boolean);
      const phones = cells.map(normalizePhone).filter(looksLikePhone);
      const name = cells.find((c) => !looksLikePhone(normalizePhone(c))) || "";
      phones.forEach((phone) => out.push({ name, phone }));
    });
  });
  return dedupe(out);
};

// ملف نصي: كل سطر فيه رقم (ويمكن أن يسبقه أو يليه اسم)
const parseTextFile = async (file: File): Promise<PhoneCandidate[]> => {
  const text = toLatinDigits(await file.text());
  const out: PhoneCandidate[] = [];
  text.split(/\r?\n/).forEach((line) => {
    const m = line.match(/\+?\d[\d\s\-().]{6,}\d/g);
    if (!m) return;
    const name = line.replace(/\+?\d[\d\s\-().]{6,}\d/g, " ").replace(/[,;:|\t]+/g, " ").trim();
    m.forEach((raw) => {
      const phone = normalizePhone(raw);
      if (looksLikePhone(phone)) out.push({ name, phone });
    });
  });
  return dedupe(out);
};

// vCard (.vcf) — الصيغة اللي بتطلع من تصدير جهات الاتصال في أي موبايل أو Google Contacts
const parseVcfFile = async (file: File): Promise<PhoneCandidate[]> => {
  const text = (await file.text()).replace(/\r?\n[ \t]/g, ""); // دمج الأسطر المطوية
  const out: PhoneCandidate[] = [];
  text.split(/BEGIN:VCARD/i).forEach((card) => {
    const name = (card.match(/^FN[^:]*:(.*)$/im)?.[1] || "").trim();
    const tels = card.match(/^TEL[^:]*:(.*)$/gim) || [];
    tels.forEach((t) => {
      const phone = normalizePhone(t.split(":").slice(1).join(":"));
      if (looksLikePhone(phone)) out.push({ name, phone });
    });
  });
  return dedupe(out);
};

const PhoneField = ({
  value,
  onChange,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [candidates, setCandidates] = useState<PhoneCandidate[] | null>(null);
  const [search, setSearch] = useState("");
  const [err, setErr] = useState("");
  const sheetRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const vcfRef = useRef<HTMLInputElement>(null);

  // Contact Picker API: متاح في كروم/إيدج على أندرويد فقط (وبشرط HTTPS)
  const contactsSupported =
    typeof navigator !== "undefined" && typeof window !== "undefined" &&
    "contacts" in navigator && "ContactsManager" in window;

  const close = () => { setMenuOpen(false); setCandidates(null); setSearch(""); setErr(""); };

  const choose = (phone: string) => { onChange(phone); close(); };

  const pickFromDeviceContacts = async () => {
    try {
      const res = await (navigator as any).contacts.select(["name", "tel"], { multiple: false });
      if (!res || !res.length) return;
      const c = res[0];
      const list: PhoneCandidate[] = dedupe(
        (c.tel || []).map((t: string) => ({ name: (c.name && c.name[0]) || "", phone: normalizePhone(t) }))
          .filter((x: PhoneCandidate) => looksLikePhone(x.phone))
      );
      if (list.length === 1) onChange(list[0].phone);
      else if (list.length > 1) { setCandidates(list); setMenuOpen(true); }
      else setErr("جهة الاتصال دي مفيهاش رقم صالح");
    } catch (e) {
      /* المستخدم لغى الاختيار */
    }
  };

  const handleButton = () => {
    if (contactsSupported) pickFromDeviceContacts();
    else setMenuOpen(true);
  };

  const handleFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    parser: (f: File) => Promise<PhoneCandidate[]>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const list = await parser(file);
      if (!list.length) { setErr("مفيش أرقام تليفون واضحة في الملف ده"); return; }
      setErr(""); setCandidates(list);
    } catch {
      setErr("تعذّرت قراءة الملف، تأكد من نوعه وحاول تاني");
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const file = new File([txt], "clipboard.txt", { type: "text/plain" });
      const list = await parseTextFile(file);
      if (!list.length) { setErr("الحافظة مفيهاش أرقام واضحة"); return; }
      setErr(""); setCandidates(list);
    } catch {
      setErr("المتصفح منع قراءة الحافظة");
    }
  };

  const filtered = (candidates || []).filter(
    (c) => !search.trim() || c.name.includes(search.trim()) || c.phone.includes(search.trim())
  );

  const optionBtn = "w-full p-4 border rounded-2xl text-right font-bold hover:bg-indigo-50 hover:border-indigo-400 transition";

  return (
    <div className="relative">
      <input
        className={`w-full ${className}`}
        style={{ paddingLeft: 52 }}
        type="tel"
        inputMode="tel"
        placeholder="رقم الهاتف — مثال +2010..."
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        title="اختيار من جهات الاتصال / ملف"
        onClick={handleButton}
        className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-xl bg-indigo-50 text-indigo-600 hover:bg-indigo-100"
      >
        <Users size={20} />
      </button>

      <input ref={sheetRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => handleFile(e, parseSheetFile)} />
      <input ref={textRef} type="file" accept=".txt,text/plain" className="hidden" onChange={(e) => handleFile(e, parseTextFile)} />
      <input ref={vcfRef} type="file" accept=".vcf,text/vcard,text/x-vcard" className="hidden" onChange={(e) => handleFile(e, parseVcfFile)} />

      {menuOpen && ReactDOM.createPortal(
        <div
          className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4"
          style={{ zIndex: 300 }}
          onClick={close}
        >
          <div
            dir="rtl"
            className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl"
            style={{ maxHeight: "85vh", display: "flex", flexDirection: "column" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-black">
                {candidates ? `اختر الرقم (${filtered.length})` : "اختيار رقم الهاتف من"}
              </h3>
              <button type="button" onClick={close}><X size={24} /></button>
            </div>

            {err && <div className="mb-3 p-3 rounded-xl bg-red-50 text-red-600 text-sm font-bold">{err}</div>}

            {!candidates ? (
              <div className="space-y-3">
                <button type="button" className={optionBtn} onClick={() => sheetRef.current?.click()}>📊 ملف Excel / CSV</button>
                <button type="button" className={optionBtn} onClick={() => textRef.current?.click()}>📄 ملف نصي (TXT)</button>
                <button type="button" className={optionBtn} onClick={() => vcfRef.current?.click()}>📇 ملف جهات اتصال (VCF)</button>
                <button type="button" className={optionBtn} onClick={pasteFromClipboard}>📋 لصق من الحافظة</button>
                <p className="text-xs text-slate-400 pt-1">
                  الملف بيتقرأ على جهازك فقط ومبيترفعش لأي سيرفر. أي رقم هتختاره بيتحط في الخانة وتقدر تعدله.
                </p>
              </div>
            ) : (
              <>
                <input
                  className="w-full p-3 border rounded-xl mb-3 outline-none focus:border-indigo-500"
                  placeholder="بحث بالاسم أو الرقم..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div style={{ overflowY: "auto", flex: 1 }} className="space-y-2">
                  {filtered.slice(0, 200).map((c, i) => (
                    <button
                      type="button"
                      key={c.phone + i}
                      className="w-full p-3 border rounded-xl flex justify-between items-center hover:bg-indigo-50 hover:border-indigo-400"
                      onClick={() => choose(c.phone)}
                    >
                      <span className="font-bold text-slate-700 truncate">{c.name || "—"}</span>
                      <span style={{ direction: "ltr" }} className="text-slate-500 font-mono text-sm">{c.phone}</span>
                    </button>
                  ))}
                  {filtered.length > 200 && (
                    <p className="text-xs text-center text-slate-400">اتعرض أول 200 نتيجة، استخدم البحث لتضييق القائمة</p>
                  )}
                  {!filtered.length && <p className="text-center text-slate-400 py-6">مفيش نتائج</p>}
                </div>
                <button type="button" className="mt-3 text-sm text-indigo-600 font-bold" onClick={() => { setCandidates(null); setSearch(""); }}>
                  ← رجوع لاختيار مصدر تاني
                </button>
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

// ==================== أنواع الإجازات + مرفقات الإجازات + سلة المحذوفات + فحص سلامة البيانات ====================
// قواعد كل نوع إجازة (أعمدة جديدة في vacation_types): deducts_balance | yearly_limit | requires_attachment
// «راحة» و«مأمورية» و«امتداد» أسماء محجوزة ليها سلوك خاص في التطبيق، فمش بتتغير أسماءها ولا بتتحذف.
const LOCKED_TYPE_NAMES = ["راحة", "مأمورية", "امتداد"];
const typeNoDeduct = (t: any): boolean => isMissionVacationType(t) || t?.deducts_balance === false;
const typeYearUsed = (empId: any, typeId: any, year: number, reqs: any[], excludeId: any = null): number =>
  reqs
    .filter(r => r.status === "approved" && String(r.employee_id) === String(empId) && String(r.vacation_type_id) === String(typeId)
      && String(r.id) !== String(excludeId ?? "") && Number(String(r.effective_start_date || r.start_date || "").slice(0, 4)) === year)
    .reduce((s, r) => s + Number(r.days || 0), 0);
// رسالة تنبيه (للعلم) لو الإجازة هتتخطى الحد السنوي للنوع؛ فاضية لو مفيش مشكلة
const typeQuotaMessage = (t: any, emp: any, reqs: any[], start: any, days: any, excludeId: any = null): string => {
  const limit = Number(t?.yearly_limit || 0);
  if (!t || !(limit > 0) || !emp) return "";
  const year = Number(String(start || "").slice(0, 4)) || new Date().getFullYear();
  const used = typeYearUsed(emp.id, t.id, year, reqs, excludeId);
  const after = used + Number(days || 0);
  if (after <= limit) return "";
  return "نوع «" + t.name + "»: " + (emp.name || "الموظف") + " استخدم " + used + " يوم في " + year + " والحد السنوي " + limit + " يوم.\nمع هذه الإجازة يصبح " + after + " يوم (تجاوز " + (after - limit) + " يوم).";
};

const ATT_MAX_BYTES = 1500000;
const attStore: { meta: any[]; open: (t: any) => void } = { meta: [], open: () => {} };
const attSize = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

// تجهيز الملف قبل الرفع: الصور بتتصغر وتتحول JPG، وPDF حد أقصى 1.5MB
const prepareAttachment = (file: File): Promise<{ data: string; mime: string; size: number; name: string }> => new Promise((resolve, reject) => {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const isImg = /^image\//.test(file.type);
  if (!isImg && !isPdf) return reject(new Error("المسموح صورة أو PDF فقط"));
  const reader = new FileReader();
  reader.onerror = () => reject(new Error("تعذر قراءة الملف"));
  reader.onload = () => {
    const url = String(reader.result || "");
    if (isPdf) {
      const b64 = url.split(",")[1] || "";
      const size = Math.floor(b64.length * 3 / 4);
      if (size > ATT_MAX_BYTES) return reject(new Error("ملف PDF كبير (" + attSize(size) + ")، الحد الأقصى " + attSize(ATT_MAX_BYTES)));
      return resolve({ data: b64, mime: "application/pdf", size, name: file.name });
    }
    const img = new Image();
    img.onerror = () => reject(new Error("تعذر قراءة الصورة (لو HEIC جرّب JPG أو PNG)"));
    img.onload = () => {
      const sc = Math.min(1, 1600 / Math.max(img.width, img.height));
      const cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(img.width * sc)); cv.height = Math.max(1, Math.round(img.height * sc));
      const ctx = cv.getContext("2d");
      if (!ctx) return reject(new Error("المتصفح لا يدعم ضغط الصور"));
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(img, 0, 0, cv.width, cv.height);
      let q = 0.75; let out = cv.toDataURL("image/jpeg", q);
      while (out.length * 3 / 4 > ATT_MAX_BYTES && q > 0.35) { q -= 0.1; out = cv.toDataURL("image/jpeg", q); }
      const b64 = out.split(",")[1] || "";
      const size = Math.floor(b64.length * 3 / 4);
      if (size > ATT_MAX_BYTES) return reject(new Error("الصورة كبيرة حتى بعد الضغط"));
      resolve({ data: b64, mime: "image/jpeg", size, name: file.name.replace(/\.[^.]+$/, "") + ".jpg" });
    };
    img.src = url;
  };
  reader.readAsDataURL(file);
});
// يرجّع قائمة أخطاء (فاضية = كله اترفع)
const uploadLeaveAttachments = async (files: File[], requestId: any, employeeId: any, uploader: string): Promise<string[]> => {
  const errs: string[] = [];
  for (const f of files) {
    try {
      const p = await prepareAttachment(f);
      const { error } = await supabase.from("leave_attachments").insert([{ request_id: String(requestId), employee_id: String(employeeId), file_name: p.name, mime_type: p.mime, size_bytes: p.size, data: p.data, uploaded_by: uploader || null }]);
      if (error) errs.push(f.name + ": " + error.message);
    } catch (e: any) { errs.push(f.name + ": " + (e?.message || "خطأ")); }
  }
  return errs;
};

const AttachChip = ({ reqId, empId, empName, typeId }: any) => {
  const n = attStore.meta.filter(m => String(m.request_id) === String(reqId)).length;
  return (
    <button type="button" title="مرفقات الإجازة" onClick={e => { e.stopPropagation(); attStore.open({ requestId: reqId, employeeId: empId, employeeName: empName, typeId }); }}
      style={{ marginRight: 6, padding: "2px 8px", borderRadius: 20, border: "1px solid " + (n ? "#16a34a" : "#cbd5e1"), background: n ? "#f0fdf4" : "#f8fafc", color: n ? "#15803d" : "#64748b", fontSize: 11, fontWeight: 800, cursor: "pointer" }}>
      📎{n ? " " + n : " +"}
    </button>
  );
};

const AttachmentsModal = ({ target, meta, vacationTypes, canUpload, canDelete, uploader, onClose, onChanged }: any) => {
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<any>(null);
  const items = meta.filter((m: any) => String(m.request_id) === String(target.requestId));
  const type = vacationTypes.find((t: any) => String(t.id) === String(target.typeId));
  const openItem = async (m: any) => {
    setBusy(true);
    const { data, error } = await supabase.from("leave_attachments").select("data,mime_type,file_name").eq("id", m.id).maybeSingle();
    setBusy(false);
    if (error || !data) return alert("تعذر فتح المرفق: " + (error?.message || "غير موجود"));
    try {
      const bin = atob(data.data); const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blobUrl = URL.createObjectURL(new Blob([arr], { type: data.mime_type }));
      setViewing({ name: data.file_name, mime: data.mime_type, url: blobUrl });
    } catch { alert("تعذر قراءة محتوى المرفق"); }
  };
  const onPick = async (e: any) => {
    const files: File[] = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setBusy(true);
    const errs = await uploadLeaveAttachments(files, target.requestId, target.employeeId, uploader);
    setBusy(false);
    if (errs.length) alert("تعذر رفع:\n" + errs.join("\n") + "\n\nلو الرسالة عن جدول ناقص: شغّل ملف 08_leave_types_attachments.sql الأول.");
    onChanged();
  };
  const del = async (m: any) => {
    if (!window.confirm("حذف المرفق «" + m.file_name + "»؟")) return;
    const { error } = await supabase.from("leave_attachments").delete().eq("id", m.id);
    if (error) return alert("تعذر الحذف: " + error.message);
    onChanged();
  };
  const closeAll = () => { if (viewing?.url) URL.revokeObjectURL(viewing.url); onClose(); };
  return ReactDOM.createPortal(
    <div style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 10000 }} onClick={closeAll}>
      <div dir="rtl" onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 20, width: "100%", maxWidth: 520, maxHeight: "92vh", overflowY: "auto", padding: 20, boxShadow: "0 24px 60px rgba(0,0,0,0.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontWeight: 900, fontSize: 16 }}>📎 مرفقات الإجازة{target.employeeName ? " - " + target.employeeName : ""}</h3>
          <button onClick={closeAll} style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "6px 10px", cursor: "pointer", background: "white" }}><X size={16} /></button>
        </div>
        {type?.requires_attachment && items.length === 0 && <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: 10, padding: "8px 10px", fontSize: 12, fontWeight: 800, marginBottom: 10 }}>⚠️ نوع «{type.name}» مطلوب له مستند ولسه ما اترفعش.</div>}
        {items.length === 0 && <div style={{ color: "#94a3b8", textAlign: "center", padding: 18, fontWeight: 700 }}>لا توجد مرفقات</div>}
        {items.map((m: any) => (
          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #94a3b8", borderRadius: 10, padding: "8px 10px", marginBottom: 6 }}>
            <span style={{ fontSize: 20 }}>{m.mime_type === "application/pdf" ? "📄" : "🖼️"}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.file_name}</div>
              <div style={{ fontSize: 11, color: "#64748b" }}>{attSize(Number(m.size_bytes || 0))} · {m.uploaded_by || "-"} · {String(m.created_at || "").slice(0, 10)}</div>
            </div>
            <button disabled={busy} onClick={() => openItem(m)} style={{ background: "#eef2ff", color: "#4f46e5", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>عرض</button>
            {canDelete && <button disabled={busy} onClick={() => del(m)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>حذف</button>}
          </div>
        ))}
        {viewing && (
          <div style={{ marginTop: 10, border: "1px solid #cbd5e1", borderRadius: 12, padding: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 8 }}>
              <b style={{ fontSize: 12 }}>{viewing.name}</b>
              <a href={viewing.url} target="_blank" rel="noreferrer" download={viewing.name} style={{ fontSize: 12, fontWeight: 800, color: "#4f46e5" }}>فتح / تنزيل</a>
            </div>
            {viewing.mime === "application/pdf"
              ? <iframe title="pdf" src={viewing.url} style={{ width: "100%", height: 380, border: "none" }} />
              : <img alt={viewing.name} src={viewing.url} style={{ width: "100%", borderRadius: 8 }} />}
          </div>
        )}
        {canUpload && (
          <label style={{ display: "block", marginTop: 12, textAlign: "center", background: busy ? "#94a3b8" : "linear-gradient(135deg,#4f46e5,#7c3aed)", color: "white", borderRadius: 12, padding: 12, fontWeight: 900, cursor: busy ? "wait" : "pointer", fontSize: 14 }}>
            {busy ? "جاري المعالجة..." : "＋ إضافة مرفق (صورة أو PDF)"}
            <input type="file" accept="image/*,application/pdf" multiple disabled={busy} onChange={onPick} style={{ display: "none" }} />
          </label>
        )}
      </div>
    </div>, document.body);
};

// ملاحظة قواعد النوع المختار (تظهر في نماذج الإجازة)
const TypeRuleHint = ({ type, emp, reqs, start }: any) => {
  if (!type || isRestVacationType(type) || isMissionVacationType(type)) return null;
  const parts: string[] = [];
  const limit = Number(type.yearly_limit || 0);
  if (type.deducts_balance === false) parts.push("لا يخصم من رصيد الإجازات");
  if (limit > 0) {
    const y = Number(String(start || "").slice(0, 4)) || new Date().getFullYear();
    const used = emp ? typeYearUsed(emp.id, type.id, y, reqs) : 0;
    parts.push("الحد السنوي " + limit + " يوم، المستخدم " + used + "، المتبقي " + Math.max(0, limit - used));
  }
  if (type.requires_attachment) parts.push("مطلوب إرفاق مستند (مثل تقرير طبي)");
  if (parts.length === 0) return null;
  return <div style={{ marginTop: 6, color: "#0f766e", background: "#ccfbf1", borderRadius: 10, padding: "8px 10px", fontSize: 11, fontWeight: 800 }}>ℹ️ «{type.name}»: {parts.join(" · ")}</div>;
};

// ===== شاشة أنواع الإجازات: القواعد + تقرير الأرصدة حسب النوع =====
const LeaveTypesScreen = ({ vacationTypes, requests, employees, departments, reload }: any) => {
  const [year, setYear] = useState(new Date().getFullYear());
  const [drafts, setDrafts] = useState<Record<string, any>>({});
  const [nt, setNt] = useState<any>({ name: "", color: "#2563eb", deducts_balance: true, yearly_limit: "", requires_attachment: false });
  const [deptF, setDeptF] = useState("all");
  const [onlyUsed, setOnlyUsed] = useState(true);
  const [busy, setBusy] = useState(false);
  const th: any = { border: "1px solid #94a3b8", padding: "10px 8px", background: "#4f46e5", color: "white", fontWeight: 900, textAlign: "center", fontSize: 13, whiteSpace: "nowrap" };
  const td: any = { border: "1px solid #94a3b8", padding: "8px", textAlign: "center", fontSize: 13, background: "white" };
  const inp: any = { padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 8, fontSize: 13, outline: "none", width: "100%", boxSizing: "border-box" };
  const g = (t: any, k: string) => {
    const d = drafts[t.id];
    if (d && d[k] !== undefined) return d[k];
    if (k === "deducts_balance") return t.deducts_balance !== false;
    if (k === "requires_attachment") return !!t.requires_attachment;
    if (k === "yearly_limit") return t.yearly_limit ?? "";
    if (k === "color") return t.color || "#64748b";
    return t[k] ?? "";
  };
  const s = (t: any, k: string, v: any) => setDrafts(d => ({ ...d, [t.id]: { ...(d[t.id] || {}), [k]: v } }));
  const usedCount = (t: any) => requests.filter((r: any) => String(r.vacation_type_id) === String(t.id)).length;
  const missingCol = "\nلو الرسالة عن عمود ناقص: شغّل ملف 08_leave_types_attachments.sql الأول.";
  const save = async (t: any) => {
    const d = drafts[t.id]; if (!d) return;
    const payload: any = {};
    if (d.name !== undefined) { const n = String(d.name).trim(); if (!n) return alert("اكتب اسم النوع"); payload.name = n; }
    if (d.color !== undefined) payload.color = d.color;
    if (d.deducts_balance !== undefined) payload.deducts_balance = !!d.deducts_balance;
    if (d.requires_attachment !== undefined) payload.requires_attachment = !!d.requires_attachment;
    if (d.yearly_limit !== undefined) {
      const v = String(d.yearly_limit).trim();
      if (v !== "" && !(Number(v) >= 0)) return alert("الحد السنوي لازم يكون رقم");
      payload.yearly_limit = v === "" ? null : Number(v);
    }
    setBusy(true);
    const { error } = await supabase.from("vacation_types").update(payload).eq("id", t.id);
    setBusy(false);
    if (error) return alert("تعذر الحفظ: " + error.message + missingCol);
    setDrafts(x => { const n = { ...x }; delete n[t.id]; return n; });
    reload();
  };
  const remove = async (t: any) => {
    if (usedCount(t) > 0) return alert("النوع مستخدم في " + usedCount(t) + " إجازة/طلب، مينفعش يتحذف.");
    if (!window.confirm("حذف نوع «" + t.name + "»؟")) return;
    const { error } = await supabase.from("vacation_types").delete().eq("id", t.id);
    if (error) return alert("تعذر الحذف: " + error.message);
    reload();
  };
  const add = async () => {
    const name = String(nt.name || "").trim();
    if (!name) return alert("اكتب اسم النوع");
    if (vacationTypes.some((t: any) => String(t.name).trim() === name)) return alert("النوع ده موجود بالفعل");
    const v = String(nt.yearly_limit).trim();
    if (v !== "" && !(Number(v) >= 0)) return alert("الحد السنوي لازم يكون رقم");
    setBusy(true);
    const { error } = await supabase.from("vacation_types").insert([{ name, color: nt.color, deducts_balance: !!nt.deducts_balance, yearly_limit: v === "" ? null : Number(v), requires_attachment: !!nt.requires_attachment }]);
    setBusy(false);
    if (error) return alert("تعذر الإضافة: " + error.message + missingCol);
    setNt({ name: "", color: "#2563eb", deducts_balance: true, yearly_limit: "", requires_attachment: false });
    reload();
  };

  // ----- تقرير الأرصدة حسب النوع -----
  const typesForReport = vacationTypes.filter((t: any) => !isRestVacationType(t) && !isMissionVacationType(t) && String(t.name).trim() !== "امتداد");
  const usedBy = (empId: any, t: any) => typeYearUsed(empId, t.id, year, requests);
  const activeTypes = typesForReport.filter((t: any) => Number(t.yearly_limit || 0) > 0 || employees.some((e: any) => usedBy(e.id, t) > 0));
  const empRows = employees
    .filter((e: any) => deptF === "all" || String(e.department_id) === String(deptF))
    .filter((e: any) => !onlyUsed || activeTypes.some((t: any) => usedBy(e.id, t) > 0))
    .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name), "ar"));
  const cell = (e: any, t: any) => { const u = usedBy(e.id, t); const l = Number(t.yearly_limit || 0); return l > 0 ? u + " / " + l : (u > 0 ? String(u) : "-"); };
  const headers = ["الموظف", "الكود", "القسم", ...activeTypes.map((t: any) => t.name + (Number(t.yearly_limit || 0) > 0 ? " (حد " + t.yearly_limit + ")" : ""))];
  const rowsOut = empRows.map((e: any) => [e.name, e.code || "", departments.find((d: any) => String(d.id) === String(e.department_id))?.name || "", ...activeTypes.map((t: any) => cell(e, t))]);
  const totals = ["الإجمالي", "", "", ...activeTypes.map((t: any) => empRows.reduce((sum: number, e: any) => sum + usedBy(e.id, t), 0))];
  const title = "تقرير أنواع الإجازات " + year;

  return (
    <div style={{ width: "100%", boxSizing: "border-box" }} className="space-y-6">
      <h2 className="text-2xl font-black">أنواع الإجازات وقواعدها</h2>
      <div style={{ background: "#eef2ff", border: "1px solid #c7d2fe", borderRadius: 14, padding: "10px 14px", fontSize: 12, color: "#3730a3", fontWeight: 700, lineHeight: 1.8 }}>
        لكل نوع تحدد: هل يخصم من رصيد الإجازات؟ وهل له حد سنوي لكل موظف (مثلًا العارضة 6 أيام)؟ وهل مطلوب له مستند (مثلًا المرضية)؟<br />
        التطبيق بيحذّرك (للعلم، وتقدر تكمل) لو الإجازة هتتخطى الحد السنوي أو نوع مطلوب له مستند من غير مرفق. «راحة» و«مأمورية» و«امتداد» ليهم سلوك خاص ثابت.
      </div>
      <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8" }}>
          <thead><tr>
            <th style={th}>النوع</th><th style={th}>اللون</th><th style={th}>يخصم من الرصيد</th><th style={th}>حد سنوي (أيام)</th><th style={th}>مطلوب مستند</th><th style={th}>مستخدم</th><th style={th}>إجراءات</th>
          </tr></thead>
          <tbody>
            {vacationTypes.map((t: any) => {
              const locked = LOCKED_TYPE_NAMES.includes(String(t.name).trim());
              const dirty = !!drafts[t.id];
              return (
                <tr key={t.id}>
                  <td style={td}>{locked ? <b>{t.name} 🔒</b> : <input style={inp} value={g(t, "name")} onChange={e => s(t, "name", e.target.value)} />}</td>
                  <td style={td}><input type="color" value={String(g(t, "color")).length === 7 ? g(t, "color") : "#64748b"} onChange={e => s(t, "color", e.target.value)} style={{ width: 40, height: 28, border: "none", background: "none", cursor: "pointer" }} /></td>
                  <td style={td}>{locked ? <span style={{ color: "#64748b", fontSize: 12 }}>{isMissionVacationType(t) ? "لا" : "حسب نوعه"}</span> : (
                    <select style={inp} value={g(t, "deducts_balance") ? "1" : "0"} onChange={e => s(t, "deducts_balance", e.target.value === "1")}>
                      <option value="1">نعم</option><option value="0">لا</option>
                    </select>)}</td>
                  <td style={td}>{locked ? "-" : <input type="number" min="0" step="0.5" style={inp} placeholder="بدون حد" value={g(t, "yearly_limit")} onChange={e => s(t, "yearly_limit", e.target.value)} />}</td>
                  <td style={td}>{locked ? "-" : <input type="checkbox" checked={!!g(t, "requires_attachment")} onChange={e => s(t, "requires_attachment", e.target.checked)} style={{ width: 18, height: 18 }} />}</td>
                  <td style={td}>{usedCount(t)}</td>
                  <td style={td}>
                    <button disabled={!dirty || busy} onClick={() => save(t)} style={{ background: dirty ? "#059669" : "#cbd5e1", color: "white", border: "none", borderRadius: 8, padding: "6px 12px", fontWeight: 800, fontSize: 12, cursor: dirty ? "pointer" : "default", marginLeft: 6 }}>حفظ</button>
                    {!locked && <button disabled={busy} onClick={() => remove(t)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              );
            })}
            <tr style={{ background: "#f8fafc" }}>
              <td style={td}><input style={inp} placeholder="نوع جديد..." value={nt.name} onChange={e => setNt({ ...nt, name: e.target.value })} /></td>
              <td style={td}><input type="color" value={nt.color} onChange={e => setNt({ ...nt, color: e.target.value })} style={{ width: 40, height: 28, border: "none", background: "none" }} /></td>
              <td style={td}><select style={inp} value={nt.deducts_balance ? "1" : "0"} onChange={e => setNt({ ...nt, deducts_balance: e.target.value === "1" })}><option value="1">نعم</option><option value="0">لا</option></select></td>
              <td style={td}><input type="number" min="0" step="0.5" style={inp} placeholder="بدون حد" value={nt.yearly_limit} onChange={e => setNt({ ...nt, yearly_limit: e.target.value })} /></td>
              <td style={td}><input type="checkbox" checked={nt.requires_attachment} onChange={e => setNt({ ...nt, requires_attachment: e.target.checked })} style={{ width: 18, height: 18 }} /></td>
              <td style={td}>-</td>
              <td style={td}><button disabled={busy} onClick={add} style={{ background: "#4f46e5", color: "white", border: "none", borderRadius: 8, padding: "6px 14px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>＋ إضافة</button></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ background: "white", borderRadius: 16, padding: "12px 16px", border: "1px solid #e2e8f0", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <b style={{ fontSize: 14 }}>تقرير الأرصدة حسب النوع</b>
        <select style={{ ...inp, width: "auto" }} value={year} onChange={e => setYear(Number(e.target.value))}>
          {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 3 + i).map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <select style={{ ...inp, width: "auto" }} value={deptF} onChange={e => setDeptF(e.target.value)}>
          <option value="all">كل الأقسام</option>
          {departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <label style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 4 }}><input type="checkbox" checked={onlyUsed} onChange={e => setOnlyUsed(e.target.checked)} /> اللي استخدموا فقط</label>
        <span style={{ marginRight: "auto", display: "flex", gap: 6 }}>
          <button onClick={() => lpExcel(title, headers, [...rowsOut, totals])} style={{ background: "#059669", color: "white", border: "none", borderRadius: 8, padding: "7px 12px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>Excel</button>
          <button onClick={() => lpPrint(title, headers, [...rowsOut, totals])} style={{ background: "#4f46e5", color: "white", border: "none", borderRadius: 8, padding: "7px 12px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>طباعة</button>
        </span>
      </div>
      <div style={{ fontSize: 11, color: "#64748b", marginTop: -12 }}>الأيام المحسوبة: الإجازات المعتمدة فقط، حسب سنة تاريخ البداية. الأحمر = تجاوز الحد السنوي.</div>
      <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
        {activeTypes.length === 0 ? <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontWeight: 700 }}>لا توجد بيانات لهذه السنة. حدد حد سنوي لنوع أو سجّل إجازات بأنواعها.</div> : (
          <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8" }}>
            <thead><tr>{headers.map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {empRows.map((e: any) => (
                <tr key={e.id}>
                  <td style={{ ...td, textAlign: "right", fontWeight: 800 }}>{e.name}</td>
                  <td style={td}>{e.code || ""}</td>
                  <td style={td}>{departments.find((d: any) => String(d.id) === String(e.department_id))?.name || ""}</td>
                  {activeTypes.map((t: any) => { const u = usedBy(e.id, t); const l = Number(t.yearly_limit || 0); const over = l > 0 && u > l; return <td key={t.id} style={{ ...td, background: over ? "#fee2e2" : "white", color: over ? "#b91c1c" : "#1e293b", fontWeight: over ? 900 : 600 }}>{cell(e, t)}</td>; })}
                </tr>
              ))}
              <tr style={{ background: "#eef2ff" }}>{totals.map((v, i) => <td key={i} style={{ ...td, background: "#eef2ff", fontWeight: 900 }}>{v as any}</td>)}</tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

// ===== سلة المحذوفات =====
const TrashScreen = ({ vacationTypes, reload }: any) => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const th: any = { border: "1px solid #94a3b8", padding: "10px 8px", background: "#4f46e5", color: "white", fontWeight: 900, textAlign: "center", fontSize: 13, whiteSpace: "nowrap" };
  const td: any = { border: "1px solid #94a3b8", padding: "8px", textAlign: "center", fontSize: 13, background: "white" };
  const load = async () => {
    setLoading(true); setErr("");
    const { data, error }: any = await rawSupabase.rpc("app_trash_list", { p_token: getToken() });
    if (error) setErr(/does not exist|function/i.test(error.message || "") ? "السلة لسه مش متفعلة: شغّل ملف 09_trash_bin.sql في Supabase." : "تعذر تحميل السلة: " + error.message);
    setRows(Array.isArray(data) ? data : []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  const restore = async (r: any) => {
    const extra = r.table_name === "employees" ? "\nهيرجع معاه كل طلباته وحركات رصيده الموجودة في السلة." : "";
    if (!window.confirm("استعادة «" + r.label + "»؟" + extra)) return;
    setBusy(r.id);
    const { data, error }: any = await rawSupabase.rpc("app_trash_restore", { p_token: getToken(), p_id: r.id });
    setBusy("");
    if (error) {
      const m = String(error.message || "");
      return alert(m.includes("employee_missing") ? "استعد الموظف الأول، بعدين استعد إجازته." : m.includes("already_exists") ? "العنصر ده موجود بالفعل." : m.includes("duplicate") ? "تعذر الاستعادة: كود أو بيان مكرر موجود حاليًا (" + m + ")" : "تعذرت الاستعادة: " + m);
    }
    alert("✅ تمت الاستعادة (" + (data?.restored || 1) + " عنصر)");
    await load(); reload();
  };
  const purge = async (r: any) => {
    if (!window.confirm("حذف «" + r.label + "» نهائيًا من السلة؟ مفيش رجوع بعد كده.")) return;
    setBusy(r.id);
    const { error }: any = await rawSupabase.rpc("app_trash_purge", { p_token: getToken(), p_id: r.id });
    setBusy("");
    if (error) return alert("تعذر الحذف النهائي: " + error.message);
    await load();
  };
  return (
    <div style={{ width: "100%", boxSizing: "border-box" }} className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-black">🗑️ سلة المحذوفات</h2>
        <button onClick={load} style={{ background: "#eef2ff", color: "#4f46e5", border: "none", borderRadius: 10, padding: "8px 14px", fontWeight: 800, cursor: "pointer" }}>تحديث</button>
      </div>
      <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 14, padding: "10px 14px", fontSize: 12, color: "#92400e", fontWeight: 700, lineHeight: 1.8 }}>
        أي موظف أو إجازة/طلب يتحذف بيتحفظ هنا 60 يوم وبعدها يتمسح تلقائيًا. استعادة الإجازة بترجع السجل بس، ورصيد الموظف مابيتغيرش (لأن الحذف أصلًا ماكانش بيرجّع رصيد).
        {" "}الطلبات اللي الموظف يسحبها بنفسه بتظهر هنا كمان.
      </div>
      {err && <div style={{ background: "#fef2f2", color: "#b91c1c", borderRadius: 12, padding: 12, fontWeight: 800 }}>{err}</div>}
      <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8" }}>
          <thead><tr><th style={th}>النوع</th><th style={th}>العنصر</th><th style={th}>تفاصيل</th><th style={th}>حذفه</th><th style={th}>تاريخ الحذف</th><th style={th}>إجراءات</th></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={6} style={{ ...td, color: "#94a3b8" }}>جاري التحميل...</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={6} style={{ ...td, color: "#94a3b8", fontWeight: 700 }}>السلة فاضية ✅</td></tr>}
            {rows.map(r => {
              const vt = vacationTypes.find((t: any) => String(t.id) === String(r.details?.vacation_type_id));
              const det = r.table_name === "employees" ? "رصيد " + (r.details?.balance ?? "-") : [vt?.name, r.details?.status].filter(Boolean).join(" · ");
              return (
                <tr key={r.id}>
                  <td style={td}>{r.table_name === "employees" ? "👤 موظف" : "📅 إجازة/طلب"}</td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 800 }}>{r.label}</td>
                  <td style={td}>{det}</td>
                  <td style={td}>{r.deleted_by || "-"}</td>
                  <td style={td}>{String(r.deleted_at || "").replace("T", " ").slice(0, 16)}</td>
                  <td style={td}>
                    <button disabled={busy === r.id} onClick={() => restore(r)} style={{ background: "#059669", color: "white", border: "none", borderRadius: 8, padding: "6px 12px", fontWeight: 800, fontSize: 12, cursor: "pointer", marginLeft: 6 }}>↩️ استعادة</button>
                    <button disabled={busy === r.id} onClick={() => purge(r)} style={{ background: "#fee2e2", color: "#dc2626", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>حذف نهائي</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ===== فحص سلامة البيانات (قراءة فقط: بيكشف ومابيعدّلش حاجة) =====
const IntegrityScreen = ({ employees, requests, vacationTypes, departments, onGoEmployees, onGoRequests }: any) => {
  const [sev, setSev] = useState("all");
  const today = getLocalISODate();
  const empById: Record<string, any> = {}; employees.forEach((e: any) => { empById[String(e.id)] = e; });
  const typeById: Record<string, any> = {}; vacationTypes.forEach((t: any) => { typeById[String(t.id)] = t; });
  const deptIds = new Set(departments.map((d: any) => String(d.id)));
  type Finding = { sev: "high" | "mid" | "low"; cat: string; who: string; msg: string; go: "emp" | "req" };
  const out: Finding[] = [];
  const add = (sv: Finding["sev"], cat: string, who: string, msg: string, go: Finding["go"] = "emp") => out.push({ sev: sv, cat, who, msg, go });
  const active = employees.filter((e: any) => !e.archived);
  const codeCount: Record<string, number> = {};
  active.forEach((e: any) => { const c = String(e.code ?? "").trim(); if (c) codeCount[c] = (codeCount[c] || 0) + 1; });
  active.forEach((e: any) => {
    const nm = e.name || "(بدون اسم)";
    if (Number(e.balance) < 0) add("high", "رصيد", nm, "الرصيد سالب (" + e.balance + " يوم)");
    if (e.balance === null || e.balance === undefined || e.balance === "" || Number.isNaN(Number(e.balance))) add("high", "رصيد", nm, "الرصيد فاضي أو غير رقمي");
    if (!String(e.code ?? "").trim()) add("high", "بيانات", nm, "بدون كود (مش هيعرف يدخل البوابة)");
    else if (codeCount[String(e.code).trim()] > 1) add("high", "بيانات", nm, "الكود " + e.code + " مكرر عند " + codeCount[String(e.code).trim()] + " موظفين");
    if (!e.department_id) add("mid", "بيانات", nm, "بدون قسم");
    else if (!deptIds.has(String(e.department_id))) add("mid", "بيانات", nm, "القسم المسجل له غير موجود");
    if (e.status === "إجازة") {
      if (!e.return_date) add("mid", "حالة", nm, "حالته إجازة وبدون تاريخ عودة");
      else if (String(e.return_date).slice(0, 10) < today) add("mid", "حالة", nm, "حالته إجازة وتاريخ العودة (" + String(e.return_date).slice(0, 10) + ") عدّى — سجّل عودته");
    }
    if (e.leave_start_date && e.return_date && String(e.return_date).slice(0, 10) < String(e.leave_start_date).slice(0, 10)) add("mid", "تواريخ", nm, "تاريخ العودة قبل بداية الإجازة");
  });
  const apprByEmp: Record<string, any[]> = {};
  requests.forEach((r: any) => {
    const emp = empById[String(r.employee_id)];
    const nm = r.employee_name || emp?.name || "(مجهول)";
    if (!emp) { add("high", "إجازات", nm, "طلب يخص موظف غير موجود (سجل يتيم) — بتاريخ " + String(r.start_date || "").slice(0, 10), "req"); return; }
    if (r.vacation_type_id && !typeById[String(r.vacation_type_id)]) add("mid", "إجازات", nm, "نوع الإجازة غير موجود (طلب " + String(r.start_date || "").slice(0, 10) + ")", "req");
    if (!r.vacation_type_id) add("low", "إجازات", nm, "طلب بدون نوع إجازة (" + String(r.start_date || "").slice(0, 10) + ")", "req");
    if (!r.start_date) add("high", "إجازات", nm, "طلب بدون تاريخ بداية", "req");
    const d = Number(r.days);
    if (!(d > 0)) add("high", "إجازات", nm, "عدد أيام غير صالح (" + r.days + ") في طلب " + String(r.start_date || "").slice(0, 10), "req");
    else if (d > 120) add("mid", "إجازات", nm, "إجازة طويلة جدًا (" + d + " يوم) بتاريخ " + String(r.start_date || "").slice(0, 10), "req");
    if ((r.status === "pending" || r.status === "dept_approved") && r.created_at && (Date.now() - new Date(r.created_at).getTime()) > 7 * 86400000) add("low", "طلبات", nm, "طلب معلّق من أكتر من 7 أيام (" + String(r.start_date || "").slice(0, 10) + ")", "req");
    if (r.status === "approved") {
      const t = typeById[String(r.vacation_type_id)];
      if (!isRestVacationType(t) && !isMissionVacationType(t)) (apprByEmp[String(r.employee_id)] = apprByEmp[String(r.employee_id)] || []).push(r);
      if (t?.requires_attachment && !attStore.meta.some(m => String(m.request_id) === String(r.id))) add("low", "مستندات", nm, "إجازة «" + t.name + "» بتاريخ " + String(r.start_date || "").slice(0, 10) + " بدون مستند مرفق", "req");
    }
  });
  Object.keys(apprByEmp).forEach(id => {
    const list = apprByEmp[id].filter(r => r.start_date && Number(r.days) > 0 && !r.actual_return_date).map(r => {
      const st = String(r.effective_start_date || r.start_date).slice(0, 10);
      return { r, st, back: lpAdd(st, Math.ceil(Number(r.days))) };
    }).sort((a, b) => a.st.localeCompare(b.st));
    for (let i = 1; i < list.length; i++) {
      if (list[i].st < list[i - 1].back) add("high", "تعارض", empById[id]?.name || "", "إجازتان متداخلتان: " + list[i - 1].st + " (" + list[i - 1].r.days + " يوم) و" + list[i].st + " (" + list[i].r.days + " يوم)", "req");
    }
    const keys: Record<string, number> = {};
    apprByEmp[id].forEach(r => { const k = String(r.start_date).slice(0, 10) + "|" + r.days + "|" + r.vacation_type_id; keys[k] = (keys[k] || 0) + 1; });
    Object.keys(keys).forEach(k => { if (keys[k] > 1) add("mid", "تكرار", empById[id]?.name || "", "إجازة مكررة " + keys[k] + " مرات: " + k.split("|")[0] + " (" + k.split("|")[1] + " يوم)", "req"); });
  });
  const order: any = { high: 0, mid: 1, low: 2 };
  out.sort((a, b) => order[a.sev] - order[b.sev] || a.cat.localeCompare(b.cat, "ar"));
  const shown = out.filter(f => sev === "all" || f.sev === sev);
  const cnt = (s: string) => out.filter(f => f.sev === s).length;
  const sevLabel: any = { high: "🔴 مهم", mid: "🟠 متوسط", low: "🟡 للعلم" };
  const sevBg: any = { high: "#fee2e2", mid: "#ffedd5", low: "#fef9c3" };
  const th: any = { border: "1px solid #94a3b8", padding: "10px 8px", background: "#4f46e5", color: "white", fontWeight: 900, textAlign: "center", fontSize: 13, whiteSpace: "nowrap" };
  const td: any = { border: "1px solid #94a3b8", padding: "8px", textAlign: "center", fontSize: 13 };
  return (
    <div style={{ width: "100%", boxSizing: "border-box" }} className="space-y-6">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h2 className="text-2xl font-black">🩺 فحص سلامة البيانات</h2>
        <span style={{ display: "flex", gap: 6 }}>
          <button onClick={() => lpExcel("فحص سلامة البيانات", ["الأهمية", "التصنيف", "الموظف", "الملاحظة"], shown.map(f => [sevLabel[f.sev], f.cat, f.who, f.msg]))} style={{ background: "#059669", color: "white", border: "none", borderRadius: 10, padding: "8px 14px", fontWeight: 800, cursor: "pointer" }}>Excel</button>
          <button onClick={() => lpPrint("فحص سلامة البيانات", ["الأهمية", "التصنيف", "الموظف", "الملاحظة"], shown.map(f => [sevLabel[f.sev], f.cat, f.who, f.msg]))} style={{ background: "#4f46e5", color: "white", border: "none", borderRadius: 10, padding: "8px 14px", fontWeight: 800, cursor: "pointer" }}>طباعة</button>
        </span>
      </div>
      <div style={{ background: out.length ? "#fffbeb" : "#f0fdf4", border: "1px solid " + (out.length ? "#fde68a" : "#bbf7d0"), borderRadius: 14, padding: "10px 14px", fontSize: 13, fontWeight: 800, color: out.length ? "#92400e" : "#166534" }}>
        {out.length === 0 ? "✅ مفيش مشاكل ظاهرة في البيانات الحالية." : "لقيت " + out.length + " ملاحظة. الفحص للقراءة فقط ومابيغيّرش أي بيانات؛ صلّح اللي يخصك من الشاشات المعتادة."}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[["all", "الكل (" + out.length + ")"], ["high", "🔴 مهم (" + cnt("high") + ")"], ["mid", "🟠 متوسط (" + cnt("mid") + ")"], ["low", "🟡 للعلم (" + cnt("low") + ")"]].map(([k, l]) => (
          <button key={k} onClick={() => setSev(k)} style={{ padding: "7px 14px", borderRadius: 99, border: "1px solid " + (sev === k ? "#4f46e5" : "#cbd5e1"), background: sev === k ? "#4f46e5" : "white", color: sev === k ? "white" : "#334155", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>{l}</button>
        ))}
      </div>
      <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", border: "2px solid #94a3b8" }}>
          <thead><tr><th style={th}>الأهمية</th><th style={th}>التصنيف</th><th style={th}>الموظف</th><th style={th}>الملاحظة</th><th style={th}>اذهب إلى</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={5} style={{ ...td, color: "#94a3b8", fontWeight: 700 }}>لا توجد نتائج</td></tr>}
            {shown.map((f, i) => (
              <tr key={i} style={{ background: "white" }}>
                <td style={{ ...td, background: sevBg[f.sev], fontWeight: 800 }}>{sevLabel[f.sev]}</td>
                <td style={td}>{f.cat}</td>
                <td style={{ ...td, textAlign: "right", fontWeight: 800 }}>{f.who}</td>
                <td style={{ ...td, textAlign: "right" }}>{f.msg}</td>
                <td style={td}><button onClick={f.go === "emp" ? onGoEmployees : onGoRequests} style={{ background: "#eef2ff", color: "#4f46e5", border: "none", borderRadius: 8, padding: "5px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}>{f.go === "emp" ? "الموظفين" : "الطلبات"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const VacationManagementSystem = () => {
  // ========== STATES ==========
  const [employees, setEmployees] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [vacationTypes, setVacationTypes] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [publicHolidays, setPublicHolidays] = useState<any[]>([]);
  const [auditLog, setAuditLog] = useState<any[]>([]);
  const [attendanceRows, setAttendanceRows] = useState<any[]>([]);
  const [workTimeCategories, setWorkTimeCategories] = useState<any[]>([]);
  const [workTimeCategoryForm, setWorkTimeCategoryForm] = useState({ id:"", name:"", hours:"", description:"" });
  const [attendanceForm, setAttendanceForm] = useState({ employee_id:"", attendance_date:getLocalISODate(), status:"present", check_in:"", check_out:"", notes:"" });
  const [attendanceSaving, setAttendanceSaving] = useState(false);
  const [attendanceAutoSyncing, setAttendanceAutoSyncing] = useState(false);
  const [showMyRequests, setShowMyRequests] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [showArchive, setShowArchive] = useState(false);
  // الموظفون النشطون (غير المؤرشفين): هم فقط من يظهرون في الخطة والتنبيهات والعدادات.
  // المؤرشف تبقى كل سجلاته ورصيده محفوظة ويظهر فقط في شاشة الأرشيف وسجلاته التاريخية.
  const activeEmployees = useMemo(() => employees.filter(e => !e.archived), [employees]);
  // مرفقات الإجازات (بيانات وصفية فقط؛ محتوى الملف بيتحمّل عند الفتح)
  const [attachMeta, setAttachMeta] = useState<any[]>([]);
  const [attachTarget, setAttachTarget] = useState<any>(null);
  const [directFiles, setDirectFiles] = useState<File[]>([]);
  const [newReqFiles, setNewReqFiles] = useState<File[]>([]);
  attStore.meta = attachMeta; attStore.open = (t: any) => setAttachTarget(t);
  const [currentView, setCurrentView] = useState("login");
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [currentPermissions, setCurrentPermissions] = useState<any[]>([]);

  // Filters & Search
  const [empSearch, setEmpSearch] = useState("");
  const [vacSearch, setVacSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [vacationTypeFilter, setVacationTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [empStatusFilter, setEmpStatusFilter] = useState("all");
  const [empHireFrom, setEmpHireFrom] = useState(""); // فلتر تاريخ التعيين من
  const [empHireTo, setEmpHireTo] = useState("");     // فلتر تاريخ التعيين إلى
  const [holidayDateFrom, setHolidayDateFrom] = useState(""); // فلتر تاريخ العطلات من
  const [holidayDateTo, setHolidayDateTo] = useState("");     // فلتر تاريخ العطلات إلى
  const [empSortField, setEmpSortField] = useState(""); // فرز الموظفين
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [statusChangeEmp, setStatusChangeEmp] = useState<any>(null);
  const [statusChangeForm, setStatusChangeForm] = useState({ status: "إجازة", start_date: "", days: 1, notes: "", vacation_type_id: "" });
  const [empSortDir, setEmpSortDir] = useState<"asc"|"desc">("desc");
  const [empSortDropdown, setEmpSortDropdown] = useState("");
  const [reqSearch, setReqSearch] = useState(""); // بحث في طلبات الإجازة
  const [reqDateFrom, setReqDateFrom] = useState("");
  const [reqDateTo, setReqDateTo] = useState("");

  // Modals & Forms
  const [loginData, setLoginData] = useState({ email: "", password: "" });
  const [empCodeInput, setEmpCodeInput] = useState("");
  const [empPinInput, setEmpPinInput] = useState("");
  const [loginTab, setLoginTab] = useState("employee"); // "employee" | "admin"
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [changePinForm, setChangePinForm] = useState({ oldPin: "", newPin: "", confirmPin: "" });
  const [changePinLoading, setChangePinLoading] = useState(false);
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [planSubs, setPlanSubs] = useState<any[]>([]);
  const [planSettings, setPlanSettings] = useState<any[]>([]);
  const [editingEmp, setEditingEmp] = useState<any>(null);
  const [editingVac, setEditingVac] = useState<any>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [currentRequest, setCurrentRequest] = useState<any>(null);
  const [approvalSignature, setApprovalSignature] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState({ return_due:true, leave_start:true, low_balance:true, conflict:true, request_decision:true, browser_push:false, email_enabled:false });
  const [notificationPrefsSaving, setNotificationPrefsSaving] = useState(false);
  const [notificationIntegrations, setNotificationIntegrations] = useState<any[]>([]);
  const [integrationForm, setIntegrationForm] = useState({ provider:"webhook", label:"", endpoint_url:"", enabled:true });
  const returnDueNotifiedRef = React.useRef<Set<string>>(new Set());
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [successToast, setSuccessToast] = useState<{ visible: boolean; message: string }>({ visible: false, message: "" });
  const showSuccess = (message: string) => setSuccessToast({ visible: true, message });
  const [returnData, setReturnData] = useState<any>(null);
  const [showLatenessModal, setShowLatenessModal] = useState(false);
  const [latenessData, setLatenessData] = useState<any>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => { try { return localStorage.getItem("vms_theme") === "dark"; } catch { return false; } });
  useEffect(() => {
    let tag = document.getElementById("vms-dark-css") as HTMLStyleElement | null;
    if (!tag) { tag = document.createElement("style"); tag.id = "vms-dark-css"; tag.textContent = DARK_MODE_CSS; document.head.appendChild(tag); }
    document.documentElement.classList.toggle("vms-dark", darkMode);
    try { localStorage.setItem("vms_theme", darkMode ? "dark" : "light"); } catch {}
  }, [darkMode]);
  const [editReturnData, setEditReturnData] = useState<any>(null);
  const [editReturnForm, setEditReturnForm] = useState<any>({ actual_return_date: "", vacation_type_id: "", mode: "plain", reason: "" });
  const [editReturnSaving, setEditReturnSaving] = useState(false);
  const [latenessForm, setLatenessForm] = useState({ vacation_type_id: "", notes: "", actual_return_date: "" });
  const [showAddDept, setShowAddDept] = useState(false);
  const [showAddBranch, setShowAddBranch] = useState(false);
  const [editingBranch, setEditingBranch] = useState<any>(null);
  const [newBranch, setNewBranch] = useState({ name:"", code:"", address:"", timezone:"Africa/Cairo" });
  const [mapBranch, setMapBranch] = useState<any>(null);
  const [showAddHoliday, setShowAddHoliday] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState("all");
  const [auditUserFilter, setAuditUserFilter] = useState("");
  const [auditDateFrom, setAuditDateFrom] = useState("");
  const [auditDateTo, setAuditDateTo] = useState("");
  const [showBalanceLog, setShowBalanceLog] = useState(false);
  const balanceUpdatedRef = React.useRef(false);
  // ===== Extension Modal States =====
  const [showExtensionModal, setShowExtensionModal] = useState(false);
  const [extensionForm, setExtensionForm] = useState({
    original_request_id: "",
    additional_days: 1,
    notes: "",
  });

  const [showResetPinModal, setShowResetPinModal] = useState(false);
  const [resetPinEmp, setResetPinEmp] = useState<any>(null);
  const [resetPinValue, setResetPinValue] = useState("");
  const [resetPinLoading, setResetPinLoading] = useState(false);
  const [balanceLogs, setBalanceLogs] = useState<any[]>([]);
  const [balanceLogLoading, setBalanceLogLoading] = useState(false);

  // Calendar
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form Data - أضفنا return_date و email وحذفنا hire_date من الحساب
  const [newEmp, setNewEmp] = useState({
    name: "", code: "", position: "", residence: "", phone: "", balance: 21, monthly_balance: 0,
    department_id: "", branch_id: "", work_time_category_id: "", hire_date: "", return_date: "", email: "",
  });

  const [newRequest, setNewRequest] = useState({
    start_date: "", days: 1, notes: "", vacation_type_id: "",
    departure_time: "actual", // 'morning' | 'after_work' | 'actual'
  });

  const [newDept, setNewDept] = useState({ name: "", description: "", branch_id: "" });
  const [newHoliday, setNewHoliday] = useState({ name: "", date: "", is_recurring: false });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDirectVacModal, setShowDirectVacModal] = useState(false);
  useEffect(() => { if (!showDirectVacModal) setDirectFiles([]); }, [showDirectVacModal]);
  const [directVacForm, setDirectVacForm] = useState({ employee_id: "", days: 1, start_date: "", notes: "", vacation_type_id: "" });
  const directVacationSubmittingRef = React.useRef(false);
  const [vacSearch2, setVacSearch2] = useState("");
  const [vacTypeFilter2, setVacTypeFilter2] = useState("all");
  const [vacDeptFilters2, setVacDeptFilters2] = useState<string[]>([]);
  const [empSearchDirect, setEmpSearchDirect] = useState("");
  const [selectedCalendarDay, setSelectedCalendarDay] = useState<string | null>(null);
  const [showEmpDropdown, setShowEmpDropdown] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window !== "undefined" ? window.innerWidth >= 1024 : true);
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" ? window.innerWidth < 1024 : false);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 1024;
      setIsMobile(mobile);
      if (mobile) setSidebarOpen(false);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);
  // ===== States للميزات الجديدة =====
  const [showEditRequestModal, setShowEditRequestModal] = useState(false);
  const [empEditReq, setEmpEditReq] = useState<any>(null);
  const [showManagerEditModal, setShowManagerEditModal] = useState(false);
  const [mgrEditForm, setMgrEditForm] = useState({ id:"", empName:"", days:1, start_date:"", reason:"", oldDays:1 });
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printFrom, setPrintFrom] = useState("");
  const [printTo, setPrintTo] = useState("");
  const [printSelected, setPrintSelected] = useState<string[]>([]);
  const [expandedDeptGroups, setExpandedDeptGroups] = useState<Record<string,boolean>>({});
  const [showEmpInfoModal, setShowEmpInfoModal] = useState(false);
  const [empInfoTarget, setEmpInfoTarget] = useState<any>(null);
  const [backupLoading, setBackupLoading] = useState(false);
  const [lastBackup, setLastBackup] = useState<string>(() => localStorage.getItem("lastBackup") || "");
  const [backupVersions, setBackupVersions] = useState<any[]>([]);
  const [showBackupVersions, setShowBackupVersions] = useState(false);
  const GOOGLE_SCRIPT_URL = process.env.REACT_APP_GOOGLE_SCRIPT_URL || "";
  // ===== NEW FEATURES STATES =====
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pushEnabled, setPushEnabled] = useState(() => {
    try { return typeof Notification !== "undefined" && Notification.permission === "granted"; } catch { return false; }
  });
  const [showPWAGuide, setShowPWAGuide] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [weatherData, setWeatherData] = useState<any>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const [seasonalLoginEvents, setSeasonalLoginEvents] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem("vms_seasonal_login_events");
      return saved ? JSON.parse(saved) : DEFAULT_SEASONAL_LOGIN_EVENTS;
    } catch { return DEFAULT_SEASONAL_LOGIN_EVENTS; }
  });
  const [seasonalSaveError, setSeasonalSaveError] = useState("");
  const seasonalSavedRef = useRef<any[] | null>(null);
  const seasonalLatestRef = useRef<any[]>([]);
  const seasonalTimersRef = useRef<Record<string, any>>({});
  const [seasonalLoginImages, setSeasonalLoginImages] = useState<any[]>([]);
  const [seasonalImageIndex, setSeasonalImageIndex] = useState(0);
  const [seasonalImageUploading, setSeasonalImageUploading] = useState(false);
  const [showSeasonalEventForm, setShowSeasonalEventForm] = useState(false);
  const [seasonalEventForm, setSeasonalEventForm] = useState({ name:"", start_date:"", end_date:"", annual:false, priority:10, accent:"#6366f1" });
  const [seasonalEventDraft, setSeasonalEventDraft] = useState<any>(null);
  // ===== States للاشعارات =====
  const [notifSearch, setNotifSearch] = useState("");
  const [notifDateFrom, setNotifDateFrom] = useState(""); // فلتر تاريخ القرار من
  const [notifDateTo, setNotifDateTo] = useState("");     // فلتر تاريخ القرار إلى
  const [notifSortDir, setNotifSortDir] = useState<"asc"|"desc">("desc");
  // ===== States للإجازات الفعلية (فلترة + ترتيب) =====
  const [activeVacDateFrom, setActiveVacDateFrom] = useState("");
  const [activeVacDateTo, setActiveVacDateTo] = useState("");
  const [activeVacSortField, setActiveVacSortField] = useState("back");
  const [selectedPrintIds, setSelectedPrintIds] = useState<Set<string>>(new Set());
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [employeeDepartmentFilters, setEmployeeDepartmentFilters] = useState<string[]>([]);
  const [employeePositionFilters, setEmployeePositionFilters] = useState<string[]>([]);
  const [requestDepartmentFilters, setRequestDepartmentFilters] = useState<string[]>([]);
  const [selectedRequestIds, setSelectedRequestIds] = useState<string[]>([]);
  const [activeVacSortDir, setActiveVacSortDir] = useState<"asc"|"desc">("asc");
  const [activeVacSortDropdown, setActiveVacSortDropdown] = useState("");

  // ===== States للفرز في صفحة الطلبات =====
  const [reqSortField, setReqSortField] = useState("");
  const [reqSortDir, setReqSortDir] = useState<"asc"|"desc">("desc");
  const [reqSortDropdown, setReqSortDropdown] = useState("");

  // ===== States للفرز في سجل الإجازات =====
  const [histSortField, setHistSortField] = useState("");
  const [histSortDir, setHistSortDir] = useState<"asc"|"desc">("desc");
  const [histSortDropdown, setHistSortDropdown] = useState("");

  // إغلاق dropdown الفرز عند الضغط خارجه أو عند التمرير
  useEffect(() => {
    if (!empSortDropdown && !reqSortDropdown && !histSortDropdown && !activeVacSortDropdown) return;
    const handler = () => { setEmpSortDropdown(""); setReqSortDropdown(""); setHistSortDropdown(""); setActiveVacSortDropdown(""); };
    document.addEventListener("mousedown", handler);
    window.addEventListener("scroll", handler, true);
    return () => {
      document.removeEventListener("mousedown", handler);
      window.removeEventListener("scroll", handler, true);
    };
  }, [empSortDropdown, reqSortDropdown, histSortDropdown, activeVacSortDropdown]);

  // تحميل إعدادات خلفيات تسجيل الدخول العامة؛ عند عدم وجود الجدول أو فشل الاتصال نستخدم الافتراضيات.
  useEffect(() => {
    let cancelled = false;
    const loadSeasonalLoginEvents = async () => {
      try {
        try {
          const { data: imageRows, error: imageError }: any = await supabase.from("seasonal_login_event_images").select("*").order("sort_order", { ascending:true });
          if (!cancelled && !imageError && Array.isArray(imageRows)) setSeasonalLoginImages(imageRows);
        } catch {}
        const { data, error }: any = await supabase.from("seasonal_login_events").select("*").order("priority", { ascending:false });
        if (cancelled || error || !Array.isArray(data) || data.length === 0) return;
        const remoteById = new Map(data.map((event: any) => [String(event.id), event]));
        const mergedDefaults = DEFAULT_SEASONAL_LOGIN_EVENTS.map((event: any) => ({ ...event, ...(remoteById.get(String(event.id)) || {}) }));
        const extraEvents = data.filter((event: any) => !DEFAULT_SEASONAL_LOGIN_EVENTS.some((defaultEvent: any) => String(defaultEvent.id) === String(event.id)));
        const mergedEvents = [...mergedDefaults, ...extraEvents];
        seasonalSavedRef.current = mergedEvents;
        setSeasonalLoginEvents(mergedEvents);
        try { localStorage.setItem("vms_seasonal_login_events", JSON.stringify(mergedEvents)); } catch {}
      } catch {}
    };
    void loadSeasonalLoginEvents();
    return () => { cancelled = true; };
  }, []);

  // تحديث الساعة كل ثانية
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // ===== Actual location weather =====
  const loadActualWeather = useCallback(() => {
    if (!navigator.geolocation) {
      setWeatherError("المتصفح لا يدعم تحديد الموقع");
      return;
    }
    setWeatherLoading(true);
    setWeatherError("");
    navigator.geolocation.getCurrentPosition(async position => {
      try {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=temperature_2m_min,temperature_2m_max,relative_humidity_2m_mean,wind_speed_10m_max,weather_code&timezone=auto&forecast_days=5`;
        const response = await fetch(url);
        if (!response.ok) throw new Error("weather request failed");
        const data = await response.json();
        setWeatherData({
          latitude, longitude,
          timezone: data.timezone || "auto",
          temperature: data.current?.temperature_2m,
          humidity: data.current?.relative_humidity_2m,
          wind: data.current?.wind_speed_10m,
          min: data.daily?.temperature_2m_min?.[0],
          max: data.daily?.temperature_2m_max?.[0],
          unit: data.current_units?.temperature_2m || "°C",
          windUnit: data.current_units?.wind_speed_10m || "km/h",
          humidityUnit: data.daily_units?.relative_humidity_2m_mean || "%",
          forecast: (data.daily?.time || []).map((date: string, index: number) => ({
            date,
            min: data.daily?.temperature_2m_min?.[index],
            max: data.daily?.temperature_2m_max?.[index],
            humidity: data.daily?.relative_humidity_2m_mean?.[index],
            wind: data.daily?.wind_speed_10m_max?.[index],
            code: data.daily?.weather_code?.[index],
          })),
        });
      } catch {
        setWeatherError("تعذر تحميل بيانات الطقس حاليًا");
      } finally {
        setWeatherLoading(false);
      }
    }, () => {
      setWeatherLoading(false);
      setWeatherError("اسمح بالوصول إلى الموقع لعرض طقس مكانك الفعلي");
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 15 * 60 * 1000 });
  }, []);

  useEffect(() => { loadActualWeather(); }, [loadActualWeather]);

  // ===== Online/Offline Detection =====
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  // ===== AI Monthly Insights Generator =====

  // ===== Push Notifications Setup =====
  const enablePushNotifications = async () => {
    if (!("Notification" in window)) {
      alert("متصفحك لا يدعم الإشعارات. جرب Chrome أو Edge.");
      return;
    }
    // لو مرفوض مسبقاً
    if (Notification.permission === "denied") {
      alert("الإشعارات محجوبة في إعدادات المتصفح.\n\nعشان تفعّلها:\n1. اضغط على 🔒 في شريط العنوان\n2. اختر إعدادات الموقع\n3. فعّل الإشعارات");
      return;
    }
    // لو مفعّل أصلاً
    if (Notification.permission === "granted") {
      setPushEnabled(true);
      new Notification("🔔 الإشعارات مفعّلة", {
        body: "الإشعارات شغالة بالفعل!",
        icon: "/icon-192.png",
        dir: "rtl",
      });
      return;
    }
    // طلب الإذن
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      setPushEnabled(true);
      setTimeout(() => {
        new Notification("✅ تم تفعيل الإشعارات بنجاح!", {
          body: "هتوصلك إشعارات لما يتقبل أو يترفض أي طلب إجازة",
          icon: "/icon-192.png",
          dir: "rtl",
          tag: "welcome",
        });
      }, 500);
    } else {
      alert("لم يتم السماح بالإشعارات. يمكنك تفعيلها لاحقاً من إعدادات المتصفح.");
    }
  };

  // ===== Send Local Notification - بيتحقق من الإذن مباشرة مش من الـ state =====
  const sendLocalNotification = (title: string, body: string) => {
    try {
      if (!("Notification" in window)) return;
      if (Notification.permission !== "granted") return;
      new Notification(title, {
        body,
        icon: "/icon-192.png",
        dir: "rtl",
        tag: `${title}-${Date.now()}`,
        requireInteraction: false,
      });
    } catch (err) {
      console.log("Notification error:", err);
    }
  };

  // الحكم اليومية
  const dailyWisdoms = [
    "النجاح ليس نهاية المطاف، والفشل ليس قاتلاً، بل الشجاعة على الاستمرار هي ما يهم.",
    "العمل الجماعي يجعل الحلم يتحقق.",
    "أفضل طريقة للتنبؤ بالمستقبل هي صنعه.",
    "الإنجاز الكبير لا يأتي إلا بخطوات صغيرة متراكمة.",
    "من لا يُخطئ لا يتعلم، ومن لا يتعلم لا يتقدم.",
    "احرص على وقتك كما تحرص على مالك، فالوقت أثمن.",
    "التنظيم نصف النجاح، والجدية نصفه الآخر.",
    "خير الناس أنفعهم للناس.",
    "العقل السليم في الجسم السليم، فاعتنِ بصحتك.",
    "الصبر مفتاح الفرج، والإصرار طريق النجاح.",
    "ابدأ بما يجب، ثم افعل ما هو ممكن، وفجأة ستجد نفسك تفعل المستحيل.",
    "القائد الناجح هو من يبني فريقاً أقوى منه.",
  ];

  const getDailyWisdom = () => {
    const dayOfYear = Math.floor((currentTime.getTime() - new Date(currentTime.getFullYear(), 0, 0).getTime()) / 86400000);
    return dailyWisdoms[dayOfYear % dailyWisdoms.length];
  };

  const getGreeting = () => {
    const hour = currentTime.getHours();
    if (hour >= 5 && hour < 12) return { text: "صباح الخير", emoji: "🌅" };
    if (hour >= 12 && hour < 17) return { text: "مساء النور", emoji: "☀️" };
    if (hour >= 17 && hour < 21) return { text: "مساء الخير", emoji: "🌆" };
    return { text: "تصبح على خير", emoji: "🌙" };
  };

  const getHijriDate = () => {
    try {
      return currentTime.toLocaleDateString("ar-SA-u-ca-islamic", { year: "numeric", month: "long", day: "numeric" });
    } catch { return ""; }
  };

  // ========== RESTORE SESSION (تحقق من السيرفر، مش من localStorage) ==========
  useEffect(() => {
    const tok = getToken();
    if (!tok) return;
    let cancelled = false;
    (async () => {
      const { data, error }: any = await rawSupabase.rpc("app_whoami", { p_token: tok });
      if (cancelled) return;
      if (error || !data) { secureLogout(); return; }
      setCurrentUser(data);
      setCurrentView(data.role === "employee" ? "employee" : "admin");
    })();
    return () => { cancelled = true; };
  }, []);

  // انتهاء الجلسة + تسجيل خروج تلقائي بعد 20 دقيقة خمول
  useEffect(() => {
    onSessionExpired = () => {
      setCurrentUser(null);
      setCurrentView("login");
      alert("انتهت الجلسة، سجّل الدخول من جديد 🔒");
    };
    return () => { onSessionExpired = null; };
  }, []);
  useEffect(() => {
    if (!currentUser) return;
    const IDLE_MS = 20 * 60 * 1000;
    let timer: any;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        secureLogout();
        setCurrentUser(null);
        setCurrentView("login");
        alert("تم تسجيل الخروج تلقائيًا بسبب عدم النشاط 🔒");
      }, IDLE_MS);
    };
    const evts = ["mousemove", "keydown", "click", "touchstart", "scroll"];
    evts.forEach(e => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { clearTimeout(timer); evts.forEach(e => window.removeEventListener(e, reset)); };
  }, [currentUser]);

  // شريط انقطاع الإنترنت + تحسينات واجهة عامة
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = `
      html { scroll-behavior: smooth; }
      button, a, select, input, textarea { transition: box-shadow .15s ease, transform .1s ease, background-color .15s ease, border-color .15s ease; }
      button:not(:disabled):active { transform: scale(.98); }
      button:focus-visible, a:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible { outline: 3px solid rgba(79,70,229,.45); outline-offset: 2px; }
      input:focus, select:focus, textarea:focus { border-color: #6366f1 !important; box-shadow: 0 0 0 3px rgba(99,102,241,.15); }
      button:disabled { cursor: not-allowed; opacity: .65; }
      ::-webkit-scrollbar { width: 10px; height: 10px; }
      ::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 10px; }
      ::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
      @media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms !important; transition-duration: .01ms !important; scroll-behavior: auto !important; } }
      #vms-offline-bar { position: fixed; top: 0; left: 0; right: 0; z-index: 100000; background: #dc2626; color: #fff; text-align: center; padding: 8px; font: 800 13px Arial, sans-serif; direction: rtl; }
    `;
    document.head.appendChild(style);
    const bar = document.createElement("div");
    bar.id = "vms-offline-bar";
    bar.textContent = "⚠️ لا يوجد اتصال بالإنترنت، التغييرات مش هتتحفظ لحد ما يرجع الاتصال";
    const sync = () => { if (navigator.onLine) bar.remove(); else document.body.appendChild(bar); };
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    sync();
    return () => { window.removeEventListener("online", sync); window.removeEventListener("offline", sync); bar.remove(); style.remove(); };
  }, []);

  // ========== FETCH DATA ==========
  const scrollRef = React.useRef(0);
  const hasLoadedRef = React.useRef(false); // أول تحميل فقط يعرض السبينر، التحديثات اللاحقة بتتم في الخلفية

  // إشعارات الموظفين الذين انتهت إجازاتهم وحان موعد عودتهم.
  // الطلب المقبول والإجازة المباشرة يعالجان معًا، مع منع تكرار نفس الموظف/الطلب.
  const getDueReturnNotifications = (employeeRows: any[] = employees, requestRows: any[] = requests, vacationTypeRows: any[] = vacationTypes): any[] => {
    const today = getLocalISODate();
    const employeeMap = new Map(employeeRows.map(emp => [String(emp.id), emp]));
    const due: any[] = [];
    const dueEmployeeIds = new Set<string>();

    requestRows
      .filter(req => req.status === "approved" && !req.actual_return_date && !isRestVacationRequest(req, vacationTypeRows) && !isMissionVacationRequest(req, vacationTypeRows))
      .forEach((req, index) => {
        const emp = employeeMap.get(String(req.employee_id));
        const effectiveStart = req.effective_start_date || req.start_date || getActualStartDate(req.departure_date || req.start_date, req.departure_time || "actual");
        const calculated = getCalculatedDates(effectiveStart, Number(req.days || 0));
        const returnDate = normalizeDateKey(calculated.back);
        if (!returnDate || returnDate > today) return;

        const lateDays = Math.max(0, Math.floor((new Date(today).getTime() - new Date(returnDate).getTime()) / 86400000));
        const requestKey = String(req.id || `${req.employee_id}-${effectiveStart}-${req.days}-${index}`);
        due.push({
          id: `return_due:request:${requestKey}`,
          type: "return_due",
          status: "return_due",
          employee_id: req.employee_id,
          employee_name: emp?.name || req.employee_name || "موظف غير معروف",
          employee_code: emp?.code || "",
          department_id: emp?.department_id || null,
          start_date: effectiveStart,
          end_date: calculated.end,
          return_date: returnDate,
          days: Number(req.days || 0),
          latenessDays: lateDays,
          vacation_type_id: req.vacation_type_id,
          admin_notes: lateDays > 0 ? `لم يتم تسجيل العودة، ومتأخر ${lateDays} يوم.` : "حان موعد العودة اليوم ولم تُسجل العودة بعد.",
          created_at: returnDate,
        });
        dueEmployeeIds.add(String(req.employee_id));
      });

    // الإجازة المباشرة التي لا يوجد لها طلب إجازة محفوظ.
    employeeRows
      .filter(emp => emp.status === "إجازة" && !dueEmployeeIds.has(String(emp.id)))
      .forEach(emp => {
        const returnDate = normalizeDateKey(emp.return_date);
        if (!returnDate || returnDate > today) return;
        const startDate = normalizeDateKey(emp.leave_start_date);
        const lateDays = Math.max(0, Math.floor((new Date(today).getTime() - new Date(returnDate).getTime()) / 86400000));
        const duration = startDate && returnDate
          ? Math.max(1, Math.floor((new Date(returnDate).getTime() - new Date(startDate).getTime()) / 86400000))
          : 0;
        due.push({
          id: `return_due:manual:${String(emp.id)}`,
          type: "return_due",
          status: "return_due",
          employee_id: emp.id,
          employee_name: emp.name || "موظف غير معروف",
          employee_code: emp.code || "",
          department_id: emp.department_id || null,
          start_date: startDate,
          end_date: startDate && duration ? getCalculatedDates(startDate, duration).end : "",
          return_date: returnDate,
          days: duration,
          latenessDays: lateDays,
          vacation_type_id: null,
          admin_notes: lateDays > 0 ? `لم يتم تسجيل العودة، ومتأخر ${lateDays} يوم.` : "حان موعد العودة اليوم ولم تُسجل العودة بعد.",
          created_at: returnDate,
        });
      });

    return due.sort((a, b) => String(a.return_date).localeCompare(String(b.return_date)));
  };

  const loadPlanData = useCallback(async () => {
    if (!getToken()) return;
    try {
      const { data: sb } = await supabase.from("employee_substitutes").select("*");
      const { data: st } = await supabase.from("leave_plan_settings").select("*");
      setPlanSubs(sb || []); setPlanSettings(st || []);
    } catch { /* الجداول لسه ما اتعملتش (شغّل leave_plan_migration.sql) */ }
  }, []);
  useEffect(() => { if (currentUser && currentUser.role !== "employee") loadPlanData(); }, [currentUser?.id, currentUser?.role, activeTab]);
  const planCfg = useMemo(() => lpParseCfg(planSettings), [planSettings]);
  const createPlanRequests = async (list: any[]) => {
    if (!requirePermission("requests", "can_create")) return false;
    const payload = list.map(r => { const emp = employees.find((e: any) => String(e.id) === String(r.employee_id)); return { employee_id: emp?.id ?? r.employee_id, employee_name: emp?.name || "", start_date: r.start_date, days: r.days, vacation_type_id: r.vacation_type_id, notes: "من خطة الإجازات", status: "pending" }; });
    const { error } = await supabase.from("vacation_requests").insert(payload);
    if (error) { alert("تعذر إنشاء الطلبات: " + error.message); return false; }
    await logAction("leave_plan_create", "vacation_requests", null, null, { count: payload.length });
    await fetchData(); showSuccess(`تم إنشاء ${payload.length} طلب معلّق من الخطة ✅`);
    return true;
  };
  const updatePlanRequest = async (id: any, patch: any) => {
    if (!requirePermission("requests", "can_edit")) return false;
    const old = requests.find(r => String(r.id) === String(id));
    if (!old || old.status !== "pending") { alert("يمكن تعديل الطلبات المعلّقة فقط من هنا"); return false; }
    if (!patch.start_date || !(Number(patch.days) >= 1)) { alert("أدخل تاريخ بداية وعدد أيام صحيح"); return false; }
    const { error } = await supabase.from("vacation_requests").update({ start_date: patch.start_date, days: Number(patch.days) }).eq("id", id);
    if (error) { alert("تعذر التعديل: " + error.message); return false; }
    await logAction("leave_plan_edit", "vacation_requests", id, old, patch);
    await fetchData(); showSuccess("تم تعديل الطلب المعلّق ✅");
    return true;
  };
  const deletePlanRequests = async (ids: any[]) => {
    if (!requirePermission("requests", "can_delete")) return false;
    const rows = requests.filter(r => ids.map(String).includes(String(r.id)) && r.status === "pending");
    if (!rows.length) return false;
    const { error } = await supabase.from("vacation_requests").delete().in("id", rows.map(r => r.id));
    if (error) { alert("تعذر الحذف: " + error.message); return false; }
    await logAction("leave_plan_delete", "vacation_requests", null, null, { count: rows.length });
    await fetchData(); showSuccess(`تم حذف ${rows.length} طلب معلّق ✅`);
    return true;
  };
  const fetchData = useCallback(async () => {
    // تحديث البيانات في الخلفية بدون إخفاء الصفحة (عشان مكان السكرول والحقول المفتوحة ميضيعوش)
    if (!getToken()) { setLoading(false); return; }
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const [
        { data: emps }, { data: reqs }, { data: types },
        { data: depts }, { data: branchRows }, { data: holidays }, { data: logs }, { data: attendanceData }, { data: integrationData }, { data: seasonalImageData }, { data: categoryData }
      ] = await Promise.all([
        supabase.from("employees").select("*").order("name"),
        supabase.from("vacation_requests").select("*").order("created_at", { ascending: false }),
        supabase.from("vacation_types").select("*"),
        supabase.from("departments").select("*"),
        supabase.from("branches").select("*").order("name"),
        supabase.from("public_holidays").select("*").order("date"),
        supabase.from("audit_log").select("*").order("created_at", { ascending: false }).limit(100),
        supabase.from("attendance_records").select("*, employees(name, code)").order("attendance_date", { ascending:false }).limit(500),
        supabase.from("notification_integrations").select("*").order("created_at", { ascending:false }),
        supabase.from("seasonal_login_event_images").select("*").order("sort_order", { ascending:true }),
        supabase.from("work_time_categories").select("*").order("name"),
      ]);

      if (emps) setEmployees(emps);
      if (reqs) setRequests(reqs);
      if (types) setVacationTypes(types);
      if (depts) setDepartments(depts);
      if (branchRows) setBranches(branchRows);
      if (holidays) setPublicHolidays(holidays);
      if (logs) setAuditLog(logs);
      if (attendanceData) setAttendanceRows(attendanceData);
      if (integrationData) setNotificationIntegrations(integrationData);
      if (Array.isArray(seasonalImageData)) setSeasonalLoginImages(seasonalImageData);
      if (Array.isArray(categoryData)) setWorkTimeCategories(categoryData);
      try {
        const { data: attRows, error: attErr }: any = await supabase.from("leave_attachments").select("id,request_id,employee_id,file_name,mime_type,size_bytes,created_at,uploaded_by").order("created_at", { ascending: false });
        if (!attErr && Array.isArray(attRows)) setAttachMeta(attRows);
      } catch (attEx) { console.warn("attachments", attEx); }
      setLastUpdatedAt(new Date());

      if (currentUser && currentView === "employee") {
        const userNotifs = reqs?.filter(
          (r: any) => r.employee_id === currentUser.id && r.admin_notes && r.status !== "pending"
        ) || [];
        setNotifications(userNotifs);
      }

      if (currentView === "admin") {
        const pendingReqs = reqs?.filter((r: any) =>
          r.status === "pending" || r.status === "dept_approved"
        ) || [];
        setNotifications(pendingReqs);
      }
    } catch (err) {
      console.error("Fetch Error:", err);
    }
    hasLoadedRef.current = true;
    setLoading(false);
  }, [currentUser, currentView]);
  useEffect(() => {
    fetchData();
  }, [fetchData]);
  useEffect(() => {
    if (currentUser?.role === "owner" || currentUser?.id) loadNotificationPreferences(currentUser.id);
  }, [currentUser?.id, currentUser?.role]);
  useEffect(() => {
    let cancelled = false;
    const loadCurrentPermissions = async () => {
      if (!currentUser?.id || currentUser?.role === "owner" || currentUser?.role === "admin") { if (!cancelled) setCurrentPermissions([]); return; }
      const { data } = await supabase.from("user_permissions").select("*").eq("user_id", currentUser.id);
      if (!cancelled) setCurrentPermissions(data || []);
    };
    loadCurrentPermissions();
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.role]);
  // إشعار العودة المستحقة: يظهر في مركز الإشعارات، ويمكن إرساله للمتصفح مرة واحدة لكل طلب.
  useEffect(() => {
    if (currentView !== "admin") return;
    const dueReturnNotifs = getDueReturnNotifications(activeEmployees, activeScopedRequests, vacationTypes);
    dueReturnNotifs.forEach(notif => {
      if (returnDueNotifiedRef.current.has(notif.id)) return;
      returnDueNotifiedRef.current.add(notif.id);
      sendLocalNotification(
        "موعد عودة موظف من الإجازة",
        `${notif.employee_name} — ${notif.latenessDays > 0 ? `متأخر ${notif.latenessDays} يوم` : "حان موعد العودة اليوم"}`
      );
    });
  }, [employees, requests, currentView]);

  // ========== تذكير العودة التلقائي ==========
  useEffect(() => {
    if (currentView !== "admin" || requests.length === 0) return;
    // نبدأ من "اليوم" بالتوقيت المحلي الصحيح (نفس المرجع المستخدم في باقي النظام)، ثم نضيف يومًا بحساب UTC
    // صريح حتى لا تتغير النتيجة حسب المنطقة الزمنية لجهاز المستخدم.
    const tomorrow = new Date(getLocalISODate() + "T00:00:00Z");
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split("T")[0];

    requests.forEach(req => {
      if (req.status !== "approved" || isRestVacationRequest(req, vacationTypes) || isMissionVacationRequest(req, vacationTypes)) return;
      const { back } = getCalculatedDates(req.start_date, req.days);
      if (back === tomorrowStr) {
        const emp = employees.find(e => e.id === req.employee_id);
        if (emp?.email) {
          sendEmail(EMAILJS_TEMPLATES.return_reminder, emp.email, {
            employee_name: emp.name,
            back_date: formatDate(back),
          }, true); // منع التكرار للإيميل التلقائي
        }
      }
    });
  }, [requests, employees, currentView]);

  // ========== تحديث حالة الموظف تلقائياً بناءً على أول يوم فعلي ==========
  useEffect(() => {
    let cancelled = false;
    const reconcileExistingEmployeeLeaveStatuses = async () => {
      if (cancelled || employees.length === 0 || !currentUser || !["admin", "owner", "dept_manager"].includes(currentUser.role)) return;
      const today = getLocalISODate();
      const currentMonthStart = `${today.slice(0, 7)}-01`;
      // المزامنة تغلق معاملات الإجازات القديمة، وتُفعّل حالة "إجازة" فقط عند وصول تاريخ البداية الفعلي.
      // لا تُعيد الحالة تلقائيًا إلى "عمل" ولا تلمس leave_start_date/return_date حتى لا تستبدل تواريخ محفوظة يدويًا أو تتعارض مع تسجيل العودة اليدوي.
      const requestClosures: Array<{ id: string; payload: any }> = [];
      const employeeActivations: Array<{ id: string; payload: any }> = [];

      employees.forEach((emp, index) => {
        const approved = requests
          .filter(r => r.employee_id === emp.id && r.status === "approved" && !r.actual_return_date && !isRestVacationRequest(r, vacationTypes) && !isMissionVacationRequest(r, vacationTypes))
          .map(r => {
            const effectiveStart = r.effective_start_date || r.start_date || getActualStartDate(r.departure_date || r.start_date, r.departure_time || "actual");
            const { back } = getCalculatedDates(effectiveStart, Number(r.days || 0));
            return { ...r, __effectiveStart: effectiveStart, __back: normalizeDateKey(back) };
          })
          .filter(r => r.__effectiveStart && r.__back)
          .sort((a, b) => String(a.__effectiveStart).localeCompare(String(b.__effectiveStart)));

        // الطلبات التي انتهت قبل بداية الشهر الحالي تُغلق في المعاملة فقط.
        // نستخدم تاريخ العودة المخطط كعلامة إغلاق دون خصم رصيد أو تعديل أي إجازة أخرى.
        const oldRequests = approved.filter(r => String(r.__back) < currentMonthStart);
        oldRequests.forEach(r => requestClosures.push({
          id: String(r.id),
          payload: { actual_return_date: r.__back, lateness_days: Number(r.lateness_days || 0) },
        }));
        const oldRequestIds = new Set(oldRequests.map(r => String(r.id)));
        const openApproved = approved.filter(r => !oldRequestIds.has(String(r.id)));

        // تفعيل الحالة: لو وصل تاريخ بداية طلب مقبول ومفتوح فعليًا (اليوم >= تاريخ البداية) وحالة الموظف لسه "عمل"،
        // نحوّل الحالة إلى "إجازة" فقط — من غير ما نلمس أي تاريخ آخر.
        if (emp.status !== "إجازة") {
          const dueToStart = openApproved.find(r => String(r.__effectiveStart) <= today);
          if (dueToStart) {
            employeeActivations.push({ id: String(emp.id), payload: { status: "إجازة" } });
          }
        }
      });

      if (cancelled) return;
      const empResults = employeeActivations.length > 0
        ? await Promise.all(employeeActivations.map(update => supabase.from("employees").update(update.payload).eq("id", update.id)))
        : [];
      if (cancelled) return;
      if (empResults.length > 0 && empResults.every(result => !result.error)) {
        const activatedById = new Map(employeeActivations.map(item => [item.id, item.payload]));
        setEmployees(previous => previous.map(emp => activatedById.has(String(emp.id)) ? { ...emp, ...activatedById.get(String(emp.id)) } : emp));
      }

      if (requestClosures.length === 0) return;
      const requestResults = await Promise.all(requestClosures.map(update => supabase.from("vacation_requests").update(update.payload).eq("id", update.id)));
      if (cancelled) return;
      if (requestResults.every(result => !result.error)) {
        const closedById = new Map(requestClosures.map(item => [item.id, item.payload]));
        setRequests(previous => previous.map(request => closedById.has(String(request.id)) ? { ...request, ...closedById.get(String(request.id)) } : request));
      }
    };

    void reconcileExistingEmployeeLeaveStatuses();
    const timer = window.setInterval(() => { void reconcileExistingEmployeeLeaveStatuses(); }, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [employees, requests, vacationTypes, currentView, currentUser]);

  // ========== حالة الموظف تلقائياً ==========
  const getEmployeeStatus = (emp: any) => {
    // الحالة تُقرأ مباشرة من قاعدة البيانات - لا تغيير تلقائي
    return emp.status === "إجازة" ? "إجازة" : "عمل";
  };

  // ========== AUDIT LOG ==========
  const logAction = async (action: string, tableName: string, recordId: any = null, oldData: any = null, newData: any = null) => {
    try {
      await supabase.from("audit_log").insert([{
        user_id: currentUser?.id || null,
        user_name: currentUser?.name || "النظام",
        action, table_name: tableName, record_id: recordId,
        old_data: oldData, new_data: newData,
      }]);
    } catch (err) { console.error("Audit log error:", err); }
  };

  // ========== RESET EMPLOYEE PIN ==========
  const handleResetPin = async () => {
    if (!resetPinEmp) return;
    if (!/^\d{4}$/.test(resetPinValue)) {
      alert("يرجى إدخال رقم PIN مكون من 4 أرقام");
      return;
    }
    setResetPinLoading(true);
    try {
      const hashedResetPin = resetPinValue; // السيرفر بيعمل bcrypt
      const { error } = await supabase
        .from("employees")
        .update({ pin: hashedResetPin })
        .eq("id", resetPinEmp.id);
      if (error) throw error;
      await logAction("reset_pin", "employees", resetPinEmp.id, null, { admin_reset: true });

      if (resetPinEmp.email) {
        const resetTimestamp = new Date().toLocaleString("ar-EG", {
          year: "numeric", month: "long", day: "numeric",
          hour: "2-digit", minute: "2-digit",
        });
        sendEmail(EMAILJS_TEMPLATES.pin_reset, resetPinEmp.email, {
          employee_name: resetPinEmp.name,
          admin_name: currentUser?.name || "المدير",
          reset_time: resetTimestamp,
        });
      }

      setShowResetPinModal(false);
      setResetPinEmp(null);
      setResetPinValue("");
      showSuccess(`✅ تم إعادة تعيين الرقم السري للموظف ${resetPinEmp.name} بنجاح`);
    } catch (err) {
      console.error("Error resetting PIN:", err);
      alert("حدث خطأ أثناء إعادة تعيين الرقم السري");
    } finally {
      setResetPinLoading(false);
    }
  };

  // ========== FETCH BALANCE LOGS ==========
  const fetchBalanceLogs = async () => {
    setBalanceLogLoading(true);
    const { data } = await supabase
      .from("balance_updates")
      .select("*, employees(name, code)")
      .order("update_date", { ascending: false })
      .limit(200);
    if (data) setBalanceLogs(data);
    setBalanceLogLoading(false);
  };

  // ========== MONTHLY BALANCE UPDATE ==========
  useEffect(() => {
    const updateMonthlyBalances = async () => {
      const today = new Date();
      const monthNames = ['يناير','فبراير','مارس','إبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
      const currentMonthName = monthNames[today.getMonth()];
      const firstDayOfMonth = monthStartKey(today);

      // لو دالة السيرفر (03_monthly_accrual_cron) متثبتة: السيرفر هو اللي بيضيف الرصيد الشهري (تلقائيًا أول الشهر 00:05 بتوقيت القاهرة)،
      // والتطبيق بس بيطلب منه يلحق أي إضافة فاتت (نفس الدالة، آمنة من التكرار). لو الدالة مش موجودة بنكمل بالمنطق القديم تحت.
      try {
        const { data: serverResult, error: serverError }: any = await rawSupabase.rpc("app_apply_monthly_accrual", { p_token: getToken() });
        const missingFn = !!serverError && (serverError.code === "PGRST202" || serverError.code === "42883" || /could not find the function|does not exist/i.test(String(serverError.message || "")));
        if (!serverError) { if (Number(serverResult) > 0) void fetchData(); return; }
        if (!missingFn) { console.warn("تعذر تشغيل الرصيد الشهري من السيرفر:", serverError.message); return; }
      } catch { /* نكمل بالمنطق القديم */ }

      // الموظف الجديد (last_balance_update فاضي) ما ياخدش رصيد الشهر اللي اتسجل فيه؛ أول إضافة بتبقى في أول يوم من الشهر الجاي.
      const accrualBaseline = (emp: any): string => {
        const last = normalizeAccrualKey(emp.last_balance_update);
        if (last) return last;
        return emp.created_at ? monthStartKey(new Date(emp.created_at)) : firstDayOfMonth;
      };
      const needsBaseline = employees.filter(emp => !emp.archived && !emp.last_balance_update && accrualBaseline(emp) >= firstDayOfMonth);
      await Promise.all(needsBaseline.map(emp => Promise.resolve(supabase.from("employees").update({ last_balance_update: firstDayOfMonth }).eq("id", emp.id))));

      // فلتر الموظفين المحتاجين تحديث فقط
      const toUpdate = employees.filter(emp =>
        !emp.archived &&
        emp.monthly_balance > 0 &&
        accrualBaseline(emp) < firstDayOfMonth
      );

      if (toUpdate.length === 0) return; // مفيش حاجة تتعمل

      console.log(`🔄 جاري تحديث رصيد ${toUpdate.length} موظف...`);

      // Bulk update — كل الموظفين دفعة واحدة بدل واحد واحد
      await Promise.all(toUpdate.map(async (emp) => {
        // حساب الرصيد الجديد مع الأخذ بعين الاعتبار الديون
        let newBalance = emp.balance + emp.monthly_balance;
        let description = `تم إضافة ${emp.monthly_balance} يوم للموظف ${emp.name} - رصيد دوري لشهر ${currentMonthName}`;
        
        // إذا كان الموظف عنده ديون (رصيد سالب)
        if (emp.balance < 0) {
          const debt = Math.abs(emp.balance);
          const debtPayment = Math.min(debt, emp.monthly_balance);
          newBalance = emp.balance + emp.monthly_balance;
          description = `تم إضافة ${emp.monthly_balance} يوم - منها ${debtPayment} يوم لسداد دين سابق والباقي ${emp.monthly_balance - debtPayment} يوم رصيد جديد`;
        }
        
        newBalance = parseFloat(newBalance.toFixed(2));

        const { error: updateError } = await supabase
          .from("employees")
          .update({ balance: newBalance, last_balance_update: firstDayOfMonth })
          .eq("id", emp.id);

        if (updateError) {
          console.error(`❌ خطأ في تحديث رصيد ${emp.name}:`, updateError.message);
          return;
        }

        await Promise.all([
          supabase.from("balance_updates").insert([{
            employee_id: emp.id,
            amount: emp.monthly_balance,
            update_date: firstDayOfMonth,
            description,
          }]),
          logAction(
            "monthly_balance_update",
            "employees",
            emp.id,
            { balance: emp.balance },
            { balance: newBalance, description }
          ),
        ]);

        console.log(`✅ ${description}`);
      }));

      console.log(`🎉 تم تحديث رصيد ${toUpdate.length} موظف بنجاح`);
    };

    if (employees.length > 0 && currentView === "admin" && !balanceUpdatedRef.current) {
      balanceUpdatedRef.current = true;
      updateMonthlyBalances();
    }
  }, [employees, currentView]);

  // ========== STATISTICS ==========
  const stats = useMemo(() => {
    const totalEmployees = activeEmployees.length;
    const pendingRequests = requests.filter(r => r.status === "pending").length;
    const approvedThisMonth = requests.filter(r => {
      const reqDate = new Date(r.created_at);
      const now = new Date();
      return r.status === "approved" && reqDate.getMonth() === now.getMonth() && reqDate.getFullYear() === now.getFullYear();
    }).length;
    // الحالة مباشرة من DB
    const onVacationNow = activeEmployees.filter(e => e.status === "إجازة").length;
    const atWorkNow = activeEmployees.filter(e => e.status !== "إجازة").length;
    const avgBalance = activeEmployees.length > 0
      ? (activeEmployees.reduce((sum, e) => sum + Number(e.balance), 0) / activeEmployees.length).toFixed(1) : 0;
    const totalVacationDays = requests.filter(r => r.status === "approved").reduce((sum, r) => sum + Number(r.days), 0);
    return { totalEmployees, pendingRequests, approvedThisMonth, onVacationNow, atWorkNow, avgBalance, totalVacationDays };
  }, [employees, requests]);

  const topBalances = useMemo(() => [...activeEmployees].sort((a, b) => b.balance - a.balance).slice(0, 5), [activeEmployees]);
  const lowBalances = useMemo(() => [...activeEmployees].sort((a, b) => a.balance - b.balance).slice(0, 5), [activeEmployees]);
  const comingBackSoon = useMemo(() => {
    const today = new Date().toISOString().split("T")[0];
    return requests.filter(r => r.status === "approved")
      .map(r => ({ ...r, backDate: getCalculatedDates(r.start_date, r.days).back }))
      .filter(r => r.backDate > today).sort((a, b) => a.backDate.localeCompare(b.backDate)).slice(0, 8);
  }, [requests]);

  const vacationByType = useMemo(() => vacationTypes.map(vt => ({
    name: vt.name, color: vt.color,
    count: requests.filter(r => r.vacation_type_id === vt.id && r.status === "approved").length,
  })), [requests, vacationTypes]);

  const vacationByDepartment = useMemo(() => departments.map(dept => {
    const deptEmps = activeEmployees.filter(e => e.department_id === dept.id);
    const deptReqs = requests.filter(r => deptEmps.some(e => e.id === r.employee_id) && r.status === "approved");
    return { name: dept.name, count: deptReqs.length, days: deptReqs.reduce((s, r) => s + Number(r.days), 0), employees: deptEmps.length };
  }), [employees, departments, requests]);

  // ========== LOGIN ==========
  const clearLoginFields = (nextTab: string = "employee") => {
    setLoginData({ email: "", password: "" });
    setEmpCodeInput("");
    setEmpPinInput("");
    setLoginTab(nextTab);
  };
  const completeLogin = async (token: string, user: any, view: string) => {
    setToken(token);
    setCurrentUser(user);
    setCurrentView(view);
    try { localStorage.setItem("vms_currentView", view); } catch {}
    try {
      await supabase.from("audit_log").insert([{
        user_id: user.id || null, user_name: user.name || "النظام",
        action: "login", table_name: user.role === "employee" ? "employees" : "users",
        record_id: user.id || null, old_data: null, new_data: { role: user.role },
      }]);
    } catch {}
  };
  const loginErrorMessage = (error: any) => {
    const m = String(error?.message || "");
    if (m.includes("locked")) return "تم قفل الدخول مؤقتًا بسبب محاولات كثيرة خاطئة. حاول بعد قليل (من 5 دقايق لعدة ساعات حسب عدد مرات القفل) ⏳";
    if (m.includes("no_pin")) return "لم يتم تعيين رقم PIN لهذا الحساب. يرجى التواصل مع الإدارة ❌";
    return "تعذر تسجيل الدخول، تأكد من الاتصال وحاول مرة أخرى ❌";
  };
  const handleLogin = async () => {
    // الأدمن / الأونر / مدير القسم: التحقق بالكامل على السيرفر
    if (loginData.email && loginData.password) {
      const { data, error } = await rawSupabase.rpc("app_login", { p_mode: "staff", p_id: loginData.email.trim(), p_secret: loginData.password });
      if (error) { alert(loginErrorMessage(error)); return; }
      if (data?.token) { await completeLogin(data.token, data.user, "admin"); return; }
    }
    // موظف بالكود + PIN
    if (empCodeInput.trim()) {
      if (!/^\d{4,6}$/.test(empPinInput)) {
        alert("أدخل رقم PIN صحيح (4 أرقام) ❌");
        return;
      }
      const { data, error } = await rawSupabase.rpc("app_login", { p_mode: "employee", p_id: empCodeInput.trim(), p_secret: empPinInput });
      if (error) { alert(loginErrorMessage(error)); return; }
      if (data?.token) { await completeLogin(data.token, data.user, "employee"); return; }
      alert("الكود أو PIN غير صحيح ❌");
      return;
    }
    alert("بيانات الدخول غير صحيحة ❌");
  };

  // ========== تغيير PIN الموظف ==========
  const handleChangePin = async () => {
    const { oldPin, newPin, confirmPin } = changePinForm;
    if (!oldPin || !newPin || !confirmPin) { alert("يرجى تعبئة جميع الحقول ❌"); return; }
    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin) || !/^\d{4}$/.test(confirmPin)) {
      alert("كل الأرقام يجب أن تكون 4 أرقام فقط ❌"); return;
    }
    if (newPin !== confirmPin) { alert("PIN الجديد وتأكيده غير متطابقين ❌"); return; }
    if (newPin === oldPin) { alert("PIN الجديد يجب أن يختلف عن القديم ❌"); return; }
    setChangePinLoading(true);
    const { data: pinOk, error } = await rawSupabase.rpc("app_change_pin", { p_token: getToken(), p_old: oldPin, p_new: newPin });
    setChangePinLoading(false);
    if (!error && !pinOk) { alert("PIN الحالي غير صحيح ❌"); return; }
    if (error && String(error.message).includes("locked")) { alert("محاولات كثيرة خاطئة. تم قفل المحاولات مؤقتًا، حاول بعد قليل ⏳"); return; }
    if (error) { alert("حدث خطأ أثناء التحديث ❌"); return; }
    setShowChangePinModal(false);
    setChangePinForm({ oldPin: "", newPin: "", confirmPin: "" });
    showSuccess("تم تغيير PIN بنجاح ✅");
  };

  // ========== EXCEL OPERATIONS ==========
  const downloadExcelTemplate = () => {
    const template = [
      {
        "الكود الوظيفي": "1001",
        "الاسم الكامل": "محمد أحمد علي",
        "المنصب": "محاسب",
        "مكان السكن": "القاهرة",
        "رقم الهاتف": "+201012345678",
        "البريد الإلكتروني": "mohamed@example.com",
        "الرصيد الحالي": 21,
        "الرصيد الشهري": 2,
        "تاريخ التعيين": "2020-01-01",
        "تاريخ العودة": "2025-01-15",
        "القسم": "المحاسبة",
        "الفرع": "القاهرة الرئيسي",
      },
      {
        "الكود الوظيفي": "1002",
        "الاسم الكامل": "سارة محمود",
        "المنصب": "مهندسة",
        "مكان السكن": "الجيزة",
        "رقم الهاتف": "+201098765432",
        "البريد الإلكتروني": "sara@example.com",
        "الرصيد الحالي": 15,
        "الرصيد الشهري": 2,
        "تاريخ التعيين": "2021-06-01",
        "تاريخ العودة": "",
        "القسم": "الهندسة",
        "الفرع": "",
      },
      {
        "الكود الوظيفي": "1003",
        "الاسم الكامل": "",
        "المنصب": "",
        "مكان السكن": "",
        "رقم الهاتف": "",
        "البريد الإلكتروني": "",
        "الرصيد الحالي": 10,
        "الرصيد الشهري": "",
        "تاريخ التعيين": "",
        "تاريخ العودة": "",
        "القسم": "",
        "الفرع": "",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(template);
    // تنسيق عرض الأعمدة
    ws["!cols"] = [
      { wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 18 }, { wch: 20 }, { wch: 28 },
      { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 20 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "نموذج الموظفين");
    XLSX.writeFile(wb, "نموذج_استيراد_الموظفين.xlsx");
  };

  // ========== دالة تحويل التواريخ من أي صيغة ==========
  const parseFlexibleDate = (value: any): string | null => {
    if (value === null || value === undefined || value === "") return null;

    // 1) Excel serial number (رقم تسلسلي من Excel)
    if (typeof value === "number") {
      if (value <= 0) return null;
      const excelEpoch = new Date(1899, 11, 30);
      const date = new Date(excelEpoch.getTime() + value * 86400000);
      if (!isNaN(date.getTime())) return date.toISOString().split("T")[0];
      return null;
    }

    // تحويل الأرقام العربية/الهندية إلى أرقام إنجليزية
    const arabicToEnglish = (s: string) =>
      s.replace(/[٠١٢٣٤٥٦٧٨٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
       .replace(/[۰۱۲۳۴۵۶۷۸۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));

    const str = arabicToEnglish(String(value).trim());
    if (!str) return null;

    // 2) YYYY-MM-DD أو YYYY/MM/DD
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(str)) {
      const normalized = str.replace(/\//g, "-");
      const parts = normalized.split("-");
      const iso = `${parts[0]}-${parts[1].padStart(2,"0")}-${parts[2].padStart(2,"0")}`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return iso;
    }

    // 3) DD-MM-YYYY أو DD/MM/YYYY
    if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(str)) {
      const parts = str.split(/[-/]/);
      const iso = `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return iso;
    }

    // 4) MM/DD/YYYY (American format)
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
      const parts = str.split("/");
      const iso = `${parts[2]}-${parts[0].padStart(2,"0")}-${parts[1].padStart(2,"0")}`;
      const d = new Date(iso);
      if (!isNaN(d.getTime())) return iso;
    }

    // 5) أي صيغة أخرى يقدر JavaScript يفهمها
    const fallback = new Date(str);
    if (!isNaN(fallback.getTime())) return fallback.toISOString().split("T")[0];

    return null;
  };

  // ========== دالة رفع الملف المحسّنة (تحديث جزئي + كل صيغ التواريخ) ==========
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { cellDates: false });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json(worksheet, { raw: true });

      // تجهيز البيانات من الملف — فقط الحقول الموجودة فعلاً
      const fileRows = jsonData.map((row: any) => {
        const deptName = row["القسم"] || "";
        const dept = departments.find(d => String(d.name).trim() === String(deptName).trim());
        const branchName = row["الفرع"] || row["branch"] || row["branch_name"] || "";
        const branch = branches.find(b => String(b.name).trim() === String(branchName).trim() || String(b.code || "").trim() === String(branchName).trim());

        const parsed: any = {};

        // الحقول الإجبارية
        const name = row["الاسم الكامل"] || row["name"] || row["الاسم"];
        const code = String(row["الكود الوظيفي"] || row["code"] || row["الكود"] || "").trim();
        if (name) parsed.name = String(name).trim();
        if (code) parsed.code = code;

        // الحقول الاختيارية — فقط لو موجودة في الملف
        const position = row["المنصب"] || row["position"];
        if (position !== undefined && position !== "") parsed.position = String(position).trim();

        const residence = row["مكان السكن"] || row["السكن"] || row["residence"] || row["address"];
        if (residence !== undefined && residence !== "") parsed.residence = String(residence).trim();

        const phone = row["رقم الهاتف"] || row["الهاتف"] || row["phone"] || row["mobile"];
        if (phone !== undefined && phone !== "") parsed.phone = String(phone).trim();

        const email = row["البريد الإلكتروني"] || row["email"] || row["البريد"];
        if (email !== undefined && email !== "") parsed.email = String(email).trim();

        const balance = row["الرصيد الحالي"] || row["balance"] || row["الرصيد"];
        if (balance !== undefined && balance !== "") parsed.balance = Number(balance);

        const monthlyBalance = row["الرصيد الشهري"] || row["monthly_balance"];
        if (monthlyBalance !== undefined && monthlyBalance !== "") parsed.monthly_balance = Number(monthlyBalance);

        const hireDate = row["تاريخ التعيين"] || row["hire_date"];
        if (hireDate !== undefined && hireDate !== "") parsed.hire_date = parseFlexibleDate(hireDate);

        const returnDate = row["تاريخ العودة"] || row["return_date"];
        if (returnDate !== undefined && returnDate !== "") parsed.return_date = parseFlexibleDate(returnDate);

        if (dept) parsed.department_id = dept.id;
        else if (deptName) parsed.department_id = null;
        if (branch) parsed.branch_id = branch.id;
        else if (branchName) parsed.branch_id = null;

        return parsed;
      });

      // الاعتماد على الكود الوظيفي فقط كمعرّف أساسي
      const validRows = fileRows.filter((r: any) => r.code); // الكود فقط مطلوب
      const rowsWithoutCode = fileRows.length - validRows.length;

      if (validRows.length === 0) {
        alert("❌ لم يتم العثور على بيانات صحيحة!\nتأكد من وجود عمود 'الكود الوظيفي' في الملف.");
        setUploadingFile(false);
        return;
      }

      // جلب الموظفين الحاليين بالكود
      const codes = validRows.map((r: any) => r.code);
      const { data: existingEmps } = await supabase
        .from("employees")
        .select("*")
        .in("code", codes);

      const existingMap = new Map<string, any>(
        (existingEmps || []).map((e: any) => [String(e.code).trim(), e] as [string, any])
      );

      let addedCount = 0;
      let updatedCount = 0;
      const skippedRows: string[] = [];

      const toAdd: any[] = [];
      const toUpdate: any[] = [];

      for (const row of validRows) {
        const existing = existingMap.get(String(row.code).trim());
        if (existing) {
          // تحديث جزئي — فقط الحقول الموجودة في الملف (لا تمسح الحقول الفارغة)
          const updatePayload: any = { id: existing.id };
          // الخلية الفارغة لا تمسح قيمة محفوظة؛ لا نحدّث إلا إذا وُجدت قيمة فعلية.
          const hasImportValue = (value: any) => value !== undefined && value !== null && String(value).trim() !== "";
          if (hasImportValue(row.name))             updatePayload.name = row.name;
          if (hasImportValue(row.position))         updatePayload.position = row.position;
          if (hasImportValue(row.residence))        updatePayload.residence = row.residence;
          if (hasImportValue(row.phone))            updatePayload.phone = row.phone;
          if (hasImportValue(row.email))            updatePayload.email = row.email;
          if (row.balance !== undefined && row.balance !== null && String(row.balance).trim() !== "") updatePayload.balance = row.balance;
          if (row.monthly_balance !== undefined && row.monthly_balance !== null && String(row.monthly_balance).trim() !== "") updatePayload.monthly_balance = row.monthly_balance;
          if (hasImportValue(row.hire_date))        updatePayload.hire_date = row.hire_date;
          if (hasImportValue(row.return_date))      updatePayload.return_date = row.return_date;
          if (hasImportValue(row.department_id))    updatePayload.department_id = row.department_id;
          if (hasImportValue(row.branch_id))        updatePayload.branch_id = row.branch_id;
          toUpdate.push(updatePayload);
          updatedCount++;
        } else {
          // إضافة موظف جديد — الاسم مطلوب للإضافة
          if (!row.name) {
            skippedRows.push(row.code);
            continue;
          }
          toAdd.push({
            name: row.name,
            code: row.code,
            position: row.position || null,
            residence: row.residence || null,
            phone: row.phone || null,
            email: row.email || null,
            balance: row.balance ?? 21,
            monthly_balance: row.monthly_balance ?? 0,
            last_balance_update: monthStartKey(),
            hire_date: row.hire_date || null,
            return_date: row.return_date || null,
            department_id: row.department_id || null,
            branch_id: row.branch_id || null,
          });
          addedCount++;
        }
      }

      let errorMsg = "";

      // إضافة الجدد
      if (toAdd.length > 0) {
        const { error: addErr } = await supabase.from("employees").insert(toAdd);
        if (addErr) errorMsg += "\n⚠️ خطأ في الإضافة: " + addErr.message;
      }

      // تحديث الموجودين — كل سجل على حدة لضمان التحديث الجزئي
      for (const upd of toUpdate) {
        const { id, ...fields } = upd;
        const { error: updErr } = await supabase.from("employees").update(fields).eq("id", id);
        if (updErr) errorMsg += "\n⚠️ خطأ في تحديث كود " + id + ": " + updErr.message;
      }

      const summary = [
        `✅ تمت المعالجة!`,
        `• موظفون جدد مُضافون: ${addedCount}`,
        `• موظفون مُحدَّثون: ${updatedCount}`,
        rowsWithoutCode > 0 ? `• صفوف بدون كود (تم تجاهلها): ${rowsWithoutCode}` : "",
        skippedRows.length > 0 ? `• موظفون جدد بدون اسم (تجاهل): ${skippedRows.join(", ")}` : "",
        errorMsg || "",
      ].filter(Boolean).join("\n");
      alert(summary);
      if (!errorMsg) setShowImportModal(false);
      fetchData();
      await logAction("bulk_import", "employees", null, null, { added: addedCount, updated: updatedCount });
    } catch (err) {
      alert("خطأ في قراءة الملف — تأكد من أن الملف بصيغة Excel صحيحة");
      console.error(err);
    }
    setUploadingFile(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const exportToExcel = (data: any[], fileName: string) => {
    // تحويل بيانات الموظفين لأعمدة النظام
    const isEmpData = data.length > 0 && "name" in data[0] && "code" in data[0] && "balance" in data[0];
    const exportData = isEmpData ? data.map(emp => {
      const dept = departments.find((d: any) => d.id === emp.department_id);
      const status = getEmployeeStatus(emp);
      const workedDays = calculateCurrentPeriodDays(emp, requests, vacationTypes);
      return {
        "الاسم الكامل": emp.name || "",
        "الكود الوظيفي": emp.code || "",
        "المنصب": emp.position || "",
        "مكان السكن": emp.residence || "",
        "رقم الهاتف": emp.phone || "",
        "البريد الإلكتروني": emp.email || "",
        "القسم": dept?.name || "",
        "الفرع": branches.find((b: any) => b.id === emp.branch_id)?.name || "",
        "الرصيد الحالي": emp.balance ?? 0,
        "الرصيد الشهري": emp.monthly_balance ?? 0,
        "تاريخ التعيين": emp.hire_date || null,
        "تاريخ العودة": emp.return_date || null,
        "أيام العمل بعد العودة": workedDays,
        "حالة الموظف": status,
      };
    }) : data;
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "البيانات");
    XLSX.writeFile(wb, `${fileName}.xlsx`);
  };

  const exportDetailedReport = () => {
    const reportData = activeEmployees.map(emp => {
      const empRequests = requests.filter(r => r.employee_id === emp.id && r.status === "approved");
      const totalVacDays = empRequests.reduce((sum, r) => sum + Number(r.days), 0);
      const dept = departments.find(d => d.id === emp.department_id);
      const status = getEmployeeStatus(emp);
      const workedDays = calculateCurrentPeriodDays(emp, requests, vacationTypes);
      return {
        "الاسم": emp.name, "الكود الوظيفي": emp.code, "المنصب": emp.position,
        "البريد الإلكتروني": emp.email || "-",
        "القسم": dept?.name || "-",
        "تاريخ التعيين": formatDate(emp.hire_date),
        "تاريخ العودة": formatDate(emp.return_date),
        "الرصيد الحالي": emp.balance, "الرصيد الشهري": emp.monthly_balance,
        "إجمالي أيام الإجازة": totalVacDays,
        "أيام الإجازة الحالية": calculateCurrentLeaveDays(emp, requests, vacationTypes),
        "أيام العمل بعد العودة": workedDays,
        "حالة الموظف": status,
        "عدد الطلبات": empRequests.length,
      };
    });
    exportToExcel(reportData, `تقرير_شامل_${new Date().toISOString().split('T')[0]}`);
  };

  // ========== EMPLOYEE OPERATIONS ==========
  const handleAddEmployee = async () => {
    if (!requirePermission("employees", "can_create")) return;
    if (!newEmp.name || !newEmp.code) return alert("الاسم والكود الوظيفي مطلوبان ❌");
    setIsSubmitting(true);
    const empToInsert = {
      name: newEmp.name.trim(),
      code: newEmp.code.trim(),
      position: newEmp.position.trim() || null,
      residence: newEmp.residence.trim() || null,
      phone: newEmp.phone.trim() || null,
      email: newEmp.email.trim() || null,
      balance: newEmp.balance || 0,
      monthly_balance: newEmp.monthly_balance || 0,
      last_balance_update: monthStartKey(),
      department_id: newEmp.department_id || null,
      branch_id: newEmp.branch_id || null,
      work_time_category_id: newEmp.work_time_category_id || null,
      hire_date: newEmp.hire_date || null,
      return_date: newEmp.return_date || null,
    };
    const { error } = await supabase.from("employees").insert([empToInsert]);
    setIsSubmitting(false);
    if (error) {
      if (error.message.includes("unique") || error.message.includes("duplicate")) {
        alert("❌ الكود الوظيفي مستخدم بالفعل — اختار كود تاني");
      } else {
        alert("❌ حصل خطأ: " + error.message);
      }
      return;
    }
    setShowAddEmp(false);
    setNewEmp({ name: "", code: "", position: "", residence: "", phone: "", balance: 21, monthly_balance: 0, department_id: "", branch_id: "", work_time_category_id: "", hire_date: "", return_date: "", email: "" });
    await fetchData();
    await logAction("create", "employees", null, null, empToInsert);
    showSuccess("✅ تمت إضافة الموظف بنجاح!");
  };

  const handleDeleteEmployee = async (id: string) => {
    if (!requirePermission("employees", "can_delete")) return;
    if (!window.confirm("حذف الموظف نهائياً؟")) return;
    try {
      const emp = employees.find(e => e.id === id);
      const reqDelete = await supabase.from("vacation_requests").delete().eq("employee_id", id);
      if (reqDelete.error) throw reqDelete.error;
      const balanceDelete = await supabase.from("balance_updates").delete().eq("employee_id", id);
      if (balanceDelete.error) throw balanceDelete.error;
      const employeeDelete = await supabase.from("employees").delete().eq("id", id);
      if (employeeDelete.error) throw employeeDelete.error;
      await logAction("delete", "employees", id, emp);
      setSelectedEmployeeIds(prev => prev.filter(x => x !== String(id)));
      await fetchData();
      showSuccess("تم حذف الموظف وكل بياناته ✅");
    } catch (error: any) {
      alert("تعذر حذف الموظف: " + (error?.message || "تحقق من صلاحيات Supabase والعلاقات المرتبطة"));
    }
  };

  const handleDeleteSelectedEmployees = async () => {
    if (!requirePermission("employees", "can_delete")) return;
    const ids = Array.from(new Set(selectedEmployeeIds.map(String))).filter(Boolean);
    if (ids.length === 0) return alert("حدد موظفًا واحدًا على الأقل");
    if (!window.confirm(`سيتم حذف ${ids.length} موظف وكل طلباتهم وحركات أرصدتهم نهائيًا. هل تريد المتابعة؟`)) return;
    try {
      const reqDelete = await supabase.from("vacation_requests").delete().in("employee_id", ids);
      if (reqDelete.error) throw reqDelete.error;
      const balanceDelete = await supabase.from("balance_updates").delete().in("employee_id", ids);
      if (balanceDelete.error) throw balanceDelete.error;
      const employeeDelete = await supabase.from("employees").delete().in("id", ids);
      if (employeeDelete.error) throw employeeDelete.error;
      await Promise.all(ids.map(id => logAction("delete", "employees", id)));
      setSelectedEmployeeIds([]);
      await fetchData();
      showSuccess(`تم حذف ${ids.length} موظف بنجاح ✅`);
    } catch (error: any) {
      alert("تعذر حذف الموظفين المحددين: " + (error?.message || "تحقق من صلاحيات Supabase والعلاقات المرتبطة"));
    }
  };

  // أرشفة موظف: تخفيه من القوائم والخطة والتنبيهات والعدادات مع بقاء كل سجلاته ورصيده — ويمكن استعادته في أي وقت
  const handleArchiveEmployee = async (id: string) => {
    if (!requirePermission("employees", "can_edit")) return;
    const emp = employees.find(e => e.id === id);
    if (!emp) return;
    if (!window.confirm(`أرشفة الموظف ${emp.name}؟\nسيختفي من القوائم والخطة والتنبيهات والعدادات، وتبقى كل سجلاته ورصيده محفوظة، ويمكنك استعادته من شاشة الأرشيف في أي وقت.`)) return;
    try {
      const { error } = await supabase.from("employees").update({ archived: true }).eq("id", id);
      if (error) throw error;
      await logAction("archive", "employees", id, emp);
      setSelectedEmployeeIds(prev => prev.filter(x => x !== String(id)));
      await fetchData();
      showSuccess("تمت أرشفة الموظف 📦");
    } catch (error: any) {
      alert("تعذرت أرشفة الموظف: " + (error?.message || "تأكد من تشغيل ملف SQL الخاص بالأرشفة في Supabase أولاً"));
    }
  };

  // استعادة موظف من الأرشيف بنفس رصيده وسجلاته
  const handleRestoreEmployee = async (id: string) => {
    if (!requirePermission("employees", "can_edit")) return;
    const emp = employees.find(e => e.id === id);
    if (!emp) return;
    if (!window.confirm(`استعادة الموظف ${emp.name} من الأرشيف؟\nسيعود للقوائم والخطة والتنبيهات برصيده المحفوظ.`)) return;
    try {
      const { error } = await supabase.from("employees").update({ archived: false }).eq("id", id);
      if (error) throw error;
      await logAction("restore", "employees", id, emp);
      await fetchData();
      showSuccess("تمت استعادة الموظف ✅");
    } catch (error: any) {
      alert("تعذرت استعادة الموظف: " + (error?.message || "حدث خطأ غير متوقع"));
    }
  };

  const handleUpdateEmployee = async () => {
    if (!requirePermission("employees", "can_edit")) return;
    const oldData = employees.find(e => e.id === editingEmp.id);
    const employeeUpdatePayload: any = {
      name: editingEmp.name, code: editingEmp.code, position: editingEmp.position,
      residence: editingEmp.residence || "",
      phone: editingEmp.phone || "",
      email: editingEmp.email || "",
      balance: editingEmp.balance, monthly_balance: editingEmp.monthly_balance || 0,
      department_id: editingEmp.department_id,
      branch_id: editingEmp.branch_id || null,
      work_time_category_id: editingEmp.work_time_category_id || null,
    };
    // لا نرسل حقول التاريخ إذا كانت الخلية فارغة؛ هذا يحافظ على التاريخ المحفوظ.
    if (editingEmp.hire_date !== undefined && String(editingEmp.hire_date || "").trim() !== "") employeeUpdatePayload.hire_date = String(editingEmp.hire_date).slice(0, 10);
    if (editingEmp.return_date !== undefined && String(editingEmp.return_date || "").trim() !== "") employeeUpdatePayload.return_date = String(editingEmp.return_date).slice(0, 10);
    const { error } = await supabase.from("employees").update(employeeUpdatePayload).eq("id", editingEmp.id);
    if (error) {
      alert("تعذر تحديث بيانات الموظف: " + error.message);
      return;
    }
    setEditingEmp(null);
    await fetchData();
    showSuccess("تم التحديث ✅");
    await logAction("update", "employees", editingEmp.id, oldData, { ...editingEmp, return_date: editingEmp.return_date ? String(editingEmp.return_date).slice(0, 10) : null });
  };

  // ========== VACATION OPERATIONS ==========
  const openApprovalModal = (req: any, action: "approved" | "rejected") => {
    setCurrentRequest({ ...req, action });
    setAdminNotes("");
    setApprovalSignature(action === "approved" ? (currentUser?.name || "") : "");
    setShowApprovalModal(true);
  };

  const handleActionWithNotes = async () => {
    if (!requirePermission("requests", "can_approve")) return;
    if (!currentRequest) return;
    const { id, action, employee_id, days } = currentRequest;
    const oldData = requests.find(r => r.id === id);
    const emp = employees.find(e => e.id === employee_id);
    const approvedBy = currentUser?.name || "المدير";

    if (action === "approved") {
      if (!emp) return;
      try {
        // تنبيه فقط (لا يمنع): الإجازة قد تكون لظرف طارئ
        const todayP = new Date().toISOString().slice(0, 10);
        const startS = String(currentRequest.effective_start_date || currentRequest.start_date).slice(0, 10);
        const baseItems = lpItemsFromRequests(requests, vacationTypes);
        const others = [...baseItems, ...lpItemsFromEmployees(employees, baseItems, todayP)].filter(it => it.key !== "r" + id);
        const nameOfEmp = (eid: string) => employees.find((e: any) => String(e.id) === String(eid))?.name || eid;
        const scope = [emp];
        const subsAll = planSubs;
        const involved = new Set<string>([String(employee_id), ...subsAll.filter((s: any) => String(s.employee_id) === String(employee_id)).map((s: any) => String(s.substitute_id)), ...subsAll.filter((s: any) => String(s.substitute_id) === String(employee_id)).map((s: any) => String(s.employee_id))]);
        const empsForCheck = employees.filter((e: any) => involved.has(String(e.id)));
        const before = lpCheck(others, subsAll, planCfg, nameOfEmp, empsForCheck, todayP).map(w => w.msg);
        const mine: LPItem = { key: "r" + id, employee_id: String(employee_id), start: startS, days: Number(days) };
        const after = lpCheck([...others, mine], subsAll, planCfg, nameOfEmp, empsForCheck, todayP).filter(w => !before.includes(w.msg) && w.type !== "over" && w.type !== "due");
        if (after.length > 0 && !window.confirm("تنبيه من خطة الإجازات (للعلم فقط، تقدر تكمل):\n- " + after.map(w => w.msg).join("\n- ") + "\n\nهل تريد الموافقة؟")) return;
      } catch (planErr) { console.warn("leave plan check", planErr); }
      const approvedVacationType = vacationTypes.find(vt => String(vt.id) === String(currentRequest.vacation_type_id));
      const isRestDay = isRestVacationType(approvedVacationType);
      const isMissionDay = isMissionVacationType(approvedVacationType);
      const isNoDeduct = typeNoDeduct(approvedVacationType);
      if (!isNoDeduct && Number(emp.balance) < Number(days)) {
        alert("رصيد الموظف غير كاف (" + emp.balance + " يوم متاح)");
        setShowApprovalModal(false); return;
      }
      const effectiveStart = currentRequest.effective_start_date || currentRequest.start_date || getActualStartDate(currentRequest.departure_date || currentRequest.start_date, currentRequest.departure_time || "actual");
      const { back: backDate } = getCalculatedDates(effectiveStart, days);
      const todayStr = getLocalISODate();
      {
        const qMsg = typeQuotaMessage(approvedVacationType, emp, requests, effectiveStart, days, id);
        if (qMsg && !window.confirm(qMsg + "\n\n(للعلم، تقدر تكمل) هل تريد الموافقة؟")) return;
        if (approvedVacationType?.requires_attachment && !attachMeta.some((m: any) => String(m.request_id) === String(id))) {
          if (!window.confirm("نوع «" + approvedVacationType.name + "» مطلوب له مستند (مثل تقرير طبي) ولا يوجد مرفق على الطلب.\n\nهل تريد الموافقة بدون مستند؟")) return;
        }
      }
      const empUpdatePayload: any = isMissionDay
        ? {
            // «مأمورية»: لا تخصم رصيد ولا تغيّر حالة الموظف ولا تواريخه.
            status: emp.status || "عمل",
            leave_start_date: emp.leave_start_date || null,
            return_date: emp.return_date || null,
          }
        : isRestDay
        ? {
            balance: Number(emp.balance) - Number(days),
            status: emp.status || "عمل",
            leave_start_date: emp.leave_start_date || null,
            return_date: emp.return_date || null,
          }
        : {
            balance: isNoDeduct ? Number(emp.balance) : Number(emp.balance) - Number(days),
            return_date: backDate,
            leave_start_date: effectiveStart,
          };
      // الطلب المقبول مستقبلاً لا يغيّر حالة الموظف قبل أول يوم فعلي.
      if (!isRestDay && !isMissionDay && todayStr >= effectiveStart) empUpdatePayload.status = "إجازة";
      else if (!isRestDay && !isMissionDay && emp.status !== "إجازة") empUpdatePayload.status = "عمل";
      // 1) نحجز الطلب أولاً بشرط إنه لسه معلّق (ذرّي على السيرفر) عشان الضغط المزدوج أو أدمنين مع بعض ما يخصموش الرصيد مرتين
      const { data: claimed, error: claimError } = await supabase.from("vacation_requests").update({
        status: "approved", admin_notes: adminNotes || null,
        effective_start_date: effectiveStart,
        owner_approved_by: approvedBy, owner_approved_at: new Date().toISOString(),
      }).eq("id", id).in("status", ["pending", "dept_approved"]);
      if (claimError) { alert("تعذر اعتماد الطلب: " + claimError.message); return; }
      if (!claimed || claimed.length === 0) {
        alert("تمت معالجة هذا الطلب بالفعل من مستخدم آخر ❌");
        setShowApprovalModal(false); fetchData(); return;
      }
      // 2) نحدّث الموظف، ولو فشل نرجّع الطلب معلّق
      const { error: empUpdateError } = await supabase.from("employees").update(empUpdatePayload).eq("id", emp.id);
      if (empUpdateError) {
        await supabase.from("vacation_requests").update({ status: "pending", admin_notes: null, owner_approved_by: null, owner_approved_at: null }).eq("id", id);
        alert("تعذر تحديث رصيد وحالة الموظف، تم إرجاع الطلب كمعلّق: " + empUpdateError.message);
        return;
      }
      if (emp.email) {
        const { back } = getCalculatedDates(currentRequest.start_date, days);
        await sendEmail(EMAILJS_TEMPLATES.approved, emp.email, {
          employee_name: emp.name, start_date: formatDate(currentRequest.start_date),
          days, back_date: formatDate(back),
          admin_notes: adminNotes || "لا توجد ملاحظات", request_id: id,
        });
      }
      await sendExternalNotification("vacation_request_decision", { request_id:id, employee_name:emp.name, phone:emp.phone || null, email:emp.email || null, decision:"approved", days, start_date:effectiveStart, vacation_type:approvedVacationType?.name || "" , is_rest_day:isRestDay });
      if (approvalSignature.trim()) {
        const { error: signatureError } = await supabase.from("vacation_signatures").upsert([{
          request_id: id,
          signer_id: currentUser?.id || null,
          signer_name: approvalSignature.trim(),
          signature_data: approvalSignature.trim(),
          signature_type: "typed",
          signer_type: "personnel_manager",
        }], { onConflict:"request_id,signer_type,signer_name" });
        if (signatureError) console.warn("تعذر حفظ التوقيع الإلكتروني:", signatureError.message);
      }
      sendLocalNotification(isRestDay ? "تمت الموافقة على راحة" : "تمت الموافقة على اجازة", emp.name + " - " + days + " يوم");
      setShowApprovalModal(false); setCurrentRequest(null); setAdminNotes(""); setApprovalSignature("");
      fetchData();
      await logAction("approved", "vacation_requests", id, oldData, { status: "approved", approved_by: approvedBy });
      return;
    }

    if (action === "rejected") {
      if (emp?.email) sendEmail(EMAILJS_TEMPLATES.rejected, emp.email, {
        employee_name: emp?.name, start_date: formatDate(currentRequest.start_date),
        admin_notes: adminNotes || "تم رفض الطلب", request_id: id,
      });
      const { error } = await supabase.from("vacation_requests").update({
        status: "rejected", admin_notes: adminNotes || null,
        owner_approved_by: approvedBy, owner_approved_at: new Date().toISOString(),
      }).eq("id", id);
      if (error) { alert("خطا: " + error.message); return; }
      await sendExternalNotification("vacation_request_decision", { request_id:id, employee_name:emp?.name || "", phone:emp?.phone || null, email:emp?.email || null, decision:"rejected", days:currentRequest.days, start_date:currentRequest.start_date });
      sendLocalNotification("تم رفض طلب اجازة", (emp?.name || "") + " - " + currentRequest.days + " يوم");
      setShowApprovalModal(false); setCurrentRequest(null); setAdminNotes(""); setApprovalSignature("");
      fetchData();
      await logAction("rejected", "vacation_requests", id, oldData, { status: "rejected", rejected_by: approvedBy });
      return;
    }
  };;



  const handleDeleteVacation = async (id: string) => {
    if (!requirePermission("requests", "can_delete")) return;
    if (!window.confirm("حذف هذا السجل من القائمة فقط؟\n⚠️ لن يتأثر رصيد الموظف أو حالته.")) return;
    const req = requests.find(r => r.id === id);
    // الحذف من السجل فقط - لا تعديل على رصيد الموظف أو حالته
    const { error: delErr } = await supabase.from("vacation_requests").delete().eq("id", id);
    if (delErr) { alert("تعذر الحذف: " + delErr.message); return; }
    await logAction("delete", "vacation_requests", id, req);
    fetchData();
    showSuccess("✅ تم حذف السجل.\nملاحظة: رصيد الموظف وحالته لم يتغيرا.");
  };

  const handleDeleteApprovedVacation = async (requestId: string, selectionId?: string) => {
    if (!requirePermission("requests", "can_delete")) return;
    const req = requests.find(r => String(r.id) === String(requestId));
    if (!req) return alert("السجل غير موجود أو تم تحديث الصفحة");
    const emp = employees.find(e => String(e.id) === String(req.employee_id));
    if (!window.confirm(`حذف إجازة ${req.employee_name || emp?.name || "الموظف"}؟\n⚠️ لن يتم إعادة الرصيد إلى الموظف.`)) return;

    const { error: deleteError } = await supabase.from("vacation_requests").delete().eq("id", requestId);
    if (deleteError) {
      return alert("تعذر حذف السجل: " + deleteError.message);
    }

    await logAction("delete_approved_vacation", "vacation_requests", requestId, req, { restored_days: 0 });
    if (selectionId) setSelectedPrintIds(prev => { const next = new Set(prev); next.delete(selectionId); return next; });
    await fetchData();
    showSuccess("تم حذف سجل الإجازة بنجاح ✅");
  };

  const deleteVacationRequestsBatch = async (ids: string[], clearActiveSelection = false) => {
    if (!requirePermission("requests", "can_delete")) return;
    const uniqueIds = Array.from(new Set(ids.map(String))).filter(Boolean);
    const selected = requests.filter(request => uniqueIds.includes(String(request.id)));
    if (selected.length === 0) return alert("لا توجد سجلات محددة قابلة للحذف");
    if (!window.confirm(`سيتم حذف ${selected.length} سجل.\n⚠️ لن يتم إعادة الرصيد إلى الموظفين. هل تريد المتابعة؟`)) return;
    try {
      const deleted = await supabase.from("vacation_requests").delete().in("id", uniqueIds);
      if (deleted.error) throw deleted.error;
      if (clearActiveSelection) setSelectedPrintIds(new Set());
      setSelectedRequestIds([]);
      await fetchData();
      showSuccess("تم حذف السجلات المحددة بنجاح ✅");
    } catch (error: any) {
      alert("تعذر إتمام الحذف الجماعي: " + (error?.message || "خطأ غير معروف"));
    }
  };
  const handleDeleteSelectedRequests = async () => {
    await deleteVacationRequestsBatch(selectedRequestIds, false);
  };
  const handleDeleteSelectedActiveVacations = async () => {
    const requestIds = Array.from(selectedPrintIds).filter(id => id.startsWith("request:") || id.startsWith("rest:")).map(id => id.replace(/^[^:]+:/, ""));
    if (requestIds.length === 0) return alert("حدد إجازات مرتبطة بطلبات أولًا؛ الإجازة المباشرة تُغلق من زر العودة");
    await deleteVacationRequestsBatch(requestIds, true);
  };

  // ===== تعديل طلب إجازة (تاريخ/أيام/نوع) مع مزامنة كل الأماكن المرتبطة =====
  // بيحدّث: الطلب (start_date + effective_start_date + days + علامة التعديل) وبيانات الموظف (تاريخ العودة/الحالة)
  // والرصيد (لو الطلب مقبول)، عشان الإجازات الفعلية والسجلات ويبقوا متطابقين ومفيش أخطاء حساب.
  const applyRequestEdit = async (
    req: any,
    changes: { start_date: string; days: number; vacation_type_id?: any; notes?: any; reason?: string }
  ): Promise<boolean> => {
    const emp = employees.find(e => String(e.id) === String(req.employee_id));
    const isApproved = req.status === "approved";
    const oldShownStart = normalizeDateKey(req.start_date);
    const oldEffective = normalizeDateKey(req.effective_start_date || req.start_date);
    const oldDays = Number(req.days || 0);
    const newStart = normalizeDateKey(changes.start_date);
    const newDays = Number(changes.days);
    const newTypeId = changes.vacation_type_id !== undefined ? changes.vacation_type_id : req.vacation_type_id;
    const oldType = vacationTypes.find(vt => String(vt.id) === String(req.vacation_type_id));
    const newType = vacationTypes.find(vt => String(vt.id) === String(newTypeId));

    const startChanged = newStart !== oldShownStart || newStart !== oldEffective;
    const daysChanged = newDays !== oldDays;
    const typeChanged = String(newTypeId || "") !== String(req.vacation_type_id || "");

    // الرصيد: «مأمورية» لا تخصم، وغيرها (حتى الراحة) تخصم عدد أيامها
    const oldDeduct = typeNoDeduct(oldType) ? 0 : oldDays;
    const newDeduct = typeNoDeduct(newType) ? 0 : newDays;
    const balanceDiff = newDeduct - oldDeduct;
    if (isApproved && emp && balanceDiff > 0 && Number(emp.balance) < balanceDiff) {
      alert("رصيد الموظف غير كاف لزيادة الأيام (المتاح " + emp.balance + " يوم، المطلوب زيادة " + balanceDiff + " يوم)");
      return false;
    }

    // بيانات الموظف: تتحدّث فقط لو ده طلب الإجازة المفتوحة الحالية للموظف (مش إجازة قديمة)
    const oldBack = getCalculatedDates(oldEffective, oldDays).back;
    const newBack = getCalculatedDates(newStart, newDays).back;
    const isPlain = !isRestVacationType(newType) && !isMissionVacationType(newType);
    const empIsOnThisVacation = !!emp && (
      normalizeDateKey(emp.leave_start_date) === oldEffective || normalizeDateKey(emp.return_date) === oldBack
    );
    const empPayload: any = {};
    if (isApproved && emp && balanceDiff !== 0) empPayload.balance = Number(emp.balance) - balanceDiff;
    if (isApproved && !req.actual_return_date && isPlain && empIsOnThisVacation && newBack) {
      empPayload.leave_start_date = newStart;
      empPayload.return_date = newBack;
      const todayStr = getLocalISODate();
      if (todayStr >= newStart) empPayload.status = "إجازة";
      else if (emp?.status === "إجازة") empPayload.status = "عمل";
    }
    if (emp && Object.keys(empPayload).length > 0) {
      const { error: empErr } = await supabase.from("employees").update(empPayload).eq("id", emp.id);
      if (empErr) { alert("تعذر تحديث بيانات الموظف: " + empErr.message); return false; }
    }

    // علامة التعديل (بتظهر في السجلات والإجازات الفعلية)
    const parts: string[] = [];
    if (daysChanged) parts.push("من " + oldDays + " إلى " + newDays + " يوم");
    if (startChanged) parts.push("تاريخ البداية من " + oldShownStart + " إلى " + newStart);
    if (typeChanged) parts.push("تغيير نوع الإجازة");
    const previousNote = String(req.admin_notes || "").trim();
    const keepOldNote = previousNote && !previousNote.startsWith(EDIT_NOTE_PREFIX) ? " | ملاحظة الإدارة السابقة: " + previousNote : "";
    const editNote = parts.length
      ? EDIT_NOTE_PREFIX + " " + (currentUser?.name || "الإدارة") + ": " + parts.join("، ") + (changes.reason ? " - السبب: " + changes.reason : "") + keepOldNote
      : null;

    const reqPayload: any = { start_date: newStart, days: newDays, vacation_type_id: newTypeId || null };
    if (isApproved || req.effective_start_date) reqPayload.effective_start_date = newStart;
    if (changes.notes !== undefined) reqPayload.notes = changes.notes;
    if (editNote) reqPayload.admin_notes = editNote;
    const { error: reqErr } = await supabase.from("vacation_requests").update(reqPayload).eq("id", req.id);
    if (reqErr) {
      // رجوع بيانات الموظف زي ما كانت لو تعديل الطلب فشل
      if (emp && Object.keys(empPayload).length > 0) {
        await supabase.from("employees").update({ balance: emp.balance, status: emp.status, leave_start_date: emp.leave_start_date || null, return_date: emp.return_date || null }).eq("id", emp.id);
      }
      alert("❌ حصل خطأ في التحديث: " + reqErr.message);
      return false;
    }
    return true;
  };

  const handleUpdateVacation = async () => {
    if (!requirePermission("requests", "can_edit")) return;
    if (!editingVac.start_date) return alert("حدد تاريخ البداية");
    if (!Number(editingVac.days) || Number(editingVac.days) < 0.5) return alert("عدد الأيام يجب أن يكون 0.5 على الأقل");
    const oldData = requests.find(r => r.id === editingVac.id);
    if (!oldData) return;
    const ok = await applyRequestEdit(oldData, {
      start_date: editingVac.start_date,
      days: Number(editingVac.days),
      vacation_type_id: editingVac.vacation_type_id || null,
      notes: editingVac.notes,
    });
    if (!ok) return;
    setEditingVac(null);
    fetchData();
    showSuccess("تم التحديث ✅");
    await logAction("update", "vacation_requests", editingVac.id, oldData, editingVac);
  };

  // ========== RETURN FROM VACATION ==========
  const openReturnModal = (request: any) => {
    setReturnData({ ...request, actual_return_date: new Date().toISOString().split("T")[0] });
    setShowReturnModal(true);
  };

  const handleReturnFromVacation = async () => {
    if (!returnData) return;
    const emp = employees.find(e => e.id === returnData.employee_id);
    if (!emp) return;

    const backDate = getCalculatedDates(returnData.start_date, returnData.days).back;
    const actualReturn = new Date(returnData.actual_return_date).toISOString().split("T")[0];
    let latenessDays = 0;
    if (actualReturn > backDate) {
      latenessDays = Math.ceil((new Date(actualReturn).getTime() - new Date(backDate).getTime()) / 86400000);
    }
    const deductionDays = latenessDays;
    const newBalance = Number(emp.balance) - deductionDays;

    const { error: empUpdateError } = await supabase.from("employees").update({
      return_date: returnData.actual_return_date,
      status: "عمل",
      leave_start_date: null,
      balance: newBalance,
    }).eq("id", emp.id);
    if (empUpdateError) {
      alert("خطأ في تحديث بيانات الموظف: " + empUpdateError.message);
      return;
    }

    const { error: reqUpdateError } = await supabase.from("vacation_requests").update({
      actual_return_date: returnData.actual_return_date,
      lateness_days: latenessDays,
    }).eq("id", returnData.id);
    if (reqUpdateError) {
      alert("خطأ في تحديث الطلب: " + reqUpdateError.message);
      return;
    }

    if (deductionDays > 0) {
      const description = `خصم تأخير عودة يومًا بيوم: ${deductionDays} يوم - الرصيد: ${emp.balance} → ${newBalance}`;
      await supabase.from("balance_updates").insert([{
        employee_id: emp.id, amount: -deductionDays, update_date: actualReturn, description,
      }]);
      await logAction("late_return_deduction", "vacation_requests", returnData.id, { lateness_days: latenessDays, deduction_days: deductionDays, new_balance: newBalance });
    }

    setRequests(previous => previous.map(request => String(request.id) === String(returnData.id) ? { ...request, actual_return_date: actualReturn, lateness_days: latenessDays } : request));
    setShowReturnModal(false);
    setReturnData(null);
    await fetchData();
    const msg = deductionDays > 0
      ? `تم تسجيل العودة ✅\n⚠️ تأخير ${latenessDays} يوم — تم خصم ${deductionDays} يوم من الرصيد\nالرصيد الجديد: ${newBalance} يوم`
      : "تم تسجيل العودة وتحديث تاريخ العودة ✅";
    alert(msg);
    await logAction("return_from_vacation", "vacation_requests", returnData.id);
  };

  // ========== تصنيف أيام التأخير + تسجيل العودة في عملية واحدة مترابطة ==========
  // بدل ما نخصم أيام التأخير كخصم رصيد صامت، نسيب المدير يحدد نوعها (امتداد/راحة/جزاء/أي نوع تاني)
  // ويحدد تاريخ العودة الفعلي في نفس الخطوة. بالتأكيد على "تصنيف وتسجيل العودة" بتحصل 3 عمليات مربوطة مع بعض:
  // 1) قفل الطلب الأصلي عند تاريخ عودته المخطط أصلاً. 2) إنشاء طلب مستقل بالأيام الزيادة بالنوع المختار (يظهر في السجلات).
  // 3) قفل هذا الطلب الجديد فورًا بتاريخ العودة الفعلي المُدخل، وإرجاع حالة الموظف لـ"عمل" مباشرة.
  const openLatenessModal = (request: any) => {
    const effectiveStart = request.effective_start_date || request.start_date;
    const { back } = getCalculatedDates(effectiveStart, Number(request.days || 0));
    const today = getLocalISODate();
    setLatenessData({ ...request, __back: back });
    setLatenessForm({ vacation_type_id: "", notes: "", actual_return_date: today });
    setShowLatenessModal(true);
  };

  const handleClassifyLatenessDays = async () => {
    if (!latenessData) return;
    if (!latenessForm.vacation_type_id) return alert("اختر نوع الإجازة لأيام التأخير أولًا");
    if (!latenessForm.actual_return_date) return alert("حدد تاريخ العودة الفعلي");
    const emp = employees.find(e => e.id === latenessData.employee_id);
    if (!emp) return;

    const originalBack = latenessData.__back;
    const actualReturn = new Date(latenessForm.actual_return_date).toISOString().split("T")[0];
    // عدد أيام التأخير بيتحسب تلقائيًا من الفرق بين تاريخ العودة الأصلي وتاريخ العودة الفعلي الجديد.
    const days = Math.ceil((new Date(actualReturn).getTime() - new Date(originalBack).getTime()) / 86400000);
    if (!days || days <= 0) return alert(`تاريخ العودة الفعلي لازم يكون بعد تاريخ العودة المخطط (${formatDate(originalBack)})`);
    const chosenType = vacationTypes.find(vt => String(vt.id) === String(latenessForm.vacation_type_id));
    const isMissionDay = typeNoDeduct(chosenType);

    // 1) إغلاق الطلب الأصلي عند تاريخ عودته المخطط أصلاً؛ الأيام الزيادة بقت طلبًا مستقلًا.
    const { error: closeError } = await supabase.from("vacation_requests").update({
      actual_return_date: originalBack,
      lateness_days: 0,
    }).eq("id", latenessData.id);
    if (closeError) return alert("تعذر إغلاق الطلب الأصلي: " + closeError.message);

    // 2) إنشاء طلب جديد بالأيام الزيادة بالنوع المختار، ونقفله فورًا بتاريخ العودة الفعلي (عملية العودة مربوطة في نفس الخطوة).
    const { data: newReqData, error: insertError } = await supabase.from("vacation_requests").insert([{
      employee_id: emp.id,
      employee_name: emp.name,
      start_date: originalBack,
      effective_start_date: originalBack,
      days,
      vacation_type_id: latenessForm.vacation_type_id,
      notes: latenessForm.notes || `تصنيف أيام تأخير العودة: ${days} يوم`,
      status: "approved",
      owner_approved_by: currentUser?.name,
      owner_approved_at: new Date().toISOString(),
      actual_return_date: actualReturn,
      lateness_days: 0,
    }]).select().maybeSingle();
    if (insertError) {
      // تراجع عن إغلاق الطلب الأصلي لو فشل إنشاء طلب الأيام الزيادة
      await supabase.from("vacation_requests").update({ actual_return_date: null, lateness_days: latenessData.lateness_days || 0 }).eq("id", latenessData.id);
      return alert("تعذر إنشاء طلب الأيام الزيادة: " + insertError.message);
    }

    // 3) خصم الرصيد حسب النوع المختار (مأمورية فقط لا تخصم)، وإرجاع حالة الموظف لـ"عمل" فورًا — العودة اتسجلت في نفس الخطوة.
    const deductDays = isMissionDay ? 0 : days;
    const newBalance = Number(emp.balance) - deductDays;
    const empPayload: any = {
      status: "عمل",
      leave_start_date: null,
      return_date: actualReturn,
      ...(deductDays > 0 ? { balance: newBalance } : {}),
    };
    const { error: empError } = await supabase.from("employees").update(empPayload).eq("id", emp.id);
    if (empError) return alert("تم إنشاء الطلب الجديد، لكن تعذر تحديث بيانات الموظف: " + empError.message);

    if (deductDays > 0) {
      await supabase.from("balance_updates").insert([{
        employee_id: emp.id, amount: -deductDays, update_date: getLocalISODate(),
        description: `تصنيف أيام تأخير عودة كـ${chosenType?.name || "إجازة"} وتسجيل العودة: ${deductDays} يوم - الرصيد: ${emp.balance} → ${newBalance}`,
      }]);
    }

    await logAction("classify_lateness_and_return", "vacation_requests", latenessData.id, { lateness_days: latenessData.lateness_days || 0 }, { closed_at: originalBack, new_request_id: newReqData?.id, type: chosenType?.name, days, actual_return_date: actualReturn });

    setShowLatenessModal(false);
    setLatenessData(null);
    await fetchData();
    showSuccess(`✅ تم تصنيف أيام التأخير كـ"${chosenType?.name || ""}" (${days} يوم، من ${formatDate(originalBack)} إلى ${formatDate(actualReturn)}) وتسجيل العودة في نفس الخطوة\nالرصيد الجديد: ${newBalance} يوم — حالة الموظف: عمل`);
  };

  // ========== تعديل سجل عودة بعد تسجيله ==========
  // بيسمح للي عنده صلاحية "تعديل الطلبات" يصحح تاريخ العودة الفعلي، وتصنيف/نوع أيام التأخير، بعد ما العودة اتسجلت.
  // الرصيد بيتظبط بالفرق بس (مش بيتخصم من الأول)، وبيتسجل في balance_updates وفي سجل العمليات (audit).
  const plannedBackOf = (r: any) => getCalculatedDates(normalizeDateKey(r.start_date), Number(r.days || 0)).back;
  const findReturnEditLinks = (req: any) => {
    const sameEmp = (x: any) => String(x.employee_id) === String(req.employee_id) && String(x.id) !== String(req.id) && x.status === "approved" && x.actual_return_date;
    const myBack = plannedBackOf(req);
    const next = requests.find((x: any) => sameEmp(x) && normalizeDateKey(x.start_date) === myBack && normalizeDateKey(req.actual_return_date) === myBack && Number(req.lateness_days || 0) === 0) || null;
    const prev = requests.find((x: any) => sameEmp(x) && plannedBackOf(x) === normalizeDateKey(req.start_date) && normalizeDateKey(x.actual_return_date) === plannedBackOf(x)) || null;
    return { next, prev };
  };
  const openEditReturnModal = (req: any) => {
    if (!requirePermission("requests", "can_edit")) return;
    const { next, prev } = findReturnEditLinks(req);
    const looksClassified = (x: any) => String(x?.notes || "").startsWith("تصنيف أيام تأخير");
    const mode = prev && looksClassified(req) ? "ext_self" : (next && looksClassified(next) ? "ext_next" : "plain");
    setEditReturnData({ req, next, prev });
    setEditReturnForm({ actual_return_date: normalizeDateKey(req.actual_return_date), vacation_type_id: "", mode, reason: "" });
  };
  const handleSaveReturnEdit = async () => {
    if (!editReturnData || editReturnSaving) return;
    if (!requirePermission("requests", "can_edit")) return;
    const req = editReturnData.req;
    const emp = employees.find(e => String(e.id) === String(req.employee_id));
    if (!emp) return alert("الموظف غير موجود");
    const newActual = normalizeDateKey(editReturnForm.actual_return_date);
    const oldActual = normalizeDateKey(req.actual_return_date);
    if (!newActual) return alert("حدد تاريخ العودة الفعلي");
    const mode = editReturnForm.mode;
    const target = mode === "ext_next" ? editReturnData.next : mode === "ext_self" ? req : null;
    const typeChosen = editReturnForm.vacation_type_id ? vacationTypes.find((vt: any) => String(vt.id) === String(editReturnForm.vacation_type_id)) : null;
    const diffDays = (a: string, b: string) => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
    const dayLabel = (d: any) => (d ? formatDate(d) : "-");
    const reasonText = String(editReturnForm.reason || "").trim();
    const noteBase = EDIT_NOTE_PREFIX + " " + (currentUser?.name || "الإدارة") + ": تعديل سجل العودة";
    const prevNote = String(req.admin_notes || "").trim();
    const keepOld = prevNote && !prevNote.startsWith(EDIT_NOTE_PREFIX) ? " | ملاحظة الإدارة السابقة: " + prevNote : "";
    setEditReturnSaving(true);
    try {
      let balanceDelta = 0;
      let before: any = {};
      let after: any = {};
      if (target) {
        // ===== أيام التأخير المصنفة (طلب مستقل): تعديل عدد أيامها ونوعها يتبع تاريخ العودة الفعلي =====
        const tStart = normalizeDateKey(target.start_date);
        const newDays = diffDays(newActual, tStart);
        if (newDays < 0.5) { alert("تاريخ العودة الفعلي لازم يكون بعد تاريخ بداية أيام التأخير (" + dayLabel(tStart) + ")"); return; }
        const oldType = vacationTypes.find((vt: any) => String(vt.id) === String(target.vacation_type_id));
        const newTypeId = editReturnForm.vacation_type_id || target.vacation_type_id;
        const newType = vacationTypes.find((vt: any) => String(vt.id) === String(newTypeId));
        const oldDeduct = typeNoDeduct(oldType) ? 0 : Number(target.days || 0);
        const newDeduct = typeNoDeduct(newType) ? 0 : newDays;
        balanceDelta = oldDeduct - newDeduct;
        const balBefore = Number(emp.balance);
        const ok = await applyRequestEdit(target, { start_date: tStart, days: newDays, vacation_type_id: newTypeId, reason: "تعديل سجل العودة" + (reasonText ? " - " + reasonText : "") });
        if (!ok) return;
        const { error: closeErr } = await supabase.from("vacation_requests").update({ actual_return_date: newActual }).eq("id", target.id);
        if (closeErr) { alert("تعذر تحديث تاريخ العودة: " + closeErr.message); return; }
        before = { request_id: target.id, actual_return_date: oldActual, days: Number(target.days || 0), vacation_type: oldType?.name || null, balance: balBefore };
        after = { request_id: target.id, actual_return_date: newActual, days: newDays, vacation_type: newType?.name || null, balance: balBefore + balanceDelta };
      } else {
        // ===== العودة العادية: تأخير بخصم مباشر من الرصيد، أو تصنيفه بنوع =====
        const planned = plannedBackOf(req);
        const oldLate = Number(req.lateness_days || 0);
        const newLate = newActual > planned ? diffDays(newActual, planned) : 0;
        if (newActual < normalizeDateKey(req.start_date)) { alert("تاريخ العودة قبل بداية الإجازة"); return; }
        before = { request_id: req.id, actual_return_date: oldActual, lateness_days: oldLate, balance: Number(emp.balance) };
        if (typeChosen && newLate > 0) {
          const deduct = typeNoDeduct(typeChosen) ? 0 : newLate;
          balanceDelta = oldLate - deduct;
          const { error: e1 } = await supabase.from("vacation_requests").update({ actual_return_date: planned, lateness_days: 0, admin_notes: noteBase + ": أيام التأخير (" + newLate + ") اتصنفت كـ" + typeChosen.name + (reasonText ? " - السبب: " + reasonText : "") + keepOld }).eq("id", req.id);
          if (e1) { alert("تعذر تعديل الطلب: " + e1.message); return; }
          const { data: newReq, error: e2 } = await supabase.from("vacation_requests").insert([{
            employee_id: emp.id, employee_name: emp.name, start_date: planned, effective_start_date: planned, days: newLate,
            vacation_type_id: typeChosen.id, notes: "تصنيف أيام تأخير العودة (تعديل لاحق): " + newLate + " يوم", status: "approved",
            owner_approved_by: currentUser?.name, owner_approved_at: new Date().toISOString(), actual_return_date: newActual, lateness_days: 0,
          }]).select().maybeSingle();
          if (e2) {
            await supabase.from("vacation_requests").update({ actual_return_date: req.actual_return_date, lateness_days: oldLate, admin_notes: req.admin_notes || null }).eq("id", req.id);
            alert("تعذر إنشاء طلب أيام التأخير، ولم يتم أي تعديل: " + e2.message); return;
          }
          after = { request_id: req.id, actual_return_date: planned, lateness_days: 0, classified_as: typeChosen.name, classified_days: newLate, new_request_id: newReq?.id, final_return_date: newActual, balance: Number(emp.balance) + balanceDelta };
        } else {
          balanceDelta = oldLate - newLate;
          const { error: e1 } = await supabase.from("vacation_requests").update({ actual_return_date: newActual, lateness_days: newLate, admin_notes: noteBase + ": تاريخ العودة من " + dayLabel(oldActual) + " إلى " + dayLabel(newActual) + "، أيام التأخير من " + oldLate + " إلى " + newLate + (reasonText ? " - السبب: " + reasonText : "") + keepOld }).eq("id", req.id);
          if (e1) { alert("تعذر تعديل الطلب: " + e1.message); return; }
          after = { request_id: req.id, actual_return_date: newActual, lateness_days: newLate, balance: Number(emp.balance) + balanceDelta };
        }
      }
      // بيانات الموظف: الرصيد بالفرق، وتاريخ العودة لو الموظف راجع وتاريخه هو نفس العودة القديمة
      const empPayload: any = {};
      const startBal = Number(emp.balance);
      if (target) { /* الرصيد اتعدل جوه applyRequestEdit */ } else if (balanceDelta !== 0) empPayload.balance = startBal + balanceDelta;
      if (emp.status === "عمل" && normalizeDateKey(emp.return_date) === oldActual && (target ? true : (after.final_return_date || newActual))) empPayload.return_date = after.final_return_date || newActual;
      if (Object.keys(empPayload).length > 0) {
        const { error: empErr } = await supabase.from("employees").update(empPayload).eq("id", emp.id);
        if (empErr) alert("تم تعديل الطلب لكن تعذر تحديث بيانات الموظف: " + empErr.message);
      }
      if (balanceDelta !== 0) {
        await supabase.from("balance_updates").insert([{
          employee_id: emp.id, amount: balanceDelta, update_date: getLocalISODate(),
          description: "تعديل سجل العودة: " + (balanceDelta > 0 ? "إرجاع " : "خصم ") + Math.abs(balanceDelta) + " يوم - الرصيد: " + startBal + " → " + (startBal + balanceDelta),
        }]);
      }
      await logAction("edit_return", "vacation_requests", req.id, before, { ...after, reason: reasonText || null, edited_by: currentUser?.name });
      setEditReturnData(null);
      await fetchData();
      showSuccess("✅ تم تعديل سجل العودة" + (balanceDelta !== 0 ? "\nتعديل الرصيد: " + (balanceDelta > 0 ? "+" : "") + balanceDelta + " يوم → " + (startBal + balanceDelta) + " يوم" : "\nالرصيد لم يتغير"));
    } finally { setEditReturnSaving(false); }
  };

  // ========== EMPLOYEE PORTAL ==========
  // سحب الطلب: متاح للموظف طالما الطلب لسه معلّق (السيرفر بيرفض لو الإدارة بدأت معالجته). الطلب المسحوب بيروح سلة المحذوفات.
  const handleWithdrawRequest = async (req: any) => {
    if (!window.confirm("سحب طلب الإجازة بتاريخ " + formatDate(req.start_date) + " (" + req.days + " يوم)؟\nالطلب هيتشال من قائمة الإدارة.")) return;
    const { data: gone, error } = await supabase.from("vacation_requests").delete().eq("id", req.id);
    if (error) return alert("تعذر سحب الطلب: " + error.message);
    if (!Array.isArray(gone) || gone.length === 0) { alert("الطلب اتعالج بالفعل من الإدارة ومينفعش يتسحب. كلّم المسؤول."); fetchData(); return; }
    logAction("withdraw", "vacation_requests", req.id, req, null);
    await fetchData();
    showSuccess("✅ تم سحب الطلب");
  };
  const submitVacationRequest = async () => {
    if (!newRequest.start_date) return alert("حدد تاريخ البداية");
    if (!newRequest.vacation_type_id) return alert("اختر نوع الإجازة");
    {
      const selType = vacationTypes.find(vt => String(vt.id) === String(newRequest.vacation_type_id));
      const qMsg = typeQuotaMessage(selType, { id: currentUser.id, name: currentUser.name }, requests, newRequest.start_date, newRequest.days);
      if (qMsg && !window.confirm(qMsg + "\n\nالإدارة هي اللي بتقرر. هل تريد إرسال الطلب؟")) return;
      if (selType?.requires_attachment && newReqFiles.length === 0 && !window.confirm("نوع «" + selType.name + "» مطلوب له مستند (مثل تقرير طبي) ولم تختر مرفقًا.\nتقدر تضيفه بعد الإرسال من زر 📎 في طلباتي. هل تريد الإرسال؟")) return;
    }

    // ===== منع الطلب المكرر =====
    const pendingReq = requests.find(r =>
      r.employee_id === currentUser.id && (r.status === "pending" || r.status === "dept_approved")
    );
    if (pendingReq) {
      const submittedAt = new Date(pendingReq.created_at || Date.now());
      const daysSince = Math.floor((Date.now() - submittedAt.getTime()) / 86400000);
      if (daysSince <= 3) {
        const edit = window.confirm(
          "لديك طلب قيد المراجعة بتاريخ " + formatDate(pendingReq.start_date) + "\n" +
          "لا يمكن تقديم طلب جديد.\n\n" +
          "هل تريد تعديل طلبك الحالي؟ (متبقي " + (3 - daysSince) + " يوم للتعديل)"
        );
        if (edit) {
          setEmpEditReq({ ...pendingReq });
          setShowEditRequestModal(true);
        }
      } else {
        alert("لديك طلب إجازة قيد المراجعة. لا يمكن تقديم طلب جديد حتى يتم البت في طلبك.");
      }
      return;
    }

    // ===== التحقق من الرصيد مع مراعاة الرصيد الشهري =====
    const reqDays = Number(newRequest.days);
    const currentBalance = Number(currentUser.balance || 0);
    const monthlyBalance = Number(currentUser.monthly_balance || 0);
    if (currentBalance < reqDays) {
      const projected = currentBalance + monthlyBalance;
      if (projected >= reqDays) {
        const ok = window.confirm(
          "رصيدك الحالي (" + currentBalance + " يوم) أقل من المطلوب (" + reqDays + " يوم).\n" +
          "بعد إضافة رصيدك الشهري (" + monthlyBalance + " يوم) سيصبح " + projected + " يوم وهو كافٍ.\n\n" +
          "هل تريد المتابعة؟"
        );
        if (!ok) return;
      } else {
        return alert(
          "رصيدك الحالي " + currentBalance + " يوم غير كافٍ للطلب (" + reqDays + " يوم).\n" +
          "حتى بعد إضافة الرصيد الشهري (" + monthlyBalance + " يوم) لن يكفي."
        );
      }
    }

    const actualStartDate = getActualStartDate(newRequest.start_date, newRequest.departure_time);
    const requestEndDate = getCalculatedDates(actualStartDate, reqDays).end;
    const requesterDepartmentId = currentUser.department_id || currentUser.dept_id || null;
    const requesterDepartment = departments.find(dept => String(dept.id) === String(requesterDepartmentId));
    const activeDepartmentRequests = requests.filter(req => {
      if (String(req.employee_id) === String(currentUser.id)) return false;
      if (!["pending", "dept_approved", "approved"].includes(req.status) || req.actual_return_date) return false;
      const emp = employees.find(item => String(item.id) === String(req.employee_id));
      if (!requesterDepartmentId || String(emp?.department_id) !== String(requesterDepartmentId)) return false;
      const reqStart = getActualStartDate(req.departure_date || req.start_date, req.departure_time || "actual");
      const reqEnd = getCalculatedDates(reqStart, Number(req.days || 0)).end;
      return reqStart && reqEnd && reqStart <= requestEndDate && actualStartDate <= reqEnd;
    });
    const maxSimultaneous = Number(requesterDepartment?.max_simultaneous_leave || 0);
    if (activeDepartmentRequests.length > 0) {
      const names = activeDepartmentRequests.map(req => employees.find(item => String(item.id) === String(req.employee_id))?.name || req.employee_name).filter(Boolean).slice(0, 4).join("، ");
      const warning = `يوجد تعارض زمني مع إجازات في نفس القسم: ${names}.` + (maxSimultaneous > 0 ? ` الحد المسموح المتزامن للقسم ${maxSimultaneous} موظف.` : "");
      if (!window.confirm(warning + "\n\nهل تريد إرسال الطلب رغم التعارض؟")) return;
    }
    if (maxSimultaneous > 0 && activeDepartmentRequests.length + 1 > maxSimultaneous) {
      if (!window.confirm(`هذا الطلب سيتجاوز الحد المتزامن للقسم (${maxSimultaneous} موظف). هل تريد المتابعة؟`)) return;
    }

    setIsSubmitting(true);

    const { data: insReq, error } = await supabase.from("vacation_requests").insert([{
      employee_id: currentUser.id, employee_name: currentUser.name,
      start_date: actualStartDate,
      departure_date: newRequest.start_date,
      departure_time: newRequest.departure_time,
      days: newRequest.days,
      notes: newRequest.notes, vacation_type_id: newRequest.vacation_type_id, status: "pending",
    }]).select().maybeSingle();
    if (!error) {
      if (newReqFiles.length > 0) {
        if (insReq?.id) {
          const upErrs = await uploadLeaveAttachments(newReqFiles, insReq.id, currentUser.id, currentUser.name);
          if (upErrs.length) alert("تم إرسال الطلب، لكن تعذر رفع بعض المرفقات:\n" + upErrs.join("\n"));
        } else alert("تم إرسال الطلب، لكن تعذر ربط المرفقات. أضفها من زر 📎 في طلباتي.");
        setNewReqFiles([]);
      }
      setNewRequest({ start_date: "", days: 1, notes: "", vacation_type_id: "", departure_time: "actual" });
      setIsSubmitting(false);
      fetchData();
      showSuccess("✅ تم إرسال طلب الإجازة بنجاح!");
      sendEmail(EMAILJS_TEMPLATES.new_request_admin, ADMIN_EMAIL, {
        employee_name: currentUser.name,
        start_date: formatDate(actualStartDate),
        days: newRequest.days,
        notes: newRequest.notes || "لا توجد ملاحظات",
      });
      sendLocalNotification(
        "🔔 طلب إجازة جديد",
        `${currentUser.name} طلب ${newRequest.days} يوم من ${formatDate(actualStartDate)}`
      );
      logAction("create", "vacation_requests", null, null, newRequest);
      return;
    }
    alert("❌ حصل خطأ في إرسال الطلب — حاول تاني");
    setIsSubmitting(false);
  };


  // ========== SUBMIT EXTENSION REQUEST ==========
  const submitExtensionRequest = async () => {
    if (!extensionForm.original_request_id) return alert("اختر الإجازة الأصلية ❌");
    if (!extensionForm.additional_days || extensionForm.additional_days < 0.5) return alert("حدد عدد أيام صحيح");

    const addDays = Number(extensionForm.additional_days);
    const currentBalance = Number(currentUser.balance || 0);

    const originalReq = requests.find(r => r.id === extensionForm.original_request_id);
    if (!originalReq) return alert("الإجازة الأصلية غير موجودة");

    if (currentBalance < addDays) {
      return alert(`رصيدك الحالي ${currentBalance} يوم غير كافٍ للامتداد (${addDays} يوم)`);
    }

    setIsSubmitting(true);

    const { error } = await supabase.from("vacation_requests").insert([{
      employee_id: currentUser.id,
      employee_name: currentUser.name,
      start_date: originalReq.start_date,
      days: addDays,
      notes: `امتداد لإجازة سابقة: ${extensionForm.notes || ""}`,
      vacation_type_id: vacationTypes.find(vt => vt.name === "امتداد")?.id,
      status: "pending",
      is_extension: true,
      original_request_id: extensionForm.original_request_id,
    }]);

    if (!error) {
      setExtensionForm({ original_request_id: "", additional_days: 1, notes: "" });
      setShowExtensionModal(false);
      setIsSubmitting(false);
      fetchData();
      showSuccess("✅ تم إرسال طلب الامتداد بنجاح!");
      sendEmail(EMAILJS_TEMPLATES.new_request_admin, ADMIN_EMAIL, {
        employee_name: currentUser.name,
        start_date: formatDate(originalReq.start_date),
        days: addDays,
        notes: `امتداد - ${extensionForm.notes || "لا توجد ملاحظات"}`,
      });
      sendLocalNotification(
        "🔔 طلب امتداد إجازة جديد",
        `${currentUser.name} طلب امتداد ${addDays} يوم على إجازة سابقة`
      );
      logAction("create", "vacation_requests", null, null, { is_extension: true, original_request_id: extensionForm.original_request_id, days: addDays });
      return;
    }
    alert("❌ حصل خطأ: " + error.message);
    setIsSubmitting(false);
  };

  // ===== Handler: الموظف يعدّل طلبه (خلال 3 أيام) =====
  const handleEmpEditRequest = async () => {
    if (!empEditReq) return alert("لا يوجد طلب محدد");
    if (!empEditReq.id) return alert("خطأ: معرّف الطلب مفقود");
    if (!empEditReq.start_date) return alert("حدد تاريخ البداية");
    if (!empEditReq.days || Number(empEditReq.days) < 0.5) return alert("عدد الأيام يجب أن يكون 0.5 على الأقل");

    // محاولة update أولاً
    const { data: updData, error: updError } = await supabase
      .from("vacation_requests")
      .update({
        start_date: empEditReq.start_date,
        days: Number(empEditReq.days),
        notes: empEditReq.notes || null,
        vacation_type_id: empEditReq.vacation_type_id || null,
        departure_time: empEditReq.departure_time || "actual",
      })
      .eq("id", empEditReq.id)
      .select();

    // لو فشل الـ update بسبب RLS، نحذف ونعيد إنشاء
    if (updError || !updData || updData.length === 0) {
      const { error: delError } = await supabase
        .from("vacation_requests")
        .delete()
        .eq("id", empEditReq.id)
        .eq("employee_id", currentUser.id);

      if (delError) {
        alert("❌ لا يمكن تعديل الطلب. يرجى التواصل مع المدير.\nالخطأ: " + (updError?.message || delError.message));
        return;
      }

      const { error: insError } = await supabase
        .from("vacation_requests")
        .insert([{
          employee_id: currentUser.id,
          employee_name: currentUser.name,
          start_date: empEditReq.start_date,
          departure_date: empEditReq.start_date,
          departure_time: empEditReq.departure_time || "actual",
          days: Number(empEditReq.days),
          notes: empEditReq.notes || null,
          vacation_type_id: empEditReq.vacation_type_id || null,
          status: "pending",
        }]);

      if (insError) {
        alert("❌ خطأ في إعادة إنشاء الطلب: " + insError.message);
        return;
      }
    }

    setShowEditRequestModal(false);
    setEmpEditReq(null);
    await fetchData();
    showSuccess("✅ تم تعديل الطلب بنجاح");
  };

  // ===== Handler: المدير يعدّل الإجازة (أيام + تاريخ + سبب) =====
  const handleManagerEditRequest = async () => {
    if (!mgrEditForm.reason.trim()) return alert("يرجى كتابة سبب التعديل");
    if (Number(mgrEditForm.days) < 0.5) return alert("عدد الأيام يجب أن يكون 0.5 على الأقل");
    if (!mgrEditForm.start_date) return alert("حدد تاريخ البداية");
    const req = requests.find(r => r.id === mgrEditForm.id);
    if (!req) return;
    const ok = await applyRequestEdit(req, {
      start_date: mgrEditForm.start_date,
      days: Number(mgrEditForm.days),
      reason: mgrEditForm.reason,
    });
    if (!ok) return;
    await logAction("manager_edit", "vacation_requests", mgrEditForm.id, req, { newDays: mgrEditForm.days, newStart: mgrEditForm.start_date, reason: mgrEditForm.reason });
    setShowManagerEditModal(false);
    setMgrEditForm({ id:"", empName:"", days:1, start_date:"", reason:"", oldDays:1 });
    await fetchData();
    showSuccess("✅ تم تعديل الإجازة بنجاح");
  };

  // ========== تغيير حالة الموظف يدوياً ==========
  const handleManualStatusChange = async () => {
    if (!statusChangeEmp) return;
    const emp = statusChangeEmp;

    if (statusChangeForm.status === "إجازة") {
      // التحقق من الرصيد
      const days = Number(statusChangeForm.days);
      const selectedVacationType = vacationTypes.find(vt => String(vt.id) === String(statusChangeForm.vacation_type_id));
      const isRestDay = isRestVacationType(selectedVacationType);
      const isMissionDay = isMissionVacationType(selectedVacationType);
      const isNoDeduct = typeNoDeduct(selectedVacationType);
      if (!isNoDeduct && days > 0 && Number(emp.balance) < days) {
        if (!window.confirm(`رصيد ${emp.name} (${emp.balance} يوم) أقل من المطلوب (${days} يوم).\nهل تريد المتابعة؟`)) return;
      }
      {
        const qMsg = typeQuotaMessage(selectedVacationType, emp, requests, statusChangeForm.start_date || getLocalISODate(), days);
        if (qMsg && !window.confirm(qMsg + "\n\n(للعلم، تقدر تكمل) هل تريد المتابعة؟")) return;
      }
      const effectiveStart = statusChangeForm.start_date || new Date().toISOString().split("T")[0];
      const todayStr = new Date().toISOString().split("T")[0];
      const manualPayload: any = isMissionDay
        ? {
            // «مأمورية»: لا تخصم رصيد ولا تغيّر حالة الموظف ولا تواريخه.
            status: emp.status || "عمل",
            leave_start_date: emp.leave_start_date || null,
            return_date: emp.return_date || null,
          }
        : isRestDay
        ? {
            ...(days > 0 ? { balance: Number(emp.balance) - days } : {}),
            status: emp.status || "عمل",
            leave_start_date: emp.leave_start_date || null,
            return_date: emp.return_date || null,
          }
        : {
            leave_start_date: effectiveStart,
            return_date: statusChangeForm.start_date && days > 0 ? getCalculatedDates(effectiveStart, days).back : null,
            ...(days > 0 && !isNoDeduct ? { balance: Number(emp.balance) - days } : {}),
          };
      // الإجازة العادية تصبح إجازة عند بدايتها؛ «راحة» و«مأمورية» لا يغيّران الحالة أبدًا.
      if (!isRestDay && !isMissionDay && todayStr >= effectiveStart) manualPayload.status = "إجازة";
      await supabase.from("employees").update(manualPayload).eq("id", emp.id);
      // إضافة سجل إجازة لو كانت فيه بيانات
      if (statusChangeForm.start_date && statusChangeForm.vacation_type_id) {
        await supabase.from("vacation_requests").insert([{
          employee_id: emp.id,
          employee_name: emp.name,
          start_date: effectiveStart,
          effective_start_date: effectiveStart,
          days,
          notes: statusChangeForm.notes || "تم تغيير الحالة يدوياً",
          vacation_type_id: statusChangeForm.vacation_type_id,
          status: "approved",
          owner_approved_by: currentUser?.name,
          owner_approved_at: new Date().toISOString(),
        }]);
      }
      await logAction("manual_status", "employees", emp.id, { status: emp.status }, { status: (isRestDay || isMissionDay) ? (emp.status || "عمل") : "إجازة", rest_day: isRestDay, mission_day: isMissionDay, deducted_days: isRestDay ? days : 0 });
      showSuccess(isMissionDay ? `✅ تم تسجيل مأمورية ${emp.name} من غير خصم من الرصيد، والحالة تظل عمل` : isRestDay ? `✅ تم تسجيل راحة ${emp.name} وخصم ${days} يوم من الرصيد، والحالة تظل عمل` : `✅ تم تغيير حالة ${emp.name} إلى إجازة`);
    } else {
      // تغيير إلى عمل (عودة مباشرة) — لازم يتزامن مع سجل الإجازات الفعلية لو موجود طلب مفتوح
      const todayISO = new Date().toISOString().split("T")[0];
      const openRequest = requests.find(r => String(r.employee_id) === String(emp.id) && r.status === "approved" && !r.actual_return_date && !isRestVacationRequest(r, vacationTypes) && !isMissionVacationRequest(r, vacationTypes));
      await supabase.from("employees").update({
        status: "عمل", leave_start_date: null,
        return_date: todayISO,
      }).eq("id", emp.id);
      if (openRequest) {
        const backDate = getCalculatedDates(openRequest.start_date, openRequest.days).back;
        const latenessDays = backDate && todayISO > backDate
          ? Math.ceil((new Date(todayISO).getTime() - new Date(backDate).getTime()) / 86400000)
          : 0;
        await supabase.from("vacation_requests").update({
          actual_return_date: todayISO,
          lateness_days: latenessDays,
        }).eq("id", openRequest.id);
      }
      await logAction("manual_status", "employees", emp.id, { status: emp.status }, { status: "عمل" });
      showSuccess(`✅ تم تغيير حالة ${emp.name} إلى عمل` + (openRequest ? "\nتم تحديث سجل الإجازة الفعلية تلقائيًا" : ""));
    }
    setShowStatusModal(false);
    setStatusChangeEmp(null);
    setStatusChangeForm({ status: "إجازة", start_date: "", days: 1, notes: "", vacation_type_id: "" });
    await fetchData();
  };

  // ========== DIRECT VACATION (إجازة مباشرة) ==========
  const handleDirectVacation = async () => {
    if (!requirePermission("requests", "can_approve")) return;
    if (!directVacForm.employee_id) return alert("اختر الموظف ❌");
    if (!directVacForm.start_date) return alert("حدد تاريخ البداية ❌");
    if (!directVacForm.vacation_type_id) return alert("اختر نوع الإجازة ❌");

    const days = Number(directVacForm.days);
    if (!Number.isFinite(days) || days < 0.5) return alert("عدد أيام الإجازة يجب أن يكون 0.5 يوم على الأقل ❌");

    const emp = employees.find(e => String(e.id) === String(directVacForm.employee_id));
    if (!emp) return alert("تعذر العثور على الموظف المحدد ❌");

    const effectiveStart = String(directVacForm.start_date).slice(0, 10);
    const todayStr = getLocalISODate();
    const { back } = getCalculatedDates(effectiveStart, days);
    if (!back) return alert("تعذر حساب تاريخ العودة؛ راجع تاريخ البداية وعدد الأيام ❌");
    const selectedVacationType = vacationTypes.find(vt => String(vt.id) === String(directVacForm.vacation_type_id));
    const isRestDay = isRestVacationType(selectedVacationType);
    const isMissionDay = isMissionVacationType(selectedVacationType);
    const isNoDeduct = typeNoDeduct(selectedVacationType);

    // منع إنشاء إجازة مباشرة متداخلة للموظف نفسه.
    const sameEmployeeOverlap = (isRestDay || isMissionDay) ? [] : requests.filter(req => {
      if (String(req.employee_id) !== String(emp.id) || req.actual_return_date) return false;
      if (!["pending", "dept_approved", "approved"].includes(req.status)) return false;
      const reqStart = req.effective_start_date || req.start_date;
      const reqBack = getCalculatedDates(reqStart, Number(req.days || 0)).back;
      return reqStart && reqBack && reqStart <= back && effectiveStart < reqBack;
    });
    if (sameEmployeeOverlap.length > 0) {
      const existing = sameEmployeeOverlap[0];
      if (!window.confirm(`لدى الموظف إجازة أخرى متداخلة تبدأ ${formatDate(existing.effective_start_date || existing.start_date)}. هل تريد المتابعة؟`)) return;
    }

    // تحذير الرصيد قبل الخصم؛ لا يتم الخصم بصمت إذا كان الرصيد غير كافٍ.
    const currentBalance = Number(emp.balance || 0);
    const exactDuplicate = requests.find(req => String(req.employee_id) === String(emp.id)
      && ["pending", "dept_approved", "approved"].includes(req.status)
      && !req.actual_return_date
      && String(req.effective_start_date || req.start_date).slice(0, 10) === effectiveStart
      && Number(req.days || 0) === days
      && String(req.vacation_type_id || "") === String(directVacForm.vacation_type_id || ""));
    if (exactDuplicate) return alert("هذه الإجازة موجودة بالفعل لهذا الموظف بنفس التاريخ والمدة والنوع، ولن يتم تكرارها ❌");
    if (!isNoDeduct && currentBalance < days) {
      const proceed = window.confirm(`رصيد الموظف ${currentBalance} يوم، بينما الإجازة ${days} يوم. سيصبح الرصيد ${currentBalance - days} يوم. هل تريد المتابعة؟`);
      if (!proceed) return;
    }

    {
      const qMsg = typeQuotaMessage(selectedVacationType, emp, requests, effectiveStart, days);
      if (qMsg && !window.confirm(qMsg + "\n\n(للعلم، تقدر تكمل) هل تريد المتابعة؟")) return;
      if (selectedVacationType?.requires_attachment && directFiles.length === 0 && !window.confirm("نوع «" + selectedVacationType.name + "» مطلوب له مستند ولم تختر مرفقًا.\nتقدر تضيفه بعد الحفظ من زر 📎. هل تريد المتابعة؟")) return;
    }
    const dept = departments.find(d => String(d.id) === String(emp.department_id));
    const departmentOverlap = (isRestDay || isMissionDay) ? [] : requests.filter(req => {
      if (String(req.employee_id) === String(emp.id) || req.actual_return_date) return false;
      if (!["pending", "dept_approved", "approved"].includes(req.status)) return false;
      const otherEmp = employees.find(item => String(item.id) === String(req.employee_id));
      if (!dept || String(otherEmp?.department_id) !== String(emp.department_id)) return false;
      const reqStart = req.effective_start_date || req.start_date;
      const reqBack = getCalculatedDates(reqStart, Number(req.days || 0)).back;
      return reqStart && reqBack && reqStart <= back && effectiveStart < reqBack;
    });
    const maxSimultaneous = Number(dept?.max_simultaneous_leave || 0);
    if (departmentOverlap.length > 0 && !window.confirm(`يوجد ${departmentOverlap.length} موظف في إجازة متداخلة داخل نفس القسم. هل تريد المتابعة؟`)) return;
    if (maxSimultaneous > 0 && departmentOverlap.length + 1 > maxSimultaneous && !window.confirm(`هذا القرار سيتجاوز الحد المتزامن للقسم (${maxSimultaneous}). هل تريد المتابعة؟`)) return;

    if (directVacationSubmittingRef.current) return alert("جاري حفظ الإجازة المباشرة، انتظر لحظة...");
    directVacationSubmittingRef.current = true;
    setIsSubmitting(true);
    const approvedAt = new Date().toISOString();
    const { data: insDirect, error: reqErr } = await supabase.from("vacation_requests").insert([{
      employee_id: emp.id,
      employee_name: emp.name,
      start_date: effectiveStart,
      departure_date: effectiveStart,
      departure_time: "actual",
      effective_start_date: effectiveStart,
      days,
      notes: directVacForm.notes || "إجازة مضافة مباشرة من الإدارة",
      vacation_type_id: directVacForm.vacation_type_id,
      status: "approved",
      owner_approved_by: currentUser?.name || "الإدارة",
      owner_approved_at: approvedAt,
      direct_vacation_key: `${emp.id}|${effectiveStart}|${days}|${directVacForm.vacation_type_id}`,
    }]).select().maybeSingle();
    if (reqErr) {
      setIsSubmitting(false);
      directVacationSubmittingRef.current = false;
      alert("تعذر حفظ الإجازة المباشرة: " + reqErr.message);
      return;
    }

    // «راحة» تخصم الرصيد فقط؛ لا تغيّر حالة الموظف ولا تاريخ العودة ولا عداد أيام العمل.
    // «مأمورية» لا تخصم رصيدًا ولا تغيّر حالة الموظف ولا تاريخه إطلاقًا.
    const isCurrentlyOnLeave = !isRestDay && !isMissionDay && todayStr >= effectiveStart && todayStr < back;
    const directPayload: any = isMissionDay
      ? {
          status: emp.status || "عمل",
          leave_start_date: emp.leave_start_date || null,
          return_date: emp.return_date || null,
        }
      : isRestDay
      ? {
          balance: currentBalance - days,
          status: emp.status || "عمل",
          leave_start_date: emp.leave_start_date || null,
          return_date: emp.return_date || null,
        }
      : {
          balance: isNoDeduct ? currentBalance : currentBalance - days,
          status: isCurrentlyOnLeave ? "إجازة" : "عمل",
          leave_start_date: isCurrentlyOnLeave || todayStr < effectiveStart ? effectiveStart : null,
          return_date: back,
        };
    const { error: empErr } = await supabase.from("employees").update(directPayload).eq("id", emp.id);
    if (empErr) {
      // لا نترك طلبًا مقبولًا بلا تحديث للموظف؛ نحاول حذف الطلب الذي أُنشئ في نفس العملية.
      await supabase.from("vacation_requests").delete().eq("employee_id", emp.id).eq("start_date", effectiveStart).eq("status", "approved").eq("owner_approved_at", approvedAt);
      setIsSubmitting(false);
      directVacationSubmittingRef.current = false;
      alert("تعذر تحديث بيانات الموظف، وتم التراجع عن الإجازة المباشرة: " + empErr.message);
      return;
    }

    if (!isNoDeduct) {
      const { error: balanceLogError } = await supabase.from("balance_updates").insert([{
        employee_id: emp.id,
        amount: -days,
        update_date: todayStr,
        description: `خصم إجازة مباشرة: ${days} يوم — الرصيد: ${currentBalance} → ${currentBalance - days}`,
      }]);
      if (balanceLogError) console.warn("تعذر تسجيل حركة خصم الإجازة المباشرة:", balanceLogError.message);
    }
    await logAction("direct_vacation", "vacation_requests", null, null, { employee_id: emp.id, employee: emp.name, days, start_date: effectiveStart, return_date: back, status: directPayload.status, balance_before: currentBalance, balance_after: isMissionDay ? currentBalance : currentBalance - days });
    await sendExternalNotification("direct_vacation_created", { employee_name: emp.name, phone: emp.phone || null, email: emp.email || null, days, start_date: effectiveStart, return_date: back, status: directPayload.status });
    if (emp.email && notificationPrefs.email_enabled) {
      await sendEmail(EMAILJS_TEMPLATES.approved, emp.email, { employee_name: emp.name, decision: "approved", start_date: formatDate(effectiveStart), days, back_date: formatDate(back), admin_notes: directVacForm.notes || "إجازة مباشرة من الإدارة" });
    }
    setShowDirectVacModal(false);
    setDirectVacForm({ employee_id: "", days: 1, start_date: "", notes: "", vacation_type_id: "" });
    setEmpSearchDirect("");
    setIsSubmitting(false);
    directVacationSubmittingRef.current = false;
    if (directFiles.length > 0) {
      if (insDirect?.id) {
        const upErrs = await uploadLeaveAttachments(directFiles, insDirect.id, emp.id, currentUser?.name || "الإدارة");
        if (upErrs.length) alert("تم حفظ الإجازة، لكن تعذر رفع بعض المرفقات:\n" + upErrs.join("\n"));
      } else alert("تم حفظ الإجازة، لكن تعذر ربط المرفقات تلقائيًا. افتح الإجازة وأضفها من زر 📎.");
      setDirectFiles([]);
    }
    await fetchData();
    alert(isMissionDay
      ? `✅ تم تسجيل مأمورية ${emp.name} بنجاح!\nمن غير خصم من الرصيد، وحالة الموظف تظل عمل.`
      : isRestDay
      ? `✅ تم تسجيل راحة ${emp.name} بنجاح!\nتم خصم ${days} يوم من الرصيد، وحالة الموظف تظل عمل.`
      : `✅ تمت إضافة إجازة ${emp.name} بنجاح!\nتاريخ العودة: ${formatDate(back)}`);
  };

  // ========== DEPARTMENT OPERATIONS ==========
  const handleAddDepartment = async () => {
    if (!requirePermission("departments", "can_create")) return;
    if (!newDept.name) return alert("أدخل اسم القسم");
    const deptToInsert = { ...newDept, name:newDept.name.trim(), branch_id:newDept.branch_id || null };
    const { error } = await supabase.from("departments").insert([deptToInsert]);
    if (error) {
      alert("❌ حصل خطأ: " + error.message);
      return;
    }
    setShowAddDept(false);
    setNewDept({ name: "", description: "", branch_id: "" });
    fetchData();
    await logAction("create", "departments", null, null, deptToInsert);
    showSuccess("تم إضافة القسم ✅");
  };

  const detachDepartmentRelations = async (departmentId: string) => {
    const employeeUpdate = await supabase.from("employees").update({ department_id: null }).eq("department_id", departmentId);
    if (employeeUpdate.error) throw employeeUpdate.error;

    const managersResult = await supabase.from("department_managers").select("id, department_id, department_ids");
    if (managersResult.error) throw managersResult.error;
    for (const manager of managersResult.data || []) {
      let ids: string[] = [];
      try {
        const raw = manager.department_ids;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        ids = Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        ids = [];
      }
      if (ids.length === 0 && manager.department_id) ids = [String(manager.department_id)];
      if (!ids.includes(String(departmentId))) continue;
      const remaining = ids.filter(id => id !== String(departmentId));
      const managerUpdate = await supabase.from("department_managers").update({
        department_id: remaining[0] || null,
        department_ids: JSON.stringify(remaining),
      }).eq("id", manager.id);
      if (managerUpdate.error) throw managerUpdate.error;
    }
  };

  const deleteDepartment = async (id: string) => {
    if (!window.confirm("حذف القسم؟ سيتم فك ربط موظفيه ومديريه أولًا.")) return;
    try {
      await detachDepartmentRelations(String(id));
      const deleted = await supabase.from("departments").delete().eq("id", id);
      if (deleted.error) throw deleted.error;
      await logAction("delete", "departments", id);
      setSelectedDeptIds(prev => prev.filter(x => x !== String(id)));
      await fetchData();
      showSuccess("تم حذف القسم ✅");
    } catch (error: any) {
      alert("تعذر حذف القسم: " + (error?.message || "تحقق من صلاحيات Supabase والعلاقات المرتبطة"));
    }
  };

  const deleteSelectedDepartments = async () => {
    if (!requirePermission("departments", "can_delete")) return;
    const ids: string[] = Array.from(new Set(selectedDeptIds.map(String))).filter(Boolean) as string[];
    if (ids.length === 0) return;
    if (!window.confirm(`حذف ${ids.length} أقسام؟ سيتم فك ارتباط الموظفين والمديرين أولًا.`)) return;
    try {
      for (const id of ids) await detachDepartmentRelations(id);
      const deleted = await supabase.from("departments").delete().in("id", ids);
      if (deleted.error) throw deleted.error;
      await Promise.all(ids.map(id => logAction("delete", "departments", id)));
      setSelectedDeptIds([]);
      await fetchData();
      showSuccess("تم حذف الأقسام المحددة ✅");
    } catch (error: any) {
      alert("تعذر حذف الأقسام: " + (error?.message || "تحقق من صلاحيات Supabase والعلاقات المرتبطة"));
    }
  };

  // ========== HOLIDAY OPERATIONS ==========
  const handleAddHoliday = async () => {
    if (!newHoliday.name || !newHoliday.date) return alert("أدخل بيانات العطلة");
    const { error } = await supabase.from("public_holidays").insert([newHoliday]);
    if (!error) {
      setShowAddHoliday(false);
      setNewHoliday({ name: "", date: "", is_recurring: false });
      fetchData();
      await logAction("create", "public_holidays", null, null, newHoliday);
      showSuccess("تم إضافة العطلة ✅");
    }
  };

  const deleteHoliday = async (id: string) => {
    if (window.confirm("حذف العطلة؟")) {
      await supabase.from("public_holidays").delete().eq("id", id);
      fetchData();
      await logAction("delete", "public_holidays", id);
    }
  };

  // ========== CALENDAR RENDER ==========
  const moveCalendarRequest = async (requestId: string, newStartDate: string) => {
    if (!requirePermission("calendar", "can_edit")) return;
    const req = requests.find(r => String(r.id) === String(requestId));
    if (!req || req.start_date === newStartDate) return;
    if (!window.confirm(`نقل إجازة ${req.employee_name || "الموظف"} إلى ${formatDate(newStartDate)}؟`)) return;
    const oldData = { ...req };
    const { error } = await supabase.from("vacation_requests").update({ start_date:newStartDate, effective_start_date:newStartDate }).eq("id", requestId);
    if (error) return alert("تعذر نقل الإجازة: " + error.message);
    // مزامنة بيانات الموظف (تاريخ البداية والعودة) لو الإجازة دي هي الحالية
    try {
      const movedEmp = employees.find(e => String(e.id) === String(req.employee_id));
      const oldStart = req.effective_start_date || req.start_date;
      if (movedEmp && movedEmp.leave_start_date === oldStart) {
        const { back: newBack } = getCalculatedDates(newStartDate, req.days);
        await supabase.from("employees").update({ leave_start_date: newStartDate, return_date: newBack }).eq("id", movedEmp.id);
      }
    } catch (syncErr) { console.warn("calendar sync", syncErr); }
    await logAction("calendar_move", "vacation_requests", requestId, oldData, { start_date:newStartDate, effective_start_date:newStartDate });
    fetchData();
  };
  const renderCalendar = () => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();
    const dayNames = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
    const days = [];
    for (let i = 0; i < startingDayOfWeek; i++) days.push(<div key={`e-${i}`} className="p-2"></div>);
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      const dayRequests = requests.filter(r => {
        if (r.status !== "approved") return false;
        const { back } = getCalculatedDates(r.start_date, r.days);
        return r.start_date <= dateStr && back > dateStr;
      });
      const isHoliday = publicHolidays.some(h => h.date === dateStr);
      const isToday = dateStr === new Date().toISOString().split('T')[0];
      days.push(
        <div key={day} onClick={() => dayRequests.length > 0 && setSelectedCalendarDay(dateStr)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const requestId = e.dataTransfer.getData("text/vacation-request"); if (requestId) moveCalendarRequest(requestId, dateStr); }}
          className={`p-2 border rounded-lg min-h-[70px] text-sm ${isToday ? 'bg-indigo-50 border-indigo-300 font-bold' : 'border-slate-100'} ${isHoliday ? 'bg-red-50' : ''} ${dayRequests.length > 0 ? 'cursor-pointer hover:shadow-md transition-shadow' : ''}`} title="يمكن سحب إجازة معتمدة إلى هذا التاريخ">
          <div className={`text-xs mb-1 ${isToday ? 'text-indigo-600' : ''}`}>{day}</div>
          {dayRequests.length > 0 && (
            <div className="space-y-0.5">
              {dayRequests.slice(0, 2).map((req, idx) => {
                const vacType = vacationTypes.find(vt => vt.id === req.vacation_type_id);
                return (<div key={idx} draggable={isOwner || hasPermission("calendar", "can_edit")} onDragStart={(e) => e.dataTransfer.setData("text/vacation-request", String(req.id))} className="text-[9px] px-1 py-0.5 rounded truncate" style={{ backgroundColor: vacType?.color+'30', color: vacType?.color, cursor:(isOwner || hasPermission("calendar", "can_edit")) ? "grab" : "default" }} title="اسحب لتغيير تاريخ بداية الإجازة">{req.employee_name.split(' ')[0]}</div>);
              })}
              {dayRequests.length > 2 && <div className="text-[9px] text-slate-400">+{dayRequests.length - 2}</div>}
            </div>
          )}
          {isHoliday && <div className="text-[9px] text-red-600 font-bold">عطلة</div>}
        </div>
      );
    }
    return (
      <div style={{ width:"100%", boxSizing:"border-box" }} className="bg-white p-6 rounded-[2rem] shadow-sm border">
        <div className="flex items-center justify-between mb-4">
          <button onClick={() => setCurrentMonth(new Date(year, month-1))} className="p-2 hover:bg-slate-100 rounded-xl">❯</button>
          <h3 className="text-lg font-black">{currentMonth.toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' })}</h3>
          <button onClick={() => setCurrentMonth(new Date(year, month+1))} className="p-2 hover:bg-slate-100 rounded-xl">❮</button>
        </div>
        <div className="grid grid-cols-7 gap-1 mb-2">
          {dayNames.map(n => <div key={n} className="text-center font-bold text-xs text-slate-600 p-1">{n}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">{days}</div>
        <div className="mt-4 flex gap-3 text-xs flex-wrap">
          {vacationTypes.map(vt => (
            <div key={vt.id} className="flex items-center gap-1">
              <div className="w-3 h-3 rounded" style={{ backgroundColor: vt.color }}></div>
              <span>{vt.name}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // ========== ROLE HELPERS ==========
  const isOwner   = currentUser?.role === "owner" || currentUser?.role === "admin";
  const isAdmin   = currentUser?.role === "admin";
  const isDeptMgr = currentUser?.role === "dept_manager";
  const myDeptId  = currentUser?.dept_id ?? null;
  // Support multiple departments for a manager
  const myDeptIds: string[] = currentUser?.dept_ids
    ? currentUser.dept_ids.map(String)
    : (myDeptId ? [String(myDeptId)] : []);
  const hasPermission = (permissionKey: string, action: string = "can_view") => {
    if (isOwner) return true;
    const row = currentPermissions.find(item => item.permission_key === permissionKey);
    return Boolean(row?.[action]);
  };
  const requirePermission = (permissionKey: string, action: string) => {
    if (hasPermission(permissionKey, action)) return true;
    alert("ليس لديك صلاحية لتنفيذ هذا الإجراء");
    return false;
  };

  // Owner يرى الكل — مدير القسم يرى أقسامه
  // النطاق الكامل (نشط + مؤرشف) — للسجلات والطلبات حتى تبقى بيانات المؤرشف محفوظة
  const scopedEmployeesAll = isDeptMgr
    ? employees.filter(e => myDeptIds.includes(String(e.department_id)))
    : employees;
  // النطاق النشط فقط — للقوائم والخطة والعدادات والتنبيهات
  const scopedEmployees = scopedEmployeesAll.filter(e => !e.archived);
  const scopedRequests = isDeptMgr
    ? requests.filter(r => scopedEmployeesAll.some(e => e.id === r.employee_id))
    : requests;
  // طلبات النشطين فقط — للوحة المتابعة وتنبيهات العودة
  const activeScopedRequests = (() => { const ids = new Set(scopedEmployees.map(e => String(e.id))); return scopedRequests.filter(r => ids.has(String(r.employee_id))); })();
  // المؤرشفون ضمن النطاق — لشاشة الأرشيف
  const scopedArchivedEmployees = scopedEmployeesAll.filter(e => !!e.archived);

  // قائمة المناصب المتاحة (من الموظفين ضمن النطاق الحالي)
  const distinctPositions = useMemo(() => {
    const set = new Set<string>();
    scopedEmployees.forEach(emp => { if (emp.position && emp.position.trim()) set.add(emp.position.trim()); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar")).map(p => ({ id: p, name: p }));
  }, [scopedEmployees]);

  // الأقسام المتاحة للفلترة بناءً على المنصب/المناصب المحددة - اختيار المنصب يحدد الأقسام الظاهرة
  const departmentOptionsForFilter = useMemo(() => {
    if (employeePositionFilters.length === 0) return departments;
    const deptIds = new Set(
      scopedEmployees
        .filter(emp => employeePositionFilters.includes((emp.position || "").trim()))
        .map(emp => String(emp.department_id || ""))
    );
    return departments.filter((d: any) => deptIds.has(String(d.id)));
  }, [departments, scopedEmployees, employeePositionFilters]);

  // ========== FILTERED DATA ==========
  const filteredEmployees = useMemo(() => {
    let result = scopedEmployees.filter(emp => {
      const matchSearch = emp.name.includes(empSearch) || emp.code.includes(empSearch) || (emp.position||"").includes(empSearch) || (emp.residence||"").includes(empSearch) || (emp.phone||"").includes(empSearch);
      const matchDept = employeeDepartmentFilters.length === 0 || employeeDepartmentFilters.includes(String(emp.department_id || ""));
      const matchPosition = employeePositionFilters.length === 0 || employeePositionFilters.includes((emp.position || "").trim());
      const matchBranch = branchFilter === "all" || (branchFilter === "none" ? !emp.branch_id : String(emp.branch_id || "") === String(branchFilter));
      // الحالة تُقرأ مباشرة من قاعدة البيانات
      const empStatus = emp.status === "إجازة" ? "إجازة" : "عمل";
      const matchStatus = empStatusFilter === "all" || empStatus === empStatusFilter;
      const matchHireFrom = !empHireFrom || (emp.hire_date && emp.hire_date >= empHireFrom);
      const matchHireTo = !empHireTo || (emp.hire_date && emp.hire_date <= empHireTo);
      return matchSearch && matchDept && matchPosition && matchBranch && matchStatus && matchHireFrom && matchHireTo;
    });
    // فرز حسب العمود المحدد
    if (empSortField) {
      result = [...result].sort((a, b) => {
        let va: any, vb: any;
        if (empSortField === "balance")      { va = Number(a.balance ?? 0);      vb = Number(b.balance ?? 0); }
        else if (empSortField === "monthly") { va = Number(a.monthly_balance ?? 0); vb = Number(b.monthly_balance ?? 0); }
        else if (empSortField === "workedDays") {
          va = calculateCurrentPeriodDays(a, requests, vacationTypes);
          vb = calculateCurrentPeriodDays(b, requests, vacationTypes);
        }
        else if (empSortField === "leaveDays") {
          va = calculateCurrentLeaveDays(a, requests, vacationTypes);
          vb = calculateCurrentLeaveDays(b, requests, vacationTypes);
        }
        else if (empSortField === "name")     { va = (a.name||"").toLowerCase();   vb = (b.name||"").toLowerCase(); }
        else if (empSortField === "code")     { va = (a.code||"");                 vb = (b.code||""); }
        else if (empSortField === "position") { va = (a.position||"").toLowerCase(); vb = (b.position||"").toLowerCase(); }
        else if (empSortField === "residence") { va = (a.residence||"").toLowerCase(); vb = (b.residence||"").toLowerCase(); }
        else if (empSortField === "phone") { va = a.phone||""; vb = b.phone||""; }
        else if (empSortField === "dept")     {
          const da = departments.find((d:any)=>d.id===a.department_id);
          const db = departments.find((d:any)=>d.id===b.department_id);
          va = (da?.name||"").toLowerCase(); vb = (db?.name||"").toLowerCase();
        }
        else if (empSortField === "status")   { va = getEmployeeStatus(a); vb = getEmployeeStatus(b); }
        else if (empSortField === "hire")     { va = a.hire_date||""; vb = b.hire_date||""; }
        else                                  { va = 0; vb = 0; }
        if (typeof va === "number") return empSortDir === "desc" ? vb - va : va - vb;
        return empSortDir === "desc" ? vb.localeCompare(va, "ar") : va.localeCompare(vb, "ar");
      });
    }
    return result;
  }, [scopedEmployees, empSearch, employeeDepartmentFilters, employeePositionFilters, branchFilter, empStatusFilter, empHireFrom, empHireTo, empSortField, empSortDir, requests]);

  const filteredRequests = useMemo(() => {
    return scopedRequests.filter(req => {
      const searchTerm = (vacSearch || reqSearch).trim();
      const emp = employees.find(e => e.id === req.employee_id);
      const matchSearch = !searchTerm ||
        req.employee_name?.includes(searchTerm) ||
        req.notes?.includes(searchTerm) ||
        (emp?.code || "").includes(searchTerm);
      const matchType = vacationTypeFilter === "all" || req.vacation_type_id === vacationTypeFilter;
      const matchStatus = statusFilter === "all" || req.status === statusFilter;
      const matchDept = requestDepartmentFilters.length === 0 || requestDepartmentFilters.includes(String(emp?.department_id || ""));
      const matchDateFrom = !reqDateFrom || req.start_date >= reqDateFrom;
      const matchDateTo = !reqDateTo || req.start_date <= reqDateTo;
      return matchSearch && matchType && matchStatus && matchDept && matchDateFrom && matchDateTo;
    }).sort((a, b) => {
      // ترتيب صفحة الطلبات
      if (reqSortField) {
        let va: any = "", vb: any = "";
        if (reqSortField === "name")    { va = a.employee_name || ""; vb = b.employee_name || ""; }
        else if (reqSortField === "type")   { va = a.vacation_type_id || ""; vb = b.vacation_type_id || ""; }
        else if (reqSortField === "start")  { va = a.start_date || ""; vb = b.start_date || ""; }
        else if (reqSortField === "days")   { va = Number(a.days || 0); vb = Number(b.days || 0); }
        else if (reqSortField === "status") { va = a.status || ""; vb = b.status || ""; }
        else if (reqSortField === "dept")   {
          const da = employees.find(e => e.id === a.employee_id);
          const db = employees.find(e => e.id === b.employee_id);
          va = da?.department_id || ""; vb = db?.department_id || "";
        }
        else if (reqSortField === "workdays") {
          const ea = employees.find(e => e.id === a.employee_id);
          const eb = employees.find(e => e.id === b.employee_id);
          va = getWorkDaysBeforeLeave(ea, a.effective_start_date || a.start_date, scopedRequests, vacationTypes, a.id);
          vb = getWorkDaysBeforeLeave(eb, b.effective_start_date || b.start_date, scopedRequests, vacationTypes, b.id);
        }
        if (typeof va === "number") return reqSortDir === "desc" ? vb - va : va - vb;
        return reqSortDir === "desc" ? vb.localeCompare(va, "ar") : va.localeCompare(vb, "ar");
      }
      // ترتيب سجل الإجازات
      if (histSortField) {
        let va: any = "", vb: any = "";
        if (histSortField === "name")    { va = a.employee_name || ""; vb = b.employee_name || ""; }
        else if (histSortField === "type")   { va = a.vacation_type_id || ""; vb = b.vacation_type_id || ""; }
        else if (histSortField === "start")  { va = a.start_date || ""; vb = b.start_date || ""; }
        else if (histSortField === "days")   { va = Number(a.days || 0); vb = Number(b.days || 0); }
        else if (histSortField === "status") { va = a.status || ""; vb = b.status || ""; }
        else if (histSortField === "workdays") {
          const ea = employees.find(e => e.id === a.employee_id);
          const eb = employees.find(e => e.id === b.employee_id);
          va = getWorkDaysBeforeLeave(ea, a.effective_start_date || a.start_date, scopedRequests, vacationTypes, a.id);
          vb = getWorkDaysBeforeLeave(eb, b.effective_start_date || b.start_date, scopedRequests, vacationTypes, b.id);
        }
        if (typeof va === "number") return histSortDir === "desc" ? vb - va : va - vb;
        return histSortDir === "desc" ? vb.localeCompare(va, "ar") : va.localeCompare(vb, "ar");
      }
      return 0;
    });
  }, [scopedRequests, vacSearch, reqSearch, vacationTypeFilter, statusFilter, requestDepartmentFilters, reqDateFrom, reqDateTo, employees, reqSortField, reqSortDir, histSortField, histSortDir, publicHolidays, vacationTypes]);

  const toggleRequestSelection = (id: string) => {
    setSelectedRequestIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  const selectAllRequests = (rows: any[]) => {
    const ids = rows.map(r => String(r.id));
    setSelectedRequestIds(prev => ids.every(id => prev.includes(id)) ? prev.filter(id => !ids.includes(id)) : Array.from(new Set([...prev, ...ids])));
  };
  const openSelectedRequestsPrint = () => {
    const approved = filteredRequests.filter(r => selectedRequestIds.includes(String(r.id)) && r.status === "approved");
    if (approved.length === 0) return alert("حدد طلبًا مقبولًا واحدًا على الأقل للطباعة");
    // نفس القالب الرسمي المستخدم في "الإجازات الفعلية" (بيان اجازات يومي) — طباعة مباشرة بضغطة واحدة.
    const rows = approved.map(r => {
      const emp = employees.find(e => String(e.id) === String(r.employee_id));
      const effectiveStart = r.effective_start_date || r.start_date;
      const { end } = getCalculatedDates(effectiveStart, Number(r.days || 0));
      const vacType = vacationTypes.find(vt => String(vt.id) === String(r.vacation_type_id));
      return { emp, lastReq: r, end, vacType };
    });
    printHTMLContent(buildLinahTemplateHTML(rows));
  };

  const toggleEmployeeSelection = (id: string) => {
    setSelectedEmployeeIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };
  const selectAllEmployees = () => {
    const ids = filteredEmployees.map(emp => String(emp.id));
    setSelectedEmployeeIds(prev => ids.length > 0 && ids.every(id => prev.includes(id))
      ? prev.filter(id => !ids.includes(id))
      : Array.from(new Set([...prev, ...ids])));
  };
  const exportSelectedEmployees = () => {
    const selected = filteredEmployees.filter(emp => selectedEmployeeIds.includes(String(emp.id)));
    if (selected.length === 0) return alert("حدد موظفًا واحدًا على الأقل للتصدير");
    exportToExcel(selected, "الموظفون_المحددون");
  };

  // ==================== VERSIONED SUPABASE BACKUP ====================
  const BACKUP_TABLES = ["employees", "vacation_requests", "vacation_types", "departments", "branches", "public_holidays", "attendance_records", "seasonal_login_events", "seasonal_login_event_images", "work_time_categories", "balance_updates", "vacation_signatures", "employee_substitutes", "leave_plan_settings"];

  // بيجمع نسخة كاملة: البيانات المحمّلة في الشاشة + جداول بتتجاب كاملة وقت الحفظ (الحضور بدون حد الـ500، البدائل، إعدادات خطة الإجازات...)
  const captureBackupSnapshot = async () => {
    const [balanceUpdatesRes, vacationSignaturesRes, attendanceRes, substitutesRes, planSettingsRes] = await Promise.all([
      supabase.from("balance_updates").select("*"),
      supabase.from("vacation_signatures").select("*"),
      supabase.from("attendance_records").select("*"),
      supabase.from("employee_substitutes").select("*"),
      supabase.from("leave_plan_settings").select("*"),
    ]);
    const failedTables = [
      ["balance_updates", balanceUpdatesRes], ["vacation_signatures", vacationSignaturesRes], ["attendance_records", attendanceRes],
      ["employee_substitutes", substitutesRes], ["leave_plan_settings", planSettingsRes],
    ].filter(([, res]: any) => res?.error).map(([name]: any) => name);
    if (failedTables.length) throw new Error("تعذر قراءة: " + failedTables.join("، ") + " (لم يتم حفظ نسخة ناقصة)");
    const attendanceSource = Array.isArray(attendanceRes.data) ? attendanceRes.data : attendanceRows;
    return {
      employees,
      requests,
      vacationTypes,
      departments,
      branches,
      publicHolidays,
      attendanceRecords: attendanceSource.map((row: any) => {
        const { employees: _employees, employee: _employee, ...attendance } = row || {};
        return attendance;
      }),
      seasonalLoginEvents,
      seasonalLoginImages,
      workTimeCategories,
      balanceUpdates: balanceUpdatesRes.data || [],
      vacationSignatures: vacationSignaturesRes.data || [],
      employeeSubstitutes: substitutesRes.data || [],
      leavePlanSettings: planSettingsRes.data || [],
      createdAt: new Date().toISOString(),
    };
  };

  const loadBackupVersions = async () => {
    const { data, error } = await supabase.from("backup_versions").select("id, label, tables_included, created_at, snapshot").order("created_at", { ascending:false }).limit(12);
    if (error) return alert("تعذر تحميل النسخ: " + error.message);
    setBackupVersions(data || []);
    setShowBackupVersions(true);
  };

  const insertBackupVersion = async (label: string) => {
    const snapshot = await captureBackupSnapshot();
    const { error } = await supabase.from("backup_versions").insert([{
      created_by: currentUser.id,
      label,
      snapshot,
      // ⚠️ مقصود استبعاد جداول المستخدمين والصلاحيات (users, user_permissions, department_managers,
      // notification_preferences, notification_integrations) لأنها بيانات دخول/حسابات حساسة. سجل العمليات (audit_log) برضه مش بيدخل النسخة.
      tables_included: BACKUP_TABLES,
    }]);
    if (error) throw error;
    return snapshot;
  };

  const saveVersionedBackup = async () => {
    if (!currentUser) return;
    setBackupLoading(true);
    try {
      await insertBackupVersion(`نسخة يدوية — ${new Date().toLocaleString("ar-EG")}`);
      setLastBackup(new Date().toLocaleString("ar-EG"));
      showSuccess("تم حفظ نسخة شاملة قابلة للاسترجاع داخل Supabase ✅\n(بيانات النظام والتشغيل فقط، بدون حسابات المستخدمين وصلاحياتهم وسجل العمليات)");
    } catch (error: any) {
      alert("تعذر حفظ النسخة داخل Supabase: " + (error?.message || "خطأ غير معروف"));
    }
    setBackupLoading(false);
  };

  const restoreBackupVersion = async (version: any) => {
    if (!version?.snapshot) return;
    if (!window.confirm("سيتم استرجاع البيانات من هذه النسخة (بيرجّع الصفوف المحذوفة ويكتب فوق المعدّلة، ولا يحذف أي صفوف اتضافت بعد النسخة).\nقبل الاسترجاع هيتحفظ تلقائيًا نسخة من الوضع الحالي. هل تريد المتابعة؟")) return;
    setBackupLoading(true);
    try {
      // نسخة أمان من الوضع الحالي قبل أي كتابة؛ لو فشلت نوقف الاسترجاع
      try { await insertBackupVersion(`نسخة تلقائية قبل الاسترجاع — ${new Date().toLocaleString("ar-EG")}`); }
      catch (safetyError: any) { alert("تعذر حفظ نسخة الأمان، تم إيقاف الاسترجاع: " + (safetyError?.message || "")); setBackupLoading(false); return; }
      const snapshot = version.snapshot;
      const attendanceColumns = ["id", "employee_id", "attendance_date", "status", "check_in", "check_out", "notes", "created_by", "created_at", "updated_at"];
      const cleanAttendanceRecords = Array.isArray(snapshot.attendanceRecords)
        ? snapshot.attendanceRecords.map((row: any) => attendanceColumns.reduce((clean: any, column: string) => { if (row && row[column] !== undefined) clean[column] = row[column]; return clean; }, {}))
        : [];
      const failures: string[] = [];
      const restoreTable = async (table: string, rows: any, options?: any) => {
        if (!Array.isArray(rows) || rows.length === 0) return;
        const result: any = options ? await supabase.from(table).upsert(rows, options) : await supabase.from(table).upsert(rows);
        if (result?.error) failures.push(table + ": " + result.error.message);
      };
      // ترتيب الاعتماديات: الأساسيات -> الموظفين -> الطلبات -> باقي الجداول المرتبطة
      await restoreTable("branches", snapshot.branches);
      await restoreTable("departments", snapshot.departments);
      await restoreTable("vacation_types", snapshot.vacationTypes);
      await restoreTable("work_time_categories", snapshot.workTimeCategories);
      await restoreTable("public_holidays", snapshot.publicHolidays);
      await restoreTable("seasonal_login_events", snapshot.seasonalLoginEvents);
      await restoreTable("employees", snapshot.employees);
      await restoreTable("vacation_requests", snapshot.requests);
      await restoreTable("seasonal_login_event_images", snapshot.seasonalLoginImages);
      await restoreTable("attendance_records", cleanAttendanceRecords);
      await restoreTable("balance_updates", snapshot.balanceUpdates);
      await restoreTable("vacation_signatures", snapshot.vacationSignatures);
      await restoreTable("employee_substitutes", snapshot.employeeSubstitutes);
      await restoreTable("leave_plan_settings", snapshot.leavePlanSettings, { onConflict: "key" });
      await fetchData();
      if (failures.length) alert("اكتمل الاسترجاع مع أخطاء في بعض الجداول:\n" + failures.join("\n") + "\n(الجداول الأخرى اتسترجعت، ونسخة الأمان محفوظة)");
      else showSuccess("تم استرجاع النسخة بنجاح ✅\n(اتحفظت نسخة أمان من الوضع السابق)");
    } catch (error: any) {
      alert("فشل الاسترجاع: " + (error?.message || "تحقق من بنية الجداول"));
    }
    setBackupLoading(false);
  };

  // ==================== الحضور التلقائي ====================
  const AUTO_ATTENDANCE_NOTE = "تسجيل تلقائي حسب حالة الموظف";
  const isHolidayForAttendance = (dateKey: string) => publicHolidays.some(holiday => {
    const holidayDate = normalizeDateKey(holiday.date);
    return holidayDate === dateKey || (holiday.is_recurring && holidayDate?.slice(5) === dateKey.slice(5));
  });
  const getAutomaticAttendanceStatus = (employee: any, dateKey: string) => {
    const employeeRequests = requests.filter(request => String(request.employee_id) === String(employee.id) && request.status === "approved");
    const isRestDay = employeeRequests.some(request => {
      const start = normalizeDateKey(request.effective_start_date || request.start_date || getActualStartDate(request.departure_date || request.start_date, request.departure_time || "actual"));
      if (!start) return false;
      const back = normalizeDateKey(getCalculatedDates(start, Number(request.days || 0)).back);
      return isRestVacationRequest(request, vacationTypes) && Boolean(back) && dateKey >= start && dateKey < back;
    });
    if (isRestDay || isHolidayForAttendance(dateKey)) return { status:"rest", notes: isRestDay ? "راحة معتمدة" : "عطلة رسمية" };
    const isActualLeave = employeeRequests.some(request => {
      if (isRestVacationRequest(request, vacationTypes) || isMissionVacationRequest(request, vacationTypes) || request.actual_return_date) return false;
      const start = normalizeDateKey(request.effective_start_date || request.start_date || getActualStartDate(request.departure_date || request.start_date, request.departure_time || "actual"));
      if (!start) return false;
      const back = normalizeDateKey(getCalculatedDates(start, Number(request.days || 0)).back);
      return Boolean(back) && dateKey >= start && dateKey < back;
    });
    return isActualLeave || employee.status === "إجازة" ? { status:"leave", notes:"إجازة فعلية حسب حالة الموظف" } : { status:"present", notes:AUTO_ATTENDANCE_NOTE };
  };
  const syncAutomaticAttendance = async () => {
    if (!currentUser || !["owner", "admin", "dept_manager"].includes(currentUser.role) || employees.length === 0) return;
    setAttendanceAutoSyncing(true);
    const today = getLocalISODate();
    try {
      const { data: existingRows, error: existingError } = await supabase.from("attendance_records").select("*").eq("attendance_date", today);
      if (existingError) throw existingError;
      const existingByEmployee = new Map<string, any>((existingRows || []).map((row: any) => [String(row.employee_id), row]));
      const allowedEmployees = currentUser.role === "dept_manager" ? activeEmployees.filter(employee => myDeptIds.includes(String(employee.department_id))) : activeEmployees;
      const payloads = allowedEmployees.flatMap(employee => {
        const existing = existingByEmployee.get(String(employee.id));
        // السجل اليدوي له أولوية ولا يتم استبداله بالتسجيل الآلي.
        if (existing && existing.notes !== AUTO_ATTENDANCE_NOTE && existing.notes !== "راحة معتمدة" && existing.notes !== "عطلة رسمية" && existing.notes !== "إجازة فعلية حسب حالة الموظف") return [];
        const automatic = getAutomaticAttendanceStatus(employee, today);
        return [{ employee_id:employee.id, attendance_date:today, status:automatic.status, check_in:null, check_out:null, notes:automatic.notes, created_by:currentUser.id || null, updated_at:new Date().toISOString() }];
      });
      if (payloads.length > 0) {
        const { error } = await supabase.from("attendance_records").upsert(payloads, { onConflict:"employee_id,attendance_date" });
        if (error) throw error;
        await fetchData();
      }
    } catch (error: any) {
      // لا نعطل النظام إذا لم تُشغّل ترحيلة الحضور أو تعذر الاتصال مؤقتًا.
      console.warn("Automatic attendance sync skipped:", error?.message || error);
    } finally {
      setAttendanceAutoSyncing(false);
    }
  };

  // ==================== GOOGLE SHEETS BACKUP ====================
  const saveAttendance = async () => {
    if (!requirePermission("attendance", "can_create")) return;
    if (!attendanceForm.employee_id || !attendanceForm.attendance_date) return alert("اختر الموظف والتاريخ");
    setAttendanceSaving(true);
    const { error } = await supabase.from("attendance_records").upsert([{ ...attendanceForm, check_in:attendanceForm.check_in || null, check_out:attendanceForm.check_out || null, notes:attendanceForm.notes || null, created_by:currentUser?.id || null, updated_at:new Date().toISOString() }], { onConflict:"employee_id,attendance_date" });
    setAttendanceSaving(false);
    if (error) return alert("تعذر حفظ سجل الحضور: " + error.message);
    await logAction("attendance_update", "attendance_records", null, null, attendanceForm);
    setAttendanceForm({ employee_id:"", attendance_date:getLocalISODate(), status:"present", check_in:"", check_out:"", notes:"" });
    fetchData();
  };
  const saveWorkTimeCategory = async () => {
    if (!workTimeCategoryForm.name.trim() || workTimeCategoryForm.hours === "") return alert("اكتب اسم الفئة وعدد الساعات");
    const payload = { name:workTimeCategoryForm.name.trim(), hours:Number(workTimeCategoryForm.hours), description:workTimeCategoryForm.description.trim() || null, updated_at:new Date().toISOString() };
    if (payload.hours < 0 || payload.hours > 24) return alert("عدد الساعات يجب أن يكون بين 0 و24");
    const result = workTimeCategoryForm.id
      ? await supabase.from("work_time_categories").update(payload).eq("id", workTimeCategoryForm.id)
      : await supabase.from("work_time_categories").insert([payload]);
    if (result.error) return alert("تعذر حفظ فئة ساعات العمل: " + result.error.message);
    setWorkTimeCategoryForm({ id:"", name:"", hours:"", description:"" });
    await fetchData();
  };
  const deleteWorkTimeCategory = async (category: any) => {
    if (!window.confirm(`حذف فئة «${category.name}»؟ لن تُحذف بيانات الموظفين، وسيتم فقط فك ربط الفئة بهم.`)) return;
    const { error } = await supabase.from("work_time_categories").delete().eq("id", category.id);
    if (error) return alert("تعذر حذف الفئة: " + error.message);
    await fetchData();
  };

  const deleteAttendance = async (row:any) => {
    if (!requirePermission("attendance", "can_delete")) return;
    if (!window.confirm("حذف سجل الحضور؟")) return;
    const { error } = await supabase.from("attendance_records").delete().eq("id", row.id);
    if (error) return alert("تعذر حذف سجل الحضور: " + error.message);
    fetchData();
  };

  const saveBranch = async () => {
    if (!newBranch.name.trim()) return alert("اسم الفرع مطلوب");
    const payload = { ...newBranch, name:newBranch.name.trim() };
    const { error } = editingBranch
      ? await supabase.from("branches").update(payload).eq("id", editingBranch.id)
      : await supabase.from("branches").insert([payload]);
    if (error) return alert("تعذر حفظ الفرع: " + error.message);
    await logAction(editingBranch ? "update" : "create", "branches", editingBranch?.id || null, editingBranch || null, payload);
    setNewBranch({ name:"", code:"", address:"", timezone:"Africa/Cairo" });
    setEditingBranch(null);
    setShowAddBranch(false);
    fetchData();
  };
  const openBranchEdit = (branch: any) => {
    setEditingBranch(branch);
    setNewBranch({ name:branch.name || "", code:branch.code || "", address:branch.address || "", timezone:branch.timezone || "Africa/Cairo" });
    setShowAddBranch(true);
  };
  const saveBranchLocation = async (branch: any, lat: number, lng: number) => {
    const { error } = await supabase.from("branches").update({ latitude: lat, longitude: lng }).eq("id", branch.id);
    if (error) return alert("تعذر حفظ موقع الفرع: " + error.message);
    await logAction("update_location", "branches", branch.id, { latitude: branch.latitude, longitude: branch.longitude }, { latitude: lat, longitude: lng });
    setMapBranch(null);
    await fetchData();
    showSuccess(`✅ تم حفظ موقع "${branch.name}" على الخريطة`);
  };
  // مفتاح تخزين محلي لتفضيلات المالك؛ حساب المالك غير موجود كصف في القاعدة (لا يوجد له id حقيقي)
  // وجدول notification_preferences مقيّد بمفتاح خارجي (foreign key) على user_id، فلا يمكن إدراج قيمة وهمية له.
  const OWNER_NOTIFICATION_PREFS_KEY = "vms_owner_notification_prefs";

  const loadNotificationPreferences = async (userId?: string) => {
    if (currentUser?.role === "owner") {
      try {
        const saved = localStorage.getItem(OWNER_NOTIFICATION_PREFS_KEY);
        if (saved) setNotificationPrefs(JSON.parse(saved));
      } catch {}
      return;
    }
    const uid = userId || currentUser?.id;
    if (!uid) return;
    const { data } = await supabase.from("notification_preferences").select("*").eq("user_id", uid).maybeSingle();
    if (data) setNotificationPrefs({ return_due:data.return_due !== false, leave_start:data.leave_starts_today !== false, low_balance:data.low_balance !== false, conflict:data.conflict_alerts !== false, request_decision:data.request_decisions !== false, browser_push:data.browser_push === true, email_enabled:data.email_enabled === true });
  };
  const saveNotificationIntegration = async () => {
    if (!integrationForm.label.trim() || !integrationForm.endpoint_url.trim()) return alert("اكتب اسم التكامل ورابط Webhook");
    const { error } = await supabase.from("notification_integrations").insert([{ ...integrationForm, created_by:currentUser?.id || null }]);
    if (error) return alert("تعذر حفظ التكامل: " + error.message);
    await logAction("create", "notification_integrations", null, null, integrationForm);
    setIntegrationForm({ provider:"webhook", label:"", endpoint_url:"", enabled:true });
    fetchData();
  };
  const deleteNotificationIntegration = async (item:any) => {
    if (!window.confirm("حذف هذا التكامل؟")) return;
    await supabase.from("notification_integrations").delete().eq("id", item.id);
    fetchData();
  };
  const sendExternalNotification = async (eventType:string, payload:any) => {
    const active = notificationIntegrations.filter(item => item.enabled && item.endpoint_url);
    await Promise.all(active.map(async item => { try { await fetch(item.endpoint_url, { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ event:eventType, payload, sent_at:new Date().toISOString() }) }); } catch (e) { console.warn("تعذر إرسال Webhook", item.label, e); } }));
  };
  const saveNotificationPreferences = async () => {
    if (currentUser?.role === "owner") {
      // حساب المالك ليس له صف في قاعدة البيانات، فتُحفظ تفضيلاته محليًا في هذا المتصفح.
      setNotificationPrefsSaving(true);
      try {
        localStorage.setItem(OWNER_NOTIFICATION_PREFS_KEY, JSON.stringify(notificationPrefs));
      } catch (e: any) {
        setNotificationPrefsSaving(false);
        return alert("تعذر حفظ إعدادات التنبيهات محليًا: " + (e?.message || "خطأ غير معروف"));
      }
      setNotificationPrefsSaving(false);
      showSuccess("تم حفظ إعدادات التنبيهات بنجاح (محفوظة على هذا المتصفح فقط)");
      return;
    }
    if (!currentUser?.id) return;
    setNotificationPrefsSaving(true);
    const { error } = await supabase.from("notification_preferences").upsert([{ user_id:currentUser.id, return_due:notificationPrefs.return_due, leave_starts_today:notificationPrefs.leave_start, low_balance:notificationPrefs.low_balance, conflict_alerts:notificationPrefs.conflict, request_decisions:notificationPrefs.request_decision, browser_push:notificationPrefs.browser_push, email_enabled:notificationPrefs.email_enabled, updated_at:new Date().toISOString() }], { onConflict:"user_id" });
    setNotificationPrefsSaving(false);
    if (error) return alert("تعذر حفظ إعدادات التنبيهات: " + error.message);
    await logAction("update", "notification_preferences", currentUser.id, null, notificationPrefs);
    showSuccess("تم حفظ إعدادات التنبيهات بنجاح");
  };
  const deleteBranch = async (branch: any) => {
    if (!window.confirm(`حذف الفرع "${branch.name}"؟ سيتم فك ارتباط الموظفين والأقسام به.`)) return;
    await supabase.from("employees").update({ branch_id:null }).eq("branch_id", branch.id);
    await supabase.from("departments").update({ branch_id:null }).eq("branch_id", branch.id);
    const { error } = await supabase.from("branches").delete().eq("id", branch.id);
    if (error) return alert("تعذر حذف الفرع: " + error.message);
    await logAction("delete", "branches", branch.id, branch);
    fetchData();
  };

  const handleBackup = async () => {
    if (!GOOGLE_SCRIPT_URL) {
      alert("❌ لم يتم إعداد REACT_APP_GOOGLE_SCRIPT_URL بعد!\nراجع خطوات الإعداد في إعدادات Vercel.");
      return;
    }
    setBackupLoading(true);
    try {
      const backupData = {
        timestamp: new Date().toISOString(),
        employees: employees.map(emp => ({
          الاسم: emp.name,
          الكود: emp.code,
          المنصب: emp.position || "-",
          البريد: emp.email || "-",
          مكان_السكن: emp.residence || "-",
          رقم_الهاتف: emp.phone || "-",
          القسم: departments.find(d => d.id === emp.department_id)?.name || "-",
          الرصيد: emp.balance,
          الرصيد_الشهري: emp.monthly_balance || 0,
          تاريخ_التعيين: emp.hire_date || "-",
          تاريخ_العودة: emp.return_date || "-",
          الحالة: getEmployeeStatus(emp),
          أرشيف: emp.archived ? "مؤرشف" : "نشط",
        })),
        requests: requests.map(req => ({
          الموظف: req.employee_name,
          نوع_الإجازة: vacationTypes.find(v => v.id === req.vacation_type_id)?.name || "-",
          تاريخ_البداية: req.start_date,
          المدة: req.days,
          الحالة: req.status === "approved" ? "مقبول" : req.status === "rejected" ? "مرفوض" : "معلق",
          ملاحظات: req.admin_notes || "-",
        })),
        stats: {
          إجمالي_الموظفين: stats.totalEmployees,
          في_إجازة_الآن: stats.onVacationNow,
          طلبات_معلقة: stats.pendingRequests,
          متوسط_الرصيد: stats.avgBalance,
          إجمالي_أيام_الإجازة: stats.totalVacationDays,
        }
      };
      await fetch(GOOGLE_SCRIPT_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(backupData),
      });
      const now = new Date().toLocaleString("ar-EG");
      setLastBackup(now);
      localStorage.setItem("lastBackup", now);
      showSuccess("✅ تم النسخ الاحتياطي بنجاح إلى Google Sheets!");
    } catch (err) {
      alert("❌ فشل النسخ الاحتياطي. تأكد من إعداد Google Apps Script.");
    }
    setBackupLoading(false);
  };

  seasonalLatestRef.current = seasonalLoginEvents;
  const activeSeasonalLoginEvent = getSeasonalLoginEvent(seasonalLoginEvents, currentTime);
  const persistSeasonalLoginEvents = async (nextEvents: any[], changedId?: string) => {
    const previousEvents = seasonalSavedRef.current || seasonalLoginEvents;
    setSeasonalLoginEvents(nextEvents);
    try { localStorage.setItem("vms_seasonal_login_events", JSON.stringify(nextEvents)); } catch {}
    const rowsToSave = changedId ? nextEvents.filter((event: any) => String(event.id) === String(changedId)) : nextEvents;
    const { error } = await supabase.from("seasonal_login_events").upsert(rowsToSave.map((event: any) => ({
      id: event.id, name: event.name, event_key: event.event_key, start_date: event.start_date, end_date: event.end_date,
      background_url: event.background_url, accent: event.accent || "#6366f1", enabled: event.enabled !== false,
      priority: Number(event.priority || 0), annual: event.annual === true,
      ...(event.bg_fit ? { bg_fit: event.bg_fit } : {}), ...(event.bg_pos ? { bg_pos: event.bg_pos } : {}),
    })), { onConflict:"id" });
    if (error && !/relation .* does not exist|could not find the table/i.test(error.message || "")) {
      // رجّع الشاشة لآخر حالة محفوظة بدل ما تفضل تعرض قيمة رفضها السيرفر
      setSeasonalLoginEvents(previousEvents);
      try { localStorage.setItem("vms_seasonal_login_events", JSON.stringify(previousEvents)); } catch {}
      const errAny: any = error;
      const errText = [errAny.message, errAny.code ? "(code: " + errAny.code + ")" : "", errAny.details || "", errAny.hint || ""].filter(Boolean).join(" ");
      setSeasonalSaveError("تعذر حفظ إعداد المناسبة، ورجعنا آخر قيمة محفوظة. رد السيرفر: " + (errText || "بدون نص (خطأ غير معروف)"));
      try { alert("تعذر حفظ إعداد المناسبة: " + (errText || "")); } catch {}
    }
    else {
      seasonalSavedRef.current = nextEvents;
      setSeasonalSaveError("");
      await logAction("update", "seasonal_login_events", "settings", null, changedId ? rowsToSave : nextEvents);
    }
  };
  const updateSeasonalLoginEvent = async (eventId: string, patch: any) => {
    await persistSeasonalLoginEvents(seasonalLoginEvents.map(event => String(event.id) === String(eventId) ? { ...event, ...patch } : event), eventId);
  };
  const persistSeasonalEventField = async (eventId: string, patch: any) => {
    const latest = seasonalLatestRef.current.length ? seasonalLatestRef.current : seasonalLoginEvents;
    const current: any = latest.find(event => String(event.id) === String(eventId));
    if (!current) return;
    const merged: any = { ...current, ...patch };
    // تاريخ فاضي أو غير صالح: لا يتم الحفظ (قيد قاعدة البيانات يرفضه)
    if ("start_date" in patch || "end_date" in patch) {
      const okDate = (v: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
      if (!okDate(merged.start_date) || !okDate(merged.end_date)) return;
      // لو النهاية قبل البداية نضبط التاريخ التاني تلقائيًا بدل ما السيرفر يرفض الحفظ
      if (merged.end_date < merged.start_date) {
        if ("start_date" in patch) merged.end_date = merged.start_date;
        else merged.start_date = merged.end_date;
      }
    }
    await persistSeasonalLoginEvents(latest.map(event => String(event.id) === String(eventId) ? merged : event), eventId);
  };
  // الحفظ بيحصل أول ما يتغير التاريخ (اختيار من منتقي التاريخ في الموبايل مش بيعمل blur)، مع تأخير بسيط عشان الكتابة اليدوية في الكمبيوتر
  const scheduleSeasonalDateSave = (eventId: string, field: "start_date" | "end_date", value: string, delay = 500) => {
    const key = eventId + ":" + field;
    clearTimeout(seasonalTimersRef.current[key]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 2000) return;
    seasonalTimersRef.current[key] = setTimeout(() => {
      const saved = (seasonalSavedRef.current || []).find((ev: any) => String(ev.id) === String(eventId));
      if (saved && saved[field] === value) return;
      void persistSeasonalEventField(eventId, { [field]: value });
    }, delay);
  };
  const resetSeasonalLoginEvents = async () => {
    if (window.confirm("هل تريد إعادة جميع خلفيات المناسبات إلى الإعدادات الافتراضية؟")) await persistSeasonalLoginEvents(DEFAULT_SEASONAL_LOGIN_EVENTS);
  };
  const addSeasonalLoginEvent = async () => {
    const name = seasonalEventForm.name.trim();
    if (!name || !seasonalEventForm.start_date || !seasonalEventForm.end_date) return alert("اكتب اسم المناسبة وتاريخ البداية والنهاية");
    if (seasonalEventForm.end_date < seasonalEventForm.start_date) return alert("تاريخ النهاية يجب أن يكون بعد تاريخ البداية");
    const stamp = Date.now();
    const event = {
      id: `custom-${stamp}`,
      name,
      event_key: `custom_${stamp}`,
      start_date: seasonalEventForm.start_date,
      end_date: seasonalEventForm.end_date,
      background_url: "",
      accent: seasonalEventForm.accent || "#6366f1",
      enabled: true,
      priority: Number(seasonalEventForm.priority || 0),
      annual: seasonalEventForm.annual === true,
    };
    await persistSeasonalLoginEvents([...seasonalLoginEvents, event]);
    setSeasonalEventForm({ name:"", start_date:"", end_date:"", annual:false, priority:10, accent:"#6366f1" });
    setShowSeasonalEventForm(false);
    showSuccess("تمت إضافة المناسبة. يمكنك الآن رفع صورة أو أكثر لها ✅");
  };
  const uploadSeasonalLoginImage = async (event: any, file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return alert("اختر ملف صورة فقط");
    setSeasonalImageUploading(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-80);
      const path = `${String(event.id)}/${Date.now()}-${safeName}`;
      const uploadResult = await supabase.storage.from("seasonal-login").upload(path, file, { upsert:true, contentType:file.type });
      if (uploadResult.error) throw uploadResult.error;
      const publicResult = supabase.storage.from("seasonal-login").getPublicUrl(path);
      const image = {
        id: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : `img-${Date.now()}`,
        event_id: String(event.id),
        image_url: publicResult.data.publicUrl,
        display_seconds: 10,
        // sort_order من نوع integer في Supabase؛ نبقيه دائمًا أقل من مليار.
        sort_order: (Date.now() % 1000000000) + Math.floor(Math.random() * 1000),
        enabled: true,
      };
      const { data, error } = await supabase.from("seasonal_login_event_images").insert([image]).select().single();
      if (error) {
        await supabase.storage.from("seasonal-login").remove([path]);
        throw error;
      }
      setSeasonalLoginImages(previous => [...previous, data || image]);
      showSuccess("تم رفع الصورة وإضافتها للمناسبة ✅");
    } catch (error: any) {
      alert("تعذر رفع الصورة. تأكد من تشغيل SQL الخاص بالصور وإنشاء Storage: " + (error?.message || "خطأ غير معروف"));
    } finally {
      setSeasonalImageUploading(false);
    }
  };
  const updateSeasonalLoginImage = async (imageId: string, patch: any) => {
    setSeasonalLoginImages(previous => previous.map(image => String(image.id) === String(imageId) ? { ...image, ...patch } : image));
    const { error } = await supabase.from("seasonal_login_event_images").update(patch).eq("id", imageId);
    if (error) alert("تعذر حفظ مدة عرض الصورة: " + error.message);
  };
  const deleteSeasonalLoginImage = async (image: any) => {
    if (!window.confirm("حذف هذه الصورة من المناسبة؟")) return;
    const { error } = await supabase.from("seasonal_login_event_images").delete().eq("id", image.id);
    if (error) return alert("تعذر حذف الصورة: " + error.message);
    setSeasonalLoginImages(previous => previous.filter(item => String(item.id) !== String(image.id)));
  };

  const activeSeasonalEventImages = activeSeasonalLoginEvent
    ? seasonalLoginImages.filter(image => String(image.event_id) === String(activeSeasonalLoginEvent.id) && image.enabled !== false).sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
    : [];
  const activeSeasonalImage = activeSeasonalEventImages.length > 0
    ? activeSeasonalEventImages[seasonalImageIndex % activeSeasonalEventImages.length]
    : null;
  const activeSeasonalBackgroundUrl = activeSeasonalImage?.image_url || activeSeasonalLoginEvent?.background_url || "";
  useEffect(() => {
    setSeasonalImageIndex(0);
  }, [activeSeasonalLoginEvent?.id]);
  useEffect(() => {
    if (activeSeasonalEventImages.length <= 1) return;
    const seconds = Math.max(3, Number(activeSeasonalImage?.display_seconds || 10));
    const timer = window.setTimeout(() => setSeasonalImageIndex(index => (index + 1) % activeSeasonalEventImages.length), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [activeSeasonalLoginEvent?.id, activeSeasonalEventImages.length, activeSeasonalImage?.id, activeSeasonalImage?.display_seconds]);

  // ==================== LOGIN VIEW ====================
  if (currentView === "login") {
    return (
      <div dir="rtl" style={{
        minHeight: "100vh",
        background: currentView === "login" ? (activeSeasonalBackgroundUrl
          ? "#0f172a"
          : "linear-gradient(135deg, #0f0c29, #302b63, #24243e)") : "#f0f2f5",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        position: "relative",
        overflow: "hidden",
        isolation: "isolate",
        fontFamily: "Cairo, sans-serif",
      }}>
        {activeSeasonalBackgroundUrl && currentView === "login" && <SeasonalBackdrop url={activeSeasonalBackgroundUrl} fit={activeSeasonalLoginEvent?.bg_fit} pos={activeSeasonalLoginEvent?.bg_pos} overlay="linear-gradient(135deg, rgba(8,15,42,0.68), rgba(15,23,42,0.78))" base="#0f172a" />}
        <button onClick={() => setDarkMode(v => !v)} title={darkMode ? "الوضع النهاري" : "الوضع الليلي"} style={{ position:"absolute", top:"18px", left:"22px", zIndex:10, width:"40px", height:"40px", borderRadius:"50%", border:"1px solid rgba(255,255,255,0.25)", background:"rgba(15,23,42,0.52)", color:"#fcd34d", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>{darkMode ? <Sun size={18}/> : <Moon size={18}/>}</button>
        {activeSeasonalLoginEvent && <div style={{ position:"absolute", top:"18px", right:"22px", zIndex:10, padding:"8px 14px", borderRadius:"999px", background:"rgba(15,23,42,0.52)", border:`1px solid ${activeSeasonalLoginEvent.accent || "#fbbf24"}`, color:"white", fontSize:"12px", fontWeight:"800", backdropFilter:"blur(10px)" }}>✦ أجواء {activeSeasonalLoginEvent.name}</div>}

        {/* خلفية دوائر متحركة */}
        <style>{`
          @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;900&display=swap');
          @keyframes float1 { 0%,100%{transform:translate(0,0) scale(1)} 50%{transform:translate(30px,-40px) scale(1.05)} }
          @keyframes float2 { 0%,100%{transform:translate(0,0) scale(1)} 50%{transform:translate(-20px,30px) scale(0.95)} }
          @keyframes float3 { 0%,100%{transform:translate(0,0)} 50%{transform:translate(15px,-20px)} }
          @keyframes shimmer { 0%{opacity:0.3} 50%{opacity:0.7} 100%{opacity:0.3} }
          @keyframes popIn { 0%{opacity:0; transform:scale(0.6) rotate(-8deg);} 100%{opacity:1; transform:scale(1) rotate(0deg);} }
          @keyframes slideInPanel { 0%{opacity:0; transform:translateY(10px);} 100%{opacity:1; transform:translateY(0);} }
          .orb1 { animation: float1 8s ease-in-out infinite; }
          .orb2 { animation: float2 10s ease-in-out infinite; }
          .orb3 { animation: float3 6s ease-in-out infinite; }
          .login-card { backdrop-filter: blur(20px); transition: all 0.3s ease; }
          .login-btn { transition: all 0.2s ease; }
          .login-btn:hover { transform: translateY(-2px); box-shadow: 0 8px 25px rgba(0,0,0,0.3); }
          .login-input { transition: border-color 0.2s ease, background 0.2s ease; }
          .login-input:focus { outline: none; border-color: rgba(255,255,255,0.35) !important; background: rgba(255,255,255,0.1) !important; }
          @media (max-width: 480px) {
            .login-card { max-width: 100% !important; }
          }
        `}</style>

        {/* كرات ضوئية في الخلفية */}
        <div className="orb1" style={{ position:"absolute", top:"-10%", right:"-5%", width:"500px", height:"500px", borderRadius:"50%", background:"radial-gradient(circle, rgba(99, 102, 241, 0.4) 0%, transparent 70%)", filter:"blur(40px)" }} />
        <div className="orb2" style={{ position:"absolute", bottom:"-15%", left:"-10%", width:"600px", height:"600px", borderRadius:"50%", background:"radial-gradient(circle, rgba(16, 185, 129, 0.3) 0%, transparent 70%)", filter:"blur(50px)" }} />
        <div className="orb3" style={{ position:"absolute", top:"40%", left:"30%", width:"300px", height:"300px", borderRadius:"50%", background:"radial-gradient(circle, rgba(139, 92, 246, 0.25) 0%, transparent 70%)", filter:"blur(30px)" }} />

        {/* شبكة نقاط خلفية */}
        <div style={{ position:"absolute", inset:0, backgroundImage:"radial-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px)", backgroundSize:"40px 40px", pointerEvents:"none" }} />

        {/* شعار النظام + عنوان */}
        <div style={{ position:"relative", zIndex:10, display:"flex", flexDirection:"column", alignItems:"center", marginBottom:"28px" }}>
          <div style={{
            width:"72px", height:"72px", borderRadius:"22px",
            background:"linear-gradient(135deg, #6366f1, #8b5cf6)",
            display:"flex", alignItems:"center", justifyContent:"center",
            marginBottom:"18px", boxShadow:"0 12px 30px rgba(99, 102, 241, 0.45)",
            animation:"popIn 0.5s ease",
          }}>
            <svg width="46" height="46" viewBox="14 10 72 82" aria-label="شعار إجازاتي"><path d="M50 14 L82 26 V50 Q82 72 50 88 Q18 72 18 50 V26Z" fill="#fff"/><rect x="33" y="38" width="34" height="28" rx="5" fill="#c7d2fe"/><rect x="33" y="38" width="34" height="8" rx="4" fill="#4f46e5"/><path d="M41 56 L48 63 L60 50" fill="none" stroke="#4f46e5" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/><circle cx="50" cy="28" r="3.5" fill="#fbbf24"/></svg>
          </div>
          <h1 style={{ color:"white", fontWeight:"900", fontSize:"26px", fontFamily:"Cairo, sans-serif", margin:0 }}>نظام شؤون الموظفين</h1>
          <p style={{ color:"rgba(255,255,255,0.45)", fontSize:"14px", marginTop:"8px", fontFamily:"Cairo, sans-serif" }}>اختر طريقة تسجيل الدخول المناسبة لك</p>
        </div>

        {/* الكارت الرئيسي */}
        <div className="login-card" style={{
          width:"100%", maxWidth:"440px", borderRadius:"28px", overflow:"hidden",
          background:"rgba(255, 255, 255, 0.05)",
          boxShadow:"0 30px 80px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.08)",
          position:"relative", zIndex:10, padding:"14px",
        }}>
          {/* التابز */}
          <div style={{
            position:"relative", display:"grid", gridTemplateColumns:"1fr 1fr",
            background:"rgba(0,0,0,0.25)", borderRadius:"16px", padding:"5px", marginBottom:"28px",
          }}>
            <div style={{
              position:"absolute", top:"5px", bottom:"5px",
              width:"calc(50% - 5px)",
              right: loginTab === "employee" ? "5px" : "calc(50% + 0px)",
              borderRadius:"12px",
              background: loginTab === "employee" ? "linear-gradient(135deg, #6366f1, #8b5cf6)" : "linear-gradient(135deg, #10b981, #059669)",
              boxShadow: loginTab === "employee" ? "0 6px 18px rgba(99, 102, 241, 0.45)" : "0 6px 18px rgba(16, 185, 129, 0.45)",
              transition:"right 0.35s cubic-bezier(0.4, 0, 0.2, 1), background 0.35s ease",
              zIndex:1,
            }} />
            <button
              onClick={() => clearLoginFields("employee")}
              style={{
                position:"relative", zIndex:2, border:"none", background:"transparent",
                padding:"12px 8px", borderRadius:"12px", cursor:"pointer",
                display:"flex", alignItems:"center", justifyContent:"center", gap:"8px",
                color: loginTab === "employee" ? "white" : "rgba(255,255,255,0.5)",
                fontWeight:"800", fontSize:"14.5px", fontFamily:"Cairo, sans-serif",
                transition:"color 0.3s ease",
              }}
            >
              <Users size={17} /> الموظف
            </button>
            <button
              onClick={() => clearLoginFields("admin")}
              style={{
                position:"relative", zIndex:2, border:"none", background:"transparent",
                padding:"12px 8px", borderRadius:"12px", cursor:"pointer",
                display:"flex", alignItems:"center", justifyContent:"center", gap:"8px",
                color: loginTab === "admin" ? "white" : "rgba(255,255,255,0.5)",
                fontWeight:"800", fontSize:"14.5px", fontFamily:"Cairo, sans-serif",
                transition:"color 0.3s ease",
              }}
            >
              <ShieldCheck size={17} /> الإدارة
            </button>
          </div>

          {/* محتوى التاب */}
          <div style={{ position:"relative", overflow:"hidden", padding:"4px 22px 26px" }}>
            {loginTab === "employee" ? (
              <div key="employee-panel" style={{ animation:"slideInPanel 0.4s ease" }}>
                <div style={{ width:"56px", height:"56px", borderRadius:"16px", background:"linear-gradient(135deg, #6366f1, #8b5cf6)", display:"flex", alignItems:"center", justifyContent:"center", marginBottom:"20px", boxShadow:"0 8px 20px rgba(99, 102, 241, 0.4)" }}>
                  <Users className="text-white" size={26} />
                </div>
                <h2 style={{ color:"white", fontSize:"22px", fontWeight:"900", marginBottom:"6px", fontFamily:"Cairo, sans-serif" }}>دخول الموظفين</h2>
                <p style={{ color:"rgba(255, 255, 255, 0.4)", fontSize:"13.5px", marginBottom:"26px" }}>أدخل كودك الوظيفي والرقم السري</p>
                <div style={{ position:"relative", marginBottom:"14px" }}>
                  <input
                    className="login-input"
                    style={{ width:"100%", background:"rgba(255, 255, 255, 0.07)", border:"1px solid rgba(255, 255, 255, 0.12)", borderRadius:"14px", padding:"14px 18px", color:"white", fontSize:"15px", boxSizing:"border-box", fontFamily:"Cairo, sans-serif" }}
                    placeholder="الكود الوظيفي"
                    autoComplete="off"
                    name="employee_code"
                    value={empCodeInput}
                    onChange={(e) => setEmpCodeInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                  />
                </div>
                <input
                  className="login-input"
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  style={{ width:"100%", background:"rgba(255, 255, 255, 0.07)", border:"1px solid rgba(255, 255, 255, 0.12)", borderRadius:"14px", padding:"14px 18px", color:"white", fontSize:"15px", marginBottom:"20px", boxSizing:"border-box", fontFamily:"Cairo, sans-serif" }}
                  placeholder="PIN (4 أرقام)"
                  autoComplete="new-password"
                  name="employee_pin"
                  value={empPinInput}
                  onChange={(e) => setEmpPinInput(e.target.value.replace(/\D/g, "").slice(0,4))}
                  onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                />
                <button className="login-btn" onClick={handleLogin} style={{ width:"100%", background:"linear-gradient(135deg, #6366f1, #8b5cf6)", border:"none", borderRadius:"14px", padding:"15px", color:"white", fontSize:"16px", fontWeight:"700", cursor:"pointer", fontFamily:"Cairo, sans-serif" }}>
                  دخول ←
                </button>
              </div>
            ) : (
              <div key="admin-panel" style={{ animation:"slideInPanel 0.4s ease" }}>
                <div style={{ width:"56px", height:"56px", borderRadius:"16px", background:"linear-gradient(135deg, #10b981, #059669)", display:"flex", alignItems:"center", justifyContent:"center", marginBottom:"20px", boxShadow:"0 8px 20px rgba(16, 185, 129, 0.4)" }}>
                  <ShieldCheck className="text-white" size={26} />
                </div>
                <h2 style={{ color:"white", fontSize:"22px", fontWeight:"900", marginBottom:"6px", fontFamily:"Cairo, sans-serif" }}>لوحة الإدارة</h2>
                <p style={{ color:"rgba(255, 255, 255, 0.4)", fontSize:"13.5px", marginBottom:"26px" }}>صلاحيات خاصة للمسؤولين فقط</p>
                <input
                  className="login-input"
                  style={{ width:"100%", background:"rgba(255, 255, 255, 0.07)", border:"1px solid rgba(255, 255, 255, 0.12)", borderRadius:"14px", padding:"14px 18px", color:"white", fontSize:"15px", marginBottom:"14px", display:"block", boxSizing:"border-box", fontFamily:"Cairo, sans-serif" }}
                  placeholder="البريد الإلكتروني"
                  autoComplete="off"
                  name="admin_email"
                  value={loginData.email}
                  onChange={(e) => setLoginData({ ...loginData, email: e.target.value })}
                />
                <input
                  type="password"
                  className="login-input"
                  style={{ width:"100%", background:"rgba(255, 255, 255, 0.07)", border:"1px solid rgba(255, 255, 255, 0.12)", borderRadius:"14px", padding:"14px 18px", color:"white", fontSize:"15px", marginBottom:"20px", display:"block", boxSizing:"border-box", fontFamily:"Cairo, sans-serif" }}
                  placeholder="كلمة المرور"
                  autoComplete="new-password"
                  name="admin_password"
                  value={loginData.password}
                  onChange={(e) => setLoginData({ ...loginData, password: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                />
                <button className="login-btn" onClick={handleLogin} style={{ width:"100%", background:"linear-gradient(135deg, #10b981, #059669)", border:"none", borderRadius:"14px", padding:"15px", color:"white", fontSize:"16px", fontWeight:"700", cursor:"pointer", fontFamily:"Cairo, sans-serif" }}>
                  دخول ←
                </button>
              </div>
            )}
          </div>
        </div>

        {/* تذييل */}
        <p style={{ position:"relative", zIndex:10, color:"rgba(255,255,255,0.75)", fontSize:"13px", fontWeight:700, textAlign:"center", lineHeight:1.7, marginTop:"26px", marginBottom:"4px", padding:"0 12px", fontFamily:"Cairo, sans-serif" }}>
          جميع الحقوق محفوظة لمالك التطبيق محمد جمال علوان
        </p>
      </div>
    );
  }

  // ==================== ADMIN VIEW ====================
  if (currentView === "admin") {
    return (
          <div className="min-h-screen flex" data-vms-shell="1" dir="rtl" style={{ isolation:"isolate", backgroundImage:activeSeasonalBackgroundUrl ? "radial-gradient(rgba(79,70,229,0.10) 1px, transparent 1px)" : "radial-gradient(rgba(79,70,229,0.13) 1.2px, transparent 1.4px), radial-gradient(circle at 100% 0%, rgba(99,102,241,0.22), transparent 42%), radial-gradient(circle at 0% 100%, rgba(139,92,246,0.18), transparent 42%), linear-gradient(135deg,#e8edff,#dfe6ff 55%,#ebe5ff)", backgroundSize: activeSeasonalBackgroundUrl ? "26px 26px" : "26px 26px, auto, auto, auto", backgroundAttachment:"fixed" }}>
            {activeSeasonalBackgroundUrl && <SeasonalBackdrop url={activeSeasonalBackgroundUrl} fit={activeSeasonalLoginEvent?.bg_fit} pos={activeSeasonalLoginEvent?.bg_pos} overlay="linear-gradient(rgba(238,242,255,0.50),rgba(238,242,255,0.62))" base="#e8edff" />}

        {/* Overlay للموبايل */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 bg-black/50 z-10 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* زرار toggle دايماً ظاهر في الكورنر */}
        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="fixed top-4 right-4 z-30 text-white p-3 rounded-2xl shadow-lg transition-all"
          style={{ background: sidebarOpen ? "rgba(99, 102, 241, 0.9)" : "#6366f1", backdropFilter:"blur(10px)" }}
          title={sidebarOpen ? "إغلاق القائمة" : "فتح القائمة"}
        >
          {sidebarOpen ? <X size={22} /> : <LayoutDashboard size={22} />}
        </button>

        {/* Sidebar - ضيق واحترافي */}
        <aside data-vms-keep="1" style={{
          width: sidebarOpen ? "220px" : "0",
          minWidth: sidebarOpen ? "220px" : "0",
          background:"#0f172a",
          height:"100vh",
          position:"fixed",
          right:0, top:0,
          display:"flex",
          flexDirection:"column",
          zIndex:20,
          transition:"all 0.3s ease",
          overflow:"hidden",
          boxShadow: sidebarOpen ? "4px 0 24px rgba(0,0,0,0.3)" : "none",
        }}>
          {/* الشعار */}
          <div style={{ padding:"24px 16px 16px", borderBottom:"1px solid rgba(255, 255, 255, 0.07)", marginTop:"48px" }}>
            <div style={{ display:"flex", alignItems:"center", gap:"10px" }}>
              <div style={{ background: isOwner ? "#4f46e5" : "#059669", borderRadius:"10px", padding:"8px", flexShrink:0 }}>
                <CalendarDays size={18} className="text-white" />
              </div>
              <div>
                <div style={{ color:"white", fontWeight:"900", fontSize:"13px", lineHeight:"1.2" }}>نظام الإجازات</div>
                <div style={{ fontSize:"10px", fontWeight:"700", color: isOwner ? "#a5b4fc" : "#6ee7b7" }}>
                  {isAdmin ? "⚙️ ادمن" : isOwner ? "👑 المالك" : `🏢 ${currentUser?.dept_name || "مدير قسم"}`}
                </div>
              </div>
            </div>
          </div>

          {/* القائمة */}
          <nav style={{ flex:1, padding:"12px 10px", display:"flex", flexDirection:"column", gap:"4px", overflowY:"auto" }}>
            {([
              { id: "dashboard",   label: "الرئيسية",       icon: LayoutDashboard, ownerOnly: false, managerAllowed: true  },
              { id: "employees",   label: "الموظفين",        icon: Users,           ownerOnly: false, managerAllowed: true  },
              { id: "requests",    label: "الطلبات",         icon: Clock,           ownerOnly: false, managerAllowed: true  },
              { id: "calendar",    label: "التقويم",          icon: Calendar,        ownerOnly: false, managerAllowed: false },
              { id: "leave_plan",  label: "خطة الإجازات",    icon: CalendarDays,    ownerOnly: false, managerAllowed: true  },
              { id: "reports",     label: "التقارير",         icon: BarChart3,       ownerOnly: false, managerAllowed: false },
              { id: "branches",    label: "الفروع والمواقع", icon: Building2,       ownerOnly: true,  managerAllowed: false },
              { id: "departments", label: "الأقسام",          icon: Building2,       ownerOnly: true,  managerAllowed: false },
              { id: "managers",    label: "مديرو الأقسام",   icon: ShieldCheck,     ownerOnly: true,  managerAllowed: false },
              { id: "admins",      label: "الادمن",          icon: Users,           ownerOnly: true,  managerAllowed: false },
              { id: "holidays",    label: "العطلات",          icon: CalendarDays,    ownerOnly: true,  managerAllowed: false },
              { id: "leave_types", label: "أنواع الإجازات",   icon: Briefcase,       ownerOnly: true,  managerAllowed: false },
              { id: "integrity",   label: "فحص البيانات",     icon: ShieldCheck,     ownerOnly: true,  managerAllowed: false },
              { id: "trash",       label: "سلة المحذوفات",    icon: Trash2,          ownerOnly: true,  managerAllowed: false },
              { id: "history",     label: "السجل",            icon: History,         ownerOnly: false, managerAllowed: true  },
              { id: "active_vacations", label: "الإجازات الفعلية", icon: CheckCircle, ownerOnly: false, managerAllowed: true  },
              { id: "notifications_center", label: "الاشعارات",   icon: Bell,            ownerOnly: false, managerAllowed: false },
              { id: "notification_settings", label: "إعدادات التنبيهات", icon: Briefcase, ownerOnly: true, managerAllowed: false },
              { id: "seasonal_login_settings", label: "خلفيات المناسبات", icon: Sparkles, ownerOnly: true, managerAllowed: false },
            ] as {id:string,label:string,icon:any,ownerOnly:boolean,managerAllowed:boolean}[])
              .filter(item => {
                if (isOwner) return true; // المالك والادمن يرى كل شيء
                if (isDeptMgr) return item.managerAllowed; // مدير القسم يرى الصفحات المحددة له فقط
                return false;
              })
              .map((item) => (
              <button key={item.id}
                onClick={() => { setActiveTab(item.id); if (window.innerWidth < 1024) setSidebarOpen(false); }}
                style={{
                  width:"100%", display:"flex", alignItems:"center", gap:"10px",
                  padding:"10px 12px", borderRadius:"10px", border:"none", cursor:"pointer",
                  background: activeTab === item.id ? "#4f46e5" : "transparent",
                  color: activeTab === item.id ? "white" : "#94a3b8",
                  fontWeight:"700", fontSize:"13px", transition:"all 0.15s", textAlign:"right",
                  position:"relative",
                }}
                onMouseEnter={e => { if(activeTab !== item.id) e.currentTarget.style.background = "#1e293b"; e.currentTarget.style.color = "white"; }}
                onMouseLeave={e => { if(activeTab !== item.id) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#94a3b8"; } }}
              >
                <item.icon size={17} style={{ flexShrink:0 }} />
                <span style={{ whiteSpace:"nowrap" }}>{item.label}</span>
                {item.id === "requests" && notifications.length > 0 && (
                  <span style={{ marginRight:"auto", background:"#ef4444", color:"white", fontSize:"10px", padding:"1px 6px", borderRadius:"10px", fontWeight:"900" }}>{notifications.length}</span>
                )}
                {item.id === "notifications_center" && (() => {
                  const dueReturnsCount = getDueReturnNotifications(activeEmployees, activeScopedRequests, vacationTypes).length;
                  const approvedOrRejectedCount = requests.filter(r => (r.status === "approved" || r.status === "rejected") && r.admin_notes).length;
                  const totalNotificationCount = dueReturnsCount + approvedOrRejectedCount;
                  return totalNotificationCount > 0 ? (
                    <span style={{ marginRight:"auto", background:dueReturnsCount > 0 ? "#dc2626" : "#f59e0b", color:"white", fontSize:"10px", padding:"1px 6px", borderRadius:"10px", fontWeight:"900" }}>{totalNotificationCount}</span>
                  ) : null;
                })()}
              </button>
            ))}
          </nav>

          {/* PWA + خروج */}
          <div style={{ padding:"10px", borderTop:"1px solid rgba(255, 255, 255, 0.07)", display:"flex", flexDirection:"column", gap:"6px" }}>
            <button onClick={() => setDarkMode(v => !v)} title={darkMode ? "الوضع النهاري" : "الوضع الليلي"} style={{
              width:"100%", display:"flex", alignItems:"center", gap:"10px",
              padding:"10px 12px", borderRadius:"10px", border:"1px solid rgba(251,191,36,0.3)",
              background:"rgba(251,191,36,0.1)", color:"#fcd34d", cursor:"pointer",
              fontWeight:"700", fontSize:"13px",
            }}>
              {darkMode ? <Sun size={17}/> : <Moon size={17}/>}<span>{darkMode ? "الوضع النهاري" : "الوضع الليلي"}</span>
            </button>
            {/* زر تثبيت التطبيق */}
            <button onClick={() => setShowPWAGuide(true)} style={{
              width:"100%", display:"flex", alignItems:"center", gap:"10px",
              padding:"10px 12px", borderRadius:"10px", border:"1px solid rgba(99,102,241,0.3)",
              background:"rgba(99,102,241,0.1)", color:"#a5b4fc", cursor:"pointer",
              fontWeight:"700", fontSize:"13px",
            }}>
              <Smartphone size={17}/><span>تثبيت التطبيق 📱</span>
            </button>
            <button onClick={() => { secureLogout(); localStorage.removeItem("vms_currentView"); setCurrentView("login"); setCurrentUser(null); clearLoginFields("employee"); }} style={{
              width:"100%", display:"flex", alignItems:"center", gap:"10px",
              padding:"10px 12px", borderRadius:"10px", border:"1px solid rgba(239,68,68,0.2)",
              background:"rgba(239,68,68,0.05)", color:"#f87171", cursor:"pointer",
              fontWeight:"700", fontSize:"13px",
            }}>
              <LogOut size={17} /><span>خروج</span>
            </button>
          </div>

          {/* PWA Guide Modal */}
          {showPWAGuide && (
            <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.7)", zIndex:999, display:"flex", alignItems:"center", justifyContent:"center", padding:"20px" }} onClick={() => setShowPWAGuide(false)}>
              <div style={{ background:"white", borderRadius:"24px", padding:"32px", maxWidth:"440px", width:"100%", direction:"rtl" }} onClick={e => e.stopPropagation()}>
                <div style={{ textAlign:"center", marginBottom:"24px" }}>
                  <div style={{ fontSize:"48px", marginBottom:"12px" }}>📱</div>
                  <h2 style={{ margin:0, fontWeight:"900", fontSize:"22px", color:"#1e293b" }}>تثبيت التطبيق</h2>
                  <p style={{ color:"#64748b", fontSize:"14px", marginTop:"8px" }}>وصول سريع من شاشتك الرئيسية</p>
                </div>
                <div style={{ display:"flex", flexDirection:"column", gap:"16px" }}>
                  <div style={{ background:"#f8fafc", borderRadius:"16px", padding:"16px" }}>
                    <p style={{ fontWeight:"800", fontSize:"14px", color:"#1e293b", marginBottom:"8px" }}>🤖 Android (Chrome):</p>
                    <ol style={{ margin:0, padding:"0 20px", fontSize:"13px", color:"#475569", lineHeight:"2" }}>
                      <li>اضغط على ⋮ (القائمة) في Chrome</li>
                      <li>اختر "إضافة إلى الشاشة الرئيسية"</li>
                      <li>اضغط "إضافة"</li>
                    </ol>
                  </div>
                  <div style={{ background:"#f8fafc", borderRadius:"16px", padding:"16px" }}>
                    <p style={{ fontWeight:"800", fontSize:"14px", color:"#1e293b", marginBottom:"8px" }}>🍎 iPhone (Safari):</p>
                    <ol style={{ margin:0, padding:"0 20px", fontSize:"13px", color:"#475569", lineHeight:"2" }}>
                      <li>اضغط على زر المشاركة ⬆️</li>
                      <li>اختر "إضافة إلى الشاشة الرئيسية"</li>
                      <li>اضغط "إضافة"</li>
                    </ol>
                  </div>
                  <div style={{ background:"#ede9fe", borderRadius:"16px", padding:"16px", textAlign:"center" }}>
                    <p style={{ margin:0, fontSize:"13px", color:"#7c3aed", fontWeight:"700" }}>
                      ✅ بعد التثبيت: التطبيق هيشتغل زي أي app عادي حتى بدون نت!
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowPWAGuide(false)} style={{ width:"100%", marginTop:"20px", background:"#4f46e5", color:"white", border:"none", borderRadius:"14px", padding:"14px", fontWeight:"900", fontSize:"15px", cursor:"pointer", fontFamily:"inherit" }}>
                  فهمت! ✅
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Main Content */}
        <main style={{ 
          marginRight: (!isMobile && sidebarOpen) ? "220px" : "0", 
          width: (!isMobile && sidebarOpen) ? "calc(100% - 220px)" : "100%",
          transition:"all 0.3s ease", 
          padding: isMobile ? "12px 12px" : "16px 24px", 
          minHeight:"100vh", 
          paddingTop:"60px",
          boxSizing:"border-box",
        }}>
          <div style={{ display:"flex", justifyContent:"flex-end", alignItems:"center", gap:"7px", color:"#64748b", fontSize:"11px", marginBottom:"8px" }}><RefreshCw size={13} /> آخر تحديث: {lastUpdatedAt ? lastUpdatedAt.toLocaleTimeString("ar-EG", { hour:"2-digit", minute:"2-digit" }) : "جاري التحميل"}</div>
          {loading && <div className="flex items-center justify-center h-screen"><Loader2 className="animate-spin text-indigo-600" size={48} /></div>}

          {!loading && (
            <>
              {/* ===== DASHBOARD ===== */}
              {activeTab === "dashboard" && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-8">
                  {showBackupVersions && isOwner && (
                  <div style={{ background:"white", border:"1px solid #c7d2fe", borderRadius:"18px", padding:"16px", boxShadow:"0 10px 26px rgba(15,23,42,0.08)" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"10px" }}>
                  <strong style={{ color:"#312e81" }}>إصدارات النسخ الاحتياطية</strong>
                  <button onClick={() => setShowBackupVersions(false)} style={{ border:"none", background:"transparent", cursor:"pointer" }}><X size={16}/></button>
                  </div>
                  {backupVersions.length === 0 ? (
                  <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد نسخ محفوظة.</div>
                  ) : (
                  backupVersions.map(version => (
                  <div key={version.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"10px", padding:"9px 0", borderBottom:"1px solid #eef2ff", fontSize:"12px" }}>
                  <div><strong>{version.label}</strong><div style={{ color:"#94a3b8" }}>{formatDateTime(version.created_at)}</div></div>
                  <button onClick={() => restoreBackupVersion(version)} disabled={backupLoading} style={{ border:"none", background:"#fff7ed", color:"#c2410c", borderRadius:"9px", padding:"7px 10px", fontWeight:"800", cursor:"pointer" }}>استرجاع</button>
                  </div>
                  ))
                  )}
                  </div>
                  )}
                  {/* ===== بطاقة الترحيب في أعلى اللوحة ===== */}
                  {!isDeptMgr && (() => {
                    const greeting = getGreeting();
                    return (
                      <div style={{ background:"linear-gradient(135deg, #1e1b4b 0%, #312e81 40%, #4338ca 100%)", borderRadius:"24px", padding:"32px 36px", position:"relative", overflow:"hidden", boxShadow:"0 20px 50px rgba(67, 56, 202, 0.28)" }}>
                        <div style={{ position:"absolute", top:"-40px", left:"-40px", width:"200px", height:"200px", borderRadius:"50%", background:"rgba(255, 255, 255, 0.04)" }} />
                        <div style={{ position:"absolute", bottom:"-60px", left:"30%", width:"250px", height:"250px", borderRadius:"50%", background:"rgba(255, 255, 255, 0.03)" }} />
                        <div style={{ position:"relative", zIndex:1, display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:"24px" }}>
                          <div>
                            <div style={{ display:"flex", alignItems:"center", gap:"12px", marginBottom:"8px" }}><span style={{ fontSize:"36px" }}>{greeting.emoji}</span><h2 style={{ color:"white", fontSize:"28px", fontWeight:"900", margin:0 }}>{greeting.text}، {currentUser.name}</h2></div>
                            <p style={{ color:"rgba(255, 255, 255, 0.6)", fontSize:"15px", marginBottom:"20px" }}>نظرة عامة على حالة الإجازات</p>
                            <div style={{ display:"flex", gap:"16px", flexWrap:"wrap" }}>
                              <div style={{ background:"rgba(255, 255, 255, 0.1)", backdropFilter:"blur(10px)", borderRadius:"12px", padding:"10px 18px", border:"1px solid rgba(255, 255, 255, 0.15)" }}><div style={{ color:"rgba(255, 255, 255, 0.5)", fontSize:"11px", marginBottom:"2px" }}>الوقت</div><div style={{ color:"white", fontSize:"22px", fontWeight:"900", fontVariantNumeric:"tabular-nums", direction:"ltr" }}>{currentTime.toLocaleTimeString("ar-EG", { hour:"2-digit", minute:"2-digit", second:"2-digit" })}</div></div>
                              <div style={{ background:"rgba(255, 255, 255, 0.1)", backdropFilter:"blur(10px)", borderRadius:"12px", padding:"10px 18px", border:"1px solid rgba(255, 255, 255, 0.15)" }}><div style={{ color:"rgba(255, 255, 255, 0.5)", fontSize:"11px", marginBottom:"2px" }}>ميلادي</div><div style={{ color:"white", fontSize:"14px", fontWeight:"700" }}>{currentTime.toLocaleDateString("ar-EG", { weekday:"long", year:"numeric", month:"long", day:"numeric" })}</div></div>
                              <div style={{ background:"rgba(255, 255, 255, 0.1)", backdropFilter:"blur(10px)", borderRadius:"12px", padding:"10px 18px", border:"1px solid rgba(255, 255, 255, 0.15)" }}><div style={{ color:"rgba(255, 255, 255, 0.5)", fontSize:"11px", marginBottom:"2px" }}>هجري</div><div style={{ color:"#a5b4fc", fontSize:"14px", fontWeight:"700" }}>{getHijriDate()}</div></div>
                            </div>
                          </div>
                          <div style={{ maxWidth:"340px", background:"rgba(255, 255, 255, 0.07)", borderRadius:"16px", padding:"20px 24px", border:"1px solid rgba(255, 255, 255, 0.12)", backdropFilter:"blur(10px)" }}><div style={{ color:"#fbbf24", fontSize:"12px", fontWeight:"700", marginBottom:"10px", display:"flex", alignItems:"center", gap:"6px" }}><span>💡</span> حكمة اليوم</div><p style={{ color:"rgba(255, 255, 255, 0.85)", fontSize:"14px", lineHeight:"1.8", margin:0 }}>&quot;{getDailyWisdom()}&quot;</p></div>
                        </div>
                      </div>
                    );
                  })()}
                  {!isDeptMgr && stats.pendingRequests > 0 && (
                    <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:"12px", flexWrap:"wrap", background:"linear-gradient(135deg, #fffbeb, #fef3c7)", border:"1px solid #fde68a", borderRadius:"18px", padding:"14px 20px" }}>
                      <div style={{ display:"flex", alignItems:"center", gap:"10px", color:"#92400e", fontWeight:"800", fontSize:"14px" }}>
                        <Clock size={20} /> يوجد {stats.pendingRequests} طلب إجازة في انتظار قرارك
                      </div>
                      <button onClick={() => setActiveTab("requests")} style={{ background:"#d97706", color:"white", border:"none", borderRadius:"12px", padding:"9px 18px", fontWeight:"800", fontSize:"13px", cursor:"pointer" }}>مراجعة الطلبات</button>
                    </div>
                  )}
                  {!isDeptMgr && (
                    <DashboardPlus employees={scopedEmployees} requests={activeScopedRequests} vacationTypes={vacationTypes} departments={departments} getStatus={getEmployeeStatus}
                      onNewEmp={() => { setActiveTab("employees"); setShowAddEmp(true); }} onDirect={() => setShowDirectVacModal(true)}
                      onExport={() => exportToExcel(scopedEmployees, "قائمة_الموظفين")} onGo={(t: string) => setActiveTab(t)} />
                  )}
                  {/* ===== لوحة المتابعة اليومية الاحترافية ===== */}
                                      <DailyFollowupPanel
                    isOwner={isOwner} employees={scopedEmployees} requests={activeScopedRequests} departments={departments} vacationTypes={vacationTypes}
                    dueReturns={getDueReturnNotifications(activeEmployees, activeScopedRequests, vacationTypes)} onTab={setActiveTab} />
                  {/* ===== داشبورد مدير القسم المخصص ===== */}
                  {isDeptMgr && (() => {
                    const today = new Date().toISOString().split("T")[0];
                    const deptEmps = scopedEmployees;
                    const onVacNow = deptEmps.filter(emp => emp.status === "إجازة");
                    const atWork = deptEmps.filter(emp => emp.status !== "إجازة").length;
                    const pendingDept = requests.filter(r => r.status === "pending" && deptEmps.some(e => e.id === r.employee_id));
                    const deptRequests = requests.filter(r => deptEmps.some(e => e.id === r.employee_id) && r.status === "approved");
                    const vacPct = deptEmps.length > 0 ? Math.round((onVacNow.length / deptEmps.length) * 100) : 0;
                    const workPct = 100 - vacPct;

                    // هيكل القسم - تصنيف الموظفين حسب المنصب
                    const getRank = (pos: string) => {
                      if (!pos) return 4;
                      if (pos.includes("مدير")) return 1;
                      if (pos.includes("مهندس")) return 2;
                      if (pos.includes("مشرف")) return 3;
                      return 4;
                    };
                    const getRankLabel = (rank: number) => {
                      if (rank === 1) return { label: "المديرون", icon: "👔", color: "#7c3aed", bg: "linear-gradient(135deg,#ede9fe,#ddd6fe)" };
                      if (rank === 2) return { label: "المهندسون", icon: "👷", color: "#0369a1", bg: "linear-gradient(135deg,#e0f2fe,#bae6fd)" };
                      if (rank === 3) return { label: "المشرفون", icon: "👮", color: "#065f46", bg: "linear-gradient(135deg,#d1fae5,#a7f3d0)" };
                      return { label: "الموظفون", icon: "👨‍💼", color: "#92400e", bg: "linear-gradient(135deg,#fef3c7,#fde68a)" };
                    };
                    const grouped = [1,2,3,4].map(rank => ({
                      rank,
                      ...getRankLabel(rank),
                      emps: deptEmps.filter(e => getRank(e.position) === rank)
                    })).filter(g => g.emps.length > 0);

                    // أقرب عودة
                    const upcoming = requests
                      .filter(r => r.status === "approved" && deptEmps.some(e => e.id === r.employee_id))
                      .map(r => ({ ...r, backDate: getCalculatedDates(r.start_date, r.days).back }))
                      .filter(r => r.backDate > today)
                      .sort((a,b) => a.backDate.localeCompare(b.backDate))
                      .slice(0,5);

                    const greeting = getGreeting();

                    return (
                      <div style={{ display:"flex", flexDirection:"column", gap:"20px" }}>

                        {/* ===== بانر الترحيب الاحترافي ===== */}
                        <div style={{
                          background:"linear-gradient(135deg,#0f172a 0%,#1e1b4b 40%,#312e81 70%,#4338ca 100%)",
                          borderRadius:"24px", padding:"28px", color:"white", position:"relative", overflow:"hidden",
                          boxShadow:"0 20px 60px rgba(99,102,241,0.35)"
                        }}>
                          {/* دوائر زخرفية */}
                          <div style={{ position:"absolute", top:"-30px", left:"-30px", width:"180px", height:"180px", borderRadius:"50%", background:"rgba(255, 255, 255, 0.04)" }}/>
                          <div style={{ position:"absolute", bottom:"-50px", left:"20%", width:"220px", height:"220px", borderRadius:"50%", background:"rgba(255, 255, 255, 0.03)" }}/>
                          <div style={{ position:"absolute", top:"10px", right:"10px", width:"80px", height:"80px", borderRadius:"50%", background:"rgba(255, 255, 255, 0.05)" }}/>

                          <div style={{ position:"relative", zIndex:1 }}>
                            {/* التحية والاسم */}
                            <div style={{ display:"flex", alignItems:"center", gap:"12px", marginBottom:"6px" }}>
                              <span style={{ fontSize:"32px" }}>{greeting.emoji}</span>
                              <div>
                                <div style={{ fontSize:"11px", color:"rgba(255, 255, 255, 0.5)", marginBottom:"2px" }}>{greeting.text}</div>
                                <h2 style={{ margin:0, fontSize:"20px", fontWeight:"900" }}>{currentUser.name}</h2>
                              </div>
                            </div>
                            <div style={{ display:"inline-flex", alignItems:"center", gap:"6px", background:"rgba(255, 255, 255, 0.12)", borderRadius:"20px", padding:"4px 12px", marginBottom:"20px", border:"1px solid rgba(255, 255, 255, 0.15)" }}>
                              <Building2 size={13} style={{ color:"#a5b4fc" }}/>
                              <span style={{ fontSize:"12px", color:"#a5b4fc", fontWeight:"700" }}>{currentUser.dept_name}</span>
                            </div>

                            {/* الإحصائيات الـ 4 */}
                            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(100px, 1fr))", gap:"10px" }}>
                              {[
                                { label:"إجمالي الموظفين", value: deptEmps.length, color:"#a5b4fc", icon:"👥" },
                                { label:"في عمل الآن",      value: atWork,          color:"#6ee7b7", icon:"✅" },
                                { label:"في إجازة الآن",   value: onVacNow.length, color:"#fca5a5", icon:"🏖️" },
                                { label:"طلبات معلقة",     value: pendingDept.length, color: pendingDept.length > 0 ? "#fde68a" : "#6ee7b7", icon:"⏳" },
                              ].map(s => (
                                <div key={s.label} style={{ background:"rgba(255, 255, 255, 0.09)", borderRadius:"14px", padding:"14px 10px", textAlign:"center", border:"1px solid rgba(255, 255, 255, 0.1)", backdropFilter:"blur(10px)" }}>
                                  <div style={{ fontSize:"20px", marginBottom:"4px" }}>{s.icon}</div>
                                  <div style={{ fontSize:"26px", fontWeight:"900", color:s.color, lineHeight:1 }}>{s.value}</div>
                                  <div style={{ fontSize:"10px", color:"rgba(255, 255, 255, 0.6)", marginTop:"4px" }}>{s.label}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* ===== Pie Chart + شريط نسبة الحضور ===== */}
                        <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", padding:"20px", boxShadow:"0 2px 8px rgba(0, 0, 0, 0.06)" }}>
                          <div style={{ fontWeight:"900", fontSize:"15px", marginBottom:"16px", display:"flex", alignItems:"center", gap:"8px" }}>
                            <PieChart size={18} style={{ color:"#4f46e5" }}/> حالة موظفي القسم
                          </div>
                          <div style={{ display:"flex", alignItems:"center", gap:"24px", flexWrap:"wrap" }}>
                            <svg width="110" height="110" viewBox="0 0 120 120">
                              {deptEmps.length === 0 ? (
                                <circle cx="60" cy="60" r="50" fill="#e2e8f0"/>
                              ) : onVacNow.length === 0 ? (
                                <circle cx="60" cy="60" r="50" fill="#10b981"/>
                              ) : onVacNow.length === deptEmps.length ? (
                                <circle cx="60" cy="60" r="50" fill="#ef4444"/>
                              ) : (() => {
                                const angle = (onVacNow.length / deptEmps.length) * 2 * Math.PI;
                                const x1 = 60 + 50 * Math.sin(angle);
                                const y1 = 60 - 50 * Math.cos(angle);
                                const large = angle > Math.PI ? 1 : 0;
                                return <>
                                  <path d={`M60,60 L60,10 A50,50 0 ${large},1 ${x1},${y1} Z`} fill="#ef4444"/>
                                  <path d={`M60,60 L${x1},${y1} A50,50 0 ${1-large},1 60,10 Z`} fill="#10b981"/>
                                </>;
                              })()}
                              <circle cx="60" cy="60" r="32" fill="white"/>
                              <text x="60" y="57" textAnchor="middle" fontSize="13" fontWeight="bold" fill="#1e293b">{workPct}%</text>
                              <text x="60" y="70" textAnchor="middle" fontSize="8" fill="#94a3b8">حضور</text>
                            </svg>
                            <div style={{ flex:1, display:"flex", flexDirection:"column", gap:"10px" }}>
                              <div>
                                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:"4px" }}>
                                  <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                                    <div style={{ width:"10px", height:"10px", borderRadius:"2px", background:"#10b981" }}/>
                                    <span style={{ fontSize:"12px", fontWeight:"700", color:"#374151" }}>في عمل</span>
                                  </div>
                                  <span style={{ fontSize:"12px", fontWeight:"900", color:"#10b981" }}>{atWork} موظف</span>
                                </div>
                                <div style={{ height:"6px", background:"#f1f5f9", borderRadius:"3px" }}>
                                  <div style={{ height:"100%", width:`${workPct}%`, background:"linear-gradient(90deg, #10b981, #34d399)", borderRadius:"3px" }}/>
                                </div>
                              </div>
                              <div>
                                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:"4px" }}>
                                  <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                                    <div style={{ width:"10px", height:"10px", borderRadius:"2px", background:"#ef4444" }}/>
                                    <span style={{ fontSize:"12px", fontWeight:"700", color:"#374151" }}>في إجازة</span>
                                  </div>
                                  <span style={{ fontSize:"12px", fontWeight:"900", color:"#ef4444" }}>{onVacNow.length} موظف</span>
                                </div>
                                <div style={{ height:"6px", background:"#f1f5f9", borderRadius:"3px" }}>
                                  <div style={{ height:"100%", width:`${vacPct}%`, background:"linear-gradient(90deg, #ef4444, #f87171)", borderRadius:"3px" }}/>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* ===== هيكل القسم - قائمة منسدلة ===== */}
                        <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflow:"hidden", boxShadow:"0 2px 8px rgba(0, 0, 0, 0.06)" }}>
                          <div style={{ padding:"16px 20px", borderBottom:"1px solid #e2e8f0", fontWeight:"900", fontSize:"15px", display:"flex", alignItems:"center", gap:"8px" }}>
                            <Briefcase size={17} style={{ color:"#7c3aed" }}/> هيكل القسم
                          </div>
                          <div style={{ padding:"12px", display:"flex", flexDirection:"column", gap:"8px" }}>
                            {grouped.map(group => {
                              const groupKey = (myDeptId || "dept") + "_" + group.rank;
                              const isOpen = expandedDeptGroups[groupKey] !== false;
                              return (
                              <div key={group.rank} style={{ border:"1px solid #f1f5f9", borderRadius:"14px", overflow:"hidden" }}>
                                {/* رأس الفئة - قابل للطي */}
                                <div
                                  onClick={() => setExpandedDeptGroups(prev => ({ ...prev, [groupKey]: !isOpen }))}
                                  style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", cursor:"pointer", background: isOpen ? group.bg : "white", transition:"background 0.2s" }}>
                                  <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                                    <span style={{ fontSize:"16px" }}>{group.icon}</span>
                                    <span style={{ fontSize:"13px", fontWeight:"900", color:group.color }}>{group.label}</span>
                                    <span style={{ background:group.color+"20", color:group.color, fontSize:"11px", fontWeight:"700", padding:"2px 8px", borderRadius:"20px" }}>{group.emps.length}</span>
                                  </div>
                                  <span style={{ fontSize:"12px", color:group.color, transition:"transform 0.2s", display:"inline-block", transform: isOpen ? "rotate(180deg)" : "rotate(0deg)" }}>▼</span>
                                </div>
                                {/* محتوى الفئة */}
                                {isOpen && (
                                  <div style={{ display:"flex", flexDirection:"column", gap:"4px", padding:"8px", borderTop:"1px solid #f1f5f9" }}>
                                    {group.emps.map(emp => {
                                      const isVac = onVacNow.some(e => e.id === emp.id);
                                      return (
                                        <div key={emp.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"8px 12px", borderRadius:"10px", background: isVac ? "#fff1f2" : "#f8fafc", border:`1px solid ${isVac ? "#fecdd3" : "#f1f5f9"}` }}>
                                          <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                                            <div style={{ width:"32px", height:"32px", borderRadius:"50%", background:`linear-gradient(135deg, ${group.color}30, ${group.color}15)`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"13px", fontWeight:"900", color:group.color, flexShrink:0 }}>
                                              {emp.name.charAt(0)}
                                            </div>
                                            <div>
                                              <div style={{ fontWeight:"700", fontSize:"13px", color:"#1e293b" }}>{emp.name}</div>
                                              <div style={{ fontSize:"10px", color:"#94a3b8" }}>{emp.position}</div>
                                            </div>
                                          </div>
                                          <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                                            <span style={{ fontSize:"10px", fontWeight:"700", color:"#64748b" }}>{emp.balance} يوم</span>
                                            <span style={{ padding:"2px 8px", borderRadius:"20px", fontSize:"10px", fontWeight:"700", background: isVac ? "#fee2e2" : "#dcfce7", color: isVac ? "#dc2626" : "#16a34a" }}>
                                              {isVac ? "إجازة" : "عمل"}
                                            </span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )})}
                          </div>
                        </div>

                        {/* ===== 3 جداول في Row ===== */}
                        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(260px, 1fr))", gap:"16px" }}>

                          {/* أعلى رصيد */}
                          <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflow:"hidden", boxShadow:"0 2px 8px rgba(0, 0, 0, 0.06)" }}>
                            <div style={{ padding:"14px 16px", background:"linear-gradient(135deg, #eef2ff, #e0e7ff)", borderBottom:"1px solid #e2e8f0", fontWeight:"900", fontSize:"13px", color:"#4f46e5", display:"flex", alignItems:"center", gap:"6px" }}>
                              🏆 أعلى رصيد في القسم
                            </div>
                            {[...deptEmps].sort((a,b) => b.balance - a.balance).slice(0,5).map((emp,i) => (
                              <div key={emp.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:"1px solid #f8fafc" }}>
                                <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                                  <span style={{ fontWeight:"900", color: i === 0 ? "#f59e0b" : "#cbd5e1", fontSize:"14px" }}>{i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i+1}`}</span>
                                  <div>
                                    <div style={{ fontWeight:"700", fontSize:"12px" }}>{emp.name}</div>
                                    <div style={{ fontSize:"10px", color:"#94a3b8" }}>{emp.position || "-"}</div>
                                  </div>
                                </div>
                                <span style={{ background:"#eef2ff", color:"#4f46e5", borderRadius:"20px", padding:"3px 10px", fontSize:"11px", fontWeight:"700" }}>{emp.balance} يوم</span>
                              </div>
                            ))}
                          </div>

                          {/* أكتر أيام عمل */}
                          <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflow:"hidden", boxShadow:"0 2px 8px rgba(0, 0, 0, 0.06)" }}>
                            <div style={{ padding:"14px 16px", background:"linear-gradient(135deg, #f0fdf4, #dcfce7)", borderBottom:"1px solid #e2e8f0", fontWeight:"900", fontSize:"13px", color:"#16a34a", display:"flex", alignItems:"center", gap:"6px" }}>
                              💪 أكثر أيام عمل بعد العودة
                            </div>
                            {(() => {
                              const ranked = [...deptEmps]
                                .map(emp => ({ ...emp, workedDays: calculateCurrentPeriodDays(emp, requests, vacationTypes) }))
                                .filter(emp => emp.workedDays > 0)
                                .sort((a,b) => b.workedDays - a.workedDays)
                                .slice(0,5);
                              return ranked.length > 0 ? ranked.map((emp,i) => (
                                <div key={emp.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:"1px solid #f8fafc" }}>
                                  <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                                    <span style={{ fontWeight:"900", color:"#94a3b8", fontSize:"11px" }}>#{i+1}</span>
                                    <div>
                                      <div style={{ fontWeight:"700", fontSize:"12px" }}>{emp.name}</div>
                                      <div style={{ fontSize:"10px", color:"#94a3b8" }}>{emp.position || "-"}</div>
                                    </div>
                                  </div>
                                  <span style={{ background:"#dcfce7", color:"#16a34a", borderRadius:"20px", padding:"3px 10px", fontSize:"11px", fontWeight:"700" }}>{emp.workedDays} يوم</span>
                                </div>
                              )) : <div style={{ padding:"20px", textAlign:"center", color:"#94a3b8", fontSize:"12px" }}>لا توجد بيانات</div>;
                            })()}
                          </div>

                          {/* أقرب عودة */}
                          <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflow:"hidden", boxShadow:"0 2px 8px rgba(0, 0, 0, 0.06)" }}>
                            <div style={{ padding:"14px 16px", background:"linear-gradient(135deg, #fff7ed, #fef3c7)", borderBottom:"1px solid #e2e8f0", fontWeight:"900", fontSize:"13px", color:"#ea580c", display:"flex", alignItems:"center", gap:"6px" }}>
                              📅 أقرب مواعيد العودة
                            </div>
                            {upcoming.length > 0 ? upcoming.map((r,i) => (
                              <div key={r.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:"1px solid #f8fafc" }}>
                                <div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
                                  <span style={{ fontWeight:"900", color:"#94a3b8", fontSize:"11px" }}>#{i+1}</span>
                                  <div style={{ fontWeight:"700", fontSize:"12px" }}>{r.employee_name}</div>
                                </div>
                                <span style={{ background:"#fff7ed", color:"#ea580c", borderRadius:"20px", padding:"3px 10px", fontSize:"11px", fontWeight:"700" }}>{formatDate(r.backDate)}</span>
                              </div>
                            )) : <div style={{ padding:"20px", textAlign:"center", color:"#94a3b8", fontSize:"12px" }}>لا يوجد موظفون في إجازة</div>}
                          </div>

                        </div>
                      </div>
                    );
                  })()}

                  {/* ===== داشبورد الأدمن العادي ===== */}
                  {!isDeptMgr && <>
                  {/* ===== الطقس بالموقع الفعلي ===== */}
                  <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", padding:"18px 20px", boxShadow:"0 2px 8px rgba(0,0,0,.05)" }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"12px", flexWrap:"wrap", marginBottom:"14px" }}>
                      <div><h3 style={{ margin:0, fontSize:"16px", fontWeight:"900", color:"#1e293b" }}>الطقس في موقعك الفعلي</h3><p style={{ margin:"4px 0 0", color:"#64748b", fontSize:"11px" }}>{weatherData?.timezone ? `التوقيت المحلي: ${weatherData.timezone}` : "يتم تحديد الموقع من المتصفح"}</p></div>
                      <button onClick={loadActualWeather} disabled={weatherLoading} style={{ border:"1px solid #cbd5e1", background:"#f8fafc", color:"#475569", borderRadius:"10px", padding:"8px 12px", cursor:weatherLoading ? "wait" : "pointer", fontWeight:"700" }}>{weatherLoading ? "جاري التحديث..." : "تحديث الطقس"}</button>
                    </div>
                    {weatherError && <div style={{ color:"#b45309", background:"#fffbeb", borderRadius:"10px", padding:"10px 12px", fontSize:"12px", fontWeight:"700" }}>{weatherError}</div>}
                    {weatherLoading && !weatherData && <div style={{ color:"#64748b", fontSize:"12px" }}>جاري تحميل بيانات الطقس...</div>}
                    {weatherData && <>
                      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))", gap:"10px" }}>
                        <div style={{ background:"#eff6ff", borderRadius:"12px", padding:"12px", textAlign:"center" }}><div style={{ color:"#64748b", fontSize:"11px" }}>الصغرى اليوم</div><div style={{ color:"#2563eb", fontSize:"23px", fontWeight:"900" }}>{weatherData.min}°</div></div>
                        <div style={{ background:"#fff7ed", borderRadius:"12px", padding:"12px", textAlign:"center" }}><div style={{ color:"#64748b", fontSize:"11px" }}>الكبرى اليوم</div><div style={{ color:"#ea580c", fontSize:"23px", fontWeight:"900" }}>{weatherData.max}°</div></div>
                        <div style={{ background:"#ecfeff", borderRadius:"12px", padding:"12px", textAlign:"center" }}><div style={{ color:"#64748b", fontSize:"11px" }}>الرطوبة الآن</div><div style={{ color:"#0891b2", fontSize:"23px", fontWeight:"900" }}>{weatherData.humidity}%</div></div>
                        <div style={{ background:"#f0fdf4", borderRadius:"12px", padding:"12px", textAlign:"center" }}><div style={{ color:"#64748b", fontSize:"11px" }}>سرعة الرياح</div><div style={{ color:"#16a34a", fontSize:"23px", fontWeight:"900" }}>{weatherData.wind} <span style={{ fontSize:"11px" }}>{weatherData.windUnit}</span></div></div>
                        <div style={{ background:"#f5f3ff", borderRadius:"12px", padding:"12px", textAlign:"center" }}><div style={{ color:"#64748b", fontSize:"11px" }}>الوقت المحلي للموقع</div><div style={{ color:"#7c3aed", fontSize:"16px", fontWeight:"900", direction:"ltr" }}>{currentTime.toLocaleTimeString("ar-EG", { timeZone: weatherData.timezone, hour:"2-digit", minute:"2-digit", second:"2-digit" })}</div></div>
                      </div>
                      <div style={{ marginTop:"16px" }}>
                        <div style={{ fontWeight:"900", color:"#334155", fontSize:"14px", marginBottom:"10px" }}>توقعات الأيام الخمسة القادمة</div>
                        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))", gap:"10px" }}>
                          {(weatherData.forecast || []).map((day: any, index: number) => {
                            const code = Number(day.code);
                            const description = code === 0 ? "صافي" : code <= 3 ? "غائم جزئيًا" : code <= 48 ? "ضباب" : code <= 67 ? "أمطار" : code <= 77 ? "ثلوج" : code <= 82 ? "زخات" : "عواصف";
                            const dateLabel = new Date(`${day.date}T00:00:00`).toLocaleDateString("ar-EG", { weekday:"short", day:"numeric", month:"short" });
                            return <div key={day.date || index} style={{ background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"14px", padding:"12px", textAlign:"center" }}>
                              <div style={{ color:"#475569", fontWeight:"900", fontSize:"12px" }}>{index === 0 ? "اليوم" : dateLabel}</div>
                              <div style={{ color:"#64748b", fontSize:"11px", margin:"5px 0" }}>{description}</div>
                              <div style={{ display:"flex", justifyContent:"center", gap:"10px", direction:"ltr", fontWeight:"900" }}><span style={{ color:"#2563eb" }}>{day.min}°</span><span style={{ color:"#ea580c" }}>{day.max}°</span></div>
                              <div style={{ color:"#0891b2", fontSize:"11px", marginTop:"6px" }}>رطوبة {day.humidity}%</div>
                              <div style={{ color:"#16a34a", fontSize:"11px", marginTop:"3px" }}>رياح {day.wind} {weatherData.windUnit}</div>
                            </div>;
                          })}
                        </div>
                      </div>
                    </>}
                  </div>
                  {/* شريط الأدوات العلوي */}
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"12px", flexWrap:"wrap" }}>
                    {/* حالة الاتصال */}
                    <div style={{ display:"flex", alignItems:"center", gap:"8px", padding:"8px 16px", borderRadius:"20px", background: isOnline ? "#dcfce7" : "#fee2e2", color: isOnline ? "#16a34a" : "#dc2626", fontSize:"13px", fontWeight:"700" }}>
                      {isOnline ? <Wifi size={16}/> : <WifiOff size={16}/>}
                      {isOnline ? "متصل" : "غير متصل"}
                    </div>

                    <div style={{ display:"flex", gap:"10px", flexWrap:"wrap" }}>
                      {/* زر الإشعارات - بيعرض الحالة الحقيقية */}
                      {(() => {
                        const permission = typeof Notification !== "undefined" ? Notification.permission : "default";
                        const isGranted = permission === "granted";
                        const isDenied = permission === "denied";
                        return (
                          <button onClick={enablePushNotifications} style={{
                            display:"flex", alignItems:"center", gap:"8px",
                            background: isGranted ? "#dcfce7" : isDenied ? "#fee2e2" : "#f1f5f9",
                            color: isGranted ? "#16a34a" : isDenied ? "#dc2626" : "#64748b",
                            border: `1px solid ${isGranted ? "#bbf7d0" : isDenied ? "#fecaca" : "#e2e8f0"}`,
                            borderRadius:"14px", padding:"10px 18px",
                            fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit",
                          }}>
                            <Bell size={16}/>
                            {isGranted ? "إشعارات المتصفح مفعّلة ✅" : isDenied ? "الإشعارات محجوبة ⚠️" : "تفعيل إشعارات المتصفح 🔔"}
                          </button>
                        );
                      })()}

                      {/* زر النسخ الاحتياطي */}
                      {lastBackup && <span style={{ color:"#64748b", fontSize:"12px", alignSelf:"center" }}>آخر نسخة: {lastBackup}</span>}
                      <button onClick={handleBackup} disabled={backupLoading} style={{
                        display:"flex", alignItems:"center", gap:"8px",
                        background: backupLoading ? "#94a3b8" : "linear-gradient(135deg, #10b981, #059669)",
                        color:"white", border:"none", borderRadius:"14px",
                        padding:"10px 18px", fontWeight:"700", cursor: backupLoading ? "not-allowed" : "pointer",
                        fontSize:"13px", fontFamily:"inherit",
                      }}>
                        {backupLoading ? <><RefreshCw size={16} style={{ animation:"spin 1s linear infinite" }}/> جاري...</> : <><Download size={16}/> Google Sheets</>}
                      </button>
                      <button onClick={saveVersionedBackup} disabled={backupLoading} style={{ display:"flex", alignItems:"center", gap:"8px", background:"linear-gradient(135deg,#7c3aed,#4f46e5)", color:"white", border:"none", borderRadius:"14px", padding:"10px 18px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}>حفظ نسخة Supabase</button>
                      <button onClick={loadBackupVersions} style={{ display:"flex", alignItems:"center", gap:"8px", background:"#eef2ff", color:"#4f46e5", border:"1px solid #c7d2fe", borderRadius:"14px", padding:"10px 18px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}>إصدارات النسخ</button>
                    </div>
                  </div>


                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(200px, 1fr))", gap:"16px" }}>
                    {[
                      { label:"إجمالي الموظفين", value: stats.totalEmployees, icon: Users, grad:["#3b82f6","#2563eb"], text:"#1e293b", tab:"employees" },
                      { label:"طلبات معلقة", value: stats.pendingRequests, icon: Clock, grad:["#f59e0b","#d97706"], text:"#d97706", tab:"requests" },
                      { label:"في إجازة الآن", value: stats.onVacationNow, icon: CheckCircle, grad:["#10b981","#059669"], text:"#059669", tab:"active_vacations" },
                      { label:"متوسط الرصيد", value: stats.avgBalance, icon: TrendingUp, grad:["#a855f7","#9333ea"], text:"#9333ea", tab:"employees" },
                    ].map((card) => (
                      <div key={card.label} className="owner-stat-card" title="اضغط للعرض" onClick={() => setActiveTab((card as any).tab)} style={{ cursor:"pointer",
                        background:"white", borderRadius:"20px", padding:"22px",
                        border:"1px solid #eef0f6", boxShadow:"0 10px 28px rgba(30, 41, 59, 0.06)",
                        display:"flex", alignItems:"center", gap:"16px",
                        transition:"transform 0.25s ease, box-shadow 0.25s ease",
                      }} onMouseEnter={(e)=>{e.currentTarget.style.transform="translateY(-4px)"; e.currentTarget.style.boxShadow="0 18px 40px rgba(30, 41, 59, 0.12)";}} onMouseLeave={(e)=>{e.currentTarget.style.transform="translateY(0)"; e.currentTarget.style.boxShadow="0 10px 28px rgba(30, 41, 59, 0.06)";}}>
                        <div style={{
                          width:"52px", height:"52px", borderRadius:"15px", flexShrink:0,
                          background:`linear-gradient(135deg, ${card.grad[0]}, ${card.grad[1]})`,
                          display:"flex", alignItems:"center", justifyContent:"center",
                          boxShadow:`0 8px 18px ${card.grad[0]}55`,
                        }}>
                          <card.icon size={24} className="text-white" />
                        </div>
                        <div>
                          <p style={{ fontSize:"12.5px", color:"#94a3b8", fontWeight:"700", margin:"0 0 4px" }}>{card.label}</p>
                          <h3 style={{ fontSize:"26px", fontWeight:"900", margin:0, color: card.text }}>{card.value}</h3>
                        </div>
                      </div>
                    ))}
                  </div>
                  {/* ===== Advanced Analytics Strip ===== */}
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(180px, 1fr))", gap:"14px" }}>
                    {/* نسبة الحضور */}
                    {(() => {
                      const attendRate = stats.totalEmployees > 0 ? Math.round((stats.atWorkNow / stats.totalEmployees) * 100) : 0;
                      return (
                        <div className="owner-stat-card" style={{ background:"white", borderRadius:"18px", padding:"20px", border:"1px solid #eef0f6", boxShadow:"0 8px 22px rgba(30, 41, 59, 0.05)", transition:"transform 0.25s ease, box-shadow 0.25s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.transform="translateY(-3px)"; e.currentTarget.style.boxShadow="0 14px 32px rgba(30, 41, 59, 0.1)";}} onMouseLeave={(e)=>{e.currentTarget.style.transform="translateY(0)"; e.currentTarget.style.boxShadow="0 8px 22px rgba(30, 41, 59, 0.05)";}}>
                          <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"14px" }}>
                            <div style={{ width:"32px", height:"32px", borderRadius:"10px", background:"linear-gradient(135deg, #6366f1, #4f46e5)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                              <Target size={15} className="text-white" />
                            </div>
                            <span style={{ fontSize:"12.5px", color:"#64748b", fontWeight:"700" }}>نسبة الحضور</span>
                          </div>
                          <div style={{ fontSize:"27px", fontWeight:"900", color:"#4f46e5" }}>{attendRate}%</div>
                          <div style={{ marginTop:"10px", height:"7px", background:"#eef0f6", borderRadius:"99px", overflow:"hidden" }}>
                            <div style={{ height:"100%", width:`${attendRate}%`, background:"linear-gradient(90deg, #4f46e5, #7c3aed)", borderRadius:"99px", transition:"width 0.4s ease" }}/>
                          </div>
                        </div>
                      );
                    })()}
                    {/* إجمالي أيام الإجازات */}
                    <div className="owner-stat-card" style={{ background:"white", borderRadius:"18px", padding:"20px", border:"1px solid #eef0f6", boxShadow:"0 8px 22px rgba(30, 41, 59, 0.05)", transition:"transform 0.25s ease, box-shadow 0.25s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.transform="translateY(-3px)"; e.currentTarget.style.boxShadow="0 14px 32px rgba(30, 41, 59, 0.1)";}} onMouseLeave={(e)=>{e.currentTarget.style.transform="translateY(0)"; e.currentTarget.style.boxShadow="0 8px 22px rgba(30, 41, 59, 0.05)";}}>
                      <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"14px" }}>
                        <div style={{ width:"32px", height:"32px", borderRadius:"10px", background:"linear-gradient(135deg, #f59e0b, #d97706)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          <Award size={15} className="text-white" />
                        </div>
                        <span style={{ fontSize:"12.5px", color:"#64748b", fontWeight:"700" }}>إجمالي أيام الإجازات</span>
                      </div>
                      <div style={{ fontSize:"27px", fontWeight:"900", color:"#d97706" }}>{stats.totalVacationDays}</div>
                      <div style={{ fontSize:"11px", color:"#94a3b8", marginTop:"6px", fontWeight:"600" }}>يوم مجموع مُوافق عليه</div>
                    </div>
                    {/* موظفين رصيدهم منخفض */}
                    {(() => {
                      const lowCount = activeEmployees.filter(e => e.balance < 5).length;
                      return (
                        <div className="owner-stat-card" style={{ background: lowCount > 0 ? "#fff7ed" : "white", borderRadius:"18px", padding:"20px", border:`1px solid ${lowCount > 0 ? "#fed7aa" : "#eef0f6"}`, boxShadow:"0 8px 22px rgba(30, 41, 59, 0.05)", transition:"transform 0.25s ease, box-shadow 0.25s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.transform="translateY(-3px)"; e.currentTarget.style.boxShadow="0 14px 32px rgba(30, 41, 59, 0.1)";}} onMouseLeave={(e)=>{e.currentTarget.style.transform="translateY(0)"; e.currentTarget.style.boxShadow="0 8px 22px rgba(30, 41, 59, 0.05)";}}>
                          <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"14px" }}>
                            <div style={{ width:"32px", height:"32px", borderRadius:"10px", background: lowCount > 0 ? "linear-gradient(135deg, #f97316, #ea580c)" : "linear-gradient(135deg, #94a3b8, #64748b)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                              <Flame size={15} className="text-white" />
                            </div>
                            <span style={{ fontSize:"12.5px", color:"#64748b", fontWeight:"700" }}>رصيد منخفض</span>
                          </div>
                          <div style={{ fontSize:"27px", fontWeight:"900", color: lowCount > 0 ? "#ea580c" : "#10b981" }}>{lowCount}</div>
                          <div style={{ fontSize:"11px", color:"#94a3b8", marginTop:"6px", fontWeight:"600" }}>موظف أقل من 5 أيام</div>
                        </div>
                      );
                    })()}
                    {/* معدل الموافقة */}
                    {(() => {
                      const total = requests.length;
                      const approved = requests.filter(r => r.status === "approved").length;
                      const rate = total > 0 ? Math.round((approved / total) * 100) : 0;
                      return (
                        <div className="owner-stat-card" style={{ background:"white", borderRadius:"18px", padding:"20px", border:"1px solid #eef0f6", boxShadow:"0 8px 22px rgba(30, 41, 59, 0.05)", transition:"transform 0.25s ease, box-shadow 0.25s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.transform="translateY(-3px)"; e.currentTarget.style.boxShadow="0 14px 32px rgba(30, 41, 59, 0.1)";}} onMouseLeave={(e)=>{e.currentTarget.style.transform="translateY(0)"; e.currentTarget.style.boxShadow="0 8px 22px rgba(30, 41, 59, 0.05)";}}>
                          <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"14px" }}>
                            <div style={{ width:"32px", height:"32px", borderRadius:"10px", background:"linear-gradient(135deg, #10b981, #059669)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                              <Eye size={15} className="text-white" />
                            </div>
                            <span style={{ fontSize:"12.5px", color:"#64748b", fontWeight:"700" }}>معدل الموافقة</span>
                          </div>
                          <div style={{ fontSize:"27px", fontWeight:"900", color:"#059669" }}>{rate}%</div>
                          <div style={{ fontSize:"11px", color:"#94a3b8", marginTop:"6px", fontWeight:"600" }}>{approved} من {total} طلب</div>
                        </div>
                      );
                    })()}
                  </div>

                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(300px, 1fr))", gap:"16px" }}>
                    <div style={{ background:"white", borderRadius:"22px", border:"1px solid #eef0f6", boxShadow:"0 10px 28px rgba(30, 41, 59, 0.06)", overflow:"hidden" }}>
                      <div style={{ padding:"20px 22px", borderBottom:"1px solid #f1f2f8", display:"flex", alignItems:"center", gap:"10px" }}>
                        <div style={{ width:"34px", height:"34px", borderRadius:"11px", background:"linear-gradient(135deg, #6366f1, #4f46e5)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          <ArrowUpRight size={16} className="text-white" />
                        </div>
                        <h4 style={{ margin:0, fontWeight:"900", fontSize:"14.5px", color:"#1e293b" }}>الأعلى رصيداً</h4>
                      </div>
                      <div style={{ padding:"10px 14px 14px" }}>
                        {topBalances.length > 0 ? topBalances.map((emp, idx) => (
                          <div key={emp.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"11px 10px", borderRadius:"13px", transition:"background 0.2s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.background="#f8fafc";}} onMouseLeave={(e)=>{e.currentTarget.style.background="transparent";}}>
                            <div style={{ display:"flex", alignItems:"center", gap:"12px" }}>
                              <span style={{
                                width:"26px", height:"26px", borderRadius:"9px", flexShrink:0,
                                background: idx < 3 ? "linear-gradient(135deg, #6366f1, #8b5cf6)" : "#f1f5f9",
                                color: idx < 3 ? "white" : "#94a3b8",
                                display:"flex", alignItems:"center", justifyContent:"center",
                                fontSize:"12px", fontWeight:"800",
                              }}>{idx+1}</span>
                              <span style={{ fontWeight:"700", fontSize:"13.5px", color:"#1e293b" }}>{emp.name}</span>
                            </div>
                            <span style={{ background:"#eef2ff", color:"#4f46e5", padding:"5px 12px", borderRadius:"99px", fontWeight:"800", fontSize:"12.5px", whiteSpace:"nowrap" }}>{emp.balance} يوم</span>
                          </div>
                        )) : <div style={{ textAlign:"center", color:"#94a3b8", padding:"28px 0", fontSize:"13px" }}>لا توجد بيانات</div>}
                      </div>
                    </div>
                    <div style={{ background:"white", borderRadius:"22px", border:"1px solid #eef0f6", boxShadow:"0 10px 28px rgba(30, 41, 59, 0.06)", overflow:"hidden" }}>
                      <div style={{ padding:"20px 22px", borderBottom:"1px solid #f1f2f8", display:"flex", alignItems:"center", gap:"10px" }}>
                        <div style={{ width:"34px", height:"34px", borderRadius:"11px", background:"linear-gradient(135deg, #10b981, #059669)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          <Calendar size={16} className="text-white" />
                        </div>
                        <h4 style={{ margin:0, fontWeight:"900", fontSize:"14.5px", color:"#1e293b" }}>أقرب مواعيد العودة</h4>
                      </div>
                      <div style={{ padding:"10px 14px 14px" }}>
                        {comingBackSoon.length > 0 ? comingBackSoon.map(req => (
                          <div key={req.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"11px 10px", borderRadius:"13px", transition:"background 0.2s ease" }} onMouseEnter={(e)=>{e.currentTarget.style.background="#f8fafc";}} onMouseLeave={(e)=>{e.currentTarget.style.background="transparent";}}>
                            <span style={{ fontWeight:"700", fontSize:"13.5px", color:"#1e293b" }}>{req.employee_name}</span>
                            <span style={{ background:"#ecfdf5", color:"#059669", padding:"5px 12px", borderRadius:"99px", fontWeight:"800", fontSize:"12.5px", whiteSpace:"nowrap" }}>{formatDate(req.backDate)}</span>
                          </div>
                        )) : <div style={{ textAlign:"center", color:"#94a3b8", padding:"28px 0", fontSize:"13px" }}>لا توجد بيانات</div>}
                      </div>
                    </div>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(280px, 1fr))", gap:"16px" }}>
                    <div style={{ background:"white", borderRadius:"22px", border:"1px solid #eef0f6", boxShadow:"0 10px 28px rgba(30, 41, 59, 0.06)", padding:"22px", gridColumn:"span 2" }}>
                      <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"18px" }}>
                        <div style={{ width:"34px", height:"34px", borderRadius:"11px", background:"linear-gradient(135deg, #6366f1, #4f46e5)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          <BarChart2 size={16} className="text-white" />
                        </div>
                        <h4 style={{ margin:0, fontWeight:"900", fontSize:"14.5px", color:"#1e293b" }}>أكثر الموظفين أيام عمل بعد العودة</h4>
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
                        {(() => {
                          const topWorked = [...employees]
                            .map(emp => ({ ...emp, workedDays: calculateCurrentPeriodDays(emp, requests, vacationTypes) }))
                            .filter(emp => emp.workedDays > 0)
                            .sort((a: any, b: any) => b.workedDays - a.workedDays)
                            .slice(0, 7);
                          const maxDays = (topWorked[0] as any)?.workedDays || 1;
                          return topWorked.length > 0 ? topWorked.map((emp: any, i) => (
                            <div key={emp.id} style={{ display:"flex", alignItems:"center", gap:"12px" }}>
                              <span style={{ color:"#94a3b8", fontWeight:"800", fontSize:"12.5px", minWidth:"22px" }}>#{i+1}</span>
                              <div style={{ flex:1 }}>
                                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:"6px" }}>
                                  <span style={{ fontWeight:"700", fontSize:"13px", color:"#1e293b" }}>{emp.name}</span>
                                  <span style={{ color:"#4f46e5", fontWeight:"800", fontSize:"13px" }}>{emp.workedDays} يوم</span>
                                </div>
                                <div style={{ height:"7px", background:"#eef0f6", borderRadius:"99px", overflow:"hidden" }}>
                                  <div style={{ height:"100%", background:"linear-gradient(90deg, #6366f1, #8b5cf6)", borderRadius:"99px", width:`${(emp.workedDays / maxDays) * 100}%`, transition:"width 0.4s" }}></div>
                                </div>
                              </div>
                            </div>
                          )) : <div style={{ textAlign:"center", color:"#94a3b8", padding:"28px 0", fontSize:"13px" }}>لا توجد بيانات عودة بعد</div>;
                        })()}
                      </div>
                    </div>
                    <div style={{ background:"white", borderRadius:"22px", border:"1px solid #eef0f6", boxShadow:"0 10px 28px rgba(30, 41, 59, 0.06)", padding:"22px" }}>
                      <div style={{ display:"flex", alignItems:"center", gap:"10px", marginBottom:"18px" }}>
                        <div style={{ width:"34px", height:"34px", borderRadius:"11px", background:"linear-gradient(135deg, #a855f7, #9333ea)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          <PieChart size={16} className="text-white" />
                        </div>
                        <h4 style={{ margin:0, fontWeight:"900", fontSize:"14.5px", color:"#1e293b" }}>أنواع الإجازات</h4>
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", gap:"12px" }}>
                        {vacationByType.length > 0 ? vacationByType.map(item => (
                          <div key={item.name} style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                            <div style={{ display:"flex", alignItems:"center", gap:"10px" }}>
                              <div style={{ width:"10px", height:"10px", borderRadius:"3px", background: item.color, flexShrink:0 }}></div>
                              <span style={{ fontSize:"13px", color:"#475569", fontWeight:"600" }}>{item.name}</span>
                            </div>
                            <span style={{ fontWeight:"800", fontSize:"13.5px", color:"#1e293b" }}>{item.count}</span>
                          </div>
                        )) : <div style={{ textAlign:"center", color:"#94a3b8", padding:"28px 0", fontSize:"13px" }}>لا توجد بيانات</div>}
                      </div>
                    </div>
                  </div>
                  </>}
                </div>
              )}

              {/* ===== EMPLOYEES ===== */}
              {activeTab === "employees" && !showArchive && (
                <div className="space-y-5">
                  {/* شريط الأدوات */}
                  <div style={{ background:"white", borderRadius:"20px", padding:"16px 20px", border:"1px solid #e2e8f0", display:"flex", alignItems:"center", gap:"12px", flexWrap:"wrap", boxShadow:"0 1px 4px rgba(0, 0, 0, 0.05)" }}>
                    {/* بحث */}
                    <div style={{ position:"relative", flex:"1", minWidth:"200px" }}>
                      <Search style={{ position:"absolute", right:"14px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={16} />
                      <input
                        style={{ width:"100%", paddingRight:"40px", paddingLeft:"14px", paddingTop:"10px", paddingBottom:"10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"13px", outline:"none", boxSizing:"border-box" }}
                        placeholder="ابحث بالاسم أو الكود..."
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                      />
                    </div>
                    {/* فلتر المناصب - تحديد المنصب يحدد الأقسام الظاهرة في فلتر الأقسام */}
                    {distinctPositions.length > 0 && <MultiSelectDropdown options={distinctPositions} selected={employeePositionFilters} onChange={setEmployeePositionFilters} label="المناصب" minWidth="200px" />}
                    {/* فلتر الأقسام بنفس قائمة التحديد المتعدد المستخدمة في الطلبات */}
                    {!isDeptMgr && departmentOptionsForFilter.length > 0 && <MultiSelectDropdown options={departmentOptionsForFilter} selected={employeeDepartmentFilters} onChange={setEmployeeDepartmentFilters} label="الأقسام" minWidth="220px" />}
                    {!isDeptMgr && branches.length > 0 && <select style={{ padding:"10px 14px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"13px", outline:"none", color:"#475569" }} value={branchFilter} onChange={e => setBranchFilter(e.target.value)}><option value="all">كل الفروع</option><option value="none">بدون فرع</option>{branches.filter((b:any) => b.is_active !== false).map((branch:any) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>}
                    <select style={{ padding:"10px 14px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"13px", outline:"none", color:"#475569" }} value={empStatusFilter} onChange={(e) => setEmpStatusFilter(e.target.value)}>
                      <option value="all">كل الحالات</option>
                      <option value="عمل">🟢 في العمل</option>
                      <option value="إجازة">🟡 في إجازة</option>
                    </select>
                    {/* فلترة بتاريخ التعيين */}
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>تعيين من:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={empHireFrom} onChange={e => setEmpHireFrom(e.target.value)} />
                    </div>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={empHireTo} onChange={e => setEmpHireTo(e.target.value)} />
                    </div>
                    {(empHireFrom || empHireTo || branchFilter !== "all" || employeeDepartmentFilters.length > 0 || employeePositionFilters.length > 0) && (
                      <button onClick={() => { setEmpHireFrom(""); setEmpHireTo(""); setBranchFilter("all"); setEmployeeDepartmentFilters([]); setEmployeePositionFilters([]); }}
                        style={{ padding:"9px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                        ✕ مسح الفلاتر
                      </button>
                    )}
                    {/* أزرار */}
                    <div style={{ display:"flex", gap:"8px", marginRight:"auto", flexWrap:"wrap" }}>
                      <button onClick={selectAllEmployees} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 14px", background:"#eef2ff", color:"#4338ca", border:"1px solid #c7d2fe", borderRadius:"12px", fontSize:"13px", fontWeight:"800", cursor:"pointer" }}>
                        ✓ {filteredEmployees.length > 0 && filteredEmployees.every(emp => selectedEmployeeIds.includes(String(emp.id))) ? "إلغاء تحديد الكل" : "تحديد الكل"}
                      </button>
                      {selectedEmployeeIds.length > 0 && <>
                        <button onClick={() => setSelectedEmployeeIds([])} style={{ padding:"10px 14px", background:"#fff1f2", color:"#dc2626", border:"1px solid #fecdd3", borderRadius:"12px", fontSize:"13px", fontWeight:"800", cursor:"pointer" }}>إلغاء ({selectedEmployeeIds.length})</button>
                        <button onClick={exportSelectedEmployees} style={{ padding:"10px 14px", background:"#0f766e", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"800", cursor:"pointer" }}>تصدير المحدد</button>
                        <button onClick={handleDeleteSelectedEmployees} style={{ padding:"10px 14px", background:"#dc2626", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"800", cursor:"pointer" }}>حذف المحدد ({selectedEmployeeIds.length})</button>
                      </>}
                      <button onClick={() => setShowImportModal(true)} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"#059669", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>
                        <Upload size={15} /> Excel
                      </button>
                      <button onClick={() => setShowAddEmp(true)} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"#4f46e5", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>
                        <UserPlus size={15} /> موظف جديد
                      </button>
                      <button onClick={() => exportToExcel(filteredEmployees, "قائمة_الموظفين")} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"#1e293b", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>
                        <Download size={15} /> تصدير
                      </button>
                      <button onClick={() => setShowArchive(true)} title="الموظفون المؤرشفون" style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background: scopedArchivedEmployees.length > 0 ? "#d97706" : "#94a3b8", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>
                        <Archive size={15} /> الأرشيف ({scopedArchivedEmployees.length})
                      </button>
                      <button onClick={() => { setShowBalanceLog(true); fetchBalanceLogs(); }} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"#059669", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>
                        💰 سجل حركات الرصيد
                      </button>
                    </div>
                  </div>

                  {/* عداد النتائج */}
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 4px" }}>
                    <span style={{ fontSize:"13px", color:"#64748b", fontWeight:"600" }}>
                      إجمالي: <span style={{ color:"#4f46e5", fontWeight:"900" }}>{filteredEmployees.length}</span> موظف
                      {filteredEmployees.filter(e => getEmployeeStatus(e) === "إجازة").length > 0 && (
                        <span style={{ marginRight:"12px", color:"#d97706" }}>
                          🟡 في إجازة: <strong>{filteredEmployees.filter(e => getEmployeeStatus(e) === "إجازة").length}</strong>
                        </span>
                      )}
                    </span>
                  </div>

                  {/* الجدول مع scroll أفقي */}
                  <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", boxShadow:"0 1px 4px rgba(0, 0, 0, 0.05)", overflow:"hidden" }}>
                    <div style={{ overflowX:"auto", overflowY:"auto", maxHeight:"calc(100vh - 280px)" }}>
                      <table style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                        <thead>
                          <tr style={{ background:"linear-gradient(90deg, #3b82f6 0%, #f59e0b 14%, #a855f7 28%, #ef4444 42%, #10b981 56%, #eab308 70%, #06b6d4 84%, #14b8a6 100%)", borderBottom:"2px solid #cbd5e1", position:"sticky", top:0, zIndex:5 }}>
                            <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", width:"42px" }}>
                              <input type="checkbox" checked={filteredEmployees.length > 0 && filteredEmployees.every(emp => selectedEmployeeIds.includes(String(emp.id)))} onChange={selectAllEmployees} style={{ width:"18px", height:"18px", cursor:"pointer" }} />
                            </th>
                            <SortTh label="الاسم"      field="name"       align="right"  sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="الكود"      field="code"       align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="المنصب"     field="position"   align="right"  sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="مكان السكن" field="residence" align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="الهاتف" field="phone" align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="القسم"      field="dept"       align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="الرصيد"     field="balance"    align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="شهري"       field="monthly"    align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="أيام الإجازة" field="leaveDays" align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="أيام العمل" field="workedDays" align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <SortTh label="الحالة"     field="status"     align="center" sortField={empSortField} sortDir={empSortDir} sortDropdown={empSortDropdown} onSort={(f,d)=>{setEmpSortField(f);setEmpSortDir(d);setEmpSortDropdown("");}} onClear={()=>{setEmpSortField("");setEmpSortDropdown("");}} onToggle={f=>setEmpSortDropdown(d=>d===f?"":f)} />
                            <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>إجراءات</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredEmployees.map((emp, idx) => {
                            const empStatus = getEmployeeStatus(emp);
                            const workedDays = calculateCurrentPeriodDays(emp, requests, vacationTypes);
                            const leaveDays = calculateCurrentLeaveDays(emp, requests, vacationTypes);
                            const dept = departments.find(d => d.id === emp.department_id);
                            const isOnLeave = empStatus === "إجازة";
                            return (
                              <tr key={emp.id} style={{ borderBottom:"1px solid #f1f5f9", background: isOnLeave ? "#fffbeb" : (idx % 2 === 0 ? "white" : "#fafafa"), transition:"background 0.15s" }}
                                onMouseEnter={e => (e.currentTarget.style.background = "#f0f4ff")}
                                onMouseLeave={e => (e.currentTarget.style.background = isOnLeave ? "#fffbeb" : (idx % 2 === 0 ? "white" : "#fafafa"))}>
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <input type="checkbox" checked={selectedEmployeeIds.includes(String(emp.id))} onChange={() => toggleEmployeeSelection(String(emp.id))} style={{ width:"18px", height:"18px", cursor:"pointer" }} />
                                </td>
                                {/* الاسم */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <div style={{ fontWeight:"700", color:"#1e293b", fontSize:"13px" }}>{emp.name}</div>
                                  {emp.email && <a href={`mailto:${emp.email}`} style={{ color:"#6366f1", fontSize:"11px", textDecoration:"none" }}>{emp.email}</a>}
                                </td>
                                {/* الكود */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <span style={{ fontFamily:"monospace", background:"#f1f5f9", padding:"3px 8px", borderRadius:"6px", fontSize:"12px", color:"#475569", fontWeight:"600" }}>{emp.code}</span>
                                </td>
                                {/* المنصب */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{emp.position || "-"}</td>
                                {/* مكان السكن والقسم */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{emp.residence || "-"}</td>
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center", direction:"ltr" }}>{emp.phone || "-"}</td>
                                {/* القسم */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  {dept ? <span style={{ background:"#ede9fe", color:"#7c3aed", padding:"3px 10px", borderRadius:"20px", fontSize:"11px", fontWeight:"700" }}>{dept.name}</span> : <span style={{ color:"#cbd5e1" }}>-</span>}
                                </td>
                                {/* الرصيد */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <span style={{ fontWeight:"900", fontSize:"16px", color: emp.balance < 5 ? "#dc2626" : emp.balance < 10 ? "#d97706" : "#4f46e5" }}>{emp.balance}</span>
                                  <div style={{ fontSize:"10px", color:"#94a3b8" }}>يوم</div>
                                </td>
                                {/* شهري */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  {emp.monthly_balance > 0
                                    ? <span style={{ background:"#dcfce7", color:"#16a34a", padding:"3px 8px", borderRadius:"20px", fontSize:"11px", fontWeight:"700" }}>+{emp.monthly_balance}</span>
                                    : <span style={{ color:"#cbd5e1", fontSize:"12px" }}>-</span>}
                                </td>
                                {/* أيام الإجازة الحالية */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  {isOnLeave ? <span style={{ fontWeight:"900", color:"#d97706" }}>{leaveDays} يوم</span> : <span style={{ color:"#cbd5e1" }}>-</span>}
                                </td>
                                {/* أيام العمل */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{workedDays > 0 ? workedDays : "-"}</td>
                                {/* الحالة */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <span style={{ padding:"4px 12px", borderRadius:"20px", fontSize:"11px", fontWeight:"800", background: isOnLeave ? "#fef3c7" : "#dcfce7", color: isOnLeave ? "#92400e" : "#166534" }}>
                                    {isOnLeave ? "🟡 إجازة" : "🟢 عمل"}
                                  </span>
                                </td>
                                {/* إجراءات */}
                                <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                  <div style={{ display:"flex", justifyContent:"center", gap:"6px" }}>
                                    <button
                                      title={empStatus === "إجازة" ? "تغيير إلى عمل" : "تغيير إلى إجازة"}
                                      onClick={() => {
                                        setStatusChangeEmp(emp);
                                        setStatusChangeForm({ status: empStatus === "إجازة" ? "عمل" : "إجازة", start_date: "", days: 1, notes: "", vacation_type_id: "" });
                                        setShowStatusModal(true);
                                      }}
                                      style={{ padding:"6px 8px", background: empStatus === "إجازة" ? "#fef3c7" : "#dcfce7", border:"none", borderRadius:"8px", cursor:"pointer", fontSize:"14px" }}>
                                      {empStatus === "إجازة" ? "🏢" : "🏖️"}
                                    </button>
                                    <button onClick={() => setEditingEmp(emp)} style={{ padding:"6px", background:"#eff6ff", border:"none", borderRadius:"8px", cursor:"pointer", color:"#3b82f6", display:"flex", alignItems:"center" }} title="تعديل"><Edit3 size={14} /></button>
                                    <button onClick={() => { setResetPinEmp(emp); setResetPinValue(""); setShowResetPinModal(true); }} style={{ padding:"6px", background:"#fdf4ff", border:"none", borderRadius:"8px", cursor:"pointer", color:"#9333ea", display:"flex", alignItems:"center" }} title="إعادة تعيين الرقم السري"><KeyRound size={14} /></button>
                                    <button onClick={() => handleArchiveEmployee(emp.id)} style={{ padding:"6px", background:"#fffbeb", border:"none", borderRadius:"8px", cursor:"pointer", color:"#d97706", display:"flex", alignItems:"center" }} title="أرشفة"><Archive size={14} /></button>
                                    <button onClick={() => handleDeleteEmployee(emp.id)} style={{ padding:"6px", background:"#fff1f2", border:"none", borderRadius:"8px", cursor:"pointer", color:"#ef4444", display:"flex", alignItems:"center" }} title="حذف"><Trash2 size={14} /></button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {filteredEmployees.length === 0 && (
                        <div style={{ padding:"60px", textAlign:"center", color:"#94a3b8" }}>
                          <Users size={48} style={{ margin:"0 auto 16px", opacity:0.3 }} />
                          <p style={{ fontWeight:"700", fontSize:"16px" }}>لا يوجد موظفون مطابقون للبحث</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ===== أرشيف الموظفين ===== */}
              {activeTab === "employees" && showArchive && (
                <div className="space-y-5">
                  <div style={{ background:"white", borderRadius:"20px", padding:"16px 20px", border:"1px solid #e2e8f0", display:"flex", alignItems:"center", gap:"12px", flexWrap:"wrap", boxShadow:"0 1px 4px rgba(0, 0, 0, 0.05)" }}>
                    <button onClick={() => setShowArchive(false)} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"#4f46e5", color:"white", border:"none", borderRadius:"12px", fontSize:"13px", fontWeight:"700", cursor:"pointer" }}>→ العودة للموظفين</button>
                    <div style={{ fontWeight:"900", fontSize:"15px", color:"#92400e", display:"flex", alignItems:"center", gap:"8px" }}><Archive size={18} /> أرشيف الموظفين ({scopedArchivedEmployees.length})</div>
                    <div style={{ fontSize:"12px", color:"#94a3b8", fontWeight:"600" }}>المؤرشف لا يظهر في الخطة ولا التنبيهات ولا العدادات، وكل سجلاته ورصيده محفوظة</div>
                  </div>
                  <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflow:"auto", boxShadow:"0 1px 4px rgba(0, 0, 0, 0.05)" }}>
                    <table style={{ width:"100%", borderCollapse:"collapse", fontSize:"13px" }}>
                      <thead>
                        <tr>
                          <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#92400e", color:"white", fontWeight:"900", textAlign:"center" }}>الموظف</th>
                          <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#92400e", color:"white", fontWeight:"900", textAlign:"center" }}>الكود</th>
                          <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#92400e", color:"white", fontWeight:"900", textAlign:"center" }}>القسم</th>
                          <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#92400e", color:"white", fontWeight:"900", textAlign:"center" }}>الرصيد المحفوظ</th>
                          <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#92400e", color:"white", fontWeight:"900", textAlign:"center" }}>إجراءات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {scopedArchivedEmployees.map((emp, idx) => {
                          const dept = departments.find(d => d.id === emp.department_id);
                          return (
                            <tr key={emp.id} style={{ borderBottom:"1px solid #f1f5f9", background: idx % 2 === 0 ? "white" : "#fafafa" }}>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center", fontWeight:"700" }}>{emp.name}</td>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{emp.code}</td>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{dept ? dept.name : "-"}</td>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}><span style={{ fontWeight:"900", color:"#4f46e5", fontSize:"15px" }}>{emp.balance}</span> يوم</td>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <div style={{ display:"flex", justifyContent:"center", gap:"6px" }}>
                                  <button onClick={() => handleRestoreEmployee(emp.id)} style={{ display:"flex", alignItems:"center", gap:"5px", padding:"7px 12px", background:"#dcfce7", color:"#166534", border:"none", borderRadius:"8px", cursor:"pointer", fontSize:"12px", fontWeight:"800" }} title="استعادة"><ArchiveRestore size={14} /> استعادة</button>
                                  <button onClick={() => handleDeleteEmployee(emp.id)} style={{ padding:"7px", background:"#fff1f2", border:"none", borderRadius:"8px", cursor:"pointer", color:"#ef4444", display:"flex", alignItems:"center" }} title="حذف نهائي"><Trash2 size={14} /></button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {scopedArchivedEmployees.length === 0 && (
                      <div style={{ padding:"60px", textAlign:"center", color:"#94a3b8" }}>
                        <Archive size={48} style={{ margin:"0 auto 16px", opacity:0.3 }} />
                        <p style={{ fontWeight:"700", fontSize:"16px" }}>الأرشيف فارغ — لا يوجد موظفون مؤرشفون</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ===== REQUESTS ===== */}
              {activeTab === "requests" && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                    <h2 className="text-2xl font-black">طلبات الإجازات</h2>
                    <button onClick={() => { setPrintSelected([]); setPrintFrom(""); setPrintTo(""); setShowPrintModal(true); }}
                      style={{ padding:"10px 16px", background:"linear-gradient(135deg, #1d4ed8, #3b82f6)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", display:"flex", alignItems:"center", gap:"6px", whiteSpace:"nowrap" }}>
                      🖨️ طباعة / مشاركة
                    </button>
                  </div>
                      {isDeptMgr && <p className="text-sm text-emerald-600 font-bold mt-1">🏢 تعرض طلبات قسم: {currentUser?.dept_name}</p>}
                    </div>
                  </div>
                  {/* شريط بحث وفلتر في الطلبات */}
                  <div style={{ background:"white", borderRadius:"16px", padding:"12px 16px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                    <div style={{ position:"relative", flex:"2", minWidth:"180px" }}>
                      <Search style={{ position:"absolute", right:"12px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={15}/>
                      <input style={{ width:"100%", padding:"10px 36px 10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none", boxSizing:"border-box" as any }}
                        placeholder="بحث بالاسم..."
                        value={reqSearch} onChange={e => setReqSearch(e.target.value)} />
                    </div>
                    {!isDeptMgr && <MultiSelectDropdown options={departments} selected={requestDepartmentFilters} onChange={setRequestDepartmentFilters} label="الأقسام" minWidth="210px" />}
                    <select style={{ padding:"10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none" }}
                      value={vacationTypeFilter} onChange={e => setVacationTypeFilter(e.target.value)}>
                      <option value="all">كل الأنواع</option>
                      {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                    </select>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>من:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={reqDateFrom} onChange={e => setReqDateFrom(e.target.value)} />
                    </div>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={reqDateTo} onChange={e => setReqDateTo(e.target.value)} />
                    </div>
                    {(reqSearch || requestDepartmentFilters.length > 0 || vacationTypeFilter !== "all" || reqDateFrom || reqDateTo) && (
                      <button onClick={() => { setReqSearch(""); setRequestDepartmentFilters([]); setVacationTypeFilter("all"); setReqDateFrom(""); setReqDateTo(""); }}
                        style={{ padding:"9px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                        ✕ مسح
                      </button>
                    )}
                    <div style={{ display:"flex", alignItems:"center", gap:"6px", marginRight:"auto", flexWrap:"wrap" }}>
                      {filteredRequests.length > 0 && <>
                        <button onClick={() => selectAllRequests(filteredRequests)} style={{ padding:"8px 11px", background:"#eef2ff", color:"#4338ca", border:"1px solid #c7d2fe", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>✓ تحديد الطلبات</button>
                        {selectedRequestIds.length > 0 && <><button onClick={() => setSelectedRequestIds([])} style={{ padding:"8px 11px", background:"#fff1f2", color:"#dc2626", border:"1px solid #fecdd3", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>إلغاء ({selectedRequestIds.length})</button><button onClick={handleDeleteSelectedRequests} style={{ padding:"8px 11px", background:"#dc2626", color:"white", border:"none", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>حذف المحدد ({selectedRequestIds.length})</button></>}
                        <button onClick={openSelectedRequestsPrint} disabled={selectedRequestIds.length === 0} style={{ padding:"8px 11px", background:selectedRequestIds.length ? "#2563eb" : "#e2e8f0", color:selectedRequestIds.length ? "white" : "#94a3b8", border:"none", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:selectedRequestIds.length ? "pointer" : "not-allowed" }}>طباعة المحدد</button>
                      </>}
                      <span style={{ fontSize:"12px", color:"#64748b" }}>{filteredRequests.length} طلب</span>
                    </div>
                  </div>

                  {/* طلبات بانتظار مدير القسم (للدور: مدير قسم) - جدول مثل المالك */}
                  {isDeptMgr && filteredRequests.filter(r => r.status === "pending").length > 0 && (
                    <>
                      <h3 className="font-black text-lg text-amber-600">⏳ بانتظار موافقتك ({filteredRequests.filter(r => r.status === "pending").length})</h3>
                      <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflowX:"auto" }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                          <thead>
                            <tr style={{ background:"linear-gradient(135deg, #fffbeb, #fef3c7)", borderBottom:"2px solid #fde68a" }}>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", width:"42px" }}><input type="checkbox" checked={filteredRequests.filter(r => r.status === "pending").length > 0 && filteredRequests.filter(r => r.status === "pending").every(r => selectedRequestIds.includes(String(r.id)))} onChange={() => selectAllRequests(filteredRequests.filter(r => r.status === "pending"))} /></th>
                              <SortTh label="الموظف"    field="name"     align="right"  sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="النوع"     field="type"     align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="البداية"   field="start"    align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="نهاية الإجازة" field="end" align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="الأيام"    field="days"     align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="أيام العمل" field="workdays" align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="الحالة"    field="status"   align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>الإجراءات</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredRequests.filter(r => r.status === "pending").map((req, idx) => {
                              const vacType = vacationTypes.find((vt: any) => vt.id === req.vacation_type_id);
                              const emp = employees.find((e: any) => e.id === req.employee_id);
                              const { end } = getCalculatedDates(req.start_date, req.days);
                              return (
                                <tr key={req.id}
                                  style={{ borderBottom:"1px solid #f1f5f9", background: idx % 2 === 0 ? "white" : "#fafafa" }}
                                  onMouseEnter={e => (e.currentTarget.style.background = "#fffbeb")}
                                  onMouseLeave={e => (e.currentTarget.style.background = idx % 2 === 0 ? "white" : "#fafafa")}>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}><input type="checkbox" checked={selectedRequestIds.includes(String(req.id))} onChange={() => toggleRequestSelection(String(req.id))} style={{ width:"18px", height:"18px", cursor:"pointer" }} /></td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    <button onClick={() => { setEmpInfoTarget({...emp, req}); setShowEmpInfoModal(true); }}
                                      style={{ background:"none", border:"none", padding:0, cursor:"pointer", textAlign:"right" }}>
                                      <div style={{ fontWeight:"800", color:"#1e293b", fontSize:"13px" }}>{req.employee_name}</div>
                                      {emp?.email && <div style={{ fontSize:"10px", color:"#94a3b8" }}>{emp.email}</div>}
                                    </button>
                                  </td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    {vacType && <span style={{ padding:"3px 10px", borderRadius:"20px", fontSize:"11px", fontWeight:"700", background:(vacType as any).color+"22", color:(vacType as any).color }}>{(vacType as any).name}</span>}<AttachChip reqId={req.id} empId={req.employee_id} empName={req.employee_name} typeId={req.vacation_type_id} />
                                  </td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(req.start_date)}</td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(end)}</td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    <span style={{ fontWeight:"900", color:"#059669", fontSize:"14px" }}>{req.days}</span>
                                    <span style={{ fontSize:"10px", color:"#94a3b8" }}> يوم</span>
                                  </td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    {(() => {
                                      const days = getWorkDaysBeforeLeave(emp, req.effective_start_date || req.start_date, scopedRequests, vacationTypes, req.id);
                                      return days > 0 ? days : "-";
                                    })()}
                                  </td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    {req.notes && <div style={{ fontSize:"11px", color:"#64748b", fontStyle:"italic", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", maxWidth:"100px" }} title={req.notes}>"{req.notes}"</div>}
                                  </td>
                                  <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                    <div style={{ display:"flex", gap:"6px", justifyContent:"center" }}>
                                      <button onClick={() => openApprovalModal(req, "approved")}
                                        style={{ padding:"6px 14px", background:"linear-gradient(135deg, #f59e0b, #d97706)", color:"white", border:"none", borderRadius:"8px", fontWeight:"800", cursor:"pointer", fontSize:"12px", fontFamily:"inherit" }}>
                                        ✓ موافقة
                                      </button>
                                      <button onClick={() => openApprovalModal(req, "rejected")}
                                        style={{ padding:"6px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"8px", fontWeight:"800", cursor:"pointer", fontSize:"12px", fontFamily:"inherit" }}>
                                        ✗ رفض
                                      </button>
                                      <button onClick={() => { setMgrEditForm({ id:req.id, empName:req.employee_name, days:req.days, start_date:req.start_date, reason:"", oldDays:req.days }); setShowManagerEditModal(true); }}
                                        style={{ padding:"6px 10px", background:"#f5f3ff", border:"1px solid #e0e7ff", borderRadius:"8px", cursor:"pointer", fontSize:"11px", color:"#6d28d9", fontFamily:"inherit" }}>
                                        ✏️
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                  {isDeptMgr && filteredRequests.filter(r => r.status === "pending").length === 0 && (
                    <div style={{ padding:"32px", textAlign:"center", background:"white", borderRadius:"20px", border:"1px dashed #e2e8f0", color:"#94a3b8", fontWeight:"700" }}>
                      لا توجد طلبات معلقة ✅
                    </div>
                  )}

                  {/* Owner: جميع الطلبات المعلقة - موافقة مباشرة بدون مرحلتين */}
                  {isOwner && filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved").length > 0 && (
                    <>
                      <h3 className="font-black text-lg text-emerald-600">
                        طلبات تحتاج موافقتك ({filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved").length})
                      </h3>
                       <div style={{ background:"white", borderRadius:"20px", border:"1px solid #e2e8f0", overflowX:"auto" }}>
                        <table style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                          <thead>
                            <tr style={{ background:"linear-gradient(135deg, #f0fdf4, #dcfce7)", borderBottom:"2px solid #bbf7d0" }}>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", width:"42px" }}><input type="checkbox" checked={filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved").length > 0 && filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved").every(r => selectedRequestIds.includes(String(r.id)))} onChange={e => selectAllRequests(filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved"))} /></th>
                              <SortTh label="الموظف"    field="name"     align="right"  sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="النوع"     field="type"     align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="القسم"     field="dept"     align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="البداية"   field="start"    align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="نهاية الإجازة" field="end" align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="الأيام"    field="days"     align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="أيام العمل" field="workdays" align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="الحالة"    field="status"   align="center" sortField={reqSortField} sortDir={reqSortDir} sortDropdown={reqSortDropdown} onSort={(f,d)=>{setReqSortField(f);setReqSortDir(d);setReqSortDropdown("");}} onClear={()=>{setReqSortField("");setReqSortDropdown("");}} onToggle={f=>setReqSortDropdown(d=>d===f?"":f)} />
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>الإجراءات</th>
                            </tr>
                          </thead>
                          <tbody>
                        {filteredRequests.filter(r => r.status === "pending" || r.status === "dept_approved").map((req, idx) => {
                          const vacType = vacationTypes.find((vt:any) => vt.id === req.vacation_type_id);
                          const emp = employees.find((e:any) => e.id === req.employee_id);
                          const dept = departments.find((d:any) => d.id === emp?.department_id);
                          const { end } = getCalculatedDates(req.start_date, req.days);
                          const isDeptApp = req.status === "dept_approved";
                          return (
                            <tr key={req.id}
                              style={{ borderBottom:"1px solid #f1f5f9", background: isDeptApp ? "#faf5ff" : (idx%2===0 ? "white" : "#fafafa") }}
                              onMouseEnter={e=>(e.currentTarget.style.background="#f0fdf4")}
                              onMouseLeave={e=>(e.currentTarget.style.background= isDeptApp ? "#faf5ff" : (idx%2===0 ? "white" : "#fafafa"))}>
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}><input type="checkbox" checked={selectedRequestIds.includes(String(req.id))} onChange={() => toggleRequestSelection(String(req.id))} style={{ width:"18px", height:"18px", cursor:"pointer" }} /></td>
                              {/* الموظف */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <button onClick={() => { setEmpInfoTarget({...emp, req}); setShowEmpInfoModal(true); }}
                                  style={{ background:"none", border:"none", padding:0, cursor:"pointer", textAlign:"right" }}>
                                  <div style={{ fontWeight:"800", color:"#1e293b", fontSize:"13px" }}>{req.employee_name}</div>
                                  {isDeptApp && <div style={{ fontSize:"10px", color:"#7c3aed", fontWeight:"700", marginTop:"2px" }}>◑ موافقة قسم</div>}
                                  {emp?.email && <div style={{ fontSize:"10px", color:"#94a3b8" }}>{emp.email}</div>}
                                </button>
                              </td>
                              {/* النوع */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {vacType && <span style={{ padding:"3px 10px", borderRadius:"20px", fontSize:"11px", fontWeight:"700", background: (vacType as any).color+"22", color:(vacType as any).color }}>{(vacType as any).name}</span>}<AttachChip reqId={req.id} empId={req.employee_id} empName={req.employee_name} typeId={req.vacation_type_id} />
                              </td>
                              {/* القسم */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{dept?.name||"-"}</td>
                              {/* البداية */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(req.start_date)}</td>
                              {/* نهاية الإجازة */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(end)}</td>
                              {/* الأيام */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <span style={{ fontWeight:"900", color:"#059669", fontSize:"14px" }}>{req.days}</span>
                                <span style={{ fontSize:"10px", color:"#94a3b8" }}> يوم</span>
                              </td>
                              {/* أيام العمل من العودة للنزول */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {(() => {
                                  const days = getWorkDaysBeforeLeave(emp, req.effective_start_date || req.start_date, scopedRequests, vacationTypes, req.id);
                                  return days > 0 ? days : "-";
                                })()}
                              </td>
                              {/* الحالة / ملاحظات */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {req.notes && <div style={{ fontSize:"11px", color:"#64748b", fontStyle:"italic", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", maxWidth:"100px" }} title={req.notes}>"{req.notes}"</div>}
                              </td>
                              {/* الإجراءات */}
                              <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <div style={{ display:"flex", gap:"6px", justifyContent:"center", flexWrap:"nowrap" }}>
                                  <button onClick={() => openApprovalModal(req, "approved")}
                                    style={{ padding:"6px 14px", background:"linear-gradient(135deg, #059669, #16a34a)", color:"white", border:"none", borderRadius:"8px", fontWeight:"800", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                    ✓ موافقة
                                  </button>
                                  <button onClick={() => openApprovalModal(req, "rejected")}
                                    style={{ padding:"6px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"8px", fontWeight:"800", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                    ✗ رفض
                                  </button>
                                  <button onClick={() => { setMgrEditForm({ id:req.id, empName:req.employee_name, start_date:req.start_date, days:req.days, reason:req.notes||"", oldDays:req.days }); setShowManagerEditModal(true); }}
                                    style={{ padding:"6px 10px", background:"#f5f3ff", border:"1px solid #e0e7ff", borderRadius:"8px", cursor:"pointer", fontSize:"11px", color:"#6d28d9", fontFamily:"inherit" }}>
                                    ✏️
                                  </button>
                                  <button onClick={() => handleDeleteVacation(req.id)}
                                    style={{ padding:"6px 10px", background:"#fff1f2", border:"none", borderRadius:"8px", cursor:"pointer", fontSize:"11px", color:"#dc2626" }}>
                                    🗑️
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                          </tbody>
                        </table>
                       </div>
                    </>
                  )}
                </div>
              )}

              {/* ===== CALENDAR ===== */}
              {activeTab === "calendar" && isOwner && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <h2 className="text-2xl font-black">التقويم الشهري</h2>
                  {renderCalendar()}
                </div>
              )}

              {activeTab === "leave_plan" && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <h2 className="text-2xl font-black">خطة الإجازات</h2>
                  <LeavePlanScreen employees={scopedEmployees} departments={departments} requests={scopedRequests} vacationTypes={vacationTypes}
                    subs={planSubs} settingsRows={planSettings} canEdit={isOwner} reload={loadPlanData} onCreateRequests={createPlanRequests} onUpdateRequest={updatePlanRequest} onDeleteRequests={deletePlanRequests} />
                </div>
              )}

              {/* ===== REPORTS ===== */}
              {activeTab === "reports" && isOwner && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h2 className="text-2xl font-black">التقارير والإحصائيات</h2>
                    <div style={{ display:"flex", gap:"8px", flexWrap:"wrap" }}>
                      <button onClick={exportDetailedReport} className="bg-emerald-600 text-white px-6 py-3 rounded-2xl flex items-center gap-2 font-bold shadow-lg"><Download size={20} /> تصدير التقرير الشامل</button>
                    </div>
                  </div>
                  {(() => {
                    const reportMonth = getLocalISODate().slice(0, 7);
                    const monthlyApproved = requests.filter(req => req.status === "approved" && String(req.start_date || "").slice(0, 7) === reportMonth);
                    const monthlyDays = monthlyApproved.reduce((sum, req) => sum + Number(req.days || 0), 0);
                    const monthlyEmployees = new Set(monthlyApproved.map(req => String(req.employee_id))).size;
                    const monthlyPending = requests.filter(req => (req.status === "pending" || req.status === "dept_approved") && String(req.start_date || "").slice(0, 7) === reportMonth).length;
                    const typeSummary = vacationTypes.map(type => ({ ...type, count: monthlyApproved.filter(req => String(req.vacation_type_id) === String(type.id)).length, days: monthlyApproved.filter(req => String(req.vacation_type_id) === String(type.id)).reduce((sum, req) => sum + Number(req.days || 0), 0) })).filter(type => type.count > 0).sort((a,b) => b.days - a.days);
                    const exportMonthlyReport = () => {
                      const rows = monthlyApproved.map((req, index) => {
                        const emp = employees.find(item => String(item.id) === String(req.employee_id));
                        const type = vacationTypes.find(item => String(item.id) === String(req.vacation_type_id));
                        const back = getCalculatedDates(req.effective_start_date || req.start_date, Number(req.days || 0)).back;
                        return `<tr><td>${index + 1}</td><td>${emp?.name || req.employee_name || "-"}</td><td>${type?.name || "-"}</td><td>${formatDate(req.start_date)}</td><td>${req.days}</td><td>${formatDate(back)}</td></tr>`;
                      }).join("");
                      printHTMLContent(`<html dir="rtl"><head><title>التقرير الشهري</title><style>body{font-family:Arial;padding:30px;direction:rtl}h1{color:#312e81;border-bottom:3px solid #4f46e5;padding-bottom:10px}table{width:100%;border-collapse:collapse;margin-top:18px}th{background:#4f46e5;color:white;padding:10px}td{border-bottom:1px solid #e5e7eb;padding:9px} .meta{background:#f8fafc;padding:12px;border-radius:10px}</style></head><body><h1>التقرير الشهري للإجازات — ${reportMonth}</h1><div class="meta">الموظفون: ${monthlyEmployees} | الإجازات المقبولة: ${monthlyApproved.length} | إجمالي الأيام: ${monthlyDays} | الطلبات المعلقة: ${monthlyPending}</div><table><thead><tr><th>#</th><th>الموظف</th><th>النوع</th><th>البداية</th><th>الأيام</th><th>العودة</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);
                    };
                    return <div style={{ background:"linear-gradient(135deg,#eef2ff,#ffffff 55%,#f5f3ff)", border:"1px solid #c7d2fe", borderRadius:"24px", padding:"20px", boxShadow:"0 12px 30px rgba(79,70,229,0.08)" }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"10px", flexWrap:"wrap", marginBottom:"14px" }}><div><h3 style={{ margin:0, fontSize:"18px", fontWeight:"900", color:"#312e81" }}>التقرير التنفيذي الشهري</h3><p style={{ margin:"4px 0 0", color:"#64748b", fontSize:"12px" }}>ملخص قابل للطباعة لشهر {reportMonth}</p></div><button onClick={exportMonthlyReport} style={{ border:"none", background:"#4f46e5", color:"white", borderRadius:"12px", padding:"10px 14px", fontWeight:"800", cursor:"pointer", fontFamily:"inherit" }}>طباعة التقرير الشهري</button></div>
                      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:"10px", marginBottom:"14px" }}>{[{label:"إجازات مقبولة",value:monthlyApproved.length,color:"#059669"},{label:"إجمالي الأيام",value:monthlyDays,color:"#4f46e5"},{label:"موظفون استفادوا",value:monthlyEmployees,color:"#7c3aed"},{label:"طلبات معلقة",value:monthlyPending,color:"#d97706"}].map(card => <div key={card.label} style={{ background:"white", borderRadius:"14px", padding:"14px", border:"1px solid #e2e8f0" }}><div style={{ color:"#64748b", fontSize:"11px", fontWeight:"700" }}>{card.label}</div><div style={{ color:card.color, fontSize:"25px", fontWeight:"900", marginTop:"4px" }}>{card.value}</div></div>)}</div>
                      {typeSummary.length > 0 && <div style={{ display:"grid", gap:"8px" }}>{typeSummary.map(type => <div key={type.id} style={{ display:"flex", alignItems:"center", gap:"10px", fontSize:"12px" }}><span style={{ width:"120px", fontWeight:"800", color:"#334155" }}>{type.name}</span><div style={{ flex:1, height:"10px", background:"#e2e8f0", borderRadius:"99px", overflow:"hidden" }}><div style={{ width:`${Math.min(100, (type.days / Math.max(1, monthlyDays)) * 100)}%`, height:"100%", background:type.color || "#6366f1", borderRadius:"99px" }} /></div><strong style={{ color:"#4f46e5" }}>{type.days} يوم</strong></div>)}</div>}
                    </div>;
                  })()}
                  {vacationByDepartment.length > 0 && (
                    <div className="bg-white p-6 rounded-[2rem] shadow-sm border">
                      <h4 className="font-black mb-4 flex items-center gap-2"><Building2 size={20} className="text-indigo-600" /> إحصائيات الأقسام</h4>
                      <div className="grid grid-cols-3 gap-4">
                        {vacationByDepartment.map(dept => (
                          <div key={dept.name} className="p-4 bg-slate-50 rounded-xl">
                            <h5 className="font-bold text-slate-800 mb-2">{dept.name}</h5>
                            <div className="space-y-1 text-sm">
                              <div className="flex justify-between"><span className="text-slate-500">عدد الموظفين:</span><span className="font-bold">{dept.employees}</span></div>
                              <div className="flex justify-between"><span className="text-slate-500">عدد الإجازات:</span><span className="font-bold">{dept.count}</span></div>
                              <div className="flex justify-between"><span className="text-slate-500">إجمالي الأيام:</span><span className="font-bold text-indigo-600">{dept.days}</span></div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="bg-white p-6 rounded-[2rem] shadow-sm border">
                    <h4 className="font-black mb-4 flex items-center gap-2"><AlertCircle size={20} className="text-amber-600" /> تحذير: رصيد منخفض</h4>
                    <div className="grid grid-cols-5 gap-3">
                      {lowBalances.map(emp => (
                        <div key={emp.id} className="p-3 bg-amber-50 rounded-xl text-center border border-amber-100">
                          <p className="font-bold text-sm mb-1">{emp.name}</p>
                          <p className="text-2xl font-black text-amber-600">{emp.balance}</p>
                          <p className="text-xs text-amber-600">يوم متبقي</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ===== BRANCHES ===== */}
              {activeTab === "branches" && isOwner && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <div className="flex justify-between items-center flex-wrap gap-3"><div><h2 className="text-2xl font-black">الفروع والمواقع</h2><p className="text-sm text-slate-500 mt-1">إدارة مواقع العمل والمناطق الزمنية وربطها بالأقسام والموظفين.</p></div><button onClick={() => setShowAddBranch(true)} className="bg-indigo-600 text-white px-6 py-3 rounded-2xl font-bold">+ إضافة فرع</button></div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))", gap:"16px" }}>
                    {branches.map((branch: any) => {
                      const hasLocation = branch.latitude != null && branch.longitude != null;
                      return (
                        <div key={branch.id} style={{ background:"white", border:"1px solid #e2e8f0", borderRadius:"20px", padding:"20px", boxShadow:"0 6px 18px rgba(15,23,42,0.05)" }}>
                          <div style={{ display:"flex", justifyContent:"space-between", gap:"10px" }}>
                            <div><div style={{ fontWeight:"900", fontSize:"17px" }}>{branch.name}</div><div style={{ color:"#64748b", fontSize:"12px", marginTop:"4px" }}>{branch.code || "بدون كود"}</div></div>
                            <div style={{ display:"flex", gap:"6px" }}>
                              <button onClick={() => openBranchEdit(branch)} style={{ border:"none", background:"#eff6ff", color:"#2563eb", borderRadius:"9px", padding:"7px", cursor:"pointer" }}><Edit3 size={16}/></button>
                              <button onClick={() => deleteBranch(branch)} style={{ border:"none", background:"#fff1f2", color:"#dc2626", borderRadius:"9px", padding:"7px", cursor:"pointer" }}><Trash2 size={16}/></button>
                            </div>
                          </div>
                          <div style={{ marginTop:"14px", background:"#f8fafc", borderRadius:"12px", padding:"10px", fontSize:"12px", color:"#475569" }}>📍 {branch.address || "لم يحدد العنوان"}<br/>🕒 {branch.timezone || "Africa/Cairo"}</div>
                          {hasLocation ? (
                            <div onClick={() => setMapBranch(branch)} style={{ marginTop:"10px", borderRadius:"12px", overflow:"hidden", border:"1px solid #e2e8f0", cursor:"pointer", position:"relative" }}>
                              <img src={buildStaticMapUrl(Number(branch.latitude), Number(branch.longitude), 14, "500x160")} alt="موقع الفرع" style={{ width:"100%", height:"110px", objectFit:"cover", display:"block" }} loading="lazy" />
                              <div style={{ position:"absolute", bottom:"6px", left:"8px", background:"rgba(15,23,42,0.7)", color:"white", fontSize:"10px", fontWeight:800, padding:"3px 8px", borderRadius:"7px" }}>تعديل الموقع</div>
                            </div>
                          ) : (
                            <button onClick={() => setMapBranch(branch)} style={{ marginTop:"10px", width:"100%", padding:"9px", border:"1px dashed #c7d2fe", background:"#f5f3ff", color:"#4f46e5", borderRadius:"12px", fontWeight:800, fontSize:"12px", cursor:"pointer", fontFamily:"inherit" }}>
                              📍 تحديد الموقع على الخريطة
                            </button>
                          )}
                          <div style={{ marginTop:"10px", display:"flex", justifyContent:"space-between", fontSize:"12px", fontWeight:"800", color:"#4f46e5" }}><span>{activeEmployees.filter(emp => String(emp.branch_id) === String(branch.id)).length} موظف</span><span>{departments.filter(dept => String(dept.branch_id) === String(branch.id)).length} قسم</span></div>
                        </div>
                      );
                    })}
                  </div>
                  {branches.length === 0 && <div style={{ padding:"50px", textAlign:"center", background:"white", borderRadius:"20px", color:"#94a3b8" }}>لم تتم إضافة فروع بعد.</div>}
                  {showAddBranch && <div style={{ position:"fixed", inset:0, zIndex:1000, background:"rgba(15,23,42,0.6)", display:"flex", alignItems:"center", justifyContent:"center", padding:"20px" }} onClick={() => { setShowAddBranch(false); setEditingBranch(null); }}><div style={{ background:"white", borderRadius:"24px", padding:"28px", width:"100%", maxWidth:"480px" }} onClick={e => e.stopPropagation()}><div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"18px" }}><h3 style={{ margin:0, fontWeight:"900" }}>{editingBranch ? "تعديل الفرع" : "إضافة فرع"}</h3><button onClick={() => { setShowAddBranch(false); setEditingBranch(null); }} style={{ border:"none", background:"#f1f5f9", borderRadius:"8px", padding:"6px 10px", cursor:"pointer" }}>✕</button></div>{[{key:"name",label:"اسم الفرع"},{key:"code",label:"كود الفرع"},{key:"address",label:"العنوان"}].map(field => <input key={field.key} placeholder={field.label} value={(newBranch as any)[field.key]} onChange={e => setNewBranch({...newBranch, [field.key]:e.target.value})} style={{ width:"100%", boxSizing:"border-box", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", marginBottom:"10px", fontFamily:"inherit" }} />)}<select value={newBranch.timezone} onChange={e => setNewBranch({...newBranch, timezone:e.target.value})} style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", marginBottom:"14px", fontFamily:"inherit" }}><option value="Africa/Cairo">القاهرة</option><option value="Asia/Riyadh">الرياض</option><option value="Asia/Dubai">دبي</option><option value="UTC">UTC</option></select><button onClick={saveBranch} style={{ width:"100%", border:"none", background:"#4f46e5", color:"white", borderRadius:"12px", padding:"13px", fontWeight:"900", cursor:"pointer", fontFamily:"inherit" }}>{editingBranch ? "حفظ التعديل" : "حفظ الفرع"}</button></div></div>}
                  {mapBranch && <BranchLocationMap branch={mapBranch} onClose={() => setMapBranch(null)} onSave={(lat, lng) => saveBranchLocation(mapBranch, lat, lng)} />}
                </div>
              )}


              {/* ===== DEPARTMENTS ===== */}
              {activeTab === "departments" && isOwner && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <div className="flex justify-between items-center flex-wrap gap-3">
                    <h2 className="text-2xl font-black">إدارة الأقسام</h2>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button onClick={() => setSelectedDeptIds(selectedDeptIds.length === departments.length ? [] : departments.map(d => String(d.id)))} className="bg-slate-100 text-slate-700 px-4 py-3 rounded-2xl font-bold">{selectedDeptIds.length === departments.length && departments.length > 0 ? "إلغاء تحديد الكل" : "تحديد الكل"}</button>
                      {selectedDeptIds.length > 0 && <button onClick={deleteSelectedDepartments} className="bg-red-600 text-white px-4 py-3 rounded-2xl font-bold">حذف المحدد ({selectedDeptIds.length})</button>}
                      <button onClick={() => setShowAddDept(true)} className="bg-indigo-600 text-white px-6 py-3 rounded-2xl flex items-center gap-2 font-bold"><Plus size={20} /> إضافة قسم</button>
                    </div>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(250px, 1fr))", gap:"16px" }}>
                    {departments.map(dept => {
                      const deptEmps = activeEmployees.filter(e => e.department_id === dept.id);
                      return (
                        <div key={dept.id} className="bg-white p-6 rounded-[2rem] shadow-sm border">
                          <div className="flex justify-between items-start mb-4">
                            <div className="flex items-start gap-3">
                              <input type="checkbox" checked={selectedDeptIds.includes(String(dept.id))} onChange={() => setSelectedDeptIds(prev => prev.includes(String(dept.id)) ? prev.filter(x => x !== String(dept.id)) : [...prev, String(dept.id)])} style={{ width:"18px", height:"18px", marginTop:"5px", cursor:"pointer" }} />
                              <div>
                              <h4 className="font-black text-lg">{dept.name}</h4>
                              <p className="text-sm text-slate-500">{dept.description || "لا يوجد وصف"}</p>
                              </div>
                            </div>
                            <button onClick={() => deleteDepartment(dept.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-xl"><Trash2 size={16} /></button>
                          </div>
                          <div className="flex items-center gap-2 text-slate-600"><Users size={16} /><span className="font-bold">{deptEmps.length} موظف</span></div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ===== HOLIDAYS ===== */}
              {activeTab === "holidays" && isOwner && (
                <div style={{ width:"100%", boxSizing:"border-box" }} className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h2 className="text-2xl font-black">العطلات الرسمية</h2>
                    <button onClick={() => setShowAddHoliday(true)} className="bg-indigo-600 text-white px-6 py-3 rounded-2xl flex items-center gap-2 font-bold"><Plus size={20} /> إضافة عطلة</button>
                  </div>
                  {/* فلترة بالتاريخ */}
                  <div style={{ background:"white", borderRadius:"16px", padding:"12px 16px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>من:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={holidayDateFrom} onChange={e => setHolidayDateFrom(e.target.value)} />
                    </div>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={holidayDateTo} onChange={e => setHolidayDateTo(e.target.value)} />
                    </div>
                    {(holidayDateFrom || holidayDateTo) && (
                      <button onClick={() => { setHolidayDateFrom(""); setHolidayDateTo(""); }}
                        style={{ padding:"9px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                        ✕ مسح
                      </button>
                    )}
                    <span style={{ fontSize:"12px", color:"#64748b", marginRight:"auto" }}>
                      {publicHolidays.filter(h => (!holidayDateFrom || h.date >= holidayDateFrom) && (!holidayDateTo || h.date <= holidayDateTo)).length} عطلة
                    </span>
                  </div>
                  <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
                    <table className="w-full" style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                      <thead className="bg-slate-50 border-b">
                        <tr>
                          <th className="p-4 text-right">اسم العطلة</th>
                          <th className="p-4 text-center">التاريخ</th>
                          <th className="p-4 text-center">متكررة سنوياً</th>
                          <th className="p-4 text-center">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {publicHolidays.filter(h => (!holidayDateFrom || h.date >= holidayDateFrom) && (!holidayDateTo || h.date <= holidayDateTo)).map(holiday => (
                          <tr key={holiday.id} style={{ border:"1px solid #cbd5e1", backgroundColor:"#ffffff" }} className="hover:bg-slate-50">
                            <td className="p-4 font-bold">{holiday.name}</td>
                            <td className="p-4 text-center">{formatDate(holiday.date)}</td>
                            <td className="p-4 text-center">{holiday.is_recurring ? <CheckCircle size={18} className="text-green-600 mx-auto" /> : <X size={18} className="text-slate-300 mx-auto" />}</td>
                            <td className="p-4 text-center"><button onClick={() => deleteHoliday(holiday.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-xl"><Trash2 size={16} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === "leave_types" && isOwner && (
                <LeaveTypesScreen vacationTypes={vacationTypes} requests={requests} employees={activeEmployees} departments={departments} reload={fetchData} />
              )}
              {activeTab === "integrity" && isOwner && (
                <IntegrityScreen employees={employees} requests={requests} vacationTypes={vacationTypes} departments={departments}
                  onGoEmployees={() => setActiveTab("employees")} onGoRequests={() => setActiveTab("requests")} />
              )}
              {activeTab === "trash" && isOwner && (
                <TrashScreen vacationTypes={vacationTypes} reload={fetchData} />
              )}

              {/* ===== MANAGERS ===== */}
              {/* ===== ACTIVE VACATIONS ===== */}
              {activeTab === "active_vacations" && (() => {
                // ===== بناء سجل الإجازات الفعلية =====
                // يظهر الطلب المقبول فور اعتماده حتى لو كانت بدايته مستقبلية،
                // بينما تظل حالة الموظف نفسها "عمل" حتى تاريخ البداية الفعلي.
                const today = getLocalISODate();
                const scopedVacEmployees = isDeptMgr
                  ? employees.filter(e => myDeptIds.includes(String(e.department_id)))
                  : employees;
                const scopedEmployeeMap = new Map(scopedVacEmployees.map(emp => [String(emp.id), emp]));
                const approvedVacationRows = requests
                  .filter(r => r.status === "approved" && !r.actual_return_date && !isRestVacationRequest(r, vacationTypes) && !isMissionVacationRequest(r, vacationTypes) && scopedEmployeeMap.has(String(r.employee_id)))
                  .map((r, requestIndex) => {
                    const emp = scopedEmployeeMap.get(String(r.employee_id));
                    const effectiveStart = r.effective_start_date || r.start_date || getActualStartDate(r.departure_date || r.start_date, r.departure_time || "actual");
                    const calc = getCalculatedDates(effectiveStart, Number(r.days || 0));
                    const daysElapsed = effectiveStart && today >= effectiveStart
                      ? Math.max(0, Math.floor((new Date(today).getTime() - new Date(effectiveStart).getTime()) / 86400000) + 1)
                      : 0;
                    const daysLeft = calc.back ? Math.max(0, Math.ceil((new Date(calc.back).getTime() - new Date(today).getTime()) / 86400000)) : null;
                    return {
                      emp,
                      lastReq: { ...r, __effectiveStart: effectiveStart, __end: calc.end, __back: calc.back },
                      dept: departments.find(d => d.id === emp?.department_id),
                      vacType: vacationTypes.find(vt => vt.id === r.vacation_type_id),
                      back: calc.back,
                      end: calc.end,
                      daysLeft,
                      daysElapsed,
                      selectionId: `request:${String(r.id || `${r.employee_id}-${effectiveStart}-${r.days}-${requestIndex}`)}`,
                      source: "طلب مقبول",
                      isRestDay: false,
                      isMissionDay: false,
                    };
                  })
                  .filter(row => row.emp && row.lastReq?.__effectiveStart);

                // «راحة» تظهر في السجل للطباعة والتصدير، لكنها ليست إجازة فعلية ولا تدخل في حالة الموظف أو تنبيهات العودة.
                const restVacationRows = requests
                  .filter(r => r.status === "approved" && isRestVacationRequest(r, vacationTypes) && scopedEmployeeMap.has(String(r.employee_id)))
                  .map((r, requestIndex) => {
                    const emp = scopedEmployeeMap.get(String(r.employee_id));
                    const effectiveStart = r.effective_start_date || r.start_date || getActualStartDate(r.departure_date || r.start_date, r.departure_time || "actual");
                    const calc = getCalculatedDates(effectiveStart, Number(r.days || 0));
                    return {
                      emp,
                      lastReq: { ...r, __effectiveStart: effectiveStart, __end: calc.end, __back: calc.back },
                      dept: departments.find(d => d.id === emp?.department_id),
                      vacType: vacationTypes.find(vt => String(vt.id) === String(r.vacation_type_id)),
                      back: calc.back,
                      end: calc.end,
                      daysLeft: null,
                      daysElapsed: 0,
                      selectionId: `rest:${String(r.id || `${r.employee_id}-${effectiveStart}-${r.days}-${requestIndex}`)}`,
                      source: "راحة",
                      isRestDay: true,
                      isMissionDay: false,
                    };
                  });

                // «مأمورية» تظهر في السجل وفي الإجازات الفعلية للعلم فقط - لا تخصم رصيدًا ولا تغيّر حالة الموظف ولا تدخل في تنبيهات العودة.
                const missionVacationRows = requests
                  .filter(r => r.status === "approved" && isMissionVacationRequest(r, vacationTypes) && scopedEmployeeMap.has(String(r.employee_id)))
                  .map((r, requestIndex) => {
                    const emp = scopedEmployeeMap.get(String(r.employee_id));
                    const effectiveStart = r.effective_start_date || r.start_date || getActualStartDate(r.departure_date || r.start_date, r.departure_time || "actual");
                    const calc = getCalculatedDates(effectiveStart, Number(r.days || 0));
                    return {
                      emp,
                      lastReq: { ...r, __effectiveStart: effectiveStart, __end: calc.end, __back: calc.back },
                      dept: departments.find(d => d.id === emp?.department_id),
                      vacType: vacationTypes.find(vt => String(vt.id) === String(r.vacation_type_id)),
                      back: calc.back,
                      end: calc.end,
                      daysLeft: null,
                      daysElapsed: 0,
                      selectionId: `mission:${String(r.id || `${r.employee_id}-${effectiveStart}-${r.days}-${requestIndex}`)}`,
                      source: "مأمورية",
                      isRestDay: false,
                      isMissionDay: true,
                    };
                  });

                // الإجازة المباشرة أو اليدوية التي لا يوجد لها طلب مقبول محفوظ.
                const approvedEmployeeIds = new Set(approvedVacationRows.map(row => String(row.emp.id)));
                const manualVacationRows = scopedVacEmployees
                  .filter(emp => emp.status === "إجازة" && !approvedEmployeeIds.has(String(emp.id)))
                  .map(emp => {
                    const effectiveStart = emp.leave_start_date || emp.return_date || "";
                    const daysElapsed = effectiveStart && today >= effectiveStart
                      ? Math.max(0, Math.floor((new Date(today).getTime() - new Date(effectiveStart).getTime()) / 86400000) + 1)
                      : 0;
                    return {
                      emp,
                      lastReq: null,
                      dept: departments.find(d => d.id === emp.department_id),
                      vacType: null,
                      back: emp.return_date || "",
                      end: emp.return_date || "",
                      daysLeft: emp.return_date ? Math.max(0, Math.ceil((new Date(emp.return_date).getTime() - new Date(today).getTime()) / 86400000)) : null,
                      daysElapsed,
                      selectionId: `manual:${String(emp.id)}`,
                      source: "إجازة مباشرة",
                      isRestDay: false,
                      isMissionDay: false,
                    };
                  });

                const vacRows = [...approvedVacationRows, ...restVacationRows, ...missionVacationRows, ...manualVacationRows];

                // فلترة بحث وقسم
                const activeVacationSearch = normalizeSearchText(vacSearch2);
                const filtered = vacRows.filter(row => {
                  const employeeName = normalizeSearchText(row.emp?.name);
                  const employeeCode = normalizeSearchText(row.emp?.code);
                  const matchSearch = !activeVacationSearch || employeeName.includes(activeVacationSearch) || employeeCode.includes(activeVacationSearch);
                  const matchDept = vacDeptFilters2.length === 0 || vacDeptFilters2.includes(String(row.emp?.department_id ?? ""));
                  const matchType = !vacTypeFilter2 || vacTypeFilter2 === "all" || String(row.lastReq?.vacation_type_id || "") === String(vacTypeFilter2);
                  const rowStartDate = normalizeDateKey(row.lastReq?.__effectiveStart || row.lastReq?.effective_start_date || row.lastReq?.start_date || row.emp.leave_start_date || "");
                  const matchDateFrom = !activeVacDateFrom || (rowStartDate && rowStartDate >= activeVacDateFrom);
                  const matchDateTo = !activeVacDateTo || (rowStartDate && rowStartDate <= activeVacDateTo);
                  return matchSearch && matchDept && matchType && matchDateFrom && matchDateTo;
                }).sort((a, b) => {
                  let va: any = "", vb: any = "";
                  if (activeVacSortField === "back"  || activeVacSortField === "") { va = a.back || ""; vb = b.back || ""; }
                  else if (activeVacSortField === "start") { va = normalizeDateKey(a.lastReq?.__effectiveStart || a.lastReq?.start_date || a.emp.leave_start_date || ""); vb = normalizeDateKey(b.lastReq?.__effectiveStart || b.lastReq?.start_date || b.emp.leave_start_date || ""); }
                  else if (activeVacSortField === "name")  { va = a.emp.name || ""; vb = b.emp.name || ""; }
                  else if (activeVacSortField === "days")  { va = Number(a.lastReq?.days || 0); vb = Number(b.lastReq?.days || 0); }
                  if (typeof va === "number") return activeVacSortDir === "desc" ? vb - va : va - vb;
                  return activeVacSortDir === "desc" ? vb.localeCompare(va, "ar") : va.localeCompare(vb, "ar");
                });

                const exportActiveToExcel = () => {
                  const data = filtered.map(row => {
                    return {
                      "اسم الموظف": row.emp.name,
                      "الكود الوظيفي": row.emp.code || "",
                      "القسم": row.dept?.name || "",
                      "نوع الإجازة": (row.vacType as any)?.name || "غير محدد",
                      "تاريخ البداية": row.lastReq?.start_date || "",
                      "عدد الأيام": row.lastReq?.days || "",
                      "أيام العمل قبل الإجازة": (row.isRestDay || row.isMissionDay) ? "" : (getWorkDaysBeforeLeave(row.emp, row.lastReq?.__effectiveStart || row.emp.leave_start_date || "", requests, vacationTypes, row.lastReq?.id ?? null) || ""),
                      "تاريخ العودة المتوقع": row.back || "",
                      "الرصيد المتبقي": row.emp.balance,
                      "المصدر": row.source,
                      "ملاحظات": row.lastReq?.notes || "",
                    };
                  });
                  const ws = XLSX.utils.json_to_sheet(data);
                  ws["!cols"] = [{ wch:22 },{ wch:12 },{ wch:18 },{ wch:16 },{ wch:14 },{ wch:10 },{ wch:16 },{ wch:16 },{ wch:12 },{ wch:10 },{ wch:24 }];
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, "الإجازات الفعلية");
                  XLSX.writeFile(wb, `الإجازات-الفعلية-${new Date().toISOString().split("T")[0]}.xlsx`);
                };

                // ===== تصدير القالب الرسمي (بيان اجازات يومي - لينا) =====
                const exportLinahTemplate = () => {
                  const wb = XLSX.utils.book_new();
                  const todayStr = new Date().toLocaleDateString("ar-EG", { year:"numeric", month:"2-digit", day:"2-digit" });

                  // ---- بناء البيانات بالتنسيق الرسمي ----
                  // الصف 1: عنوان + تاريخ
                  // الصف 2: رؤوس الأعمدة
                  // الصف 3+: بيانات
                  // آخر صف: توقيعات

                  const headers = ["م","الكود","اسم الموظف","الوظيفه","رصيد الاجازات","تاريخ بدايه الاجازة","تاريخ نهايه الاجازة","مدة الاجازة","نوع الاجازة","تسجيل اودوو"];
                  const rows: any[][] = filtered.map((row, idx) => {
                    const endDate = row.end ? row.end : "";
                    return [
                      idx + 1,
                      row.emp.code || "",
                      row.emp.name || "",
                      row.emp.position || "",
                      row.emp.balance ?? "",
                      row.lastReq?.start_date ? new Date(row.lastReq.start_date).toLocaleDateString("ar-EG") : "",
                      endDate ? new Date(endDate).toLocaleDateString("ar-EG") : "",
                      row.lastReq?.days ? `${row.lastReq.days} يوم` : "",
                      (row.vacType as any)?.name || "",
                      "",  // تسجيل اودوو - فارغ للتعبئة
                    ];
                  });

                  // ضمان 10 صفوف على الأقل في الجدول
                  while (rows.length < 10) {
                    rows.push([rows.length + 1, "", "", "", "", "", "", "", "", ""]);
                  }

                  // بناء الـ worksheet يدوياً عبر aoa (array of arrays)
                  const aoaData: any[][] = [
                    // الصف 1: عنوان
                    ["شركة لينا السياحية والتطوير العمراني", "", `بيان اجازات يومي قسم : الإدارة الفنية`, "", "", "", "", "", `تاريخ اليوم: ${todayStr}`, ""],
                    // الصف 2: رؤوس الأعمدة
                    headers,
                    // الصفوف 3+: البيانات
                    ...rows,
                    // صف التوقيعات
                    ["مدير القسم/", "", "", "شئون العاملين/", "", "", "", "اعتماد نهائي/", "", ""],
                  ];

                  const ws: XLSX.WorkSheet = XLSX.utils.aoa_to_sheet(aoaData, { cellDates: false });

                  // ---- عرض الأعمدة ----
                  ws["!cols"] = [
                    { wch: 5  },  // م
                    { wch: 12 },  // الكود
                    { wch: 28 },  // اسم الموظف
                    { wch: 22 },  // الوظيفه
                    { wch: 14 },  // رصيد الاجازات
                    { wch: 20 },  // تاريخ البداية
                    { wch: 20 },  // تاريخ النهاية
                    { wch: 12 },  // مدة الاجازة
                    { wch: 18 },  // نوع الاجازة
                    { wch: 16 },  // تسجيل اودوو
                  ];

                  // ---- دمج خلايا العنوان ----
                  ws["!merges"] = [
                    { s:{r:0,c:0}, e:{r:0,c:1} },   // لينا (عنوان الشركة)
                    { s:{r:0,c:2}, e:{r:0,c:7} },   // بيان اجازات يومي
                    { s:{r:0,c:8}, e:{r:0,c:9} },   // تاريخ اليوم
                    // صف التوقيعات
                    { s:{r:aoaData.length-1,c:0}, e:{r:aoaData.length-1,c:2} },
                    { s:{r:aoaData.length-1,c:3}, e:{r:aoaData.length-1,c:6} },
                    { s:{r:aoaData.length-1,c:7}, e:{r:aoaData.length-1,c:9} },
                  ];

                  // ---- تنسيق الخلايا ----
                  const orange = "F4B36A";
                  const totalRows = aoaData.length;
                  const totalCols = 10;

                  for (let r = 0; r < totalRows; r++) {
                    for (let c = 0; c < totalCols; c++) {
                      const addr = XLSX.utils.encode_cell({r, c});
                      if (!ws[addr]) ws[addr] = { t:"s", v:"" };
                      const cell = ws[addr];

                      // تنسيق مشترك
                      cell.s = {
                        alignment: { horizontal:"center", vertical:"center", wrapText:true, readingOrder:2 },
                        font: { name:"Arial", sz:10, color:{rgb:"000000"} },
                        border: {
                          top: { style:"thin", color:{rgb:"AAAAAA"} },
                          bottom: { style:"thin", color:{rgb:"AAAAAA"} },
                          left: { style:"thin", color:{rgb:"AAAAAA"} },
                          right: { style:"thin", color:{rgb:"AAAAAA"} },
                        },
                      };

                      // صف العنوان (الصف 0)
                      if (r === 0) {
                        cell.s.font = { name:"Arial", sz:14, bold:true, color:{rgb:"1B2A87"} };
                        cell.s.fill = { patternType:"solid", fgColor:{rgb:"FFFFFF"} };
                        if (c === 2) {
                          cell.s.font = { name:"Arial", sz:14, bold:true, color:{rgb:"000000"} };
                        }
                      }
                      // صف الرؤوس (الصف 1)
                      else if (r === 1) {
                        cell.s.fill = { patternType:"solid", fgColor:{rgb:orange} };
                        cell.s.font = { name:"Arial", sz:10, bold:true, color:{rgb:"000000"} };
                        cell.s.border = {
                          top:    { style:"medium", color:{rgb:"888888"} },
                          bottom: { style:"medium", color:{rgb:"888888"} },
                          left:   { style:"medium", color:{rgb:"888888"} },
                          right:  { style:"medium", color:{rgb:"888888"} },
                        };
                      }
                      // صفوف البيانات
                      else if (r >= 2 && r < totalRows - 1) {
                        // عمود م (c===0) برتقالي
                        if (c === 0) {
                          cell.s.fill = { patternType:"solid", fgColor:{rgb:orange} };
                          cell.s.font = { name:"Arial", sz:10, bold:true, color:{rgb:"000000"} };
                        } else {
                          cell.s.fill = { patternType:"solid", fgColor:{rgb:"FFFFFF"} };
                        }
                      }
                      // صف التوقيعات
                      else if (r === totalRows - 1) {
                        cell.s.font = { name:"Arial", sz:11, bold:true, color:{rgb:"000000"} };
                        cell.s.fill = { patternType:"solid", fgColor:{rgb:"FFFFFF"} };
                      }
                    }
                  }

                  // ---- ارتفاعات الصفوف ----
                  ws["!rows"] = [
                    { hpx: 52 },  // صف العنوان
                    { hpx: 36 },  // صف الرؤوس
                    ...Array(rows.length).fill({ hpx: 26 }),
                    { hpx: 30 },  // صف التوقيعات
                  ];

                  // ---- إعدادات الطباعة ----
                  ws["!pageSetup"] = { orientation:"landscape", paperSize:9, fitToPage:true, fitToWidth:1, fitToHeight:0 };
                  ws["!printArea"] = `A1:J${totalRows}`;

                  XLSX.utils.book_append_sheet(wb, ws, "بيان اجازات يومي");
                  XLSX.writeFile(wb, `بيان-اجازات-يومي-${new Date().toISOString().split("T")[0]}.xlsx`);
                };

                // buildLinahTemplateHTML أصبحت دالة عامة على مستوى الملف (انظر أعلى الملف) — قابلة للاستخدام من أي تبويب.

                const printLinahTemplate = () => {
                  // إذا ما اختار حد، طبع كل الموجودين
                  const selectedRows = selectedPrintIds.size > 0
                    ? filtered.filter(f => selectedPrintIds.has(f.selectionId))
                    : filtered;

                  if (selectedRows.length === 0) {
                    alert("⚠️ اختر موظفين للطباعة أولاً");
                    return;
                  }

                  printHTMLContent(buildLinahTemplateHTML(selectedRows));
                };

                // ===== تصدير المحدد كملف PDF =====
                const exportLinahTemplatePDF = () => {
                  const selectedRows = selectedPrintIds.size > 0
                    ? filtered.filter(f => selectedPrintIds.has(f.selectionId))
                    : filtered;

                  if (selectedRows.length === 0) {
                    alert("⚠️ اختر موظفين للتصدير أولاً");
                    return;
                  }

                  exportHTMLToPDF(
                    buildLinahTemplateHTML(selectedRows),
                    `بيان-اجازات-يومي-${new Date().toISOString().split("T")[0]}`
                  );
                };

                // ===== مشاركة القالب (كصورة بنفس تنسيق البيان، مش نص) =====
                const shareLinahTemplate = async () => {
                  const selectedRows = selectedPrintIds.size > 0
                    ? filtered.filter(f => selectedPrintIds.has(f.selectionId))
                    : filtered;

                  if (selectedRows.length === 0) {
                    alert("⚠️ اختر موظفين للمشاركة أولاً");
                    return;
                  }

                  const wrap = document.createElement("div");
                  wrap.style.cssText = "position:fixed;top:-9999px;left:-9999px;background:#fff;";
                  wrap.innerHTML = buildLinahTemplateHTML(selectedRows);
                  document.body.appendChild(wrap);
                  const target = (wrap.querySelector("body") as HTMLElement) || wrap;

                  try {
                    const canvas = await html2canvas(target, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
                    document.body.removeChild(wrap);
                    canvas.toBlob(async (blob) => {
                      if (!blob) return;
                      const file = new File([blob], `بيان-اجازات-يومي-${new Date().toISOString().split("T")[0]}.png`, { type: "image/png" });
                      if (navigator.canShare?.({ files: [file] })) {
                        try { await navigator.share({ files: [file], title: "بيان اجازات يومي" }); } catch {}
                      } else {
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url; a.download = file.name; a.click();
                        URL.revokeObjectURL(url);
                      }
                    }, "image/png");
                  } catch (e: any) {
                    document.body.removeChild(wrap);
                    alert("تعذر تجهيز صورة البيان للمشاركة: " + (e?.message || ""));
                  }
                };


                return (
                  <div className="space-y-5">
                    {/* Header */}
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:"12px" }}>
                      <div>
                        <h2 style={{ margin:0, fontSize:"22px", fontWeight:"900" }}>🏖️ الإجازات الفعلية</h2>
                        <p style={{ margin:"4px 0 0", color:"#64748b", fontSize:"13px" }}>
                          الموظفون في إجازة حالياً — من طلبات أو تغيير يدوي
                        </p>
                      </div>
                      <div style={{ display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                        {/* أزرار الاختيار */}
                        {filtered.length > 0 && (
                          <div style={{ display:"flex", gap:"8px" }}>
                            <button onClick={() => { const allSelected = filtered.every(f => selectedPrintIds.has(f.selectionId)); setSelectedPrintIds(allSelected ? new Set() : new Set(filtered.map(f => f.selectionId))); }}
                              style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 14px", background:"#f0f4ff", color:"#4f46e5", border:"1px solid #4f46e5", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit" }}>
                              ✓ {filtered.every(f => selectedPrintIds.has(f.selectionId)) ? "إلغاء تحديد الكل" : "اختر الكل"} ({filtered.length})
                            </button>
                            {selectedPrintIds.size > 0 && <button onClick={handleDeleteSelectedActiveVacations} style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 14px", background:"#dc2626", color:"white", border:"none", borderRadius:"12px", fontWeight:"800", cursor:"pointer", fontSize:"12px", fontFamily:"inherit" }}>حذف المحدد ({selectedPrintIds.size})</button>}
                            <button onClick={() => setSelectedPrintIds(new Set())}
                              style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 14px", background:"#fff5f5", color:"#dc2626", border:"1px solid #dc2626", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit" }}>
                              ✕ إلغاء الاختيار
                            </button>
                            {selectedPrintIds.size > 0 && (
                              <span style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", paddingLeft:"8px", borderLeft:"1px solid #e2e8f0" }}>
                                {selectedPrintIds.size} مختار
                              </span>
                            )}
                          </div>
                        )}
                        {/* الأزرار الأصلية */}
                        <button onClick={exportActiveToExcel}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #059669, #16a34a)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}>
                          <FileDown size={16}/> تصدير الإجازات الحالية
                        </button>
                        {/* ===== زر القالب الرسمي (بيان اجازات يومي - لينا) ===== */}
                        <button onClick={exportLinahTemplate}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #F4B36A, #e69320)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}
                          title="تصدير القالب الرسمي بتنسيق بيان اجازات يومي">
                          <FileDown size={16}/> 📋 القالب الرسمي
                        </button>
                        {/* ===== زر الطباعة ===== */}
                        <button onClick={printLinahTemplate}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}
                          title="طباعة القالب الرسمي">
                          <Printer size={16}/> طباعة
                        </button>
                        {/* ===== زر تصدير المحدد PDF ===== */}
                        <button onClick={exportLinahTemplatePDF}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #dc2626, #b91c1c)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}
                          title="تصدير المحدد كملف PDF">
                          <FileDown size={16}/> {selectedPrintIds.size > 0 ? `PDF (${selectedPrintIds.size})` : "تصدير PDF"}
                        </button>
                        {/* ===== زر المشاركة ===== */}
                        <button onClick={shareLinahTemplate}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #0ea5e9, #0284c7)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}
                          title="مشاركة البيان">
                          <Share2 size={16}/> مشاركة
                        </button>
                        <button onClick={() => setShowDirectVacModal(true)}
                          style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 16px", background:"linear-gradient(135deg, #f59e0b, #d97706)", color:"white", border:"none", borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"13px", fontFamily:"inherit" }}>
                          <Plus size={16}/> إضافة إجازة مباشرة
                        </button>
                      </div>
                    </div>

                    {/* شريط الفلاتر */}
                    <div style={{ background:"white", borderRadius:"16px", padding:"14px 18px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                      <div style={{ position:"relative", flex:1, minWidth:"180px" }}>
                        <Search style={{ position:"absolute", right:"12px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={16}/>
                        <input
                          style={{ width:"100%", paddingRight:"36px", paddingLeft:"12px", padding:"10px 36px 10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", outline:"none", fontSize:"13px", boxSizing:"border-box" as any }}
                          placeholder="ابحث بالاسم أو الكود..."
                          value={vacSearch2}
                          onInput={e => setVacSearch2(String(e.currentTarget.value))}
                          onChange={e => setVacSearch2(String(e.currentTarget.value))}
                        />
                      </div>
                      {!isDeptMgr && <MultiSelectDropdown options={departments} selected={vacDeptFilters2} onChange={setVacDeptFilters2} label="الأقسام" minWidth="210px" />}
                      <select style={{ padding:"10px 14px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", outline:"none", fontSize:"13px", fontFamily:"inherit" }}
                        value={vacTypeFilter2 || "all"} onChange={e => setVacTypeFilter2(e.target.value)}>
                        <option value="all">كل أنواع الإجازات</option>
                        {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                      </select>
                      <div style={{ background:"#eef2ff", color:"#4f46e5", borderRadius:"10px", padding:"10px 16px", fontWeight:"800", fontSize:"13px", whiteSpace:"nowrap" }}>
                        {filtered.length} سجل إجازة
                      </div>
                    </div>
                    {/* صف ثاني: فلتر تاريخ + ترتيب */}
                    <div style={{ background:"white", borderRadius:"16px", padding:"10px 18px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                      <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                        <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>من تاريخ البداية:</label>
                        <input type="date" style={{ padding:"8px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                          value={activeVacDateFrom} onChange={e => setActiveVacDateFrom(e.target.value)} />
                      </div>
                      <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                        <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                        <input type="date" style={{ padding:"8px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                          value={activeVacDateTo} onChange={e => setActiveVacDateTo(e.target.value)} />
                      </div>

                      {(activeVacDateFrom || activeVacDateTo) && (
                        <button onClick={() => { setActiveVacDateFrom(""); setActiveVacDateTo(""); }}
                          style={{ padding:"8px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                          ✕ مسح التاريخ
                        </button>
                      )}
                    </div>

                    {/* جدول الإجازات الفعلية */}
                    <div style={{ background:"white", borderRadius:"16px", border:"1px solid #e2e8f0", overflow:"hidden" }}>
                      {filtered.length === 0 ? (
                        <div style={{ padding:"60px", textAlign:"center", color:"#94a3b8" }}>
                          <CheckCircle size={48} style={{ margin:"0 auto 12px", opacity:0.3, display:"block" }}/>
                          <p style={{ fontWeight:"700", fontSize:"16px" }}>لا توجد سجلات إجازات مقبولة مطابقة للفلاتر ✅</p>
                        </div>
                      ) : (
                        <div style={{ overflowX:"auto" }}>
                          <table style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                            <thead style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>
                              <tr>
                                <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", width:"40px" }}>
                                  <input type="checkbox" checked={filtered.length > 0 && filtered.every(row => selectedPrintIds.has(row.selectionId))} onChange={e => { const next = new Set(selectedPrintIds); filtered.forEach(row => e.target.checked ? next.add(row.selectionId) : next.delete(row.selectionId)); setSelectedPrintIds(next); }} style={{ width:"18px", height:"18px", cursor:"pointer" }} />
                                </th>
                                <SortTh label="الموظف"        field="name"  align="right"  sortField={activeVacSortField} sortDir={activeVacSortDir} sortDropdown={activeVacSortDropdown} onSort={(f,d)=>{setActiveVacSortField(f);setActiveVacSortDir(d);setActiveVacSortDropdown("");}} onClear={()=>{setActiveVacSortField("");setActiveVacSortDropdown("");}} onToggle={f=>setActiveVacSortDropdown(d=>d===f?"":f)} />
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>القسم</th>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>نوع الإجازة</th>
                              <SortTh label="تاريخ البداية" field="start" align="center" sortField={activeVacSortField} sortDir={activeVacSortDir} sortDropdown={activeVacSortDropdown} onSort={(f,d)=>{setActiveVacSortField(f);setActiveVacSortDir(d);setActiveVacSortDropdown("");}} onClear={()=>{setActiveVacSortField("");setActiveVacSortDropdown("");}} onToggle={f=>setActiveVacSortDropdown(d=>d===f?"":f)} />
                              <SortTh label="المدة"         field="days"  align="center" sortField={activeVacSortField} sortDir={activeVacSortDir} sortDropdown={activeVacSortDropdown} onSort={(f,d)=>{setActiveVacSortField(f);setActiveVacSortDir(d);setActiveVacSortDropdown("");}} onClear={()=>{setActiveVacSortField("");setActiveVacSortDropdown("");}} onToggle={f=>setActiveVacSortDropdown(d=>d===f?"":f)} />
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>أيام مضت</th>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>أيام العمل قبلها</th>
                              <SortTh label="نهاية الإجازة" field="back" align="center" sortField={activeVacSortField} sortDir={activeVacSortDir} sortDropdown={activeVacSortDropdown} onSort={(f,d)=>{setActiveVacSortField(f);setActiveVacSortDir(d);setActiveVacSortDropdown("");}} onClear={()=>{setActiveVacSortField("");setActiveVacSortDropdown("");}} onToggle={f=>setActiveVacSortDropdown(d=>d===f?"":f)} />
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>الرصيد</th>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>المصدر</th>
                              <th style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>الإجراءات</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filtered.map((row, actIdx) => {
                                const { emp, lastReq, dept, vacType, back, end, daysLeft, daysElapsed, source, isRestDay, isMissionDay } = row;
                                return (
                                  <tr key={row.selectionId} style={{ borderBottom:"1px solid #f1f5f9", background: actIdx % 2 === 0 ? "white" : "#fafafa", transition:"background 0.15s" }}
                                    onMouseEnter={e => (e.currentTarget.style.background="#f0f4ff")}
                                    onMouseLeave={e => (e.currentTarget.style.background = actIdx % 2 === 0 ? "white" : "#fafafa")}>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", textAlign:"center" }}>
                                      <input type="checkbox" checked={selectedPrintIds.has(row.selectionId)} 
                                        onChange={(e) => {
                                          const newSet = new Set(selectedPrintIds);
                                          if (e.target.checked) newSet.add(row.selectionId);
                                          else newSet.delete(row.selectionId);
                                          setSelectedPrintIds(newSet);
                                        }}
                                        style={{ width:"18px", height:"18px", cursor:"pointer" }}/>
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      <div style={{ fontWeight:"700", color:"#1e293b" }}>{emp.name}</div>
                                      <div style={{ fontSize:"11px", color:"#94a3b8" }}>{emp.code}</div>
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{dept?.name || "-"}</td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      {vacType
                                        ? <span style={{ padding:"3px 10px", borderRadius:"20px", fontSize:"11px", fontWeight:"700", background:(vacType as any).color+"22", color:(vacType as any).color }}>{(vacType as any).name}</span>
                                        : <span style={{ color:"#94a3b8", fontSize:"11px" }}>غير محدد</span>}
                                      {lastReq?.id && <AttachChip reqId={lastReq.id} empId={lastReq.employee_id} empName={emp?.name} typeId={lastReq.vacation_type_id} />}
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      {lastReq ? formatDate(lastReq.__effectiveStart || lastReq.effective_start_date || lastReq.start_date) : (row.emp.leave_start_date ? formatDate(row.emp.leave_start_date) : "-")}
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      {lastReq ? `${lastReq.days} يوم` : "-"}
                                      {lastReq && isEditedRequest(lastReq) && (
                                        <div role="button" title={lastReq.admin_notes} onClick={() => alert(lastReq.admin_notes)}
                                          style={{ marginTop:"4px", display:"inline-flex", alignItems:"center", gap:"4px", background:"#eff6ff", color:"#2563eb", border:"1px solid #bfdbfe", borderRadius:"999px", padding:"1px 8px", fontSize:"10px", fontWeight:"800", cursor:"pointer" }}>
                                          <MessageSquare size={11} /> معدّلة
                                        </div>
                                      )}
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      <span style={{ fontWeight:"900", color:"#d97706" }}>{daysElapsed || "-"}</span>
                                      <div style={{ fontSize:"10px", color:"#94a3b8" }}>يوم</div>
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      {(() => {
                                        if (row.isRestDay || row.isMissionDay) return <span style={{ color:"#94a3b8" }}>-</span>;
                                        const leaveStart = row.lastReq?.__effectiveStart || row.emp.leave_start_date || "";
                                        const wd = getWorkDaysBeforeLeave(row.emp, leaveStart, requests, vacationTypes, row.lastReq?.id ?? null);
                                        if (wd <= 0) return <span style={{ color:"#94a3b8" }}>-</span>;
                                        return (<><span style={{ fontWeight:"900", color: wd > 25 ? "#dc2626" : "#0f766e" }}>{wd}</span><div style={{ fontSize:"10px", color:"#94a3b8" }}>يوم عمل</div></>);
                                      })()}
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      {end ? (
                                        <>
                                          <div style={{ fontWeight:"700", color:"#4f46e5" }}>{formatDate(end)}</div>
                                          {daysLeft !== null && (
                                            <div style={{ fontSize:"11px", color: daysLeft <= 0 ? "#ef4444" : daysLeft <= 2 ? "#f59e0b" : "#94a3b8" }}>
                                              {daysLeft <= 0 ? "اليوم" : `بعد ${daysLeft} يوم`}
                                            </div>
                                          )}
                                        </>
                                      ) : <span style={{ color:"#94a3b8" }}>-</span>}
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      <span style={{ fontWeight:"700", color: (emp.balance || 0) < 5 ? "#ef4444" : "#374151" }}>{emp.balance}</span>
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      <span style={{
                                        padding:"3px 10px", borderRadius:"20px", fontSize:"11px", fontWeight:"700",
                                        background: source === "طلب" ? "#eef2ff" : source === "راحة" ? "#e0f2fe" : source === "مأمورية" ? "#fef9c3" : "#fef3c7",
                                        color: source === "طلب" ? "#4f46e5" : source === "راحة" ? "#0369a1" : source === "مأمورية" ? "#a16207" : "#d97706"
                                      }}>{source}</span>
                                    </td>
                                    <td style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                      <div style={{ display:"flex", gap:"6px", justifyContent:"center" }}>
                                        {lastReq && !isRestDay && !isMissionDay && (
                                          <button onClick={() => openReturnModal(lastReq) }
                                            style={{ padding:"6px 10px", background:"#dcfce7", color:"#16a34a", border:"none", borderRadius:"8px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                            ✅ عودة
                                          </button>
                                        )}
                                        {lastReq && !isRestDay && !isMissionDay && daysLeft !== null && daysLeft <= 0 && (
                                          <button onClick={() => openLatenessModal(lastReq)}
                                            style={{ padding:"6px 10px", background:"#fef3c7", color:"#b45309", border:"none", borderRadius:"8px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                            🏷️ تصنيف التأخير وعودة
                                          </button>
                                        )}
                                        {lastReq && hasPermission("requests", "can_delete") && (
                                          <button onClick={() => handleDeleteApprovedVacation(lastReq.id, row.selectionId)}
                                            style={{ padding:"6px 10px", background:"#fff1f2", color:"#dc2626", border:"none", borderRadius:"8px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                            🗑️ حذف
                                          </button>
                                        )}
                                        {!lastReq && (
                                          <button onClick={async () => {
                                            if (!window.confirm(`تسجيل عودة ${emp.name} إلى العمل؟`)) return;
                                            await supabase.from("employees").update({ status:"عمل", return_date: new Date().toISOString().split("T")[0] }).eq("id", emp.id);
                                            fetchData();
                                          }}
                                            style={{ padding:"6px 10px", background:"#dcfce7", color:"#16a34a", border:"none", borderRadius:"8px", fontWeight:"700", cursor:"pointer", fontSize:"12px", fontFamily:"inherit", whiteSpace:"nowrap" }}>
                                            ✅ عودة
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                  </div>
                );
              })()}

              {/* Modal إضافة إجازة مباشرة */}
              {showDirectVacModal && (
                <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"20px", zIndex:200 }} onClick={() => { setShowDirectVacModal(false); setEmpSearchDirect(""); setShowEmpDropdown(false); }}>
                  <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"480px", padding:"28px", boxShadow:"0 20px 60px rgba(0, 0, 0, 0.2)" }} dir="rtl" onClick={e => e.stopPropagation()}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"20px" }}>
                      <h3 style={{ margin:0, fontWeight:"900", fontSize:"18px" }}>➕ إضافة إجازة مباشرة</h3>
                      <button onClick={() => { setShowDirectVacModal(false); setEmpSearchDirect(""); setShowEmpDropdown(false); }} style={{ background:"#f1f5f9", border:"none", borderRadius:"8px", padding:"6px 10px", cursor:"pointer" }}><X size={18}/></button>
                    </div>
                    <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
                      <div style={{ position:"relative" }}>
                        <label style={{ fontSize:"13px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>الموظف *</label>
                        <div style={{ position:"relative" }}>
                          <Search style={{ position:"absolute", right:"12px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={15}/>
                          <input
                            style={{ width:"100%", padding:"12px 36px 12px 12px", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"14px", outline:"none", background:"#f8fafc", boxSizing:"border-box" }}
                            placeholder="ابحث بالاسم أو الكود..."
                            value={empSearchDirect}
                            onChange={e => { setEmpSearchDirect(e.target.value); setShowEmpDropdown(true); if(!e.target.value) { setDirectVacForm({...directVacForm, employee_id:""}); } }}
                            onFocus={() => setShowEmpDropdown(true)}
                          />
                        </div>
                        {showEmpDropdown && empSearchDirect && (() => {
                          const filtered = scopedEmployees
                            .filter(e => e.name.includes(empSearchDirect) || e.code.includes(empSearchDirect))
                            .slice(0, 6);
                          return filtered.length > 0 ? (
                            <div style={{ position:"absolute", top:"100%", right:0, left:0, background:"white", border:"1px solid #e2e8f0", borderRadius:"12px", boxShadow:"0 8px 24px rgba(0, 0, 0, 0.12)", zIndex:300, maxHeight:"200px", overflowY:"auto", marginTop:"4px" }}>
                              {filtered.map(e => (
                                <div key={e.id}
                                  onClick={() => { setDirectVacForm({...directVacForm, employee_id: e.id}); setEmpSearchDirect(e.name + " (" + e.code + ")"); setShowEmpDropdown(false); }}
                                  style={{ padding:"10px 14px", cursor:"pointer", borderBottom:"1px solid #f1f5f9", display:"flex", justifyContent:"space-between", alignItems:"center" }}
                                  onMouseEnter={ev => ev.currentTarget.style.background="#f8fafc"}
                                  onMouseLeave={ev => ev.currentTarget.style.background="white"}
                                >
                                  <div>
                                    <div style={{ fontWeight:"700", fontSize:"13px" }}>{e.name}</div>
                                    <div style={{ fontSize:"11px", color:"#94a3b8" }}>كود: {e.code}</div>
                                  </div>
                                  <span style={{ fontSize:"12px", fontWeight:"700", color:"#4f46e5" }}>رصيد: {e.balance} يوم</span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div style={{ position:"absolute", top:"100%", right:0, left:0, background:"white", border:"1px solid #e2e8f0", borderRadius:"12px", padding:"12px", textAlign:"center", color:"#94a3b8", fontSize:"13px", zIndex:300, marginTop:"4px" }}>
                              لا توجد نتائج
                            </div>
                          );
                        })()}
                        {directVacForm.employee_id && (() => {
                          const emp = employees.find(e => e.id === directVacForm.employee_id);
                          if (!emp) return null;
                          const workedDays = calculateCurrentPeriodDays(emp, requests, vacationTypes);
                          const lastReturn = emp.return_date ? formatDate(emp.return_date) : "غير مسجلة";
                          return (
                            <div style={{ marginTop:"6px", background:"#eef2ff", borderRadius:"8px", padding:"8px 12px", fontSize:"12px", color:"#4f46e5", fontWeight:"700" }}>
                              ✅ {emp.name} | رصيد: {emp.balance} يوم
                              <div style={{ marginTop:"4px", color: workedDays > 25 ? "#b91c1c" : "#0f766e" }}>
                                🛠️ أيام العمل منذ آخر عودة: <b>{workedDays} يوم</b> (آخر عودة: {lastReturn})
                                {workedDays > 25 && " — تجاوز 25 يوم عمل!"}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                      <div>
                        <label style={{ fontSize:"13px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>نوع الإجازة *</label>
                        <select
                          style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"14px", outline:"none", background:"#f8fafc", boxSizing:"border-box" }}
                          value={directVacForm.vacation_type_id}
                          onChange={e => setDirectVacForm({...directVacForm, vacation_type_id: e.target.value})}
                        >
                          <option value="">اختر النوع...</option>
                          {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                        </select>
                        {isRestVacationType(vacationTypes.find(vt => String(vt.id) === String(directVacForm.vacation_type_id))) && (
                          <div style={{ marginTop:"6px", color:"#0369a1", background:"#e0f2fe", borderRadius:"10px", padding:"8px 10px", fontSize:"11px", fontWeight:"800" }}>
                            ℹ️ «راحة»: يخصم الرصيد فقط، ولا يغيّر حالة الموظف ولا يوقف عداد أيام العمل.
                          </div>
                        )}
                        <TypeRuleHint type={vacationTypes.find(vt => String(vt.id) === String(directVacForm.vacation_type_id))} emp={employees.find(e => String(e.id) === String(directVacForm.employee_id))} reqs={requests} start={directVacForm.start_date} />
                        <div style={{ marginTop:"8px" }}>
                          <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"4px" }}>📎 مستندات (اختياري: صورة أو PDF)</label>
                          <input type="file" accept="image/*,application/pdf" multiple onChange={e => setDirectFiles(Array.from(e.target.files || []))} style={{ fontSize:"12px", width:"100%" }} />
                          {directFiles.length > 0 && <div style={{ fontSize:"11px", color:"#16a34a", marginTop:"3px" }}>{directFiles.length} ملف جاهز للرفع بعد الحفظ</div>}
                        </div>
                        {isMissionVacationType(vacationTypes.find(vt => String(vt.id) === String(directVacForm.vacation_type_id))) && (
                          <div style={{ marginTop:"6px", color:"#a16207", background:"#fef9c3", borderRadius:"10px", padding:"8px 10px", fontSize:"11px", fontWeight:"800" }}>
                            ℹ️ «مأمورية»: لا تخصم من الرصيد، ولا تغيّر حالة الموظف، ولا تؤثر على عداد أيام العمل — تظهر فقط في السجلات والإجازات الفعلية.
                          </div>
                        )}
                      </div>
                      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"12px" }}>
                        <div>
                          <label style={{ fontSize:"13px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>تاريخ البداية *</label>
                          <input type="date" style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"14px", outline:"none", background:"#f8fafc", boxSizing:"border-box" }} value={directVacForm.start_date} onChange={e => setDirectVacForm({...directVacForm, start_date: e.target.value})}/>
                        </div>
                        <div>
                          <label style={{ fontSize:"13px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>عدد الأيام *</label>
                          <input type="number" min="1" style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"14px", outline:"none", background:"#f8fafc", boxSizing:"border-box" }} value={directVacForm.days} onChange={e => setDirectVacForm({...directVacForm, days: Number(e.target.value)})}/>
                        </div>
                      </div>
                      {directVacForm.start_date && directVacForm.days > 0 && (
                        <div style={{ background:"#eef2ff", borderRadius:"10px", padding:"10px 14px", fontSize:"13px", color:"#4f46e5", fontWeight:"700" }}>
                          📅 تاريخ العودة: {formatDate(getCalculatedDates(directVacForm.start_date, directVacForm.days).back)}
                          {directVacForm.start_date > new Date().toISOString().split("T")[0] && <div style={{ marginTop:"5px", color:"#b45309" }}>⏳ الحالة ستتغير إلى إجازة مع بداية يوم {formatDate(directVacForm.start_date)}</div>}
                        </div>
                      )}
                      <div>
                        <label style={{ fontSize:"13px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>ملاحظات</label>
                        <textarea style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", fontSize:"14px", outline:"none", background:"#f8fafc", resize:"none", boxSizing:"border-box" }} rows={2} placeholder="ملاحظات اختيارية..." value={directVacForm.notes} onChange={e => setDirectVacForm({...directVacForm, notes: e.target.value})}/>
                      </div>
                      <button onClick={handleDirectVacation} disabled={isSubmitting} style={{ width:"100%", padding:"14px", background:"#4f46e5", color:"white", border:"none", borderRadius:"12px", fontSize:"15px", fontWeight:"900", cursor:"pointer", opacity: isSubmitting ? 0.7 : 1 }}>
                        {isSubmitting ? "جاري الحفظ..." : "✅ تأكيد الإجازة"}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Modal يوم التقويم */}
              {selectedCalendarDay && (() => {
                const dayReqs = requests.filter(r => {
                  if (r.status !== "approved") return false;
                  const { back } = getCalculatedDates(r.start_date, r.days);
                  return r.start_date <= selectedCalendarDay && back > selectedCalendarDay;
                });
                return (
                  <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"20px", zIndex:200 }} onClick={() => setSelectedCalendarDay(null)}>
                    <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"480px", padding:"24px", boxShadow:"0 20px 60px rgba(0, 0, 0, 0.2)", maxHeight:"80vh", overflow:"hidden", display:"flex", flexDirection:"column" }} onClick={e => e.stopPropagation()}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"16px" }}>
                        <div>
                          <h3 style={{ margin:0, fontWeight:"900", fontSize:"17px" }}>📅 موظفو الإجازة</h3>
                          <p style={{ margin:"2px 0 0", fontSize:"12px", color:"#64748b" }}>{formatDate(selectedCalendarDay)} — {dayReqs.length} موظف</p>
                        </div>
                        <button onClick={() => setSelectedCalendarDay(null)} style={{ background:"#f1f5f9", border:"none", borderRadius:"8px", padding:"6px 10px", cursor:"pointer" }}><X size={16}/></button>
                      </div>
                      <div style={{ overflowY:"auto", display:"flex", flexDirection:"column", gap:"8px" }}>
                        {dayReqs.map(req => {
                          const emp = employees.find(e => e.id === req.employee_id);
                          const dept = departments.find(d => d.id === emp?.department_id);
                          const vacType = vacationTypes.find(vt => vt.id === req.vacation_type_id);
                          const { back } = getCalculatedDates(req.start_date, req.days);
                          return (
                            <div key={req.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 14px", borderRadius:"12px", background:"#f8fafc", border:"1px solid #e2e8f0" }}>
                              <div style={{ display:"flex", alignItems:"center", gap:"10px" }}>
                                <div style={{ width:"36px", height:"36px", borderRadius:"50%", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", display:"flex", alignItems:"center", justifyContent:"center", color:"white", fontWeight:"900", fontSize:"14px", flexShrink:0 }}>
                                  {req.employee_name?.charAt(0)}
                                </div>
                                <div>
                                  <div style={{ fontWeight:"700", fontSize:"13px" }}>{req.employee_name}</div>
                                  <div style={{ fontSize:"11px", color:"#94a3b8" }}>{dept?.name || "-"} | {emp?.position || "-"}</div>
                                </div>
                              </div>
                              <div style={{ textAlign:"left" }}>
                                {vacType && <div style={{ padding:"2px 8px", borderRadius:"20px", fontSize:"10px", fontWeight:"700", backgroundColor:vacType.color+"20", color:vacType.color, marginBottom:"3px" }}>{vacType.name}</div>}
                                {req.is_extension && <div style={{ padding:"2px 8px", borderRadius:"20px", fontSize:"10px", fontWeight:"700", background:"#ede9fe", color:"#7c3aed", marginBottom:"3px" }}>🔗 امتداد</div>}
                                <div style={{ fontSize:"10px", color:"#94a3b8" }}>عودة: {formatDate(back)}</div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {activeTab === "managers" && isOwner && (
                <ManagersTab departments={departments} branches={branches} supabase={supabase} logAction={logAction} currentUser={currentUser} />
              )}

              {activeTab === "admins" && isOwner && (
                <AdminsTab supabase={supabase} logAction={logAction} currentUser={currentUser} />
              )}

              {/* ===== SEASONAL LOGIN SETTINGS ===== */}
              {activeTab === "seasonal_login_settings" && isOwner && (
                <div style={{ maxWidth:"none", width:"100%", margin:"16px 0 0", boxSizing:"border-box" }}>
                  <div style={{ background:"white", border:"1px solid #dbe4f0", borderRadius:"22px", padding:"22px", boxShadow:"0 8px 24px rgba(15,23,42,0.06)" }}>
                    <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", gap:"14px", flexWrap:"wrap", marginBottom:"14px" }}>
                      <div><h3 style={{ margin:0, fontSize:"20px", fontWeight:"900", color:"#172554" }}>خلفيات المناسبات الموسمية</h3><p style={{ margin:"6px 0 0", color:"#64748b", fontSize:"13px" }}>أضف المناسبة والصور مباشرة من هنا. لا تحتاج إلى وضع الصور داخل ملفات المشروع.</p></div>
                      <div style={{ display:"flex", gap:"8px", flexWrap:"wrap" }}><button onClick={() => setShowSeasonalEventForm(value => !value)} style={{ border:"none", color:"white", background:"linear-gradient(135deg,#4f46e5,#7c3aed)", borderRadius:"11px", padding:"10px 14px", fontFamily:"inherit", fontWeight:"900", cursor:"pointer" }}>+ إضافة مناسبة</button><button onClick={resetSeasonalLoginEvents} style={{ border:"1px solid #c4b5fd", color:"#6d28d9", background:"#faf5ff", borderRadius:"10px", padding:"10px 12px", fontFamily:"inherit", fontWeight:"800", cursor:"pointer" }}>إعادة الافتراضي</button><Sparkles size={26} color="#7c3aed" /></div>
                    </div>
                    <div style={{ marginBottom:"14px", padding:"12px 14px", borderRadius:"14px", background:activeSeasonalLoginEvent ? "#ecfdf5" : "#f8fafc", border:`1px solid ${activeSeasonalLoginEvent ? "#a7f3d0" : "#e2e8f0"}`, color:activeSeasonalLoginEvent ? "#047857" : "#64748b", fontSize:"13px", fontWeight:"800" }}>المناسبة النشطة اليوم: {activeSeasonalLoginEvent ? activeSeasonalLoginEvent.name : "لا توجد مناسبة مفعلة الآن — ستظهر الخلفية الافتراضية للنظام"}</div>
                    {seasonalSaveError && <div data-vms-keep="1" style={{ background:"#fef2f2", border:"2px solid #ef4444", color:"#991b1b", borderRadius:"12px", padding:"12px 14px", marginBottom:"12px", fontSize:"13px", fontWeight:800, lineHeight:1.7, direction:"ltr", textAlign:"left", wordBreak:"break-word" }}><div style={{ display:"flex", justifyContent:"space-between", gap:"10px" }}><span>{seasonalSaveError}</span><button onClick={() => setSeasonalSaveError("")} style={{ border:"none", background:"transparent", color:"#991b1b", fontSize:"16px", cursor:"pointer" }}>✕</button></div></div>}
                    {showSeasonalEventForm && <div style={{ border:"1px solid #c7d2fe", background:"#f8faff", borderRadius:"16px", padding:"16px", marginBottom:"14px" }}>
                      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:"9px" }}>
                        <input value={seasonalEventForm.name} onChange={e => setSeasonalEventForm({...seasonalEventForm, name:e.target.value})} placeholder="اسم المناسبة" style={{ padding:"10px", border:"1px solid #cbd5e1", borderRadius:"9px", fontFamily:"inherit" }} />
                        <input type="date" value={seasonalEventForm.start_date} onChange={e => setSeasonalEventForm({...seasonalEventForm, start_date:e.target.value})} style={{ padding:"10px", border:"1px solid #cbd5e1", borderRadius:"9px" }} />
                        <input type="date" value={seasonalEventForm.end_date} onChange={e => setSeasonalEventForm({...seasonalEventForm, end_date:e.target.value})} style={{ padding:"10px", border:"1px solid #cbd5e1", borderRadius:"9px" }} />
                        <input type="number" min="0" value={seasonalEventForm.priority} onChange={e => setSeasonalEventForm({...seasonalEventForm, priority:Number(e.target.value)})} placeholder="الأولوية" style={{ padding:"10px", border:"1px solid #cbd5e1", borderRadius:"9px" }} />
                        <input type="color" value={seasonalEventForm.accent} onChange={e => setSeasonalEventForm({...seasonalEventForm, accent:e.target.value})} style={{ width:"100%", minHeight:"40px", padding:"3px", border:"1px solid #cbd5e1", borderRadius:"9px" }} />
                        <label style={{ display:"flex", alignItems:"center", gap:"7px", padding:"8px", fontWeight:"800", color:"#475569", fontSize:"12px" }}><input type="checkbox" checked={seasonalEventForm.annual} onChange={e => setSeasonalEventForm({...seasonalEventForm, annual:e.target.checked})} /> تتكرر سنويًا</label>
                      </div>
                      <div style={{ display:"flex", justifyContent:"flex-end", gap:"8px", marginTop:"10px" }}><button onClick={() => setShowSeasonalEventForm(false)} style={{ padding:"9px 14px", border:"1px solid #cbd5e1", background:"white", borderRadius:"9px", cursor:"pointer", fontFamily:"inherit" }}>إلغاء</button><button onClick={addSeasonalLoginEvent} style={{ padding:"9px 16px", border:"none", background:"#059669", color:"white", borderRadius:"9px", cursor:"pointer", fontWeight:"900", fontFamily:"inherit" }}>حفظ المناسبة</button></div>
                    </div>}
                    <div style={{ display:"grid", gap:"14px" }}>
                      {seasonalLoginEvents.map((event: any) => {
                        const eventImages = seasonalLoginImages.filter(image => String(image.event_id) === String(event.id)).sort((a,b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
                        return <div key={event.id} style={{ border:"1px solid #dbe4f0", borderRadius:"16px", padding:"16px", background:event.enabled === false ? "#f8fafc" : "#fff" }}>
                          {(() => {
                            const isLive = !!getSeasonalLoginEvent([event], currentTime);
                            const label = event.enabled === false ? "موقوفة" : isLive ? (eventImages.length === 0 && !event.background_url ? "نشطة الآن، لكن لا توجد صورة لها" : "نشطة الآن") : (event.annual ? "خارج موسمها السنوي" : (String(event.end_date || "") < `${currentTime.getFullYear()}-${String(currentTime.getMonth()+1).padStart(2,"0")}-${String(currentTime.getDate()).padStart(2,"0")}` ? "انتهت" : "لم تبدأ بعد"));
                            const tone = isLive ? (label === "نشطة الآن" ? ["#dcfce7","#166534"] : ["#fef3c7","#92400e"]) : ["#f1f5f9","#475569"];
                            return <div style={{ display:"inline-block", marginBottom:"10px", padding:"3px 10px", borderRadius:"999px", background:tone[0], color:tone[1], fontSize:"11px", fontWeight:"800" }}>{label}</div>;
                          })()}
                          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:"10px", flexWrap:"wrap", marginBottom:"12px" }}><div style={{ display:"flex", alignItems:"center", gap:"10px" }}><div style={{ width:"58px", height:"38px", borderRadius:"9px", background:eventImages[0]?.image_url ? `url(${eventImages[0].image_url}) center/cover` : event.background_url ? `url(${event.background_url}) center/cover` : "linear-gradient(135deg,#312e81,#7c3aed)", border:"1px solid #cbd5e1" }} /><strong style={{ color:"#1e293b", fontSize:"15px" }}>{event.name}</strong><span style={{ fontSize:"11px", color:"#64748b" }}>{eventImages.length} صورة</span></div><label style={{ display:"flex", alignItems:"center", gap:"6px", fontSize:"12px", fontWeight:"900", color:event.enabled === false ? "#94a3b8" : "#059669" }}><input type="checkbox" checked={event.enabled !== false} onChange={e => updateSeasonalLoginEvent(event.id, { enabled:e.target.checked })} /> مفعلة</label></div>
                          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:"8px" }}><input value={event.name || ""} onChange={e => setSeasonalLoginEvents(items => items.map(item => item.id === event.id ? { ...item, name:e.target.value } : item))} onBlur={e => persistSeasonalEventField(event.id, { name:e.currentTarget.value })} placeholder="اسم المناسبة" style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"9px", fontFamily:"inherit" }} /><input type="date" value={event.start_date || ""} onChange={e => { const v = e.target.value; setSeasonalLoginEvents(items => items.map(item => item.id === event.id ? { ...item, start_date:v } : item)); scheduleSeasonalDateSave(event.id, "start_date", v); }} onBlur={e => scheduleSeasonalDateSave(event.id, "start_date", e.currentTarget.value, 0)} style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"9px" }} /><input type="date" value={event.end_date || ""} onChange={e => { const v = e.target.value; setSeasonalLoginEvents(items => items.map(item => item.id === event.id ? { ...item, end_date:v } : item)); scheduleSeasonalDateSave(event.id, "end_date", v); }} onBlur={e => scheduleSeasonalDateSave(event.id, "end_date", e.currentTarget.value, 0)} style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"9px" }} /><input type="number" value={Number(event.priority || 0)} min="0" onChange={e => setSeasonalLoginEvents(items => items.map(item => item.id === event.id ? { ...item, priority:Number(e.target.value) } : item))} onBlur={e => persistSeasonalEventField(event.id, { priority:Number(e.currentTarget.value || 0) })} placeholder="الأولوية" style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"9px" }} /></div>
                          <div style={{ display:"flex", alignItems:"center", gap:"12px", flexWrap:"wrap", color:"#64748b", fontSize:"11px", marginTop:"9px" }}><label style={{ display:"flex", alignItems:"center", gap:"5px", fontWeight:"800" }}><input type="checkbox" checked={event.annual === true} onChange={e => updateSeasonalLoginEvent(event.id, { annual:e.target.checked })} /> تتكرر سنويًا</label><select value={event.bg_fit === "contain" || event.bg_fit === "cover" ? event.bg_fit : "auto"} onChange={e => updateSeasonalLoginEvent(event.id, { bg_fit:e.target.value })} style={{ padding:"5px 8px", border:"1px solid #e2e8f0", borderRadius:"8px", fontFamily:"inherit", fontSize:"11px" }} title="طريقة عرض الصورة"><option value="auto">تلقائي (يناسب أي شاشة)</option><option value="cover">ملء الشاشة (قص الأطراف)</option><option value="contain">الصورة كاملة بدون قص</option></select><select value={event.bg_pos || "center"} onChange={e => updateSeasonalLoginEvent(event.id, { bg_pos:e.target.value })} style={{ padding:"5px 8px", border:"1px solid #e2e8f0", borderRadius:"8px", fontFamily:"inherit", fontSize:"11px" }} title="نقطة تركيز الصورة"><option value="center">التركيز: الوسط</option><option value="top">التركيز: الأعلى</option><option value="bottom">التركيز: الأسفل</option><option value="left">التركيز: اليسار</option><option value="right">التركيز: اليمين</option></select><span>الفترة: {event.start_date || "—"} إلى {event.end_date || "—"}</span><label style={{ display:"flex", alignItems:"center", gap:"6px", color:"#4f46e5", fontWeight:"900", cursor:"pointer" }}><input type="file" accept="image/*" multiple style={{ display:"none" }} onChange={async e => { const files = Array.from(e.target.files || []) as File[]; for (const file of files) await uploadSeasonalLoginImage(event, file); e.currentTarget.value=""; }} /><span style={{ border:"1px solid #a5b4fc", background:"#eef2ff", padding:"7px 10px", borderRadius:"9px" }}>{seasonalImageUploading ? "جاري الرفع..." : "+ رفع صور من الجهاز"}</span></label></div>
                          {eventImages.length > 0 && <div style={{ display:"grid", gap:"8px", marginTop:"12px" }}>{eventImages.map((image: any, index: number) => <div key={image.id} style={{ display:"grid", gridTemplateColumns:"72px 1fr auto", alignItems:"center", gap:"10px", padding:"8px", border:"1px solid #eef2f7", borderRadius:"10px", background:"#fbfdff" }}><img src={image.image_url} alt={event.name} style={{ width:"72px", height:"42px", objectFit:"cover", borderRadius:"7px", border:"1px solid #e2e8f0" }} /><div style={{ display:"flex", alignItems:"center", gap:"8px", flexWrap:"wrap" }}><span style={{ fontSize:"11px", color:"#64748b" }}>الصورة {index + 1}</span><label style={{ fontSize:"11px", color:"#475569", fontWeight:"800" }}>مدة العرض بالثواني <input type="number" min="3" max="3600" value={Number(image.display_seconds || 10)} onChange={e => updateSeasonalLoginImage(image.id, { display_seconds:Math.max(3, Number(e.target.value || 10)) })} style={{ width:"75px", padding:"5px", marginRight:"5px", border:"1px solid #cbd5e1", borderRadius:"7px" }} /></label><label style={{ fontSize:"11px", color:"#059669", fontWeight:"800" }}><input type="checkbox" checked={image.enabled !== false} onChange={e => updateSeasonalLoginImage(image.id, { enabled:e.target.checked })} /> تظهر</label></div><button onClick={() => deleteSeasonalLoginImage(image)} style={{ border:"none", color:"#dc2626", background:"#fff1f2", borderRadius:"8px", padding:"7px", cursor:"pointer" }} title="حذف الصورة"><Trash2 size={15} /></button></div>)}</div>}
                        </div>;
                      })}
                    </div>
                    <div style={{ marginTop:"14px", padding:"11px 13px", borderRadius:"12px", background:"#f5f3ff", color:"#5b21b6", fontSize:"12px", fontWeight:"700" }}>يمكن رفع أكثر من صورة للمناسبة من نفس الزر، ولكل صورة مدة عرض مستقلة. سيتم تدوير الصور تلقائيًا في صفحة الدخول والخلفية الداخلية. يتطلب الرفع تشغيل ترحيل SQL الخاص بجدولي الصور وStorage.</div>
                  </div>
                </div>
              )}

              {activeTab === "notification_settings" && isOwner && (
                <div style={{ maxWidth:"none", width:"100%", margin:"16px 0 0", boxSizing:"border-box" }}>
                  <div style={{ marginBottom:"18px" }}><h2 style={{ margin:0, fontSize:"22px", fontWeight:"900" }}>إعدادات التنبيهات</h2><p style={{ margin:"5px 0 0", color:"#64748b", fontSize:"13px" }}>تحكم في أنواع التنبيهات التي تظهر لك داخل النظام والمتصفح.</p></div>
                  <div style={{ background:"white", border:"1px solid #e2e8f0", borderRadius:"20px", padding:"20px", display:"grid", gap:"10px" }}>{[{key:"return_due",label:"عودة الموظفين المستحقة",desc:"تنبيه عند حلول موعد عودة الموظف أو تأخره."},{key:"leave_start",label:"بدء الإجازات اليوم",desc:"إظهار الموظفين الذين تبدأ إجازاتهم في تاريخ اليوم."},{key:"low_balance",label:"الأرصدة المنخفضة",desc:"تنبيه عند انخفاض رصيد الإجازة عن الحد المعتاد."},{key:"conflict",label:"تعارضات الإجازات",desc:"إظهار تعارضات الإجازات داخل القسم للمراجعة."},{key:"request_decision",label:"قرارات الطلبات",desc:"تنبيه عند اعتماد أو رفض طلبات الإجازة."},{key:"browser_push",label:"إشعارات المتصفح",desc:"السماح بتنبيهات المتصفح عند فتح النظام."},{key:"email_enabled",label:"إشعارات البريد الإلكتروني",desc:"تفعيل إرسال التنبيهات البريدية عند توفر البريد والقالب."}].map(pref => <label key={pref.key} style={{ display:"flex", alignItems:"center", gap:"12px", padding:"13px", border:"1px solid #eef2f7", borderRadius:"14px", cursor:"pointer" }}><input type="checkbox" checked={(notificationPrefs as any)[pref.key]} onChange={e => setNotificationPrefs({...notificationPrefs, [pref.key]:e.target.checked})} style={{ width:"18px", height:"18px", accentColor:"#4f46e5" }}/><span><strong style={{ display:"block", fontSize:"14px" }}>{pref.label}</strong><small style={{ color:"#64748b" }}>{pref.desc}</small></span></label>)}<button onClick={saveNotificationPreferences} disabled={notificationPrefsSaving} style={{ marginTop:"8px", border:"none", borderRadius:"12px", padding:"13px", background:"#4f46e5", color:"white", fontWeight:"900", cursor:"pointer", fontFamily:"inherit" }}>{notificationPrefsSaving ? "جاري الحفظ..." : "حفظ إعدادات التنبيهات"}</button></div>
                </div>
              )}

              {activeTab === "notification_settings" && isOwner && <div style={{ maxWidth:"none", width:"100%", margin:"16px 0 0", boxSizing:"border-box" }}><div style={{ background:"white", border:"1px solid #e2e8f0", borderRadius:"20px", padding:"20px" }}><h3 style={{ margin:"0 0 6px", fontSize:"17px", fontWeight:"900" }}>تكاملات الإشعارات الخارجية</h3><p style={{ margin:"0 0 14px", color:"#64748b", fontSize:"12px" }}>أضف رابط Webhook من مزود WhatsApp أو SMS أو البريد. لا يتم الإرسال قبل تفعيل التكامل.</p><div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))", gap:"8px", alignItems:"center" }}><select value={integrationForm.provider} onChange={e => setIntegrationForm({...integrationForm, provider:e.target.value})} style={{ padding:"10px", border:"1px solid #e2e8f0", borderRadius:"10px", fontFamily:"inherit" }}><option value="webhook">Webhook</option><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option><option value="email">Email</option></select><input value={integrationForm.label} onChange={e => setIntegrationForm({...integrationForm, label:e.target.value})} placeholder="اسم التكامل" style={{ padding:"10px", border:"1px solid #e2e8f0", borderRadius:"10px", fontFamily:"inherit" }}/><input value={integrationForm.endpoint_url} onChange={e => setIntegrationForm({...integrationForm, endpoint_url:e.target.value})} placeholder="https://example.com/webhook" style={{ padding:"10px", border:"1px solid #e2e8f0", borderRadius:"10px", fontFamily:"inherit", direction:"ltr" }}/><button onClick={saveNotificationIntegration} style={{ border:"none", background:"#059669", color:"white", borderRadius:"10px", padding:"10px 13px", fontWeight:"800", cursor:"pointer" }}>إضافة</button></div><div style={{ marginTop:"14px", display:"grid", gap:"8px" }}>{notificationIntegrations.map((item:any) => <div key={item.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:"10px", padding:"10px 12px", background:"#f8fafc", borderRadius:"12px" }}><span style={{ fontSize:"12px", fontWeight:"800" }}>{item.provider} — {item.label}<small style={{ display:"block", color:"#64748b", direction:"ltr" }}>{item.endpoint_url}</small></span><button onClick={() => deleteNotificationIntegration(item)} style={{ border:"none", background:"#fff1f2", color:"#dc2626", borderRadius:"8px", padding:"6px", cursor:"pointer" }}><Trash2 size={14}/></button></div>)}{notificationIntegrations.length === 0 && <div style={{ color:"#94a3b8", fontSize:"12px" }}>لا توجد تكاملات مضافة.</div>}</div></div></div>}

              {/* ===== NOTIFICATIONS CENTER ===== */}
              {activeTab === "notifications_center" && isOwner && (() => {
                const dueReturnNotifs = getDueReturnNotifications(activeEmployees, activeScopedRequests, vacationTypes);
                const decisionNotifs = requests.filter(r => r.status === "approved" || r.status === "rejected");
                const allNotifs = [...dueReturnNotifs, ...decisionNotifs];
                const filtered = allNotifs
                  .filter(r => {
                    const emp = employees.find(e => e.id === r.employee_id);
                    const matchSearch = !notifSearch ||
                      r.employee_name?.includes(notifSearch) ||
                      (emp?.code || "").includes(notifSearch) ||
                      (r.admin_notes || "").includes(notifSearch);
                    const notificationDate = r.type === "return_due"
                      ? normalizeDateKey(r.return_date)
                      : normalizeDateKey((r.owner_approved_at || "").split("T")[0]);
                    const matchDateFrom = !notifDateFrom || notificationDate >= notifDateFrom;
                    const matchDateTo = !notifDateTo || notificationDate <= notifDateTo;
                    return matchSearch && matchDateFrom && matchDateTo;
                  })
                  .sort((a, b) => {
                    const da = a.type === "return_due" ? a.return_date || a.created_at || "" : a.owner_approved_at || a.created_at || "";
                    const db = b.type === "return_due" ? b.return_date || b.created_at || "" : b.owner_approved_at || b.created_at || "";
                    return notifSortDir === "desc" ? db.localeCompare(da) : da.localeCompare(db);
                  });
                return (
                  <div className="space-y-5">
                    {/* Header */}
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:"12px" }}>
                      <div>
                        <h2 style={{ margin:0, fontSize:"22px", fontWeight:"900" }}>🔔 الاشعارات</h2>
                        <p style={{ margin:"4px 0 0", color:"#64748b", fontSize:"13px" }}>
                          جميع قرارات الموافقة والرفض على طلبات الإجازة
                        </p>
                      </div>
                      <div style={{ background: allNotifs.length > 0 ? "#eef2ff" : "#f1f5f9", color: allNotifs.length > 0 ? "#4f46e5" : "#94a3b8", borderRadius:"10px", padding:"10px 18px", fontWeight:"800", fontSize:"13px" }}>
                        {filtered.length} اشعار
                      </div>
                    </div>

                    {/* شريط الفلاتر */}
                    <div style={{ background:"white", borderRadius:"16px", padding:"14px 18px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                      {/* بحث */}
                      <div style={{ position:"relative", flex:"2", minWidth:"180px" }}>
                        <Search style={{ position:"absolute", right:"12px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={15}/>
                        <input
                          style={{ width:"100%", padding:"10px 36px 10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none", boxSizing:"border-box" as any }}
                          placeholder="بحث بالاسم أو الكود أو الملاحظات..."
                          value={notifSearch} onChange={e => setNotifSearch(e.target.value)} />
                      </div>
                      {/* فلتر تاريخ */}
                      <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                        <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>من:</label>
                        <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                          value={notifDateFrom} onChange={e => setNotifDateFrom(e.target.value)} />
                      </div>
                      <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                        <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                        <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                          value={notifDateTo} onChange={e => setNotifDateTo(e.target.value)} />
                      </div>
                      {/* ترتيب */}
                      <button
                        onClick={() => setNotifSortDir(d => d === "desc" ? "asc" : "desc")}
                        style={{ display:"flex", alignItems:"center", gap:"6px", padding:"9px 14px", background:"#eef2ff", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer", color:"#4f46e5" }}>
                        {notifSortDir === "desc" ? "↓ الأحدث أولاً" : "↑ الأقدم أولاً"}
                      </button>
                      {(notifSearch || notifDateFrom || notifDateTo) && (
                        <button onClick={() => { setNotifSearch(""); setNotifDateFrom(""); setNotifDateTo(""); }}
                          style={{ padding:"9px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                          ✕ مسح
                        </button>
                      )}
                    </div>

                    {/* قائمة الاشعارات */}
                    {filtered.length === 0 ? (
                      <div style={{ background:"white", borderRadius:"20px", padding:"60px", textAlign:"center", border:"2px dashed #e2e8f0" }}>
                        <div style={{ fontSize:"48px", marginBottom:"12px" }}>🔔</div>
                        <p style={{ color:"#94a3b8", fontWeight:"700" }}>لا توجد اشعارات</p>
                      </div>
                    ) : (
                      <div style={{ display:"flex", flexDirection:"column", gap:"10px" }}>
                        {filtered.map(r => {
                          const emp = employees.find(e => e.id === r.employee_id);
                          const dept = departments.find(d => d.id === emp?.department_id);
                          const vacType = vacationTypes.find(vt => vt.id === r.vacation_type_id);
                          const isReturnDue = r.type === "return_due";
                          const { end, back } = isReturnDue
                            ? { end: r.end_date || "", back: r.return_date || "" }
                            : getCalculatedDates(r.start_date, r.days);
                          const isApproved = !isReturnDue && r.status === "approved";
                          const approvedAt = r.owner_approved_at ? formatDateTime(r.owner_approved_at) : "-";
                          return (
                            <div key={r.id} style={{
                              background:"white", borderRadius:"18px", padding:"18px 22px",
                              border:`1.5px solid ${isReturnDue ? "#fed7aa" : isApproved ? "#bbf7d0" : "#fecdd3"}`,
                              boxShadow:"0 2px 8px rgba(0,0,0,0.04)",
                              display:"flex", flexDirection:"column", gap:"10px",
                            }}>
                              {/* الصف العلوي */}
                              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", flexWrap:"wrap", gap:"8px" }}>
                                <div style={{ display:"flex", alignItems:"center", gap:"12px" }}>
                                  <div style={{
                                    width:"42px", height:"42px", borderRadius:"50%", flexShrink:0,
                                    background: isReturnDue ? "linear-gradient(135deg,#f97316,#ea580c)" : isApproved ? "linear-gradient(135deg,#059669,#10b981)" : "linear-gradient(135deg,#dc2626,#ef4444)",
                                    display:"flex", alignItems:"center", justifyContent:"center",
                                    color:"white", fontWeight:"900", fontSize:"18px",
                                  }}>
                                    {isReturnDue ? "↩" : isApproved ? "✓" : "✗"}
                                  </div>
                                  <div>
                                    <div style={{ fontWeight:"800", fontSize:"15px", color:"#1e293b" }}>{r.employee_name}</div>
                                    <div style={{ fontSize:"11px", color:"#94a3b8" }}>
                                      {emp?.code && `#${emp.code}`} {dept?.name && `· ${dept.name}`}
                                    </div>
                                  </div>
                                </div>
                                <span style={{
                                  padding:"5px 14px", borderRadius:"20px", fontSize:"12px", fontWeight:"800",
                                  background: isReturnDue ? "#ffedd5" : isApproved ? "#dcfce7" : "#fee2e2",
                                  color: isReturnDue ? "#c2410c" : isApproved ? "#16a34a" : "#dc2626",
                                }}>
                                  {isReturnDue ? "↩ عودة مستحقة" : isApproved ? "✓ مقبول" : "✗ مرفوض"}
                                </span>
                              </div>

                              {/* تفاصيل الطلب */}
                              <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(130px, 1fr))", gap:"8px" }}>
                                {(isReturnDue ? [
                                  { label:"بداية الإجازة", val: r.start_date ? formatDate(r.start_date) : "-" },
                                  { label:"مدة الإجازة", val: r.days ? `${r.days} يوم` : "-" },
                                  { label:"تاريخ العودة المستحق", val: formatDate(back) },
                                  { label:"أيام التأخير", val: r.latenessDays > 0 ? `${r.latenessDays} يوم` : "اليوم" },
                                  { label:"نوع الإجازة", val: (vacType as any)?.name || "-" },
                                  { label:"الحالة", val: "لم تُسجل العودة" },
                                ] : [
                                  { label:"تاريخ البداية", val: formatDate(r.start_date) },
                                  { label:"المدة", val: `${r.days} يوم` },
                                  { label:"تاريخ نهاية الإجازة", val: formatDate(end) },
                                  { label:"نوع الإجازة", val: (vacType as any)?.name || "-" },
                                  { label:"تم بواسطة", val: r.owner_approved_by || "-" },
                                  { label:"وقت القرار", val: approvedAt },
                                ]).map(item => (
                                  <div key={item.label} style={{ background:"#f8fafc", borderRadius:"10px", padding:"8px 12px" }}>
                                    <div style={{ fontSize:"10px", color:"#94a3b8", marginBottom:"2px" }}>{item.label}</div>
                                    <div style={{ fontWeight:"700", fontSize:"12px", color:"#1e293b" }}>{item.val}</div>
                                  </div>
                                ))}
                              </div>

                              {/* ملاحظات */}
                              {r.admin_notes && (
                                <div style={{ background: isReturnDue ? "#fff7ed" : isApproved ? "#f0fdf4" : "#fff1f2", borderRadius:"10px", padding:"10px 14px", fontSize:"12px", color: isReturnDue ? "#c2410c" : isApproved ? "#15803d" : "#dc2626", fontWeight:"600" }}>
                                  💬 {r.admin_notes}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()} 
              {activeTab === "history" && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h2 className="text-2xl font-black">سجل الإجازات</h2>
                    <div style={{ display:"flex", gap:"8px", flexWrap:"wrap" }}>
                      <button onClick={() => {
                        const data = filteredRequests.map(r => {
                          const emp = employees.find((e: any) => e.id === r.employee_id);
                          const dept = departments.find((d: any) => d.id === emp?.department_id);
                          const vt = vacationTypes.find((v: any) => v.id === r.vacation_type_id);
                          const { back } = getCalculatedDates(r.start_date, r.days);
                          const statusMap: any = { pending:"معلق", dept_approved:"موافقة مبدئية", approved:"مقبول", rejected:"مرفوض" };
                          const workDays = getWorkDaysBeforeLeave(emp, r.effective_start_date || r.start_date, requests, vacationTypes, r.id);
                          return {
                            "اسم الموظف": r.employee_name,
                            "الكود الوظيفي": emp?.code || "",
                            "القسم": dept?.name || "",
                            "نوع الإجازة": (vt as any)?.name || "",
                            "تاريخ التقديم": r.created_at ? r.created_at.split("T")[0] : "",
                            "تاريخ البداية": r.start_date,
                            "عدد الأيام": r.days,
                            "تاريخ العودة المتوقع": back,
                            "أيام العمل قبل الإجازة": workDays > 0 ? workDays : 0,
                            "تاريخ العودة الفعلي": r.actual_return_date || "",
                            "الحالة": statusMap[r.status] || r.status,
                            "تمت الموافقة بواسطة": r.owner_approved_by || "",
                            "تاريخ الموافقة": r.owner_approved_at ? r.owner_approved_at.split("T")[0] : "",
                            "ملاحظات الموظف": r.notes || "",
                            "ملاحظات الإدارة": r.admin_notes || "",
                          };
                        });
                        const ws = XLSX.utils.json_to_sheet(data);
                        ws["!cols"] = Array(15).fill({ wch:18 });
                        const wb = XLSX.utils.book_new();
                        XLSX.utils.book_append_sheet(wb, ws, "سجل الإجازات");
                        XLSX.writeFile(wb, `سجل-الإجازات-${new Date().toISOString().split("T")[0]}.xlsx`);
                      }}
                        style={{ padding:"8px 16px", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"10px", fontWeight:"700", cursor:"pointer", fontSize:"13px", display:"flex", alignItems:"center", gap:"6px", fontFamily:"inherit" }}>
                        <FileDown size={15}/> تصدير السجل
                      </button>
                      {isOwner && <button onClick={() => setShowAuditLog(true)} className="bg-purple-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm"><History size={16} /> سجل التعديلات</button>}
                      {isOwner && <button onClick={() => { setShowBalanceLog(true); fetchBalanceLogs(); }} className="bg-emerald-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm">💰 سجل الرصيد</button>}
                    </div>
                  </div>
                  {/* شريط بحث وفلتر متقدم */}
                  <div style={{ background:"white", borderRadius:"16px", padding:"14px 16px", border:"1px solid #e2e8f0", display:"flex", gap:"10px", flexWrap:"wrap", alignItems:"center" }}>
                    <div style={{ position:"relative", flex:"2", minWidth:"180px" }}>
                      <Search style={{ position:"absolute", right:"12px", top:"50%", transform:"translateY(-50%)", color:"#94a3b8" }} size={15}/>
                      <input style={{ width:"100%", padding:"10px 36px 10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none", boxSizing:"border-box" as any }}
                        placeholder="بحث بالاسم أو الملاحظات أو الكود..."
                        value={reqSearch} onChange={e => setReqSearch(e.target.value)} />
                    </div>
                    <select style={{ padding:"10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none" }}
                      value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                      <option value="all">كل الحالات</option>
                      <option value="approved">✓ مقبول</option>
                      <option value="rejected">✗ مرفوض</option>
                      <option value="dept_approved">◑ موافقة مبدئية</option>
                      <option value="pending">⏳ معلق</option>
                    </select>
                    {!isDeptMgr && <MultiSelectDropdown options={departments} selected={requestDepartmentFilters} onChange={setRequestDepartmentFilters} label="الأقسام" minWidth="210px" />}
                    <select style={{ padding:"10px 12px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"13px", outline:"none" }}
                      value={vacationTypeFilter} onChange={e => setVacationTypeFilter(e.target.value)}>
                      <option value="all">كل الأنواع</option>
                      {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                    </select>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>من:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={reqDateFrom} onChange={e => setReqDateFrom(e.target.value)} />
                    </div>
                    <div style={{ display:"flex", alignItems:"center", gap:"6px" }}>
                      <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"600", whiteSpace:"nowrap" }}>إلى:</label>
                      <input type="date" style={{ padding:"9px 10px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"10px", fontSize:"12px", outline:"none" }}
                        value={reqDateTo} onChange={e => setReqDateTo(e.target.value)} />
                    </div>
                    {(reqSearch || requestDepartmentFilters.length > 0 || statusFilter !== "all" || vacationTypeFilter !== "all" || reqDateFrom || reqDateTo) && (
                      <button onClick={() => { setReqSearch(""); setRequestDepartmentFilters([]); setStatusFilter("all"); setVacationTypeFilter("all"); setReqDateFrom(""); setReqDateTo(""); }}
                        style={{ padding:"9px 14px", background:"#fee2e2", color:"#dc2626", border:"none", borderRadius:"10px", fontSize:"12px", fontWeight:"700", cursor:"pointer" }}>
                        ✕ مسح الفلاتر
                      </button>
                    )}
                    <div style={{ display:"flex", alignItems:"center", gap:"6px", marginRight:"auto", flexWrap:"wrap" }}>
                      {filteredRequests.length > 0 && <>
                        <button onClick={() => selectAllRequests(filteredRequests)} style={{ padding:"8px 11px", background:"#eef2ff", color:"#4338ca", border:"1px solid #c7d2fe", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>✓ تحديد الطلبات</button>
                        {selectedRequestIds.length > 0 && <><button onClick={() => setSelectedRequestIds([])} style={{ padding:"8px 11px", background:"#fff1f2", color:"#dc2626", border:"1px solid #fecdd3", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>إلغاء ({selectedRequestIds.length})</button><button onClick={handleDeleteSelectedRequests} style={{ padding:"8px 11px", background:"#dc2626", color:"white", border:"none", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:"pointer" }}>حذف المحدد ({selectedRequestIds.length})</button></>}
                        <button onClick={openSelectedRequestsPrint} disabled={selectedRequestIds.length === 0} style={{ padding:"8px 11px", background:selectedRequestIds.length ? "#2563eb" : "#e2e8f0", color:selectedRequestIds.length ? "white" : "#94a3b8", border:"none", borderRadius:"9px", fontSize:"11px", fontWeight:"800", cursor:selectedRequestIds.length ? "pointer" : "not-allowed" }}>طباعة المحدد</button>
                      </>}
                      <span style={{ fontSize:"12px", color:"#64748b" }}>{filteredRequests.length} طلب</span>
                    </div>
                  </div>
                  <div className="bg-white rounded-[2rem] shadow-sm border overflow-x-auto">
                    <table className="w-full text-sm" style={{ width:"100%", borderCollapse:"collapse", border:"2px solid #94a3b8", fontSize:"13px", backgroundColor:"#ffffff" }}>
                      <thead className="bg-slate-50 border-b text-xs">
                        <tr>
                          <th className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center", width:"42px" }}><input type="checkbox" checked={filteredRequests.length > 0 && filteredRequests.every(r => selectedRequestIds.includes(String(r.id)))} onChange={() => selectAllRequests(filteredRequests)} /></th>
                          <SortTh label="الموظف"         field="name"     align="right"  sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <SortTh label="نوع الإجازة"    field="type"     align="center" sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <SortTh label="تاريخ البداية"  field="start"    align="center" sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <SortTh label="المدة"          field="days"     align="center" sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <th className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>تاريخ العودة المتوقع</th>
                          <SortTh label="أيام العمل"     field="workdays" align="center" sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <th className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>تاريخ العودة الفعلي</th>
                          <SortTh label="الحالة"         field="status"   align="center" sortField={histSortField} sortDir={histSortDir} sortDropdown={histSortDropdown} onSort={(f,d)=>{setHistSortField(f);setHistSortDir(d);setHistSortDropdown("");}} onClear={()=>{setHistSortField("");setHistSortDropdown("");}} onToggle={f=>setHistSortDropdown(d=>d===f?"":f)} />
                          <th className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>ملاحظات</th>
                          <th className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"12px 8px", backgroundColor:"#4f46e5", color:"white", fontWeight:"900", textAlign:"center" }}>إجراءات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRequests.map((req, logIdx) => {
                          const { back } = getCalculatedDates(req.start_date, req.days);
                          const vacType = vacationTypes.find(vt => vt.id === req.vacation_type_id);
                          const today = new Date().toISOString().split("T")[0];
                          const isOnVacation = req.status === "approved" && req.start_date <= today && back > today;
                          return (
                            <tr key={req.id} style={{ borderBottom:"1px solid #f1f5f9", background: logIdx % 2 === 0 ? "white" : "#fafafa", transition:"background 0.15s" }}
                              onMouseEnter={e => (e.currentTarget.style.background = "#f0f4ff")}
                              onMouseLeave={e => (e.currentTarget.style.background = logIdx % 2 === 0 ? "white" : "#fafafa")}>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px" }}><input type="checkbox" checked={selectedRequestIds.includes(String(req.id))} onChange={() => toggleRequestSelection(String(req.id))} style={{ width:"18px", height:"18px", cursor:"pointer" }} /></td>
                              <td className="p-4" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <button onClick={() => { const e=employees.find(em=>em.id===req.employee_id); setEmpInfoTarget({...e, req}); setShowEmpInfoModal(true); }}
                                  style={{ background:"none", border:"none", cursor:"pointer", textAlign:"right", padding:0 }}>
                                  <span style={{ fontWeight:"800", color:"#1e293b" }}>{req.employee_name}</span>
                                  <span style={{ display:"block", fontSize:"10px", color:"#4f46e5", fontWeight:"700" }}>👁 عرض البيانات</span>
                                </button>
                              </td>
                              <td className="p-4" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{vacType && <span className="px-2 py-1 rounded-full text-xs font-bold" style={{ backgroundColor: vacType.color+'20', color: vacType.color }}>{vacType.name}</span>}<AttachChip reqId={req.id} empId={req.employee_id} empName={req.employee_name} typeId={req.vacation_type_id} />{req.is_extension && <span className="mr-1 px-2 py-1 rounded-full text-xs font-bold" style={{ background: "#ede9fe", color: "#7c3aed" }}>🔗 امتداد</span>}</td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(req.start_date)}</td>
                              <td className="p-4 text-center font-bold" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{req.days}</td>
                              <td className="p-4 text-center text-indigo-600 font-bold" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{formatDate(back)}</td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {(() => {
                                  const emp = employees.find(e => e.id === req.employee_id);
                                  const days = getWorkDaysBeforeLeave(emp, req.effective_start_date || req.start_date, scopedRequests, vacationTypes, req.id);
                                  return days > 0 ? <span className="font-bold text-amber-600">{days}</span> : <span style={{ color:"#94a3b8" }}>-</span>;
                                })()}
                              </td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {req.actual_return_date ? (
                                  <span className="inline-flex items-center gap-2"><span className="text-green-600 font-bold">{formatDate(req.actual_return_date)}</span>{req.status === "approved" && hasPermission("requests", "can_edit") && <button onClick={() => openEditReturnModal(req)} title="تعديل سجل العودة" className="text-amber-600 hover:bg-amber-50 p-1.5 rounded-lg"><Edit3 size={14} /></button>}</span>
                                ) : isOnVacation ? (
                                  <button onClick={() => openReturnModal(req)} className="text-blue-600 hover:underline font-bold">تسجيل العودة</button>
                                ) : "-"}
                              </td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                                  req.status === "approved" ? "bg-emerald-100 text-emerald-700" :
                                  req.status === "rejected" ? "bg-red-100 text-red-700" :
                                  req.status === "dept_approved" ? "bg-indigo-100 text-indigo-700" :
                                  "bg-amber-100 text-amber-700"
                                }`}>
                                  {req.status === "approved" ? "✓ مقبول" :
                                   req.status === "rejected" ? "✗ مرفوض" :
                                   req.status === "dept_approved" ? "◑ موافقة مبدئية" :
                                   "⏳ معلق"}
                                </span>
                              </td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>{req.admin_notes && <button className="text-blue-600" title={req.admin_notes}><MessageSquare size={16} /></button>}</td>
                              <td className="p-4 text-center" style={{ border:"1px solid #94a3b8", padding:"10px 8px", color:"#1e293b", textAlign:"center" }}>
                                {!req.actual_return_date && back > today && (
                                  <div className="flex justify-center gap-1">
                                    <button onClick={() => setEditingVac(req)} className="text-blue-500 hover:bg-blue-50 p-2 rounded-xl"><Edit3 size={16} /></button>
                                    <button onClick={() => handleDeleteVacation(req.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-xl"><Trash2 size={16} /></button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </main>

        {/* ==================== MODALS ==================== */}

        {/* Import Excel Modal */}
        {showImportModal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowImportModal(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-2xl shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black flex items-center gap-3"><Upload className="text-emerald-600" /> استيراد من Excel</h3>
                <button onClick={() => setShowImportModal(false)} className="text-slate-400 hover:text-red-500"><X size={28} /></button>
              </div>
              <div className="space-y-4">

                {/* قواعد الاستيراد */}
                <div style={{ background:"#f0fdf4", borderRadius:"16px", padding:"16px 18px", border:"1px solid #bbf7d0" }}>
                  <div style={{ fontWeight:"900", color:"#15803d", marginBottom:"10px", display:"flex", alignItems:"center", gap:"6px" }}>
                    ✅ قواعد رفع الملف
                  </div>
                  <ul style={{ margin:0, padding:"0 18px", display:"flex", flexDirection:"column", gap:"5px", fontSize:"13px", color:"#166534" }}>
                    <li><b>الكود الوظيفي</b> — الحقل الوحيد المطلوب دائماً (هو المعرّف الأساسي)</li>
                    <li>لو الكود موجود مسبقاً → سيتم <b>تحديث</b> الحقول المكتوبة فقط دون المساس بالباقي</li>
                    <li>لو الكود جديد → سيتم <b>إضافة</b> موظف جديد (الاسم مطلوب في هذه الحالة)</li>
                    <li>الخلايا الفارغة = لا تغيير على البيانات الموجودة في النظام</li>
                  </ul>
                </div>

                {/* تحذيرات */}
                <div style={{ background:"#fffbeb", borderRadius:"16px", padding:"14px 18px", border:"1px solid #fde68a" }}>
                  <div style={{ fontWeight:"900", color:"#d97706", marginBottom:"8px" }}>⚠️ تنبيهات مهمة</div>
                  <ul style={{ margin:0, padding:"0 18px", display:"flex", flexDirection:"column", gap:"4px", fontSize:"12px", color:"#92400e" }}>
                    <li>الكود الوظيفي يجب أن يكون <b>أرقام أو حروف بدون مسافات</b> (مثال: 1001 أو EMP001)</li>
                    <li>التواريخ بصيغة: <b>YYYY-MM-DD</b> مثال: 2024-01-15</li>
                    <li>الرصيد وعدد الأيام بالأرقام فقط (يمكن استخدام 0.5 لنصف يوم)</li>
                    <li>اسم القسم يجب أن يطابق <b>بالظبط</b> اسم القسم في النظام</li>
                  </ul>
                </div>

                {/* أعمدة الملف */}
                <div style={{ background:"#f8fafc", borderRadius:"16px", padding:"14px 18px", border:"1px solid #e2e8f0" }}>
                  <div style={{ fontWeight:"900", color:"#475569", marginBottom:"8px", fontSize:"13px" }}>📋 الأعمدة المتاحة</div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"4px 16px", fontSize:"12px" }}>
                    {[
                      ["الكود الوظيفي","مطلوب دائماً ⭐"],
                      ["الاسم الكامل","مطلوب للإضافة الجديدة"],
                      ["المنصب","اختياري"],
                      ["مكان السكن","اختياري"],
                      ["رقم الهاتف","اختياري - مع كود الدولة مثل +20"],
                      ["البريد الإلكتروني","اختياري"],
                      ["الرصيد الحالي","اختياري - رقم"],
                      ["الرصيد الشهري","اختياري - رقم"],
                      ["تاريخ التعيين","اختياري - YYYY-MM-DD"],
                      ["تاريخ العودة","اختياري - YYYY-MM-DD"],
                      ["القسم","اختياري - اسم القسم"],
                      ["الفرع","اختياري - اسم الفرع أو كوده"],
                    ].map(([col, note]) => (
                      <div key={col} style={{ display:"flex", gap:"6px", alignItems:"center", padding:"3px 0", borderBottom:"1px solid #f1f5f9" }}>
                        <span style={{ fontWeight:"700", color:"#1e293b", minWidth:"130px" }}>{col}</span>
                        <span style={{ color:"#94a3b8" }}>{note}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* الخطوات */}
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"12px" }}>
                  <div style={{ background:"#eff6ff", borderRadius:"14px", padding:"14px", border:"1px solid #bfdbfe" }}>
                    <div style={{ fontWeight:"900", color:"#1d4ed8", marginBottom:"8px" }}>الخطوة 1: تحميل النموذج</div>
                    <p style={{ fontSize:"12px", color:"#1e40af", margin:"0 0 10px" }}>حمّل النموذج الجاهز يحتوي على أمثلة توضيحية</p>
                    <button onClick={downloadExcelTemplate} style={{ display:"flex", alignItems:"center", gap:"6px", background:"#1d4ed8", color:"white", border:"none", borderRadius:"10px", padding:"9px 14px", fontWeight:"700", cursor:"pointer", fontSize:"13px" }}>
                      <FileDown size={16} /> تحميل النموذج
                    </button>
                  </div>
                  <div style={{ background:"#f0fdf4", borderRadius:"14px", padding:"14px", border:"1px solid #bbf7d0" }}>
                    <div style={{ fontWeight:"900", color:"#15803d", marginBottom:"8px" }}>الخطوة 2: رفع الملف</div>
                    <p style={{ fontSize:"12px", color:"#166534", margin:"0 0 10px" }}>بعد تعبئة البيانات، ارفع الملف هنا</p>
                    <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={handleFileUpload} className="hidden" />
                    <button onClick={() => fileInputRef.current?.click()} disabled={uploadingFile}
                      style={{ display:"flex", alignItems:"center", gap:"6px", background: uploadingFile ? "#94a3b8" : "#16a34a", color:"white", border:"none", borderRadius:"10px", padding:"9px 14px", fontWeight:"700", cursor: uploadingFile ? "not-allowed" : "pointer", fontSize:"13px" }}>
                      {uploadingFile ? <Loader2 className="animate-spin" size={16} /> : <Upload size={16} />}
                      {uploadingFile ? "جاري الرفع..." : "اختر ملف Excel"}
                    </button>
                  </div>
                </div>

              </div>
            </div>
          </div>
        )}

        {/* Modal تغيير حالة الموظف يدوياً */}
        {showStatusModal && statusChangeEmp && (
          <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.6)", backdropFilter:"blur(6px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:9999 }}
            onClick={() => setShowStatusModal(false)}>
            <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"420px", padding:"28px", boxShadow:"0 32px 80px rgba(0, 0, 0, 0.25)" }}
              dir="rtl" onClick={e => e.stopPropagation()}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"20px" }}>
                <h3 style={{ margin:0, fontWeight:"900", fontSize:"18px" }}>
                  {statusChangeForm.status === "إجازة" ? "🏖️ تغيير إلى إجازة" : "🏢 تغيير إلى عمل"}
                </h3>
                <button onClick={() => setShowStatusModal(false)} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"6px 12px", cursor:"pointer", background:"white", fontSize:"16px" }}>✕</button>
              </div>
              <div style={{ background:"#f8fafc", borderRadius:"14px", padding:"12px 16px", marginBottom:"18px", fontSize:"13px" }}>
                <span style={{ fontWeight:"700", color:"#1e293b" }}>{statusChangeEmp.name}</span>
                <span style={{ color:"#64748b", marginRight:"8px" }}>• الرصيد الحالي: <b style={{ color:"#4f46e5" }}>{statusChangeEmp.balance} يوم</b></span>
                {statusChangeForm.status === "إجازة" && (() => {
                  const workedDays = calculateCurrentPeriodDays(statusChangeEmp, requests, vacationTypes);
                  return (
                    <div style={{ marginTop:"6px", fontWeight:"700", color: workedDays > 25 ? "#b91c1c" : "#0f766e" }}>
                      🛠️ أيام العمل منذ آخر عودة: <b>{workedDays} يوم</b>
                      {statusChangeEmp.return_date ? ` (آخر عودة: ${formatDate(statusChangeEmp.return_date)})` : " (لا يوجد تاريخ عودة مسجل)"}
                      {workedDays > 25 && " — تجاوز 25 يوم عمل!"}
                    </div>
                  );
                })()}
              </div>
              {statusChangeForm.status === "إجازة" ? (
                <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
                  <div>
                    <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"5px" }}>نوع الإجازة</label>
                    <select style={{ width:"100%", padding:"11px 14px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", fontSize:"13px", fontFamily:"inherit" }}
                      value={statusChangeForm.vacation_type_id}
                      onChange={e => setStatusChangeForm({...statusChangeForm, vacation_type_id: e.target.value})}>
                      <option value="">بدون تسجيل نوع</option>
                      {vacationTypes.map((vt:any) => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                    </select>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px" }}>
                    <div>
                      <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"5px" }}>تاريخ البداية</label>
                      <input type="date" style={{ width:"100%", padding:"10px 12px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", fontSize:"13px", boxSizing:"border-box" as any }}
                        value={statusChangeForm.start_date}
                        onChange={e => setStatusChangeForm({...statusChangeForm, start_date: e.target.value})} />
                    </div>
                    <div>
                      <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"5px" }}>عدد الأيام</label>
                      <input type="number" min="0" step="0.5" style={{ width:"100%", padding:"10px 12px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", fontSize:"13px", boxSizing:"border-box" as any }}
                        value={statusChangeForm.days}
                        onChange={e => setStatusChangeForm({...statusChangeForm, days: Number(e.target.value)})} />
                    </div>
                  </div>
                  <div style={{ background:"#fffbeb", borderRadius:"10px", padding:"10px 12px", fontSize:"12px", color:"#92400e", border:"1px solid #fde68a" }}>
                    ⚠️ لو عدد الأيام = 0 لن يُخصم من الرصيد ولن يُضاف سجل إجازة
                  </div>
                  <div>
                    <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"5px" }}>ملاحظات</label>
                    <textarea rows={2} style={{ width:"100%", padding:"10px 12px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", fontSize:"13px", resize:"none", fontFamily:"inherit", boxSizing:"border-box" as any }}
                      placeholder="سبب التغيير..."
                      value={statusChangeForm.notes}
                      onChange={e => setStatusChangeForm({...statusChangeForm, notes: e.target.value})} />
                  </div>
                  <button onClick={handleManualStatusChange}
                    style={{ padding:"13px", background:"linear-gradient(135deg, #f59e0b, #d97706)", color:"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:"pointer", fontSize:"14px", fontFamily:"inherit" }}>
                    🏖️ تحويل إلى إجازة
                  </button>
                </div>
              ) : (
                <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
                  <div style={{ background:"#f0fdf4", borderRadius:"12px", padding:"14px", border:"1px solid #bbf7d0", fontSize:"13px", color:"#15803d" }}>
                    ✅ سيتم تغيير حالة الموظف إلى <b>عمل</b> وتسجيل تاريخ اليوم كتاريخ عودة.
                  </div>
                  <div>
                    <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"5px" }}>ملاحظات (اختياري)</label>
                    <textarea rows={2} style={{ width:"100%", padding:"10px 12px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", fontSize:"13px", resize:"none", fontFamily:"inherit", boxSizing:"border-box" as any }}
                      placeholder="سبب التغيير..."
                      value={statusChangeForm.notes}
                      onChange={e => setStatusChangeForm({...statusChangeForm, notes: e.target.value})} />
                  </div>
                  <button onClick={handleManualStatusChange}
                    style={{ padding:"13px", background:"linear-gradient(135deg, #059669, #16a34a)", color:"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:"pointer", fontSize:"14px", fontFamily:"inherit" }}>
                    🏢 تحويل إلى عمل
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Add Employee Modal */}
        {showAddEmp && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowAddEmp(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">إضافة موظف جديد</h3>
                <button onClick={() => setShowAddEmp(false)}><X size={28} /></button>
              </div>
              <div className="space-y-4">
                <input className="w-full p-4 border rounded-2xl outline-none focus:border-indigo-500" placeholder="الاسم الكامل *" value={newEmp.name} onChange={(e) => setNewEmp({...newEmp, name: e.target.value})} />
                <div className="grid grid-cols-2 gap-4">
                  <input className="p-4 border rounded-2xl outline-none" placeholder="الكود الوظيفي *" value={newEmp.code} onChange={(e) => setNewEmp({...newEmp, code: e.target.value})} />
                  <input className="p-4 border rounded-2xl outline-none" placeholder="المنصب" value={newEmp.position} onChange={(e) => setNewEmp({...newEmp, position: e.target.value})} />
                  <input className="p-4 border rounded-2xl outline-none" placeholder="مكان السكن" value={newEmp.residence} onChange={(e) => setNewEmp({...newEmp, residence: e.target.value})} />
                  <PhoneField className="p-4 border rounded-2xl outline-none" value={newEmp.phone} onChange={(v) => setNewEmp({...newEmp, phone: v})} />
                </div>
                <input type="email" className="w-full p-4 border rounded-2xl outline-none focus:border-indigo-500" placeholder="البريد الإلكتروني" value={newEmp.email} onChange={(e) => setNewEmp({...newEmp, email: e.target.value})} />
                {branches.length > 0 && <select className="w-full p-4 border rounded-2xl outline-none" value={newEmp.branch_id} onChange={(e) => setNewEmp({...newEmp, branch_id: e.target.value})}><option value="">اختر الفرع / الموقع</option>{branches.filter((b:any) => b.is_active !== false).map((branch:any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.code ? ` — ${branch.code}` : ""}</option>)}</select>}
                {departments.length > 0 && (
                  <select className="w-full p-4 border rounded-2xl outline-none" value={newEmp.department_id} onChange={(e) => setNewEmp({...newEmp, department_id: e.target.value})}>
                    <option value="">اختر القسم</option>
                    {departments.map(dept => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
                  </select>
                )}
                {workTimeCategories.length > 0 && <select className="w-full p-4 border rounded-2xl outline-none" value={newEmp.work_time_category_id} onChange={(e) => setNewEmp({...newEmp, work_time_category_id:e.target.value})}><option value="">فئة ساعات العمل (اختياري)</option>{workTimeCategories.map(category => <option key={category.id} value={category.id}>{category.name} — {category.hours} ساعة</option>)}</select>}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-slate-500 font-bold mb-1 block">تاريخ التعيين (بيان فقط)</label>
                    <input type="date" className="w-full p-4 border rounded-2xl outline-none" value={newEmp.hire_date} onChange={(e) => setNewEmp({...newEmp, hire_date: e.target.value})} />
                  </div>
                  <div>
                    <label className="text-xs text-indigo-600 font-bold mb-1 block">تاريخ العودة (لحساب أيام العمل)</label>
                    <input type="date" className="w-full p-4 border-2 border-indigo-300 rounded-2xl outline-none focus:border-indigo-500" value={newEmp.return_date} onChange={(e) => setNewEmp({...newEmp, return_date: e.target.value})} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <input type="number" step="0.5" className="p-4 border rounded-2xl outline-none" placeholder="الرصيد" value={newEmp.balance} onChange={(e) => setNewEmp({...newEmp, balance: Number(e.target.value)})} />
                  <input type="number" step="0.5" className="p-4 border rounded-2xl outline-none" placeholder="الرصيد الشهري" value={newEmp.monthly_balance} onChange={(e) => setNewEmp({...newEmp, monthly_balance: Number(e.target.value)})} />
                </div>
                <button onClick={handleAddEmployee} disabled={isSubmitting} className="w-full bg-indigo-600 text-white p-5 rounded-2xl font-black disabled:opacity-60">{isSubmitting ? "جاري الحفظ..." : "💾 حفظ"}</button>
              </div>
            </div>
          </div>
        )}

        {/* Edit Employee Modal */}
        {editingEmp && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setEditingEmp(null)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">تعديل بيانات الموظف</h3>
                <button onClick={() => setEditingEmp(null)}><X size={28} /></button>
              </div>
              <div className="space-y-4">
                <input className="w-full p-4 border rounded-2xl" placeholder="الاسم" value={editingEmp.name || ''} onChange={(e) => setEditingEmp({...editingEmp, name: e.target.value})} />
                <div className="grid grid-cols-2 gap-4">
                  <input className="p-4 border rounded-2xl" placeholder="الكود" value={editingEmp.code || ''} onChange={(e) => setEditingEmp({...editingEmp, code: e.target.value})} />
                  <input className="p-4 border rounded-2xl" placeholder="المنصب" value={editingEmp.position || ''} onChange={(e) => setEditingEmp({...editingEmp, position: e.target.value})} />
                  <input className="p-4 border rounded-2xl" placeholder="مكان السكن" value={editingEmp.residence || ''} onChange={(e) => setEditingEmp({...editingEmp, residence: e.target.value})} />
                  <PhoneField className="p-4 border rounded-2xl" value={editingEmp.phone || ''} onChange={(v) => setEditingEmp({...editingEmp, phone: v})} />
                </div>
                <input type="email" className="w-full p-4 border rounded-2xl" placeholder="البريد الإلكتروني" value={editingEmp.email || ''} onChange={(e) => setEditingEmp({...editingEmp, email: e.target.value})} />
                {branches.length > 0 && <select className="w-full p-4 border rounded-2xl" value={editingEmp.branch_id || ''} onChange={(e) => setEditingEmp({...editingEmp, branch_id: e.target.value})}><option value="">بدون فرع</option>{branches.filter((b:any) => b.is_active !== false).map((branch:any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.code ? ` — ${branch.code}` : ""}</option>)}</select>}
                {departments.length > 0 && (
                  <select className="w-full p-4 border rounded-2xl" value={editingEmp.department_id || ''} onChange={(e) => setEditingEmp({...editingEmp, department_id: e.target.value})}>
                    <option value="">بدون قسم</option>
                    {departments.map(dept => <option key={dept.id} value={dept.id}>{dept.name}</option>)}
                  </select>
                )}
                {workTimeCategories.length > 0 && <select className="w-full p-4 border rounded-2xl" value={editingEmp.work_time_category_id || ''} onChange={(e) => setEditingEmp({...editingEmp, work_time_category_id:e.target.value})}><option value="">فئة ساعات العمل (اختياري)</option>{workTimeCategories.map(category => <option key={category.id} value={category.id}>{category.name} — {category.hours} ساعة</option>)}</select>}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-slate-500 font-bold mb-1 block">تاريخ التعيين (بيان فقط)</label>
                    <input type="date" className="w-full p-4 border rounded-2xl" value={editingEmp.hire_date || ''} onChange={(e) => setEditingEmp({...editingEmp, hire_date: e.target.value})} />
                  </div>
                  <div>
                    <label className="text-xs text-indigo-600 font-bold mb-1 block">تاريخ العودة (لحساب أيام العمل)</label>
                    <input type="date" className="w-full p-4 border-2 border-indigo-300 rounded-2xl" value={editingEmp.return_date || ''} onChange={(e) => setEditingEmp({...editingEmp, return_date: e.target.value})} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <input type="number" step="0.5" className="p-4 border rounded-2xl" placeholder="الرصيد" value={editingEmp.balance || 0} onChange={(e) => setEditingEmp({...editingEmp, balance: Number(e.target.value)})} />
                  <input type="number" step="0.5" className="p-4 border rounded-2xl" placeholder="الرصيد الشهري" value={editingEmp.monthly_balance || 0} onChange={(e) => setEditingEmp({...editingEmp, monthly_balance: Number(e.target.value)})} />
                </div>
                <button onClick={handleUpdateEmployee} className="w-full bg-indigo-600 text-white p-5 rounded-2xl font-black">تحديث</button>
              </div>
            </div>
          </div>
        )}

        {/* Approval Modal - مع بيانات الموظف الكاملة */}
        {attachTarget && <AttachmentsModal target={attachTarget} meta={attachMeta} vacationTypes={vacationTypes}
          canUpload={isOwner || isDeptMgr} canDelete={isOwner} uploader={currentUser?.name || ""}
          onClose={() => setAttachTarget(null)} onChanged={fetchData} />}
        {showApprovalModal && currentRequest && (() => {
          const empInfo = employees.find(e => e.id === currentRequest.employee_id);
          const empStatus = empInfo ? getEmployeeStatus(empInfo) : "عمل";
          const workedDays = calculateCurrentPeriodDays(empInfo, requests);
          const totalApproved = requests.filter(r => r.employee_id === empInfo?.id && r.status === "approved").reduce((s,r) => s + Number(r.days), 0);
          const approvalType = vacationTypes.find((t: any) => String(t.id) === String(currentRequest.vacation_type_id));
          const balanceOk = typeNoDeduct(approvalType) || Number(empInfo?.balance || 0) >= Number(currentRequest.days);
          return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-4 z-[100]" onClick={() => setShowApprovalModal(false)}>
            <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"480px", padding:"24px", boxShadow:"0 24px 60px rgba(0, 0, 0, 0.18)", maxHeight:"90vh", overflowY:"auto" }} dir="rtl" onClick={e => e.stopPropagation()}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"18px" }}>
                <h3 style={{ margin:0, fontWeight:"900", fontSize:"18px" }}>
                  {currentRequest.action === "approved" ? "✅ موافقة على الطلب" : "❌ رفض الطلب"}
                </h3>
                <button onClick={() => setShowApprovalModal(false)} style={{ border:"1px solid #e2e8f0", borderRadius:"10px", padding:"6px 10px", cursor:"pointer", background:"white" }}><X size={16}/></button>
              </div>

              {/* بطاقة الموظف */}
              {empInfo && (
                <div style={{ background:"linear-gradient(135deg, #f8faff, #f0f4ff)", borderRadius:"18px", padding:"16px", marginBottom:"14px", border:"1px solid #e0e7ff" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:"12px", marginBottom:"14px" }}>
                    <div style={{ width:"50px", height:"50px", borderRadius:"50%", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:"900", fontSize:"20px", color:"white", flexShrink:0 }}>
                      {empInfo.name?.charAt(0)}
                    </div>
                    <div>
                      <div style={{ fontWeight:"900", fontSize:"16px", color:"#1e293b" }}>{empInfo.name}</div>
                      <div style={{ fontSize:"12px", color:"#64748b" }}>{empInfo.position || "-"} {empInfo.code ? "· كود: " + empInfo.code : ""}</div>
                      {empInfo.hire_date && <div style={{ fontSize:"11px", color:"#94a3b8" }}>تاريخ التعيين: {formatDate(empInfo.hire_date)}</div>}
                      {empInfo.return_date && <div style={{ fontSize:"11px", color:"#94a3b8" }}>{empInfo.status === "إجازة" ? "تاريخ العودة المتوقع" : "تاريخ آخر عودة"}: {formatDate(empInfo.return_date)}</div>}
                    </div>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(3, 1fr)", gap:"8px" }}>
                    <div style={{ background: balanceOk ? "#f0fdf4" : "#fff1f2", borderRadius:"12px", padding:"10px", textAlign:"center", border: balanceOk ? "1px solid #bbf7d0" : "2px solid #fecdd3" }}>
                      <div style={{ fontSize:"22px", fontWeight:"900", color: balanceOk ? "#16a34a" : "#dc2626" }}>{empInfo.balance}</div>
                      <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px" }}>رصيد الإجازة</div>
                      {!balanceOk && <div style={{ fontSize:"9px", color:"#dc2626", fontWeight:"700" }}>⚠️ غير كافٍ!</div>}
                    </div>
                    <div style={{ background:"#fffbeb", borderRadius:"12px", padding:"10px", textAlign:"center", border:"1px solid #fde68a" }}>
                      <div style={{ fontSize:"22px", fontWeight:"900", color:"#d97706" }}>{workedDays}</div>
                      <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px" }}>أيام العمل</div>
                    </div>
                    <div style={{ background:"#f5f3ff", borderRadius:"12px", padding:"10px", textAlign:"center", border:"1px solid #ddd6fe" }}>
                      <div style={{ fontSize:"22px", fontWeight:"900", color:"#7c3aed" }}>{totalApproved}</div>
                      <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px" }}>إجمالي الإجازات</div>
                    </div>
                  </div>
                  <div style={{ marginTop:"10px", display:"flex", justifyContent:"space-between", fontSize:"11px", color:"#94a3b8" }}>
                    <span>الرصيد الشهري: <b style={{ color:"#059669" }}>{empInfo.monthly_balance || 0} يوم</b></span>
                    {empInfo.email
                      ? <span style={{ color:"#4f46e5", display:"flex", alignItems:"center", gap:"3px" }}><Mail size={11}/> {empInfo.email}</span>
                      : <span style={{ color:"#f59e0b" }}>⚠️ لا يوجد بريد إلكتروني</span>
                    }
                  </div>
                </div>
              )}

              {/* تفاصيل الطلب */}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px", marginBottom:"14px" }}>
                <div style={{ background:"#f8fafc", borderRadius:"12px", padding:"12px" }}>
                  <div style={{ fontSize:"11px", color:"#94a3b8", marginBottom:"3px" }}>تاريخ البداية</div>
                  <div style={{ fontWeight:"800", fontSize:"14px" }}>{formatDate(currentRequest.start_date)}</div>
                </div>
                <div style={{ background:"#f8fafc", borderRadius:"12px", padding:"12px" }}>
                  <div style={{ fontSize:"11px", color:"#94a3b8", marginBottom:"3px" }}>المدة المطلوبة</div>
                  <div style={{ fontWeight:"900", fontSize:"22px", color:"#4f46e5" }}>{currentRequest.days} يوم</div>
                </div>
              </div>

              <div style={{ marginBottom:"12px" }}>
                <div style={{ display:"flex", alignItems:"center", gap:"6px", fontSize:"12px", fontWeight:"800", color:"#475569" }}>
                  النوع: <span style={{ color: approvalType?.color || "#475569" }}>{approvalType?.name || "-"}</span>
                  <AttachChip reqId={currentRequest.id} empId={currentRequest.employee_id} empName={currentRequest.employee_name} typeId={currentRequest.vacation_type_id} />
                </div>
                <TypeRuleHint type={approvalType} emp={empInfo} reqs={requests} start={currentRequest.start_date} />
              </div>
              <textarea style={{ width:"100%", padding:"12px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", resize:"none", boxSizing:"border-box", fontSize:"13px", marginBottom:"12px" }}
                rows={3} placeholder="ملاحظات للموظف (اختياري)..." value={adminNotes} onChange={e => setAdminNotes(e.target.value)}/>
              {currentRequest.action === "approved" && <div style={{ background:"#f5f3ff", border:"1px solid #ddd6fe", borderRadius:"12px", padding:"12px", marginBottom:"12px" }}><div style={{ fontSize:"11px", color:"#6d28d9", fontWeight:"800", marginBottom:"6px" }}>التوقيع الإلكتروني لمدير شؤون العاملين</div><input value={approvalSignature} onChange={e => setApprovalSignature(e.target.value)} placeholder="اكتب الاسم كما سيظهر في سجل الاعتماد" style={{ width:"100%", boxSizing:"border-box", padding:"10px", border:"1px solid #c4b5fd", borderRadius:"10px", fontFamily:"inherit", fontWeight:"800" }}/><div style={{ color:"#7c3aed", fontSize:"10px", marginTop:"5px" }}>سيُحفظ الاسم مع رقم الطلب وتاريخ الاعتماد.</div></div>}

              <button onClick={handleActionWithNotes}
                style={{ width:"100%", padding:"14px", borderRadius:"14px", fontWeight:"900", fontSize:"15px", border:"none", cursor:"pointer", color:"white",
                  background: currentRequest.action === "approved" ? "linear-gradient(135deg,#059669,#10b981)" : "linear-gradient(135deg,#dc2626,#ef4444)" }}>
                {currentRequest.action === "approved" ? "✅ تأكيد الموافقة وإرسال الإشعار" : "❌ تأكيد الرفض وإرسال الإشعار"}
              </button>
            </div>
          </div>
          );
        })()}

        {/* Modal: المدير يعدّل الإجازة */}
        {showManagerEditModal && (
          <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.5)", backdropFilter:"blur(4px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:200 }} onClick={() => setShowManagerEditModal(false)}>
            <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"420px", padding:"24px" }} dir="rtl" onClick={e => e.stopPropagation()}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"18px" }}>
                <div>
                  <h3 style={{ margin:0, fontWeight:"900", fontSize:"17px" }}>✏️ تعديل الإجازة</h3>
                  <div style={{ fontSize:"12px", color:"#64748b", marginTop:"3px" }}>{mgrEditForm.empName}</div>
                </div>
                <button onClick={() => setShowManagerEditModal(false)} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"5px 9px", cursor:"pointer" }}><X size={16}/></button>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
                {[
                  { label:"تاريخ البداية", type:"date", val:mgrEditForm.start_date, set:(v:string) => setMgrEditForm({...mgrEditForm, start_date:v}) },
                ].map(f => (
                  <div key={f.label}><label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>{f.label}</label>
                    <input type={f.type} style={{ width:"100%", padding:"11px 14px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", boxSizing:"border-box", fontSize:"13px" }} value={f.val} onChange={e => f.set(e.target.value)}/></div>
                ))}
                <div><label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>عدد الأيام الجديد</label>
                  <input type="number" step="0.5" min="0.5" style={{ width:"100%", padding:"11px 14px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", boxSizing:"border-box", fontSize:"20px", fontWeight:"900", textAlign:"center" }}
                    value={mgrEditForm.days} onChange={e => setMgrEditForm({...mgrEditForm, days: Number(e.target.value)})}/>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:"12px", color:"#94a3b8", marginTop:"5px" }}>
                    <span>كان: <b>{mgrEditForm.oldDays} يوم</b></span>
                    <span>سيصبح: <b style={{ color: mgrEditForm.days > mgrEditForm.oldDays ? "#dc2626" : "#16a34a" }}>{mgrEditForm.days} يوم</b></span>
                  </div>
                </div>
                <div><label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"5px" }}>سبب التعديل *</label>
                  <textarea style={{ width:"100%", padding:"11px 14px", border:"1px solid #e2e8f0", borderRadius:"12px", outline:"none", resize:"none", boxSizing:"border-box", fontSize:"13px" }}
                    rows={3} placeholder="اكتب سبب التعديل..." value={mgrEditForm.reason} onChange={e => setMgrEditForm({...mgrEditForm, reason: e.target.value})}/></div>
                <button onClick={handleManagerEditRequest} style={{ padding:"13px", background:"linear-gradient(135deg, #059669, #10b981)", color:"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:"pointer", fontSize:"14px" }}>
                  💾 حفظ التعديل
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: طباعة ومشاركة الطلبات */}
        {showPrintModal && (() => {
          const approvedReqs = requests.filter(r => {
            if (r.status !== "approved") return false;
            if (printFrom && r.start_date < printFrom) return false;
            if (printTo && r.start_date > printTo) return false;
            return true;
          });
          const allSel = approvedReqs.length > 0 && printSelected.length === approvedReqs.length;
          return (
          <div style={{ position:"fixed", inset:0, background:"rgba(0, 0, 0, 0.6)", backdropFilter:"blur(5px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:200 }} onClick={() => setShowPrintModal(false)}>
            <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"580px", padding:"24px", maxHeight:"90vh", display:"flex", flexDirection:"column" }} dir="rtl" onClick={e => e.stopPropagation()}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"16px" }}>
                <h3 style={{ margin:0, fontWeight:"900", fontSize:"17px" }}>🖨️ طباعة ومشاركة الطلبات المقبولة</h3>
                <button onClick={() => setShowPrintModal(false)} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"5px 9px", cursor:"pointer" }}><X size={16}/></button>
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px", marginBottom:"12px" }}>
                {[{ label:"من تاريخ", val:printFrom, set:setPrintFrom }, { label:"إلى تاريخ", val:printTo, set:setPrintTo }].map(f => (
                  <div key={f.label}><label style={{ fontSize:"11px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"4px" }}>{f.label}</label>
                    <input type="date" style={{ width:"100%", padding:"9px 12px", border:"1px solid #e2e8f0", borderRadius:"10px", outline:"none", boxSizing:"border-box" }}
                      value={f.val} onChange={e => { f.set(e.target.value); setPrintSelected([]); }}/></div>
                ))}
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"8px" }}>
                <span style={{ fontSize:"12px", color:"#64748b" }}>{approvedReqs.length} طلب · <b style={{ color:"#4f46e5" }}>{printSelected.length} محدد</b></span>
                <button onClick={() => setPrintSelected(allSel ? [] : approvedReqs.map(r => r.id))}
                  style={{ background:"#f1f5f9", border:"1px solid #e2e8f0", borderRadius:"8px", padding:"5px 12px", cursor:"pointer", fontSize:"12px", fontWeight:"700" }}>
                  {allSel ? "إلغاء الكل" : "تحديد الكل"}
                </button>
              </div>
              <div style={{ flex:1, overflowY:"auto", display:"flex", flexDirection:"column", gap:"6px", marginBottom:"14px" }}>
                {approvedReqs.length === 0
                  ? <div style={{ textAlign:"center", padding:"30px", color:"#94a3b8" }}>لا توجد طلبات مقبولة في هذه الفترة</div>
                  : approvedReqs.map(req => {
                    const isSel = printSelected.includes(req.id);
                    const vt = vacationTypes.find(v => v.id === req.vacation_type_id);
                    const { end } = getCalculatedDates(req.start_date, req.days);
                    return (
                      <div key={req.id} onClick={() => setPrintSelected(prev => isSel ? prev.filter(i => i !== req.id) : [...prev, req.id])}
                        style={{ display:"flex", alignItems:"center", gap:"10px", padding:"10px 12px", borderRadius:"12px", border:`2px solid ${isSel ? "#4f46e5" : "#e2e8f0"}`, background: isSel ? "#f5f3ff" : "white", cursor:"pointer" }}>
                        <div style={{ width:"18px", height:"18px", borderRadius:"5px", border:`2px solid ${isSel ? "#4f46e5" : "#cbd5e1"}`, background: isSel ? "#4f46e5" : "white", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                          {isSel && <span style={{ color:"white", fontSize:"11px" }}>✓</span>}
                        </div>
                        <div style={{ flex:1 }}>
                          <div style={{ fontWeight:"700", fontSize:"13px" }}>{req.employee_name}</div>
                          <div style={{ fontSize:"11px", color:"#64748b" }}>
                            {formatDate(req.start_date)} ← {formatDate(end)} | {req.days} يوم
                            {vt && <span style={{ marginRight:"6px", padding:"1px 7px", borderRadius:"20px", background:vt.color+"20", color:vt.color, fontSize:"10px", fontWeight:"700" }}>{vt.name}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })
                }
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:"10px" }}>
                <button disabled={!printSelected.length}
                  onClick={() => {
                    const sel = requests.filter(r => printSelected.includes(r.id));
                    const rows = sel.map((r,i) => {
                      const vt = vacationTypes.find(v => v.id === r.vacation_type_id);
                      const { end } = getCalculatedDates(r.start_date, r.days);
                      return "<tr style=\"background:" + (i%2?"#f9fafb":"white") + "\"><td>" + (i+1) + "</td><td>" + esc(r.employee_name) + "</td><td>" + esc(vt?.name||"-") + "</td><td>" + formatDate(r.start_date) + "</td><td>" + r.days + "</td><td>" + formatDate(end) + "</td></tr>";
                    }).join("");
                    const html = "<html dir=\"rtl\"><head><title>تقرير الإجازات</title><style>*{font-family:Arial,sans-serif}body{padding:30px}h2{color:#1e1b4b;border-bottom:3px solid #4f46e5;padding-bottom:10px}table{width:100%;border-collapse:collapse;margin-top:20px}th{background:#4f46e5;color:white;padding:12px;text-align:right}td{padding:10px;border-bottom:1px solid #e5e7eb;text-align:right}.meta{color:#6b7280;font-size:13px;margin-bottom:20px}</style></head><body><h2>📋 تقرير الإجازات المقبولة</h2><div class=\"meta\">الفترة: " + (printFrom||"الكل") + " — " + (printTo||"الكل") + " | عدد الطلبات: " + sel.length + "</div><table><thead><tr><th>#</th><th>الموظف</th><th>نوع الإجازة</th><th>تاريخ البداية</th><th>المدة</th><th>نهاية الإجازة</th></tr></thead><tbody>" + rows + "</tbody></table></body></html>";
                    printHTMLContent(html);
                  }}
                  style={{ padding:"13px", background:!printSelected.length?"#f1f5f9":"linear-gradient(135deg, #1d4ed8, #3b82f6)", color:!printSelected.length?"#94a3b8":"white", border:"none", borderRadius:"12px", fontWeight:"800", cursor:!printSelected.length?"not-allowed":"pointer", fontSize:"13px" }}>
                  🖨️ طباعة ({printSelected.length})
                </button>
                <button disabled={!printSelected.length}
                  onClick={async () => {
                    const sel = requests.filter(r => printSelected.includes(r.id));
                    const rows = sel.map((r,i) => {
                      const vt = vacationTypes.find(v => v.id === r.vacation_type_id);
                      const { end } = getCalculatedDates(r.start_date, r.days);
                      return "<tr style=\"background:" + (i%2?"#f9fafb":"white") + "\"><td>" + (i+1) + "</td><td>" + esc(r.employee_name) + "</td><td>" + esc(vt?.name||"-") + "</td><td>" + formatDate(r.start_date) + "</td><td>" + r.days + "</td><td>" + formatDate(end) + "</td></tr>";
                    }).join("");
                    const html = "<html dir=\"rtl\"><head><title>تقرير الإجازات</title><style>*{font-family:Arial,sans-serif}body{padding:30px}h2{color:#1e1b4b;border-bottom:3px solid #4f46e5;padding-bottom:10px}table{width:100%;border-collapse:collapse;margin-top:20px}th{background:#4f46e5;color:white;padding:12px;text-align:right}td{padding:10px;border-bottom:1px solid #e5e7eb;text-align:right}.meta{color:#6b7280;font-size:13px;margin-bottom:20px}</style></head><body><h2>📋 تقرير الإجازات المقبولة</h2><div class=\"meta\">الفترة: " + (printFrom||"الكل") + " — " + (printTo||"الكل") + " | عدد الطلبات: " + sel.length + "</div><table><thead><tr><th>#</th><th>الموظف</th><th>نوع الإجازة</th><th>تاريخ البداية</th><th>المدة</th><th>نهاية الإجازة</th></tr></thead><tbody>" + rows + "</tbody></table></body></html>";
                    await exportHTMLToPDF(buildOfficialReportHTML("التقرير التنفيذي للإجازات", html), `تقرير-الإجازات-${new Date().toISOString().split("T")[0]}`);
                  }}
                  style={{ padding:"13px", background:!printSelected.length?"#f1f5f9":"linear-gradient(135deg, #dc2626, #b91c1c)", color:!printSelected.length?"#94a3b8":"white", border:"none", borderRadius:"12px", fontWeight:"800", cursor:!printSelected.length?"not-allowed":"pointer", fontSize:"13px", fontFamily:"inherit" }}>
                  📄 PDF ({printSelected.length})
                </button>
                <button disabled={!printSelected.length}
                  onClick={async () => {
                    const sel = requests.filter(r => printSelected.includes(r.id));
                    const rows = sel.map((r:any,i:number) => {
                      const vt = vacationTypes.find((v:any) => v.id === r.vacation_type_id);
                      const { end } = getCalculatedDates(r.start_date, r.days);
                      const bg = i%2 ? "#f8fafc" : "white";
                      return `<tr style="background:${bg}"><td style="padding:10px 14px;font-weight:800;color:#1e293b;border-bottom:1px solid #f1f5f9">${i+1}</td><td style="padding:10px 14px;font-weight:700;color:#1e293b;border-bottom:1px solid #f1f5f9">${esc(r.employee_name)}</td><td style="padding:10px 14px;color:#4f46e5;font-weight:700;border-bottom:1px solid #f1f5f9">${esc((vt as any)?.name||"-")}</td><td style="padding:10px 14px;color:#374151;border-bottom:1px solid #f1f5f9">${formatDate(r.start_date)}</td><td style="padding:10px 14px;color:#374151;border-bottom:1px solid #f1f5f9">${formatDate(end)}</td><td style="padding:10px 14px;font-weight:900;color:#059669;border-bottom:1px solid #f1f5f9">${r.days} يوم</td></tr>`;
                    }).join("");
                    const html = `<div style="font-family:Arial,sans-serif;direction:rtl;background:white;padding:28px;min-width:640px"><div style="display:flex;align-items:center;gap:12px;margin-bottom:18px;padding-bottom:14px;border-bottom:3px solid #4f46e5"><div style="background:linear-gradient(135deg,#4f46e5,#7c3aed);padding:10px 18px;border-radius:10px;color:white;font-weight:900;font-size:17px">📋 تقرير الإجازات المقبولة</div><div style="color:#64748b;font-size:12px">${printFrom||"الكل"} ← ${printTo||"الكل"} | ${sel.length} طلب</div></div><table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr style="background:linear-gradient(135deg,#4f46e5,#7c3aed);color:white"><th style="padding:10px 14px;text-align:right">#</th><th style="padding:10px 14px;text-align:right">الموظف</th><th style="padding:10px 14px;text-align:right">نوع الإجازة</th><th style="padding:10px 14px;text-align:right">تاريخ البداية</th><th style="padding:10px 14px;text-align:right">نهاية الإجازة</th><th style="padding:10px 14px;text-align:right">الأيام</th></tr></thead><tbody>${rows}</tbody></table><div style="margin-top:14px;font-size:11px;color:#94a3b8;text-align:center">تم الإنشاء: ${new Date().toLocaleDateString("ar-EG")}</div></div>`;
                    try {
                      const wrap = document.createElement("div");
                      wrap.style.cssText = "position:fixed;top:-9999px;left:-9999px";
                      wrap.innerHTML = html;
                      document.body.appendChild(wrap);
                      const el = wrap.firstElementChild as HTMLElement;
                      if ((window as any).html2canvas) {
                        const canvas = await (window as any).html2canvas(el, { scale:2, useCORS:true, backgroundColor:"#ffffff" });
                        document.body.removeChild(wrap);
                        canvas.toBlob(async (blob:Blob|null) => {
                          if (!blob) return;
                          const file = new File([blob], "تقرير-الإجازات.png", { type:"image/png" });
                          if (navigator.canShare?.({ files:[file] })) { await navigator.share({ files:[file], title:"تقرير الإجازات" }); }
                          else { const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href=url; a.download="تقرير-الإجازات.png"; a.click(); URL.revokeObjectURL(url); }
                        }, "image/png");
                      } else {
                        document.body.removeChild(wrap);
                        printHTMLContent(`<html dir="rtl"><head><title>تقرير الإجازات</title></head><body style="margin:20px">${html}</body></html>`);
                      }
                    } catch(e:any) { alert("خطأ: " + e?.message); }
                  }}
                  style={{ padding:"13px", background:!printSelected.length?"#f1f5f9":"linear-gradient(135deg, #8b5cf6, #6366f1)", color:!printSelected.length?"#94a3b8":"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:!printSelected.length?"not-allowed":"pointer", fontSize:"14px", fontFamily:"inherit" }}>
                  📤 مشاركة صورة ({printSelected.length})
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ===== Employee Info Modal ===== */}
        {showEmpInfoModal && empInfoTarget && (() => {
          const e = empInfoTarget;
          const eStatus = getEmployeeStatus(e);
          const workedDays = e.status === "إجازة"
            ? getWorkDaysBeforeLeave(e, e.leave_start_date || "", requests, vacationTypes)
            : calculateCurrentPeriodDays(e, requests, vacationTypes);
          const leaveDays = calculateCurrentLeaveDays(e, requests, vacationTypes);
          const dept = departments.find(d => d.id === e.department_id);
          const totalApproved = requests.filter(r => r.employee_id === e.id && r.status === "approved").reduce((s,r)=>s+Number(r.days),0);
          const pendingCount = requests.filter(r => r.employee_id === e.id && (r.status==="pending"||r.status==="dept_approved")).length;
          const req = e.req;
          const vacType = req ? vacationTypes.find(vt=>vt.id===req.vacation_type_id) : null;
          const reqEnd = req ? getCalculatedDates(req.start_date, req.days).end : null;
          return (
          <div style={{ position:"fixed", inset:0, background:"rgba(15, 23, 42, 0.65)", backdropFilter:"blur(6px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:300 }}
            onClick={() => { setShowEmpInfoModal(false); setEmpInfoTarget(null); }}>
            <div style={{ background:"white", borderRadius:"28px", width:"100%", maxWidth:"440px", overflow:"hidden", boxShadow:"0 32px 80px rgba(0, 0, 0, 0.25)" }}
              dir="rtl" onClick={ev => ev.stopPropagation()}>

              {/* Header بالـ gradient */}
              <div style={{ background:"linear-gradient(135deg, #1e1b4b 0%, #4f46e5 60%, #7c3aed 100%)", padding:"24px 24px 20px", position:"relative" }}>
                <button onClick={() => { setShowEmpInfoModal(false); setEmpInfoTarget(null); }}
                  style={{ position:"absolute", top:"16px", left:"16px", background:"rgba(255, 255, 255, 0.15)", border:"none", borderRadius:"10px", padding:"6px 10px", cursor:"pointer", color:"white", fontSize:"16px" }}>✕</button>
                <div style={{ display:"flex", alignItems:"center", gap:"14px" }}>
                  <div style={{ width:"58px", height:"58px", borderRadius:"50%", background:"linear-gradient(135deg, rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0.1))", border:"2px solid rgba(255, 255, 255, 0.4)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"24px", fontWeight:"900", color:"white", flexShrink:0 }}>
                    {e.name?.charAt(0)}
                  </div>
                  <div>
                    <div style={{ fontWeight:"900", fontSize:"20px", color:"white" }}>{e.name}</div>
                    <div style={{ fontSize:"12px", color:"rgba(255, 255, 255, 0.75)", marginTop:"3px" }}>{e.position || "—"}</div>
                    <div style={{ display:"flex", gap:"8px", marginTop:"6px" }}>
                      {e.code && <span style={{ background:"rgba(255, 255, 255, 0.2)", borderRadius:"20px", padding:"2px 10px", fontSize:"11px", color:"white", fontWeight:"700" }}>#{e.code}</span>}
                      {dept && <span style={{ background:"rgba(255, 255, 255, 0.2)", borderRadius:"20px", padding:"2px 10px", fontSize:"11px", color:"white", fontWeight:"700" }}>🏢 {dept.name}</span>}
                    </div>
                  </div>
                </div>
              </div>

              {/* Stats */}
              <div style={{ padding:"18px 20px", display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:"10px", borderBottom:"1px solid #f1f5f9" }}>
                <div style={{ background: Number(e.balance||0) >= Number(req?.days||0) ? "#f0fdf4" : "#fff1f2", borderRadius:"14px", padding:"12px", textAlign:"center", border: Number(e.balance||0) >= Number(req?.days||0) ? "1px solid #bbf7d0" : "2px solid #fecdd3" }}>
                  <div style={{ fontSize:"26px", fontWeight:"900", color: Number(e.balance||0) >= Number(req?.days||0) ? "#16a34a" : "#dc2626" }}>{e.balance ?? 0}</div>
                  <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px", fontWeight:"600" }}>رصيد الإجازة</div>
                  {Number(e.balance||0) < Number(req?.days||0) && <div style={{ fontSize:"9px", color:"#dc2626", fontWeight:"800", marginTop:"2px" }}>⚠️ غير كافٍ</div>}
                </div>
                <div style={{ background:"#fffbeb", borderRadius:"14px", padding:"12px", textAlign:"center", border:"1px solid #fde68a" }}>
                  <div style={{ fontSize:"26px", fontWeight:"900", color:"#d97706" }}>{workedDays}</div>
                  <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px", fontWeight:"600" }}>{e.status === "إجازة" ? "أيام العمل قبل الإجازة" : "أيام العمل"}</div>
                </div>
                <div style={{ background:"#fff7ed", borderRadius:"14px", padding:"12px", textAlign:"center", border:"1px solid #fed7aa" }}>
                  <div style={{ fontSize:"26px", fontWeight:"900", color:"#ea580c" }}>{leaveDays}</div>
                  <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px", fontWeight:"600" }}>أيام الإجازة الحالية</div>
                </div>
                <div style={{ background:"#f5f3ff", borderRadius:"14px", padding:"12px", textAlign:"center", border:"1px solid #ddd6fe" }}>
                  <div style={{ fontSize:"26px", fontWeight:"900", color:"#7c3aed" }}>{totalApproved}</div>
                  <div style={{ fontSize:"10px", color:"#64748b", marginTop:"2px", fontWeight:"600" }}>إجمالي الإجازات</div>
                </div>
              </div>

              {/* بيانات إضافية */}
              <div style={{ padding:"16px 20px", display:"flex", flexDirection:"column", gap:"8px", borderBottom:"1px solid #f1f5f9" }}>
                {e.residence && <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}><span style={{ color:"#94a3b8", fontWeight:"600" }}>📍 مكان السكن</span><span style={{ fontWeight:"700", color:"#1e293b" }}>{e.residence}</span></div>}
                {e.phone && <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}><span style={{ color:"#94a3b8", fontWeight:"600" }}>📞 الهاتف</span><span style={{ fontWeight:"700", color:"#1e293b", direction:"ltr" }}>{e.phone}</span></div>}
                {e.hire_date && (
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}>
                    <span style={{ color:"#94a3b8", fontWeight:"600" }}>📅 تاريخ التعيين</span>
                    <span style={{ fontWeight:"700", color:"#1e293b" }}>{e.hire_date}</span>
                  </div>
                )}
                {e.return_date && (
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}>
                    <span style={{ color:"#94a3b8", fontWeight:"600" }}>{e.status === "إجازة" ? "📅 تاريخ العودة المتوقع" : "📅 تاريخ آخر عودة"}</span>
                    <span style={{ fontWeight:"700", color:"#1e293b" }}>{normalizeDateKey(e.return_date)}</span>
                  </div>
                )}
                <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}>
                  <span style={{ color:"#94a3b8", fontWeight:"600" }}>💰 الرصيد الشهري</span>
                  <span style={{ fontWeight:"700", color:"#059669" }}>{e.monthly_balance || 0} يوم</span>
                </div>
                {pendingCount > 0 && (
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}>
                    <span style={{ color:"#94a3b8", fontWeight:"600" }}>⏳ طلبات معلقة</span>
                    <span style={{ fontWeight:"700", color:"#d97706" }}>{pendingCount} طلب</span>
                  </div>
                )}
                {e.email && (
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:"13px" }}>
                    <span style={{ color:"#94a3b8", fontWeight:"600" }}>✉️ البريد</span>
                    <span style={{ fontWeight:"700", color:"#4f46e5", fontSize:"12px" }}>{e.email}</span>
                  </div>
                )}
              </div>

              {/* تفاصيل الطلب الحالي */}
              {req && (
                <div style={{ padding:"16px 20px", background:"#f8faff", borderBottom:"1px solid #e0e7ff" }}>
                  <div style={{ fontSize:"11px", fontWeight:"800", color:"#4f46e5", marginBottom:"10px", textTransform:"uppercase", letterSpacing:"0.5px" }}>📋 الطلب الحالي</div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"8px" }}>
                    <div style={{ background:"white", borderRadius:"10px", padding:"10px", border:"1px solid #e0e7ff" }}>
                      <div style={{ fontSize:"10px", color:"#94a3b8", marginBottom:"2px" }}>تاريخ البداية</div>
                      <div style={{ fontWeight:"800", fontSize:"13px", color:"#1e293b" }}>{req.start_date}</div>
                    </div>
                    <div style={{ background:"white", borderRadius:"10px", padding:"10px", border:"1px solid #e0e7ff" }}>
                      <div style={{ fontSize:"10px", color:"#94a3b8", marginBottom:"2px" }}>المدة المطلوبة</div>
                      <div style={{ fontWeight:"900", fontSize:"18px", color:"#4f46e5" }}>{req.days} يوم</div>
                    </div>
                    {reqEnd && (
                      <div style={{ background:"white", borderRadius:"10px", padding:"10px", border:"1px solid #e0e7ff" }}>
                        <div style={{ fontSize:"10px", color:"#94a3b8", marginBottom:"2px" }}> تاريخ نهاية الإجازة</div>
                        <div style={{ fontWeight:"800", fontSize:"13px", color:"#059669" }}>{reqEnd}</div>
                      </div>
                    )}
                    {vacType && (
                      <div style={{ background:"white", borderRadius:"10px", padding:"10px", border:"1px solid #e0e7ff" }}>
                        <div style={{ fontSize:"10px", color:"#94a3b8", marginBottom:"2px" }}>نوع الإجازة</div>
                        <div style={{ fontWeight:"800", fontSize:"12px", color:vacType.color }}>{vacType.name}</div>
                      </div>
                    )}
                  </div>
                  {req.notes && (
                    <div style={{ marginTop:"8px", background:"#fffbeb", borderRadius:"10px", padding:"10px", border:"1px solid #fde68a", fontSize:"12px", color:"#92400e", fontStyle:"italic" }}>
                      💬 "{req.notes}"
                    </div>
                  )}
                </div>
              )}

              {/* زر إغلاق */}
              <div style={{ padding:"16px 20px" }}>
                <button onClick={() => { setShowEmpInfoModal(false); setEmpInfoTarget(null); }}
                  style={{ width:"100%", padding:"12px", background:"#f1f5f9", border:"1px solid #e2e8f0", borderRadius:"14px", fontWeight:"700", cursor:"pointer", fontSize:"14px", color:"#475569" }}>
                  إغلاق
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* Edit Vacation Modal */}
        {editingVac && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setEditingVac(null)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">تعديل طلب الإجازة</h3>
                <button onClick={() => setEditingVac(null)}><X size={28} /></button>
              </div>
              <div className="space-y-5">
                <div className="bg-slate-50 p-4 rounded-xl"><p className="font-black text-lg">{editingVac.employee_name}</p></div>
                <input type="date" className="w-full p-4 border rounded-2xl" value={editingVac.start_date} onChange={(e) => setEditingVac({...editingVac, start_date: e.target.value})} />
                <input type="number" step="0.5" className="w-full p-4 border rounded-2xl" value={editingVac.days} onChange={(e) => setEditingVac({...editingVac, days: Number(e.target.value)})} />
                {vacationTypes.length > 0 && (
                  <select className="w-full p-4 border rounded-2xl" value={editingVac.vacation_type_id || ''} onChange={(e) => setEditingVac({...editingVac, vacation_type_id: e.target.value})}>
                    <option value="">اختر النوع</option>
                    {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                  </select>
                )}
                <textarea className="w-full p-4 border rounded-2xl resize-none" rows={3} value={editingVac.notes || ''} onChange={(e) => setEditingVac({...editingVac, notes: e.target.value})} />
                <button onClick={handleUpdateVacation} className="w-full bg-indigo-600 text-white p-5 rounded-2xl font-black">حفظ</button>
              </div>
            </div>
          </div>
        )}

        {/* Return Modal */}
        {showReturnModal && returnData && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowReturnModal(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">✅ تسجيل العودة من الإجازة</h3>
                <button onClick={() => setShowReturnModal(false)}><X size={28} /></button>
              </div>
              <div className="space-y-5">
                <div className="bg-slate-50 p-6 rounded-xl">
                  <p className="font-black text-lg mb-2">{returnData.employee_name}</p>
                  <div className="text-sm space-y-1">
                    <p><span className="text-slate-500">بداية الإجازة:</span> <span className="font-bold">{formatDate(returnData.start_date)}</span></p>
                    <p><span className="text-slate-500">المدة:</span> <span className="font-bold">{returnData.days} يوم</span></p>
                    <p><span className="text-slate-500">العودة المتوقعة:</span> <span className="font-bold text-indigo-600">{formatDate(getCalculatedDates(returnData.start_date, returnData.days).back)}</span></p>
                  </div>
                </div>
                <div>
                  <label className="text-sm font-black mb-2 block text-indigo-700">تاريخ العودة الفعلي (سيُحفظ في بيانات الموظف لحساب أيام العمل)</label>
                  <input type="date" className="w-full p-4 border-2 border-indigo-300 rounded-2xl" value={returnData.actual_return_date} onChange={(e) => setReturnData({...returnData, actual_return_date: e.target.value})} />
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
                  <label className="text-sm font-black block text-amber-800">التعامل مع التأخير</label>
                  <p className="text-sm font-bold text-amber-800 m-0">يتم خصم أيام التأخير يومًا بيوم من رصيد الإجازات كخصم مباشر.</p>
                  <p className="text-xs text-amber-700 m-0">لو عايز تحدد نوع مختلف لأيام التأخير (امتداد، راحة، ...) بدل الخصم المباشر، استخدم زر "🏷️ تصنيف التأخير" من جدول الإجازات الفعلية قبل ما تسجّل العودة هنا.</p>
                </div>
                <button onClick={handleReturnFromVacation} className="w-full bg-emerald-600 text-white p-5 rounded-2xl font-black">تأكيد العودة وتحديث البيانات</button>
              </div>
            </div>
          </div>
        )}

        {/* تعديل سجل عودة مسجّل */}
        {editReturnData && (() => {
          const r = editReturnData.req; const { next, prev } = editReturnData;
          const planned = plannedBackOf(r);
          const f = editReturnForm; const na = normalizeDateKey(f.actual_return_date);
          const oldLate = Number(r.lateness_days || 0);
          const dd = (a: string, b: string) => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
          const tgt = f.mode === "ext_next" ? next : f.mode === "ext_self" ? r : null;
          const newLate = na && na > planned ? dd(na, planned) : 0;
          const extDays = tgt && na ? dd(na, normalizeDateKey(tgt.start_date)) : 0;
          return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setEditReturnData(null)}>
            <div className="bg-white p-8 rounded-[2.5rem] w-full max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-6"><h3 className="text-xl font-black">✏️ تعديل سجل العودة</h3><button onClick={() => setEditReturnData(null)}><X size={26} /></button></div>
              <div className="space-y-4">
                <div className="bg-slate-50 p-5 rounded-xl text-sm space-y-1">
                  <p className="font-black text-lg mb-1">{r.employee_name}</p>
                  <p><span className="text-slate-500">الإجازة:</span> <span className="font-bold">{formatDate(r.start_date)} ({r.days} يوم)</span></p>
                  <p><span className="text-slate-500">العودة المتوقعة:</span> <span className="font-bold text-indigo-600">{formatDate(planned)}</span></p>
                  <p><span className="text-slate-500">العودة المسجلة:</span> <span className="font-bold text-green-600">{formatDate(r.actual_return_date)}</span>{oldLate > 0 && <span className="text-amber-700 font-bold"> — تأخير {oldLate} يوم (مخصوم من الرصيد)</span>}</p>
                </div>
                {(next || prev) && (
                  <div className="border border-slate-200 rounded-2xl p-3 text-sm space-y-2">
                    <label className="font-black block">إيه اللي عايز تعدله؟</label>
                    <label className="flex items-start gap-2"><input type="radio" checked={f.mode === "plain"} onChange={() => setEditReturnForm({ ...f, mode: "plain" })} /><span>هذه الإجازة نفسها (تاريخ العودة وخصم/تصنيف التأخير)</span></label>
                    {next && <label className="flex items-start gap-2"><input type="radio" checked={f.mode === "ext_next"} onChange={() => setEditReturnForm({ ...f, mode: "ext_next", actual_return_date: normalizeDateKey(next.actual_return_date) })} /><span>أيام التأخير المصنفة بعدها ({next.days} يوم، {vacationTypes.find((vt: any) => String(vt.id) === String(next.vacation_type_id))?.name || "-"}، من {formatDate(next.start_date)} إلى {formatDate(next.actual_return_date)})</span></label>}
                    {prev && <label className="flex items-start gap-2"><input type="radio" checked={f.mode === "ext_self"} onChange={() => setEditReturnForm({ ...f, mode: "ext_self", actual_return_date: normalizeDateKey(r.actual_return_date) })} /><span>هذا السجل نفسه هو أيام تأخير مصنفة لإجازة سابقة (يتغير عدد أيامه حسب تاريخ العودة)</span></label>}
                    <p className="text-xs text-slate-500 m-0">لو الإجازتين ماكنوش مرتبطين بتأخير، سيب الاختيار الأول.</p>
                  </div>
                )}
                <div>
                  <label className="text-sm font-black mb-2 block text-indigo-700">تاريخ العودة الفعلي</label>
                  <input type="date" className="w-full p-4 border-2 border-indigo-300 rounded-2xl" value={f.actual_return_date} onChange={(e) => setEditReturnForm({ ...f, actual_return_date: e.target.value })} />
                </div>
                <div>
                  <label className="text-sm font-black mb-2 block">{tgt ? "نوع أيام التأخير" : "تصنيف أيام التأخير (اختياري)"}</label>
                  <select className="w-full p-4 border-2 border-slate-300 rounded-2xl" value={f.vacation_type_id} onChange={(e) => setEditReturnForm({ ...f, vacation_type_id: e.target.value })}>
                    <option value="">{tgt ? "بدون تغيير النوع" : "خصم مباشر من الرصيد (بدون تصنيف)"}</option>
                    {vacationTypes.map((vt: any) => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                  </select>
                </div>
                <div className="rounded-2xl p-3 text-center font-black text-sm bg-amber-50 text-amber-700">
                  {tgt ? (extDays > 0 ? `أيام التأخير المصنفة بعد التعديل: ${extDays} يوم (كانت ${tgt.days})` : "⚠️ تاريخ العودة لازم يكون بعد بداية أيام التأخير") : (newLate > 0 ? `أيام التأخير بعد التعديل: ${newLate} يوم (كانت ${oldLate})` : "لا يوجد تأخير بعد التعديل" + (oldLate > 0 ? ` (كان ${oldLate} يوم وهيرجع للرصيد)` : ""))}
                </div>
                <div>
                  <label className="text-sm font-black mb-2 block">سبب التعديل (اختياري، بيتسجل في السجل)</label>
                  <textarea className="w-full p-3 border-2 border-slate-300 rounded-2xl" rows={2} value={f.reason} onChange={(e) => setEditReturnForm({ ...f, reason: e.target.value })} />
                </div>
                <p className="text-xs text-slate-500 m-0">الرصيد هيتعدل بالفرق بس، وهيتسجل في سجل الرصيد وسجل العمليات.</p>
                <button onClick={handleSaveReturnEdit} disabled={editReturnSaving || !na} className="w-full bg-amber-600 text-white p-4 rounded-2xl font-black disabled:opacity-50">{editReturnSaving ? "جارٍ الحفظ..." : "حفظ تعديل العودة"}</button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* تصنيف أيام التأخير + تسجيل العودة معًا في خطوة واحدة */}
        {showLatenessModal && latenessData && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowLatenessModal(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">🏷️ تصنيف التأخير وتسجيل العودة</h3>
                <button onClick={() => setShowLatenessModal(false)}><X size={28} /></button>
              </div>
              <div className="space-y-5">
                <div className="bg-slate-50 p-6 rounded-xl">
                  <p className="font-black text-lg mb-2">{latenessData.employee_name}</p>
                  <div className="text-sm space-y-1">
                    <p><span className="text-slate-500">كان المفروض يرجع في:</span> <span className="font-bold text-indigo-600">{formatDate(latenessData.__back)}</span></p>
                  </div>
                </div>
                <p className="text-xs text-slate-500 m-0">بالتأكيد، 3 حاجات هتحصل مربوطة مع بعض في نفس الوقت: قفل الإجازة الأصلية عند تاريخ عودتها المتوقع، تسجيل طلب جديد بالأيام الزيادة بالنوع اللي هتختاره (يظهر في السجلات)، وتسجيل عودة الموظف فعليًا وإرجاع حالته لـ"عمل".</p>
                <div>
                  <label className="text-sm font-black mb-2 block">نوع أيام التأخير</label>
                  <select className="w-full p-4 border-2 border-slate-300 rounded-2xl" value={latenessForm.vacation_type_id} onChange={(e) => setLatenessForm({ ...latenessForm, vacation_type_id: e.target.value })}>
                    <option value="">اختر النوع...</option>
                    {vacationTypes.map((vt: any) => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-sm font-black mb-2 block text-indigo-700">تاريخ العودة الفعلي (هيتسجل فورًا وترجع حالة الموظف "عمل")</label>
                  <input type="date" className="w-full p-4 border-2 border-indigo-300 rounded-2xl" value={latenessForm.actual_return_date} onChange={(e) => setLatenessForm({ ...latenessForm, actual_return_date: e.target.value })} />
                </div>
                {latenessForm.actual_return_date && (() => {
                  const computedDays = Math.ceil((new Date(latenessForm.actual_return_date).getTime() - new Date(latenessData.__back).getTime()) / 86400000);
                  return (
                    <div className={`rounded-2xl p-4 text-center font-black ${computedDays > 0 ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600"}`}>
                      {computedDays > 0 ? `عدد أيام التأخير المحسوبة: ${computedDays} يوم` : "⚠️ تاريخ العودة الفعلي لازم يكون بعد تاريخ العودة المخطط"}
                    </div>
                  );
                })()}
                <div>
                  <label className="text-sm font-black mb-2 block">ملاحظات (اختياري)</label>
                  <textarea className="w-full p-4 border-2 border-slate-300 rounded-2xl" rows={2} value={latenessForm.notes} onChange={(e) => setLatenessForm({ ...latenessForm, notes: e.target.value })} placeholder="سبب التأخير..." />
                </div>
                <button onClick={handleClassifyLatenessDays} disabled={!latenessForm.actual_return_date || Math.ceil((new Date(latenessForm.actual_return_date).getTime() - new Date(latenessData.__back).getTime()) / 86400000) <= 0} className="w-full bg-amber-600 text-white p-5 rounded-2xl font-black disabled:opacity-50 disabled:cursor-not-allowed">تأكيد التصنيف وتسجيل العودة</button>
              </div>
            </div>
          </div>
        )}

        {/* Add Department Modal */}
        {showAddDept && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowAddDept(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">إضافة قسم جديد</h3>
                <button onClick={() => setShowAddDept(false)}><X size={28} /></button>
              </div>
              <div className="space-y-5">
                <input className="w-full p-4 border rounded-2xl" placeholder="اسم القسم" value={newDept.name} onChange={(e) => setNewDept({...newDept, name: e.target.value})} />
                <textarea className="w-full p-4 border rounded-2xl resize-none" rows={3} placeholder="وصف القسم (اختياري)" value={newDept.description} onChange={(e) => setNewDept({...newDept, description: e.target.value})} />
                {branches.length > 0 && <select className="w-full p-4 border rounded-2xl" value={newDept.branch_id} onChange={(e) => setNewDept({...newDept, branch_id:e.target.value})}><option value="">بدون فرع محدد</option>{branches.filter((b:any) => b.is_active !== false).map((branch:any) => <option key={branch.id} value={branch.id}>{branch.name}{branch.code ? ` — ${branch.code}` : ""}</option>)}</select>}
                <button onClick={handleAddDepartment} className="w-full bg-indigo-600 text-white p-5 rounded-2xl font-black">إضافة</button>
              </div>
            </div>
          </div>
        )}

        {/* Add Holiday Modal */}
        {showAddHoliday && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowAddHoliday(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-lg shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">إضافة عطلة رسمية</h3>
                <button onClick={() => setShowAddHoliday(false)}><X size={28} /></button>
              </div>
              <div className="space-y-5">
                <input className="w-full p-4 border rounded-2xl" placeholder="اسم العطلة" value={newHoliday.name} onChange={(e) => setNewHoliday({...newHoliday, name: e.target.value})} />
                <input type="date" className="w-full p-4 border rounded-2xl" value={newHoliday.date} onChange={(e) => setNewHoliday({...newHoliday, date: e.target.value})} />
                <label className="flex items-center gap-3 cursor-pointer">
                  <input type="checkbox" checked={newHoliday.is_recurring} onChange={(e) => setNewHoliday({...newHoliday, is_recurring: e.target.checked})} className="w-5 h-5" />
                  <span className="font-bold">عطلة متكررة سنوياً</span>
                </label>
                <button onClick={handleAddHoliday} className="w-full bg-indigo-600 text-white p-5 rounded-2xl font-black">إضافة</button>
              </div>
            </div>
          </div>
        )}

        {/* Audit Log Modal */}
        {showAuditLog && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowAuditLog(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-4xl shadow-2xl max-h-[80vh] overflow-auto" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between mb-8">
                <h3 className="text-2xl font-black">📋 سجل التعديلات</h3>
                <button onClick={() => setShowAuditLog(false)}><X size={28} /></button>
              </div>
              <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))", gap:"8px", background:"#f8fafc", border:"1px solid #e2e8f0", borderRadius:"16px", padding:"12px", marginBottom:"14px" }}><select value={auditActionFilter} onChange={e => setAuditActionFilter(e.target.value)} style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"10px", fontFamily:"inherit" }}><option value="all">كل العمليات</option>{Array.from(new Set(auditLog.map((l:any) => l.action).filter(Boolean))).map((action:any) => <option key={action} value={action}>{auditActionLabel(action, "")}</option>)}</select><input value={auditUserFilter} onChange={e => setAuditUserFilter(e.target.value)} placeholder="بحث بالمستخدم" style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"10px", fontFamily:"inherit" }}/><input type="date" value={auditDateFrom} onChange={e => setAuditDateFrom(e.target.value)} style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"10px" }}/><input type="date" value={auditDateTo} onChange={e => setAuditDateTo(e.target.value)} style={{ padding:"9px", border:"1px solid #e2e8f0", borderRadius:"10px" }}/></div>
              <div className="space-y-3">
                {auditLog.filter((log:any) => { const dateKey = normalizeDateKey((log.created_at || "").split("T")[0]); return (auditActionFilter === "all" || log.action === auditActionFilter) && (!auditUserFilter || String(log.user_name || "").includes(auditUserFilter)) && (!auditDateFrom || dateKey >= auditDateFrom) && (!auditDateTo || dateKey <= auditDateTo); }).map((log, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <span className="font-bold text-slate-800">{log.user_name}</span>
                        <span className="text-sm text-slate-500 mr-2">{auditActionLabel(log.action, log.table_name)}</span>
                      </div>
                      <span className="text-xs text-slate-400">{formatDateTime(log.created_at)}</span>
                    </div>
                    {log.new_data?.description ? <p className="text-sm text-emerald-700 font-bold bg-emerald-50 rounded-lg px-3 py-2">✅ {log.new_data.description}</p> : <p className="text-sm text-slate-600"><span className="font-bold">{auditTableLabel(log.table_name)}</span>{auditRecordName(log) && <span> — {auditRecordName(log)}</span>}</p>}
                    {renderAuditChanges(log)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Balance Log Modal */}
        {showBalanceLog && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => setShowBalanceLog(false)}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-4xl shadow-2xl max-h-[80vh] overflow-auto" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between items-center mb-8">
                <div>
                  <h3 className="text-2xl font-black">💰 سجل حركات الرصيد الشهري</h3>
                  <p className="text-slate-500 text-sm mt-1">كل مرة أضاف فيها النظام رصيداً تلقائياً لموظف</p>
                </div>
                <button onClick={() => setShowBalanceLog(false)} className="text-slate-400 hover:text-slate-700"><X size={28} /></button>
              </div>
              {balanceLogLoading ? (
                <div className="text-center py-16 text-slate-400 text-lg">جاري التحميل...</div>
              ) : balanceLogs.length === 0 ? (
                <div className="text-center py-16">
                  <div className="text-5xl mb-4">📭</div>
                  <p className="text-slate-400 font-bold">لا توجد سجلات حتى الآن</p>
                  <p className="text-slate-300 text-sm mt-2">سيتم التسجيل تلقائياً كل أول شهر عند إضافة الرصيد الدوري</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {balanceLogs.map((log, idx) => {
                    const empName = log.employees?.name || "—";
                    const empCode = log.employees?.code || "";
                    const dateStr = log.update_date ? new Date(log.update_date).toLocaleDateString("ar-EG", { year: "numeric", month: "long" }) : "—";
                    const desc = log.description || `تم إضافة ${log.amount} يوم للموظف ${empName} - رصيد دوري`;
                    return (
                      <div key={idx} style={{ background: "linear-gradient(135deg, #f0fdf4, #dcfce7)", borderRadius: "16px", padding: "16px 20px", border: "1px solid #bbf7d0" }}>
                        <div className="flex justify-between items-start">
                          <div className="flex items-start gap-3">
                            <div style={{ fontSize: "28px" }}>✅</div>
                            <div>
                              <p className="font-bold text-slate-800 text-sm">{desc}</p>
                              <div className="flex gap-4 mt-1">
                                <span className="text-xs text-emerald-600 font-bold">+{log.amount} يوم</span>
                                <span className="text-xs text-slate-500">{empCode && `#${empCode}`}</span>
                              </div>
                            </div>
                          </div>
                          <div className="text-left">
                            <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">{dateStr}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        {/* Reset PIN Modal */}
        {showResetPinModal && resetPinEmp && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md flex items-center justify-center p-6 z-[100]" onClick={() => { setShowResetPinModal(false); setResetPinEmp(null); setResetPinValue(""); }}>
            <div className="bg-white p-10 rounded-[2.5rem] w-full max-w-sm shadow-2xl" dir="rtl" onClick={(e) => e.stopPropagation()}>
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <div style={{ background:"#fdf4ff", borderRadius:"12px", padding:"10px", display:"flex" }}>
                    <KeyRound size={22} color="#9333ea" />
                  </div>
                  <h3 className="text-xl font-black">إعادة تعيين الرقم السري</h3>
                </div>
                <button onClick={() => { setShowResetPinModal(false); setResetPinEmp(null); setResetPinValue(""); }}><X size={24} /></button>
              </div>
              <div className="mb-6">
                <p className="text-sm text-slate-500 mb-1">الموظف</p>
                <p className="font-bold text-slate-800">{resetPinEmp.name}</p>
                <p className="text-xs text-slate-400 mt-0.5">#{resetPinEmp.code}</p>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">الرقم السري الجديد (4 أرقام)</label>
                  <input
                    type="password"
                    maxLength={4}
                    pattern="\d{4}"
                    inputMode="numeric"
                    className="w-full p-4 border-2 border-slate-200 rounded-2xl outline-none focus:border-purple-500 text-center text-2xl font-mono tracking-widest"
                    placeholder="••••"
                    value={resetPinValue}
                    onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  />
                </div>
                <button
                  onClick={handleResetPin}
                  disabled={resetPinLoading || resetPinValue.length !== 4}
                  style={{ width:"100%", padding:"14px", background: resetPinValue.length === 4 ? "linear-gradient(135deg, #7c3aed, #9333ea)" : "#e2e8f0", color: resetPinValue.length === 4 ? "white" : "#94a3b8", border:"none", borderRadius:"16px", fontSize:"15px", fontWeight:"800", cursor: resetPinValue.length === 4 ? "pointer" : "not-allowed", display:"flex", alignItems:"center", justifyContent:"center", gap:"8px" }}>
                  {resetPinLoading ? <Loader2 size={18} className="animate-spin" /> : <KeyRound size={18} />}
                  {resetPinLoading ? "جاري الحفظ..." : "حفظ الرقم السري الجديد"}
                </button>
              </div>
            </div>
          </div>
        )}

        <SuccessToast visible={successToast.visible} message={successToast.message} onClose={() => setSuccessToast(s => ({ ...s, visible:false }))} />
      </div>
    );
  }

  // ==================== EMPLOYEE VIEW ====================
  if (currentView === "employee") {
    const empStatus = getEmployeeStatus(currentUser);
    const empInitial = (currentUser?.name || "?").trim().charAt(0);
    return (
      <>
      {attachTarget && <AttachmentsModal target={attachTarget} meta={attachMeta} vacationTypes={vacationTypes}
        canUpload={true} canDelete={false} uploader={currentUser?.name || ""}
        onClose={() => setAttachTarget(null)} onChanged={fetchData} />}
      <div style={{
        minHeight: "100vh",
        background: "#f4f6fb",
        padding: "0 0 40px",
      }} dir="rtl">
        <style>{`
          @keyframes gradient {
            0% { background-position: 0% 50%; }
            50% { background-position: 100% 50%; }
            100% { background-position: 0% 50%; }
          }
          @keyframes slideDown {
            from { opacity: 0; transform: translateY(-20px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          .emp-stat-card { transition: transform 0.25s ease, box-shadow 0.25s ease; }
          .emp-stat-card:hover { transform: translateY(-4px); box-shadow: 0 20px 45px rgba(30, 41, 59, 0.12); }
        `}</style>

        {/* الهيدر العلوي الاحترافي */}
        <header style={{
          animation: "slideDown 0.6s ease",
          background: "linear-gradient(120deg, #1e1b4b, #4338ca 55%, #6366f1)",
          padding: "28px 24px 64px",
        }}>
          <div className="max-w-5xl mx-auto" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div style={{
                width: "52px", height: "52px", borderRadius: "16px",
                background: "rgba(255,255,255,0.14)", border: "1px solid rgba(255,255,255,0.2)",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: "20px", fontWeight: "900", color: "white",
              }}>
                {empInitial}
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: "clamp(19px, 4vw, 26px)", fontWeight: "900", color: "white" }}>
                  أهلاً {currentUser.name} 👋
                </h2>
                <p style={{ margin: "4px 0 0", fontSize: "13px", color: "rgba(255,255,255,0.55)", fontWeight: "600" }}>
                  {currentUser.position || "نظرة عامة على حالة إجازاتك"}
                </p>
                {(currentUser.email || currentUser.phone) && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: "8px", fontSize: "12.5px", color: "rgba(255,255,255,0.8)", fontWeight: "600" }}>
                    {currentUser.email && <span style={{ direction: "ltr", unicodeBidi: "plaintext" }}>✉️ {currentUser.email}</span>}
                    {currentUser.phone && <span style={{ direction: "ltr", unicodeBidi: "plaintext" }}>📞 {currentUser.phone}</span>}
                  </div>
                )}
              </div>
            </div>
            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <button onClick={() => { setChangePinForm({ oldPin:"", newPin:"", confirmPin:"" }); setShowChangePinModal(true); }} style={{
                background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.25)",
                color: "white", padding: "11px 18px", borderRadius: "13px",
                fontWeight: "700", fontSize: "13.5px", cursor: "pointer", display: "flex", alignItems: "center", gap: "8px",
                transition: "background 0.2s ease",
              }} onMouseEnter={(e)=>{e.currentTarget.style.background="rgba(255,255,255,0.2)";}} onMouseLeave={(e)=>{e.currentTarget.style.background="rgba(255,255,255,0.12)";}}>
                <KeyRound size={16} /> تغيير PIN
              </button>
              <button onClick={() => setDarkMode(v => !v)} title={darkMode ? "الوضع النهاري" : "الوضع الليلي"} style={{ background:"rgba(255,255,255,0.12)", color:"white", border:"1px solid rgba(255,255,255,0.2)", padding:"11px 14px", borderRadius:"13px", fontWeight:"700", fontSize:"13.5px", cursor:"pointer", display:"flex", alignItems:"center", gap:"8px" }}>
                {darkMode ? <Sun size={16} /> : <Moon size={16} />} {darkMode ? "نهاري" : "ليلي"}
              </button>
              <button onClick={() => { secureLogout(); localStorage.removeItem("vms_currentView"); setCurrentView("login"); setCurrentUser(null); setLoginData({ email: "", password: "" }); setEmpCodeInput(""); setEmpPinInput(""); }} style={{
                background: "linear-gradient(135deg, #ef4444, #dc2626)",
                color: "white", border: "none", padding: "11px 18px", borderRadius: "13px",
                fontWeight: "700", fontSize: "13.5px", cursor: "pointer", display: "flex", alignItems: "center", gap: "8px",
                transition: "all 0.2s ease", boxShadow: "0 8px 20px rgba(239, 68, 68, 0.35)"
              }} onMouseEnter={(e) => e.currentTarget.style.transform = "translateY(-2px)"} onMouseLeave={(e) => e.currentTarget.style.transform = "translateY(0)"}>
                <LogOut size={16} /> خروج
              </button>
            </div>
          </div>
        </header>

        {/* جدول معلومات الموظف الاحترافي */}
        <div className="max-w-5xl mx-auto mb-8" style={{
          animation: "slideDown 0.8s ease",
          marginTop: "-40px",
          padding: "0 16px",
        }}>
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "14px",
          }}>
            {/* الرصيد المتاح */}
            <div className="emp-stat-card" style={{
              padding: "22px 18px",
              textAlign: "center",
              background: "white",
              borderRadius: "20px",
              boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
              border: "1px solid #eef0f6",
            }}>
              <div style={{ width:"44px", height:"44px", borderRadius:"13px", background:"linear-gradient(135deg, #10b981, #059669)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                <Award size={20} className="text-white" />
              </div>
              <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>الرصيد المتاح</p>
              <p style={{ fontSize: "26px", fontWeight: "900", color: "#059669" }}>{currentUser.balance}</p>
              <p style={{ fontSize: "10px", color: "#94a3b8", marginTop: "2px", fontWeight: "600" }}>يوم</p>
            </div>

            {/* الرصيد الشهري */}
            {currentUser.monthly_balance > 0 && (
              <div className="emp-stat-card" style={{
                padding: "22px 18px",
                textAlign: "center",
                background: "white",
                borderRadius: "20px",
                boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
                border: "1px solid #eef0f6",
              }}>
                <div style={{ width:"44px", height:"44px", borderRadius:"13px", background:"linear-gradient(135deg, #6366f1, #4f46e5)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                  <CalendarDays size={20} className="text-white" />
                </div>
                <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>الرصيد الشهري</p>
                <p style={{ fontSize: "26px", fontWeight: "900", color: "#4f46e5" }}>+{currentUser.monthly_balance}</p>
                <p style={{ fontSize: "10px", color: "#94a3b8", marginTop: "2px", fontWeight: "600" }}>يوم</p>
              </div>
            )}

            {/* الحالة الحالية */}
            <div className="emp-stat-card" style={{
              padding: "22px 18px",
              textAlign: "center",
              background: "white",
              borderRadius: "20px",
              boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
              border: "1px solid #eef0f6",
            }}>
              <div style={{ width:"44px", height:"44px", borderRadius:"13px", background: empStatus === "عمل" ? "linear-gradient(135deg, #22c55e, #16a34a)" : "linear-gradient(135deg, #f59e0b, #d97706)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                {empStatus === "عمل" ? <CheckCircle size={20} className="text-white" /> : <Clock size={20} className="text-white" />}
              </div>
              <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>الحالة الحالية</p>
              <p style={{ fontSize: "16px", fontWeight: "900", color: empStatus === "عمل" ? "#065f46" : "#92400e" }}>
                {empStatus === "عمل" ? "في العمل" : "في إجازة"}
              </p>
            </div>

            {/* أيام العمل منذ العودة */}
            {currentUser.return_date && (
              <div className="emp-stat-card" style={{
                padding: "22px 18px",
                textAlign: "center",
                background: "white",
                borderRadius: "20px",
                boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
                border: "1px solid #eef0f6",
              }}>
                <div style={{ width:"44px", height:"44px", borderRadius:"13px", background:"linear-gradient(135deg, #a855f7, #9333ea)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                  <TrendingUp size={20} className="text-white" />
                </div>
                <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>أيام العمل</p>
                <p style={{ fontSize: "26px", fontWeight: "900", color: "#9333ea" }}>{calculateCurrentPeriodDays(currentUser, requests, vacationTypes)}</p>
                <p style={{ fontSize: "10px", color: "#94a3b8", marginTop: "2px", fontWeight: "600" }}>منذ العودة</p>
              </div>
            )}

            {/* تاريخ العودة (المتوقعة لو في إجازة، وإلا آخر عودة) */}
            {currentUser.return_date && (
              <div className="emp-stat-card" style={{
                padding: "22px 18px",
                textAlign: "center",
                background: "white",
                borderRadius: "20px",
                boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
                border: "1px solid #eef0f6",
              }}>
                <div style={{ width:"44px", height:"44px", borderRadius:"13px", background:"linear-gradient(135deg, #64748b, #475569)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                  <CalendarDays size={20} className="text-white" />
                </div>
                <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>{currentUser.status === "إجازة" ? "تاريخ العودة المتوقع" : "تاريخ آخر عودة"}</p>
                <p style={{ fontSize: "15px", fontWeight: "900", color: "#475569" }}>{formatDate(currentUser.return_date)}</p>
              </div>
            )}

            {/* تاريخ التعيين */}
            {currentUser.hire_date && (
              <div className="emp-stat-card" style={{
                padding: "22px 18px",
                textAlign: "center",
                background: "white",
                borderRadius: "20px",
                boxShadow: "0 12px 30px rgba(30, 41, 59, 0.08)",
                border: "1px solid #eef0f6",
              }}>
                <div style={{ width:"44px", height:"44px", borderRadius:"13px", background:"linear-gradient(135deg, #64748b, #475569)", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 14px" }}>
                  <Briefcase size={20} className="text-white" />
                </div>
                <p style={{ fontSize: "11.5px", color: "#94a3b8", marginBottom: "6px", fontWeight: "700" }}>تاريخ التعيين</p>
                <p style={{ fontSize: "15px", fontWeight: "900", color: "#475569" }}>{formatDate(currentUser.hire_date)}</p>
              </div>
            )}
          </div>
        </div>

        <div className="max-w-5xl mx-auto grid md:grid-cols-2 gap-8" style={{ padding: "0 16px" }}>
          <section style={{
            animation: "fadeIn 1s ease",
            background: "white",
            padding: "28px",
            borderRadius: "22px",
            border: "1px solid #eef0f6",
            boxShadow: "0 14px 40px rgba(30, 41, 59, 0.08)",
            transition: "all 0.3s ease"
          }} onMouseEnter={(e) => e.currentTarget.style.boxShadow = "0 20px 50px rgba(99, 102, 241, 0.15)"} onMouseLeave={(e) => e.currentTarget.style.boxShadow = "0 14px 40px rgba(30, 41, 59, 0.08)"}>
            <h3 className="text-xl font-black mb-6 flex items-center gap-3"><Plus className="text-indigo-600" /> طلب إجازة جديد</h3>
            <div className="space-y-5">
              <div>
                <label style={{ fontSize: "13px", fontWeight: "700", color: "#667eea", marginBottom: "8px", display: "block" }}>نوع الإجازة</label>
                <select style={{ width: "100%", padding: "14px 16px", background: "rgba(102, 126, 234, 0.05)", border: "2px solid #e2e8f0", borderRadius: "16px", outline: "none", fontSize: "14px", fontWeight: "600", color: "#1e293b", transition: "all 0.3s", cursor: "pointer" }} onFocus={(e) => { e.currentTarget.style.borderColor = "#667eea"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.08)"; }} onBlur={(e) => { e.currentTarget.style.borderColor = "#e2e8f0"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.05)"; }} value={newRequest.vacation_type_id} onChange={(e) => setNewRequest({...newRequest, vacation_type_id: e.target.value})}>
                  <option value="">اختر النوع</option>
                  {vacationTypes.map(vt => <option key={vt.id} value={vt.id}>{vt.name}</option>)}
                </select>
                {isRestVacationType(vacationTypes.find(vt => String(vt.id) === String(newRequest.vacation_type_id))) && (
                  <div style={{ marginTop:"6px", color:"#0369a1", background:"#e0f2fe", borderRadius:"10px", padding:"8px 10px", fontSize:"11px", fontWeight:"800" }}>
                    ℹ️ «راحة»: يخصم الرصيد فقط، ولا يغيّر حالة الموظف ولا يوقف عداد أيام العمل.
                  </div>
                )}
                <TypeRuleHint type={vacationTypes.find(vt => String(vt.id) === String(newRequest.vacation_type_id))} emp={{ id: currentUser.id, name: currentUser.name }} reqs={requests} start={newRequest.start_date} />
                <div style={{ marginTop:"8px" }}>
                  <label style={{ fontSize: "12px", fontWeight: "700", color: "#667eea", display: "block", marginBottom: "4px" }}>📎 مستند (اختياري: صورة أو PDF، مثل التقرير الطبي)</label>
                  <input type="file" accept="image/*,application/pdf" multiple onChange={e => setNewReqFiles(Array.from(e.target.files || []))} style={{ fontSize:"12px", width:"100%" }} />
                  {newReqFiles.length > 0 && <div style={{ fontSize:"11px", color:"#16a34a", marginTop:"3px" }}>{newReqFiles.length} ملف هيترفع مع الطلب</div>}
                </div>
                {isMissionVacationType(vacationTypes.find(vt => String(vt.id) === String(newRequest.vacation_type_id))) && (
                  <div style={{ marginTop:"6px", color:"#a16207", background:"#fef9c3", borderRadius:"10px", padding:"8px 10px", fontSize:"11px", fontWeight:"800" }}>
                    ℹ️ «مأمورية»: لا تخصم من الرصيد، ولا تغيّر حالة الموظف، ولا تؤثر على عداد أيام العمل.
                  </div>
                )}
              </div>
              <div>
                <label style={{ fontSize: "13px", fontWeight: "700", color: "#667eea", marginBottom: "8px", display: "block" }}>تاريخ النزول</label>
                <input type="date" style={{ width: "100%", padding: "14px 16px", background: "rgba(102, 126, 234, 0.05)", border: "2px solid #e2e8f0", borderRadius: "16px", outline: "none", fontSize: "14px", fontWeight: "600", color: "#1e293b", transition: "all 0.3s" }} onFocus={(e) => { e.currentTarget.style.borderColor = "#667eea"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.08)"; }} onBlur={(e) => { e.currentTarget.style.borderColor = "#e2e8f0"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.05)"; }} value={newRequest.start_date} onChange={(e) => setNewRequest({...newRequest, start_date: e.target.value})} />
              </div>
              <div>
                <label style={{ fontSize: "13px", fontWeight: "700", color: "#667eea", marginBottom: "8px", display: "block" }}>موعد النزول</label>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:"10px" }}>
                  {[
                    { value:"after_work", icon:"🌆", label:"بعد العمل",           desc:"يوم التاريخ عمل\nثاني يوم سفر\nثالث يوم إجازة" },
                    { value:"morning",    icon:"🌅", label:"صباحاً",              desc:"يوم التاريخ سفر\nثاني يوم إجازة" },
                    { value:"actual",     icon:"✅", label:"بداية الإجازة الفعلي", desc:"يوم التاريخ أول يوم إجازة" },
                  ].map(opt => (
                    <button key={opt.value} type="button" title={opt.desc}
                      onClick={() => setNewRequest({...newRequest, departure_time: opt.value})}
                      style={{
                        padding:"12px 6px", borderRadius:"16px", border:`2px solid ${newRequest.departure_time === opt.value ? "#6366f1" : "#e2e8f0"}`,
                        background: newRequest.departure_time === opt.value ? "#ede9fe" : "#f8fafc",
                        color: newRequest.departure_time === opt.value ? "#6366f1" : "#64748b",
                        fontWeight:"700", fontSize:"11px", cursor:"pointer", textAlign:"center" as const, transition:"all 0.2s",
                      }}>
                      <div style={{ fontSize:"22px", marginBottom:"4px" }}>{opt.icon}</div>
                      {opt.label}
                    </button>
                  ))}
                </div>
                {newRequest.start_date && (
                  <div style={{ marginTop:"12px", padding:"14px 16px", borderRadius:"14px", background:"linear-gradient(135deg, #ede9fe, #ddd6fe)", border:"1px solid #c4b5fd" }}>
                    <p style={{ fontSize:"11px", color:"#7c3aed", fontWeight:"700", marginBottom:"8px" }}>📅 ملخص الإجازة</p>
                    <div style={{ display:"flex", flexDirection:"column" as const, gap:"5px", fontSize:"13px" }}>
                      <div style={{ display:"flex", justifyContent:"space-between" }}>
                        <span style={{ color:"#6d28d9" }}>تاريخ النزول:</span>
                        <span style={{ fontWeight:"800", color:"#4c1d95" }}>{formatDate(newRequest.start_date)}</span>
                      </div>
                      <div style={{ display:"flex", justifyContent:"space-between" }}>
                        <span style={{ color:"#6d28d9" }}>موعد النزول:</span>
                        <span style={{ fontWeight:"800", color:"#4c1d95" }}>{getDepartureLabel(newRequest.departure_time)}</span>
                      </div>
                      <div style={{ height:"1px", background:"#c4b5fd", margin:"4px 0" }} />
                      <div style={{ display:"flex", justifyContent:"space-between" }}>
                        <span style={{ color:"#6d28d9" }}>أول يوم إجازة فعلي:</span>
                        <span style={{ fontWeight:"900", color:"#4c1d95", fontSize:"14px" }}>{formatDate(getActualStartDate(newRequest.start_date, newRequest.departure_time))}</span>
                      </div>
                      {newRequest.days > 0 && (
                        <div style={{ display:"flex", justifyContent:"space-between" }}>
                          <span style={{ color:"#6d28d9" }}>تاريخ العودة:</span>
                          <span style={{ fontWeight:"900", color:"#059669", fontSize:"14px" }}>
                            {formatDate(getCalculatedDates(getActualStartDate(newRequest.start_date, newRequest.departure_time), newRequest.days).back)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <div>
                <label style={{ fontSize: "13px", fontWeight: "700", color: "#667eea", marginBottom: "8px", display: "block" }}>عدد الأيام</label>
                <input type="number" step="0.5" min="0.5" style={{ width: "100%", padding: "14px 16px", background: "rgba(102, 126, 234, 0.05)", border: "2px solid #e2e8f0", borderRadius: "16px", outline: "none", fontSize: "14px", fontWeight: "600", color: "#1e293b", transition: "all 0.3s" }} onFocus={(e) => { e.currentTarget.style.borderColor = "#667eea"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.08)"; }} onBlur={(e) => { e.currentTarget.style.borderColor = "#e2e8f0"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.05)"; }} value={newRequest.days} onChange={(e) => setNewRequest({...newRequest, days: Number(e.target.value)})} />
              </div>
              <div>
                <label style={{ fontSize: "13px", fontWeight: "700", color: "#667eea", marginBottom: "8px", display: "block" }}>ملاحظات</label>
                <textarea style={{ width: "100%", padding: "14px 16px", background: "rgba(102, 126, 234, 0.05)", border: "2px solid #e2e8f0", borderRadius: "16px", outline: "none", fontSize: "14px", fontWeight: "600", color: "#1e293b", transition: "all 0.3s", height: "96px", resize: "none", fontFamily: "inherit" }} placeholder="سبب الإجازة..." onFocus={(e) => { e.currentTarget.style.borderColor = "#667eea"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.08)"; }} onBlur={(e) => { e.currentTarget.style.borderColor = "#e2e8f0"; e.currentTarget.style.background = "rgba(102, 126, 234, 0.05)"; }} value={newRequest.notes} onChange={(e) => setNewRequest({...newRequest, notes: e.target.value})} />
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button onClick={submitVacationRequest} disabled={isSubmitting} style={{
                  flex: 1,
                  background: "linear-gradient(135deg, #667eea, #764ba2)",
                  color: "white",
                  border: "none",
                  padding: "16px 20px",
                  borderRadius: "16px",
                  fontWeight: "900",
                  fontSize: "16px",
                  cursor: isSubmitting ? "not-allowed" : "pointer",
                  opacity: isSubmitting ? 0.5 : 1,
                  transition: "all 0.3s ease",
                  boxShadow: "0 15px 35px rgba(102, 126, 234, 0.4)"
                }} onMouseEnter={(e) => !isSubmitting && (e.currentTarget.style.transform = "translateY(-2px)")} onMouseLeave={(e) => !isSubmitting && (e.currentTarget.style.transform = "translateY(0)")}>
                  {isSubmitting ? <Loader2 className="animate-spin mx-auto" /> : "إرسال الطلب"}
                </button>
                <button onClick={() => {
                    const myApproved = requests.filter(r => 
                      r.employee_id === currentUser.id && 
                      r.status === "approved" &&
                      !r.is_extension
                    );
                    if (myApproved.length === 0) {
                      alert("لا توجد إجازات مقبولة لطلب امتداد ❌");
                      return;
                    }
                    setShowExtensionModal(true);
                  }} style={{
                  background: "linear-gradient(135deg, #7c3aed, #a855f7)",
                  color: "white",
                  border: "none",
                  padding: "16px 20px",
                  borderRadius: "16px",
                  fontWeight: "900",
                  fontSize: "14px",
                  cursor: "pointer",
                  transition: "all 0.3s ease",
                  boxShadow: "0 10px 25px rgba(124, 58, 237, 0.35)",
                  whiteSpace: "nowrap"
                }} onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-2px)"; }} onMouseLeave={(e) => { e.currentTarget.style.transform = "translateY(0)"; }}>
                  🔗 امتداد
                </button>
              </div>
            </div>
          </section>


          <section style={{ animation: "fadeIn 1.2s ease" }}>
            <button type="button" onClick={() => setShowMyRequests(v => !v)} aria-expanded={showMyRequests}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", background: "white", border: "1px solid #eef0f6", borderRadius: "18px", padding: "16px 20px", marginBottom: "16px", cursor: "pointer", boxShadow: "0 10px 28px rgba(30, 41, 59, 0.06)", fontFamily: "inherit" }}>
              <span style={{ fontSize: "18px", fontWeight: 900, color: "#1e293b", display: "flex", alignItems: "center", gap: "10px" }}>
                <Clock className="text-amber-500" /> طلباتي
                <span style={{ background: "#eef2ff", color: "#4f46e5", borderRadius: "999px", padding: "2px 10px", fontSize: "12px", fontWeight: 900 }}>
                  {requests.filter(r => r.employee_id === currentUser.id).length}
                </span>
              </span>
              <span style={{ fontSize: "14px", color: "#64748b", transition: "transform 0.25s ease", transform: showMyRequests ? "rotate(180deg)" : "rotate(0deg)" }}>▼</span>
            </button>
            {showMyRequests && (<div>
            {requests.filter(r => r.employee_id === currentUser.id).map((req, idx) => {
              const vacType = vacationTypes.find(vt => vt.id === req.vacation_type_id);
              return (
                <div key={req.id} style={{
                  animation: `fadeIn 1.${3 + idx}s ease`,
                  background: "white",
                  padding: "20px",
                  borderRadius: "18px",
                  border: "1px solid #eef0f6",
                  boxShadow: "0 10px 28px rgba(30, 41, 59, 0.06)",
                  transition: "all 0.3s ease",
                  marginBottom: "14px"
                }} onMouseEnter={(e) => { e.currentTarget.style.boxShadow = "0 18px 40px rgba(99, 102, 241, 0.15)"; e.currentTarget.style.transform = "translateY(-3px)"; }} onMouseLeave={(e) => { e.currentTarget.style.boxShadow = "0 10px 28px rgba(30, 41, 59, 0.06)"; e.currentTarget.style.transform = "translateY(0)"; }}>
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <p className="font-bold text-slate-800">{formatDate(req.start_date)}</p>
                      <p className="text-xs text-slate-400">{req.days} يوم</p>
                      {req.departure_time && req.departure_time !== "actual" && (
                        <p className="text-xs text-purple-600 font-bold mt-1">
                          🛫 نزول {req.departure_time === "after_work" ? "بعد العمل" : "صباحاً"}
                          {req.departure_date ? ` (${formatDate(req.departure_date)})` : ""}
                        </p>
                      )}
                      {vacType && <span className="inline-block mt-2 px-2 py-1 rounded-full text-xs font-bold" style={{ backgroundColor: vacType.color+'20', color: vacType.color }}>{vacType.name}</span>}
                      <AttachChip reqId={req.id} empId={req.employee_id} empName={req.employee_name} typeId={req.vacation_type_id} />
                      {req.is_extension && (
                        <span className="inline-block mt-2 mr-1 px-2 py-1 rounded-full text-xs font-bold" style={{ background: "#ede9fe", color: "#7c3aed" }}>
                          🔗 امتداد
                        </span>
                      )}
                    </div>
                    <span className={`px-4 py-1.5 rounded-full text-xs font-black ${req.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : req.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                      {req.status === 'approved' ? '✓ مقبول' : req.status === 'rejected' ? '✗ مرفوض' : req.status === 'dept_approved' ? '◑ موافقة مبدئية' : '⏳ معلق'}
                    </span>
                  </div>
                  {req.admin_notes && (
                    <div className="mt-4 p-4 bg-blue-50 rounded-xl border border-blue-100">
                      <p className="text-xs text-blue-600 font-bold mb-1 flex items-center gap-1"><MessageSquare size={14} /> ملاحظات الإدارة:</p>
                      <p className="text-sm text-blue-900">{req.admin_notes}</p>
                    </div>
                  )}
                  {req.status === "pending" && (() => {
                    const created = new Date(req.created_at || Date.now());
                    const daysOld = Math.floor((Date.now() - created.getTime()) / 86400000);
                    return daysOld <= 3 ? (
                      <button onClick={() => { setEmpEditReq({...req}); setShowEditRequestModal(true); }}
                        style={{ marginTop:"10px", width:"100%", padding:"9px", background:"#f5f3ff", border:"1px solid #ddd6fe", borderRadius:"10px", color:"#7c3aed", cursor:"pointer", fontWeight:"700", fontSize:"12px" }}>
                        ✏️ تعديل الطلب (متبقي {3 - daysOld} يوم)
                      </button>
                    ) : null;
                  })()}
                  {req.status === "pending" && (
                    <button onClick={() => handleWithdrawRequest(req)}
                      style={{ marginTop:"8px", width:"100%", padding:"9px", background:"#fff1f2", border:"1px solid #fecdd3", borderRadius:"10px", color:"#dc2626", cursor:"pointer", fontWeight:"700", fontSize:"12px" }}>
                      ↩️ سحب الطلب
                    </button>
                  )}
                </div>
              );
            })}
            {requests.filter(r => r.employee_id === currentUser.id).length === 0 && (
              <div className="bg-white p-16 rounded-[2rem] text-center border border-dashed">
                <p className="text-slate-400 font-bold">لم تقدم أي طلبات بعد</p>
              </div>
            )}
            </div>)}
          </section>
        </div>
      </div>

      {/* Modal طلب امتداد إجازة */}
      {showExtensionModal && (() => {
        const myApproved = requests.filter(r => 
          r.employee_id === currentUser.id && 
          r.status === "approved" &&
          !r.is_extension
        );
        const selectedReq = requests.find(r => r.id === extensionForm.original_request_id);
        const vacType = selectedReq ? vacationTypes.find(vt => vt.id === selectedReq.vacation_type_id) : null;

        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0, 0, 0, 0.65)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", zIndex: 9999 }} onClick={() => setShowExtensionModal(false)}>
            <div style={{ background: "white", borderRadius: "24px", width: "100%", maxWidth: "460px", padding: "24px", boxShadow: "0 32px 80px rgba(0, 0, 0, 0.3)" }} dir="rtl" onClick={e => e.stopPropagation()}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
                <h3 style={{ margin: 0, fontWeight: "900", fontSize: "17px" }}>🔗 طلب امتداد إجازة</h3>
                <button onClick={() => setShowExtensionModal(false)} style={{ border: "1px solid #e2e8f0", borderRadius: "8px", padding: "6px 12px", cursor: "pointer", background: "white", fontSize: "16px", fontWeight: "700" }}>✕</button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {/* اختيار الإجازة الأصلية */}
                <div>
                  <label style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", marginBottom: "5px" }}>الإجازة الأصلية *</label>
                  <select 
                    style={{ width: "100%", padding: "11px 14px", border: "1px solid #e2e8f0", borderRadius: "12px", outline: "none", boxSizing: "border-box", fontSize: "13px", background: "white", direction: "rtl" }}
                    value={extensionForm.original_request_id}
                    onChange={e => setExtensionForm({...extensionForm, original_request_id: e.target.value})}
                  >
                    <option value="">اختر الإجازة...</option>
                    {myApproved.map(req => {
                      const vt = vacationTypes.find(v => v.id === req.vacation_type_id);
                      const { end } = getCalculatedDates(req.start_date, req.days);
                      return (
                        <option key={req.id} value={req.id}>
                          {formatDate(req.start_date)} إلى {formatDate(end)} ({req.days} يوم) - {vt?.name || ""}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* تفاصيل الإجازة المختارة */}
                {selectedReq && (
                  <div style={{ background: "#f8fafc", borderRadius: "12px", padding: "12px 14px", border: "1px solid #e2e8f0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
                      <span style={{ fontSize: "11px", color: "#94a3b8" }}>النوع</span>
                      <span style={{ fontSize: "12px", fontWeight: "700", color: vacType?.color || "#374151" }}>{vacType?.name || "-"}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: "11px", color: "#94a3b8" }}>الأيام الأصلية</span>
                      <span style={{ fontSize: "12px", fontWeight: "700" }}>{selectedReq.days} يوم</span>
                    </div>
                  </div>
                )}

                {/* عدد الأيام الإضافية */}
                <div>
                  <label style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", marginBottom: "5px" }}>عدد الأيام الإضافية *</label>
                  <input 
                    type="number" 
                    step="0.5" 
                    min="0.5" 
                    style={{ width: "100%", padding: "11px 14px", border: "1px solid #e2e8f0", borderRadius: "12px", outline: "none", boxSizing: "border-box", fontSize: "13px", background: "white", direction: "rtl" }}
                    value={extensionForm.additional_days}
                    onChange={e => setExtensionForm({...extensionForm, additional_days: Number(e.target.value)})}
                  />
                </div>

                {/* ملاحظات */}
                <div>
                  <label style={{ fontSize: "12px", color: "#64748b", fontWeight: "700", display: "block", marginBottom: "5px" }}>ملاحظات الامتداد</label>
                  <textarea 
                    style={{ width: "100%", padding: "11px 14px", border: "1px solid #e2e8f0", borderRadius: "12px", outline: "none", boxSizing: "border-box", fontSize: "13px", background: "white", resize: "none", direction: "rtl" }}
                    rows={2}
                    value={extensionForm.notes}
                    onChange={e => setExtensionForm({...extensionForm, notes: e.target.value})}
                    placeholder="سبب الامتداد..."
                  />
                </div>

                {/* عرض الإجمالي */}
                {selectedReq && (
                  <div style={{ background: "#eef2ff", borderRadius: "10px", padding: "10px 14px", fontSize: "13px", color: "#4f46e5", fontWeight: "700" }}>
                    الإجمالي بعد الامتداد: {Number(selectedReq.days) + Number(extensionForm.additional_days)} يوم
                  </div>
                )}

                <button 
                  onClick={submitExtensionRequest} 
                  disabled={isSubmitting}
                  style={{ padding: "13px", background: "linear-gradient(135deg, #7c3aed, #a855f7)", color: "white", border: "none", borderRadius: "12px", fontWeight: "900", cursor: "pointer", fontSize: "14px", opacity: isSubmitting ? 0.7 : 1 }}
                >
                  {isSubmitting ? "جاري الإرسال..." : "📤 إرسال طلب الامتداد"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal تعديل طلب الموظف */}
      {showEditRequestModal && empEditReq && (
        <EmpEditModal
          req={empEditReq}
          vacationTypes={vacationTypes}
          onClose={() => { setShowEditRequestModal(false); setEmpEditReq(null); }}
          onChange={(updated: any) => setEmpEditReq(updated)}
          onSave={handleEmpEditRequest}
        />
      )}

      {/* Modal تغيير PIN */}
      {showChangePinModal && (
        <div style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"rgba(0, 0, 0, 0.65)", backdropFilter:"blur(6px)", display:"flex", alignItems:"center", justifyContent:"center", padding:"16px", zIndex:9999 }} dir="rtl">
          <div style={{ background:"white", borderRadius:"24px", width:"100%", maxWidth:"400px", padding:"32px", boxShadow:"0 32px 80px rgba(0, 0, 0, 0.3)" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"24px" }}>
              <h3 style={{ margin:0, fontSize:"20px", fontWeight:"900", color:"#1e293b" }}>🔑 تغيير PIN</h3>
              <button onClick={() => setShowChangePinModal(false)} style={{ border:"1px solid #e2e8f0", borderRadius:"8px", padding:"6px 12px", cursor:"pointer", background:"white", fontSize:"16px", fontWeight:"700" }}>✕</button>
            </div>
            {[
              { label:"PIN الحالي", key:"oldPin" },
              { label:"PIN الجديد", key:"newPin" },
              { label:"تأكيد PIN الجديد", key:"confirmPin" }
            ].map(field => (
              <div key={field.key} style={{ marginBottom:"16px" }}>
                <label style={{ fontSize:"12px", color:"#64748b", fontWeight:"700", display:"block", marginBottom:"6px" }}>{field.label}</label>
                <input
                  type="password" inputMode="numeric" maxLength={4}
                  style={{ width:"100%", border:"1px solid #e2e8f0", borderRadius:"10px", padding:"12px 14px", fontSize:"18px", letterSpacing:"8px", textAlign:"center", boxSizing:"border-box", fontFamily:"monospace" }}
                  placeholder="• • • •"
                  value={(changePinForm as any)[field.key]}
                  onChange={(e) => setChangePinForm(prev => ({ ...prev, [field.key]: e.target.value.replace(/\D/g,"").slice(0,4) }))}
                />
              </div>
            ))}
            <button onClick={handleChangePin} disabled={changePinLoading} style={{ width:"100%", padding:"14px", background:"linear-gradient(135deg, #7c3aed, #6d28d9)", color:"white", border:"none", borderRadius:"12px", fontWeight:"900", cursor:"pointer", fontSize:"15px", marginTop:"8px" }}>
              {changePinLoading ? "جاري الحفظ..." : "حفظ PIN الجديد"}
            </button>
          </div>
        </div>
      )}
      <SuccessToast visible={successToast.visible} message={successToast.message} onClose={() => setSuccessToast(s => ({ ...s, visible:false }))} />
      </>
    );
  }

  return null;

};

// ============================================================================
export default VacationManagementSystem;

// ================================================================
// 🏢 مكوّن مديرو الأقسام — للـ Owner فقط
// ================================================================
const ManagersTab = ({ departments, branches, supabase, logAction, currentUser }: {
  departments: any[]; branches: any[]; supabase: any; logAction: Function; currentUser: any;
}) => {
  const [managers, setManagers]   = useState<any[]>([]);
  const [loading, setLoading]     = useState(true);
  const [showForm, setShowForm]   = useState(false);
  const [editingMgr, setEditingMgr] = useState<any>(null);
  const [saving, setSaving]       = useState(false);
  // selectedDeptIds: array of selected department ids (strings)
  const [form, setForm]           = useState({ name:"", email:"", password:"", branch_id:"" });
  const [selectedDeptIds, setSelectedDeptIds] = useState<string[]>([]);

  // Helper: parse department_ids field (stored as JSON array string or null)
  const parseDeptIds = (m: any): string[] => {
    if (m.department_ids) {
      try {
        const parsed = typeof m.department_ids === "string"
          ? JSON.parse(m.department_ids)
          : m.department_ids;
        if (Array.isArray(parsed)) return parsed.map(String);
      } catch {}
    }
    // fallback: use single department_id
    if (m.department_id) return [String(m.department_id)];
    return [];
  };

  const fetchManagers = async () => {
    if (managers.length === 0) setLoading(true);
    const { data } = await supabase.from("department_managers").select("*, departments(name)").order("name");
    if (data) setManagers(data);
    setLoading(false);
  };
  useEffect(() => { fetchManagers(); }, []);

  const openAdd = () => {
    setEditingMgr(null);
    setForm({ name:"", email:"", password:"", branch_id:"" });
    setSelectedDeptIds([]);
    setShowForm(true);
  };

  const openEdit = (m: any) => {
    setEditingMgr(m);
    setForm({ name:m.name, email:m.email, password:m.password, branch_id:m.branch_id || "" });
    setSelectedDeptIds(parseDeptIds(m));
    setShowForm(true);
  };

  const toggleDept = (id: string) => {
    setSelectedDeptIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const save = async () => {
    if (!form.name || !form.email || !form.password) return alert("الاسم والبريد وكلمة المرور مطلوبة");
    if (selectedDeptIds.length === 0) return alert("اختر قسماً واحداً على الأقل");
    setSaving(true);

    // primary department_id = first selected, department_ids = full array as JSON
    const primaryDeptId = selectedDeptIds[0];
    const deptIdsJson = JSON.stringify(selectedDeptIds);

    const payload = {
      ...form,
      department_id: primaryDeptId,
      department_ids: deptIdsJson,
      branch_id: form.branch_id || null,
    };

    if (editingMgr) {
      const { error } = await supabase.from("department_managers").update(payload).eq("id", editingMgr.id);
      if (error) { alert("خطأ في التحديث: " + error.message); setSaving(false); return; }
    } else {
      const { error } = await supabase.from("department_managers").insert([payload]);
      if (error) { alert("خطأ: " + error.message); setSaving(false); return; }
    }
    await logAction(editingMgr ? "update" : "create", "department_managers", editingMgr?.id ?? null);
    setSaving(false); setShowForm(false); setEditingMgr(null);
    setForm({ name:"", email:"", password:"", branch_id:"" });
    setSelectedDeptIds([]);
    fetchManagers();
  };

  const del = async (m: any) => {
    if (!window.confirm(`حذف مدير القسم "${m.name}"؟`)) return;
    await supabase.from("department_managers").delete().eq("id", m.id);
    await logAction("delete", "department_managers", m.id);
    fetchManagers();
  };

  // Get department names for a manager
  const getMgrDeptNames = (m: any): string => {
    const ids = parseDeptIds(m);
    if (ids.length === 0) return "—";
    return ids.map(id => departments.find(d => String(d.id) === String(id))?.name || id).join(" • ");
  };

  return (
    <div dir="rtl" className="space-y-6">
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <div>
          <h2 style={{ fontSize:"24px", fontWeight:"900", margin:0 }}>🏢 مديرو الأقسام</h2>
          <p style={{ color:"#64748b", fontSize:"13px", marginTop:"4px" }}>يدخلون بالإيميل + كلمة السر ويرون أقسامهم فقط. موافقتهم أولى ثم تنتظر موافقتك النهائية.</p>
        </div>
        <button onClick={openAdd} style={{ background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"14px", padding:"12px 22px", fontWeight:"800", fontSize:"14px", cursor:"pointer" }}>+ إضافة مدير قسم</button>
      </div>

      {/* بطاقة الشرح */}
      <div style={{ background:"linear-gradient(135deg, #ede9fe, #ddd6fe)", borderRadius:"16px", padding:"16px 20px", display:"flex", gap:"16px", alignItems:"center" }}>
        <div style={{ fontSize:"36px" }}>🔄</div>
        <div style={{ fontSize:"13px", color:"#4c1d95", lineHeight:"1.8" }}>
          <strong>سير العمل (Double Approval):</strong><br/>
          موظف يقدم طلب → <strong>مدير القسم يوافق مبدئياً</strong> → <strong>أنت توافق نهائياً</strong> → يُخصم الرصيد ويُرسل الإشعار
        </div>
      </div>

      {loading ? <div style={{ textAlign:"center", padding:"60px", color:"#94a3b8" }}>جاري التحميل...</div> : (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:"16px" }}>
          {managers.map(m => {
            const deptNames = getMgrDeptNames(m);
            const deptIds = parseDeptIds(m);
            return (
              <div key={m.id} style={{ background:"white", borderRadius:"20px", padding:"24px", border:"1px solid #e2e8f0" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:"16px" }}>
                  <div style={{ display:"flex", gap:"12px", alignItems:"center" }}>
                    <div style={{ width:"46px", height:"46px", borderRadius:"14px", background:"linear-gradient(135deg, #ede9fe, #ddd6fe)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"22px" }}>🏢</div>
                    <div>
                      <div style={{ fontWeight:"800", fontSize:"15px" }}>{m.name}</div>
                      <div style={{ fontSize:"11px", color:"#6366f1", fontWeight:"700", maxWidth:"160px", lineHeight:"1.5" }}>{deptNames}</div><div style={{ fontSize:"10px", color:"#64748b", marginTop:"3px" }}>📍 {branches.find((b:any) => String(b.id) === String(m.branch_id))?.name || "بدون فرع"}</div>
                    </div>
                  </div>
                  <div style={{ display:"flex", gap:"6px" }}>
                    <button onClick={() => openEdit(m)} style={{ padding:"7px", background:"#eff6ff", border:"none", borderRadius:"8px", cursor:"pointer" }}>✏️</button>
                    <button onClick={() => del(m)}       style={{ padding:"7px", background:"#fff1f2", border:"none", borderRadius:"8px", cursor:"pointer" }}>🗑️</button>
                  </div>
                </div>
                <div style={{ background:"#f8fafc", borderRadius:"12px", padding:"12px 14px", fontSize:"13px" }}>
                  <div style={{ marginBottom:"6px" }}>📧 {m.email}</div>
                  <div style={{ color:"#94a3b8" }}>🔑 {"•".repeat(m.password?.length || 6)}</div>
                </div>
                {/* عرض الأقسام كـ tags */}
                {deptIds.length > 1 && (
                  <div style={{ marginTop:"10px", display:"flex", flexWrap:"wrap", gap:"6px" }}>
                    {deptIds.map(id => {
                      const dName = departments.find(d => String(d.id) === String(id))?.name;
                      return dName ? (
                        <span key={id} style={{ background:"#ede9fe", color:"#6d28d9", borderRadius:"8px", padding:"3px 10px", fontSize:"11px", fontWeight:"700" }}>
                          🏷️ {dName}
                        </span>
                      ) : null;
                    })}
                  </div>
                )}
                <div style={{ marginTop:"10px", background:"#f0fdf4", borderRadius:"10px", padding:"8px 12px", fontSize:"12px", color:"#16a34a", fontWeight:"700" }}>
                  ✅ صلاحية: موافقة مبدئية على طلبات {deptIds.length > 1 ? `${deptIds.length} أقسام` : "قسمه"}
                </div>
              </div>
            );
          })}
          {managers.length === 0 && (
            <div style={{ gridColumn:"1/-1", padding:"60px", textAlign:"center", background:"white", borderRadius:"20px", border:"2px dashed #e2e8f0" }}>
              <div style={{ fontSize:"48px", marginBottom:"12px" }}>🏢</div>
              <p style={{ color:"#94a3b8", fontWeight:"700" }}>لم تضف مديري أقسام بعد</p>
            </div>
          )}
        </div>
      )}

      {/* فورم الإضافة / التعديل */}
      {showForm && (
        <div style={{ position:"fixed", inset:0, background:"rgba(15, 23, 42, 0.6)", backdropFilter:"blur(8px)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:"20px" }} onClick={() => setShowForm(false)}>
          <div style={{ background:"white", borderRadius:"28px", padding:"40px", width:"100%", maxWidth:"500px", direction:"rtl", maxHeight:"90vh", overflowY:"auto" }} onClick={e => e.stopPropagation()}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"28px" }}>
              <h3 style={{ margin:0, fontSize:"20px", fontWeight:"900" }}>{editingMgr ? "تعديل مدير قسم" : "إضافة مدير قسم جديد"}</h3>
              <button onClick={() => setShowForm(false)} style={{ background:"#f1f5f9", border:"none", borderRadius:"10px", padding:"8px 14px", cursor:"pointer", fontSize:"16px" }}>✕</button>
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
              {[
                { label:"الاسم الكامل *", key:"name", type:"text", ph:"مثال: أحمد محمد" },
                { label:"البريد الإلكتروني *", key:"email", type:"email", ph:"manager@company.com" },
                { label:"كلمة المرور *", key:"password", type:"text", ph:"اختر كلمة مرور قوية" },
              ].map(f => (
                <div key={f.key}>
                  <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>{f.label}</label>
                  <input type={f.type} placeholder={f.ph} value={(form as any)[f.key]} onChange={e => setForm({...form, [f.key]: e.target.value})}
                    style={{ width:"100%", padding:"12px 16px", border:"1.5px solid #e2e8f0", borderRadius:"14px", fontSize:"14px", outline:"none", boxSizing:"border-box" as const, fontFamily:"inherit" }} />
                </div>
              ))}

              {/* اختيار الأقسام - متعدد */}
              <div>
                <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"8px" }}>
                  الأقسام المسؤول عنها * <span style={{ color:"#a78bfa", fontWeight:"600" }}>(يمكن اختيار أكثر من قسم)</span>
                </label>
                <div style={{ border:"1.5px solid #e2e8f0", borderRadius:"14px", padding:"10px", maxHeight:"200px", overflowY:"auto", display:"flex", flexDirection:"column", gap:"6px" }}>
                  {branches.length > 0 && <div style={{ marginBottom:"12px" }}><label style={{ display:"block", fontSize:"12px", fontWeight:"700", color:"#64748b", marginBottom:"6px" }}>الفرع / موقع العمل</label><select value={form.branch_id} onChange={e => setForm({...form, branch_id:e.target.value})} style={{ width:"100%", padding:"11px", border:"1px solid #e2e8f0", borderRadius:"12px", fontFamily:"inherit" }}><option value="">بدون فرع محدد</option>{branches.filter((b:any) => b.is_active !== false).map((b:any) => <option key={b.id} value={b.id}>{b.name}{b.code ? ` — ${b.code}` : ""}</option>)}</select></div>}
                {departments.length === 0 && (
                    <div style={{ color:"#94a3b8", fontSize:"13px", padding:"8px" }}>لا توجد أقسام</div>
                  )}
                  {departments.map(d => {
                    const isChecked = selectedDeptIds.includes(String(d.id));
                    return (
                      <label key={d.id} style={{
                        display:"flex", alignItems:"center", gap:"10px", padding:"10px 12px",
                        borderRadius:"10px", cursor:"pointer", userSelect:"none",
                        background: isChecked ? "linear-gradient(135deg,#ede9fe,#ddd6fe)" : "#f8fafc",
                        border: isChecked ? "1.5px solid #a78bfa" : "1.5px solid transparent",
                        transition:"all 0.15s"
                      }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleDept(String(d.id))}
                          style={{ width:"16px", height:"16px", accentColor:"#7c3aed", cursor:"pointer", flexShrink:0 }}
                        />
                        <span style={{ fontSize:"13px", fontWeight: isChecked ? "700" : "500", color: isChecked ? "#5b21b6" : "#374151" }}>
                          {isChecked ? "🏢" : "○"} {d.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {selectedDeptIds.length > 0 && (
                  <div style={{ marginTop:"8px", display:"flex", flexWrap:"wrap", gap:"6px" }}>
                    {selectedDeptIds.map(id => {
                      const dName = departments.find(d => String(d.id) === String(id))?.name;
                      return dName ? (
                        <span key={id} style={{ background:"#7c3aed", color:"white", borderRadius:"8px", padding:"3px 10px", fontSize:"11px", fontWeight:"700", display:"flex", alignItems:"center", gap:"4px" }}>
                          {dName}
                          <span onClick={() => toggleDept(id)} style={{ cursor:"pointer", opacity:0.8, marginRight:"2px" }}>✕</span>
                        </span>
                      ) : null;
                    })}
                  </div>
                )}
              </div>

              <div style={{ background:"#fef3c7", borderRadius:"12px", padding:"12px", fontSize:"12px", color:"#92400e", fontWeight:"700" }}>
                ⚠️ احتفظ بكلمة المرور بشكل آمن
              </div>
              <button onClick={save} disabled={saving} style={{ width:"100%", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"14px", padding:"14px", fontWeight:"900", fontSize:"15px", cursor:"pointer", opacity: saving ? 0.6 : 1, fontFamily:"inherit" }}>
                {saving ? "جاري الحفظ..." : editingMgr ? "💾 تحديث" : "✅ إضافة"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ⚙️ مكوّن الادمن — للـ Owner فقط
const AdminsTab = ({ supabase, logAction, currentUser }: {
  supabase: any; logAction: Function; currentUser: any;
}) => {
  const [admins, setAdmins]     = useState<any[]>([]);
  const [loading, setLoading]   = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<any>(null);
  const [saving, setSaving]     = useState(false);
    const [form, setForm]         = useState({ name:"", email:"", password:"" });
  const [permissionRows, setPermissionRows] = useState<any[]>([]);
  const [expandedPermissionAdmin, setExpandedPermissionAdmin] = useState<string | null>(null);
  const permissionOptions = [
    { key:"dashboard", label:"الرئيسية" }, { key:"employees", label:"الموظفون" }, { key:"requests", label:"الطلبات" },
    { key:"active_vacations", label:"الإجازات الفعلية" }, { key:"reports", label:"التقارير" }, { key:"calendar", label:"التقويم" },
    { key:"departments", label:"الأقسام" }, { key:"history", label:"السجل" },
  ];
  const permissionActions = ["can_view", "can_create", "can_edit", "can_approve", "can_delete", "can_export"];
  const permissionActionLabels: Record<string, string> = { can_view:"عرض", can_create:"إضافة", can_edit:"تعديل", can_approve:"موافقة", can_delete:"حذف", can_export:"تصدير" };
  const fetch = async () => {
    if (admins.length === 0) setLoading(true);
    const { data } = await supabase.from("users").select("id, name, email, role").eq("role", "admin").order("name");
    if (data) {
      setAdmins(data);
      const { data: permissions } = await supabase.from("user_permissions").select("*").in("user_id", data.map((admin: any) => admin.id));
      setPermissionRows(permissions || []);
    }
    setLoading(false);
  };
  useEffect(() => { fetch(); }, []);

  const openAdd = () => { setEditingAdmin(null); setForm({ name:"", email:"", password:"" }); setShowForm(true); };
  const openEdit = (a: any) => { setEditingAdmin(a); setForm({ name:a.name, email:a.email, password:"" }); setShowForm(true); };

  const save = async () => {
    if (!form.name || !form.email) return alert("الاسم والبريد الإلكتروني مطلوبان");
    if (!editingAdmin && !form.password) return alert("كلمة المرور مطلوبة عند إضافة ادمن جديد");
    setSaving(true);
    if (editingAdmin) {
      const update: { name: string; email: string; password?: string } = { name: form.name, email: form.email };
      if (form.password) {
        update.password = form.password; // السيرفر بيعمل bcrypt
      }
      const { error: updateError } = await supabase.from("users").update(update).eq("id", editingAdmin.id);
      if (updateError) { alert("خطأ في التحديث: " + updateError.message); setSaving(false); return; }
      if (form.password) {
        await logAction("password_change", "users", editingAdmin.id, null, { admin_name: editingAdmin.name, changed_by: currentUser?.name || "غير معروف", description: `تم تغيير كلمة مرور الادمن "${editingAdmin.name}"` });
      }
    } else {
      const hashedPassword = form.password; // السيرفر بيعمل bcrypt
      const { error } = await supabase.from("users").insert([{ name: form.name, email: form.email, password: hashedPassword, role: "admin" }]);
      if (error) { alert("خطأ: " + error.message); setSaving(false); return; }
    }
    await logAction(editingAdmin ? "update" : "create", "users", editingAdmin?.id ?? null, { role: "admin" });
    setSaving(false); setShowForm(false); setEditingAdmin(null);
    setForm({ name:"", email:"", password:"" });
    fetch();
  };

  const del = async (a: any) => {
    if (!window.confirm(`حذف الادمن "${a.name}"؟`)) return;
    await supabase.from("users").delete().eq("id", a.id);
    await logAction("delete", "users", a.id, { role: "admin" });
    fetch();
  };
  const getPermissionValue = (userId: string, permissionKey: string, action: string) => {
    const row = permissionRows.find(item => String(item.user_id) === String(userId) && item.permission_key === permissionKey);
    return row ? Boolean(row[action]) : true;
  };
  const togglePermission = async (admin: any, permissionKey: string, action: string) => {
    const currentValue = getPermissionValue(admin.id, permissionKey, action);
    const existing = permissionRows.find(item => String(item.user_id) === String(admin.id) && item.permission_key === permissionKey) || {};
    const payload: any = { user_id: admin.id, permission_key: permissionKey, can_view: true, can_create: false, can_edit: false, can_approve: false, can_delete: false, can_export: false, ...existing, [action]: !currentValue };
    const { error } = await supabase.from("user_permissions").upsert(payload, { onConflict:"user_id,permission_key" });
    if (error) return alert("تعذر حفظ الصلاحية: " + error.message);
    setPermissionRows(prev => [...prev.filter(item => !(String(item.user_id) === String(admin.id) && item.permission_key === permissionKey)), payload]);
    await logAction("permission_update", "user_permissions", admin.id, existing, payload);
  };

  return (
    <div dir="rtl" className="space-y-6">
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <div>
          <h2 style={{ fontSize:"24px", fontWeight:"900", margin:0 }}>⚙️ الادمن</h2>
          <p style={{ color:"#64748b", fontSize:"13px", marginTop:"4px" }}>لهم نفس صلاحيات المالك كاملة. يمكنهم إدارة الموظفين والأقسام والمديرين.</p>
        </div>
        <button onClick={openAdd} style={{ background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"14px", padding:"12px 22px", fontWeight:"800", fontSize:"14px", cursor:"pointer" }}>+ إضافة ادمن</button>
      </div>

      {/* بطاقة الشرح */}
      <div style={{ background:"linear-gradient(135deg, #f0fdf4, #dcfce7)", borderRadius:"16px", padding:"16px 20px", display:"flex", gap:"16px", alignItems:"center" }}>
        <div style={{ fontSize:"36px" }}>⚙️</div>
        <div style={{ fontSize:"13px", color:"#166534", lineHeight:"1.8" }}>
          <strong>الادمن:</strong><br/>
          لهم صلاحيات المالك الكاملة في إدارة النظام. يمكنهم إضافة/تعديل/حذف الموظفين والأقسام والمديرين والإجازات.
        </div>
      </div>

      {loading ? <div style={{ textAlign:"center", padding:"60px", color:"#94a3b8" }}>جاري التحميل...</div> : (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:"16px" }}>
          {admins.map(a => (
            <div key={a.id} style={{ background:"white", borderRadius:"20px", padding:"24px", border:"1px solid #e2e8f0" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:"16px" }}>
                <div style={{ display:"flex", gap:"12px", alignItems:"center" }}>
                  <div style={{ width:"46px", height:"46px", borderRadius:"14px", background:"linear-gradient(135deg, #f0fdf4, #dcfce7)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"22px" }}>⚙️</div>
                  <div>
                    <div style={{ fontWeight:"800", fontSize:"15px" }}>{a.name}</div>
                    <div style={{ fontSize:"12px", color:"#16a34a", fontWeight:"700" }}>ادمن النظام</div>
                  </div>
                </div>
                <div style={{ display:"flex", gap:"6px" }}>
                  <button onClick={() => openEdit(a)} style={{ padding:"7px", background:"#eff6ff", border:"none", borderRadius:"8px", cursor:"pointer" }}>✏️</button>
                  <button onClick={() => del(a)}       style={{ padding:"7px", background:"#fff1f2", border:"none", borderRadius:"8px", cursor:"pointer" }}>🗑️</button>
                </div>
              </div>
              <div style={{ background:"#f8fafc", borderRadius:"12px", padding:"12px 14px", fontSize:"13px" }}>
                <div>📧 {a.email}</div>
              </div>
              <div style={{ marginTop:"10px", background:"#f0fdf4", borderRadius:"10px", padding:"8px 12px", fontSize:"12px", color:"#16a34a", fontWeight:"700" }}>
                ✅ الصلاحيات الأساسية مفعلة
              </div>
              <button onClick={() => setExpandedPermissionAdmin(expandedPermissionAdmin === String(a.id) ? null : String(a.id))} style={{ width:"100%", marginTop:"10px", border:"1px solid #c7d2fe", background:"#eef2ff", color:"#4338ca", borderRadius:"10px", padding:"9px", fontWeight:"800", cursor:"pointer", fontFamily:"inherit" }}>
                {expandedPermissionAdmin === String(a.id) ? "إخفاء الصلاحيات" : "تخصيص الصلاحيات"}
              </button>
              {expandedPermissionAdmin === String(a.id) && <div style={{ marginTop:"10px", background:"#f8fafc", borderRadius:"12px", padding:"10px", overflowX:"auto" }}>
                <div style={{ display:"grid", gridTemplateColumns:"120px repeat(6,minmax(42px,1fr))", gap:"5px", alignItems:"center", minWidth:"440px" }}>
                  <strong style={{ fontSize:"10px", color:"#64748b" }}>القسم</strong>
                  {permissionActions.map(action => <strong key={action} style={{ fontSize:"9px", color:"#64748b", textAlign:"center" }}>{permissionActionLabels[action]}</strong>)}
                  {permissionOptions.map(option => <React.Fragment key={option.key}>
                    <span style={{ fontSize:"11px", fontWeight:"800", color:"#334155" }}>{option.label}</span>
                    {permissionActions.map(action => <input key={`${option.key}-${action}`} type="checkbox" checked={getPermissionValue(a.id, option.key, action)} onChange={() => togglePermission(a, option.key, action)} style={{ width:"16px", height:"16px", margin:"auto", accentColor:"#4f46e5", cursor:"pointer" }} />)}
                  </React.Fragment>)}
                </div>
              </div>}
            </div>
          ))}
          {admins.length === 0 && (
            <div style={{ gridColumn:"1/-1", padding:"60px", textAlign:"center", background:"white", borderRadius:"20px", border:"2px dashed #e2e8f0" }}>
              <div style={{ fontSize:"48px", marginBottom:"12px" }}>⚙️</div>
              <p style={{ color:"#94a3b8", fontWeight:"700" }}>لم تضف ادمن بعد</p>
            </div>
          )}
        </div>
      )}

      {/* فورم الإضافة / التعديل */}
      {showForm && (
        <div style={{ position:"fixed", inset:0, background:"rgba(15, 23, 42, 0.6)", backdropFilter:"blur(8px)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:"20px" }} onClick={() => setShowForm(false)}>
          <div style={{ background:"white", borderRadius:"28px", padding:"40px", width:"100%", maxWidth:"460px", direction:"rtl" }} onClick={e => e.stopPropagation()}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"28px" }}>
              <h3 style={{ margin:0, fontSize:"20px", fontWeight:"900" }}>{editingAdmin ? "تعديل ادمن" : "إضافة ادمن جديد"}</h3>
              <button onClick={() => setShowForm(false)} style={{ background:"#f1f5f9", border:"none", borderRadius:"10px", padding:"8px 14px", cursor:"pointer", fontSize:"16px" }}>✕</button>
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:"14px" }}>
              {[
                { label:"الاسم الكامل *", key:"name", type:"text", ph:"مثال: أحمد محمد" },
                { label:"البريد الإلكتروني *", key:"email", type:"email", ph:"admin@company.com" },
              ].map(f => (
                <div key={f.key}>
                  <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>{f.label}</label>
                  <input type={f.type} placeholder={f.ph} value={(form as any)[f.key]} onChange={e => setForm({...form, [f.key]: e.target.value})}
                    style={{ width:"100%", padding:"12px 16px", border:"1.5px solid #e2e8f0", borderRadius:"14px", fontSize:"14px", outline:"none", boxSizing:"border-box" as const, fontFamily:"inherit" }} />
                </div>
              ))}
              <div>
                <label style={{ fontSize:"12px", fontWeight:"700", color:"#64748b", display:"block", marginBottom:"6px" }}>
                  {editingAdmin ? "كلمة المرور (اتركها فارغة للإبقاء على الحالية)" : "كلمة المرور *"}
                </label>
                <input type="password" placeholder={editingAdmin ? "اتركها فارغة إذا لا تريد تغييرها" : "اختر كلمة مرور قوية"} value={form.password} onChange={e => setForm({...form, password: e.target.value})}
                  style={{ width:"100%", padding:"12px 16px", border:"1.5px solid #e2e8f0", borderRadius:"14px", fontSize:"14px", outline:"none", boxSizing:"border-box" as const, fontFamily:"inherit" }} />
              </div>
              <div style={{ background:"#fef3c7", borderRadius:"12px", padding:"12px", fontSize:"12px", color:"#92400e", fontWeight:"700" }}>
                ⚠️ احتفظ بكلمة المرور بشكل آمن - يمكنهم إدارة كل شيء في النظام
              </div>
              <button onClick={save} disabled={saving} style={{ width:"100%", background:"linear-gradient(135deg, #4f46e5, #7c3aed)", color:"white", border:"none", borderRadius:"14px", padding:"14px", fontWeight:"900", fontSize:"15px", cursor:"pointer", opacity: saving ? 0.6 : 1, fontFamily:"inherit" }}>
                {saving ? "جاري الحفظ..." : editingAdmin ? "💾 تحديث" : "✅ إضافة"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


