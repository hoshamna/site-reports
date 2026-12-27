// ---- collections: cache + realtime (sites = sites + site_fin) ----
const FIN = [
  "total",
  "payments",
  "purchases",
  "labor",
  "otherCosts",
  "quotes",
  "quoteNo",
  "schedule",
  "scopes",
  "extras",
  "retPct",
  "maintMonths",
  "handoverDate",
  "ipcs",
  "dueSeen",
  "purMap",
];
const tables = {};
/* Every row of a table, page after page (Dec 2026 review): the server answers at most 1000 rows to one request and does
   not say when there are more, so a single request would silently drop rows past the thousandth (wrong balances). Pages
   are taken in id order with the total counted on the first, until all are in. */
const PAGE = 1000;
async function selectAll(tbl) {
  const all = [];
  let total = null;
  for (let from = 0; from < 200000; ) {
    const { data, error, count } = await sb
      .from(tbl)
      .select("id,data", from === 0 ? { count: "exact" } : undefined)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    if (from === 0 && typeof count === "number") total = count;
    const rows = data || [];
    all.push(...rows);
    from += rows.length;
    if (!rows.length || (total !== null ? all.length >= total : rows.length < PAGE)) break;
  }
  return { data: all, error: null };
}
function table(name) {
  if (tables[name]) return tables[name];
  const t = { rows: new Map(), subs: new Set(), docSubs: new Set(), loaded: null, chan: null, pub: new Map(), fin: new Map() };
  const snap = () => {
    const docs = [...t.rows.entries()].map(([id, d]) => ({ id, exists: true, data: () => freeze(d) }));
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: {} };
  };
  t.emit = () => {
    const sn = snap();
    t.subs.forEach((f) => {
      try {
        f.next(sn);
      } catch (e) {}
    });
    t.docSubs.forEach((f) => {
      try {
        f();
      } catch (e) {}
    });
  };
  t.merge = (id) => {
    const p = t.pub.get(id);
    if (!p) {
      t.rows.delete(id);
      return;
    }
    t.rows.set(id, { ...p, ...(t.fin.get(id) || {}) });
  };
  t.load = () => {
    if (!A.session) {
      t.rows.clear();
      t.pub.clear();
      t.fin.clear();
      t.finOk = false;
      t.emit();
      return Promise.resolve();
    }
    if (!A.meReady) return Promise.resolve();
    if (!t.loaded) {
      const gen = (t.gen = (t.gen || 0) + 1),
        adm = isAdmin();
      if (name === "sites")
        t.loaded = Promise.all([selectAll("sites"), adm ? selectAll("site_fin") : Promise.resolve({ data: [] })]).then(([a, b]) => {
          if (a.error) throw err(a.error);
          if (b.error) throw err(b.error);
          if (gen !== t.gen) return;
          t.finOk = adm;
          t.pub.clear();
          t.fin.clear();
          (a.data || []).forEach((r) => t.pub.set(r.id, r.data || {}));
          (b.data || []).forEach((r) => t.fin.set(r.id, r.data || {}));
          t.rows.clear();
          t.pub.forEach((_, id) => t.merge(id));
          t.at = Date.now();
          t.emit();
        });
      else
        t.loaded = selectAll(name).then(({ data, error }) => {
          if (error) throw err(error);
          if (gen !== t.gen) return;
          t.rows.clear();
          (data || []).forEach((r) => t.rows.set(r.id, r.data));
          t.at = Date.now();
          t.emit();
        });
      t.loaded.catch(() => {
        t.loaded = null;
      });
    }
    return t.loaded;
  };
  t.listen = () => {
    if (t.chan || !A.session || !A.meReady) return;
    let ch = sb.channel("rt-" + name);
    const on = (tbl, fnc) => {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, (p) => {
        const id = (p.new && p.new.id) || (p.old && p.old.id);
        if (!id) return;
        fnc(id, p.eventType === "DELETE" ? null : (p.new && p.new.data) || {});
        t.emit();
      });
    };
    if (name === "sites") {
      on("sites", (id, d) => {
        if (d) t.pub.set(id, d);
        else {
          t.pub.delete(id);
          t.fin.delete(id);
        }
        t.merge(id);
      });
      if (isAdmin())
        on("site_fin", (id, d) => {
          if (d) t.fin.set(id, d);
          else t.fin.delete(id);
          t.merge(id);
        });
    } else
      on(name, (id, d) => {
        if (d) t.rows.set(id, d);
        else t.rows.delete(id);
      });
    // the channel's state: a problem makes the next minute's check read the table again; once it is back, it is read at once
    const chan = (t.chan = ch.subscribe((status) => {
      if (t.chan !== chan) return; // an old channel closing after a sign-out or reset
      if (status === "SUBSCRIBED") {
        if (t.live === false) {
          t.loaded = null;
          t.load().catch(() => {});
        }
        t.live = true;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") t.live = false;
    }));
  };
  t.reset = () => {
    if (t.chan) {
      sb.removeChannel(t.chan);
      t.chan = null;
    }
    t.loaded = null;
    t.gen = (t.gen || 0) + 1;
    t.finOk = false;
    t.rows.clear();
    t.pub.clear();
    t.fin.clear();
    if (t.subs.size || t.docSubs.size) {
      t.load().catch(() => {});
      t.listen();
    }
  };
  t.snap = snap;
  return (tables[name] = t);
}
function resetTables() {
  Object.values(tables).forEach((t) => t.reset());
}
/* Keeping up to date: changes reach the phone at once through the live channel, so a whole table is read again only
   (Dec 2026 review; it used to be every minute):
   • when the live channel had a problem (it is read again once the channel is back, to catch what was missed),
   • when the app comes back after more than a minute in the background, or the connection comes back,
   • and otherwise every 10 minutes, as a safety net. */
const RELOAD_MS = 10 * 60000;
function reloadTables(why, onlyStale) {
  if (!A.session || !A.meReady) return;
  Object.values(tables).forEach((t) => {
    if (!(t.subs.size || t.docSubs.size)) return;
    if (onlyStale && t.live !== false && Date.now() - (t.at || 0) < RELOAD_MS) return;
    t.loaded = null;
    t.load().catch(() => {});
  });
}
setInterval(() => reloadTables("tick", true), 60000);
// read every open table again from the server and wait for it: a balance difference is only believed after this,
// since a phone back from sleep may not have heard every change yet
window.__reloadNow = async () => {
  if (!A.session || !A.meReady) return;
  await Promise.all(
    Object.values(tables)
      .filter((t) => t.subs.size || t.docSubs.size)
      .map((t) => {
        t.loaded = null;
        return t.load().catch(() => {});
      }),
  );
};
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 60000) reloadTables("back");
});
window.addEventListener("online", () => reloadTables("online"));
const now = () => new Date().toISOString();
/* The app's version, stamped on every save: the database refuses saves from a copy older than its minimum
   (stability-setup.sql), so a phone that has not reloaded cannot write with old rules. Raise it with
   source/supabase/min-app-version.txt when a change must not meet older copies. */
window.__APPV = 2026121001;
// custody entries and documents carry a version (v): a save says which version it started from (v0), and the
// database refuses it if someone else saved in between. Saves of one row go one after another, so this phone's own
// quick saves never trip over each other.
const VERSIONED = new Set(["custody", "docs"]);
const ownV = new Map(),
  chainV = new Map();
const verNum = (x) => (typeof x === "number" ? x : /^\d+$/.test(String(x || "")) ? +x : 0);
const db = {
  collection: (name) => ({
    get: async () => {
      const t = table(name);
      await t.load();
      return t.snap();
    },
    onSnapshot: (next, onErr) => {
      const t = table(name);
      const o = { next };
      t.subs.add(o);
      t.load().catch((e) => onErr && onErr(e));
      t.listen();
      if (t.rows.size) setTimeout(() => next(t.snap()), 0);
      return () => t.subs.delete(o);
    },
  }),
  doc: (path) => {
    const [name, id] = path.split("/");
    return {
      set: async (body) => {
        const t = table(name);
        t.rows.set(id, body);
        body = { ...body, appv: window.__APPV };
        if (VERSIONED.has(name)) {
          const key = name + "/" + id,
            prev = chainV.get(key) || Promise.resolve();
          const run = prev
            .catch(() => {})
            .then(async () => {
              const force = !!body.vForce;
              const v0 = Math.max(verNum(body.v), ownV.get(key) || 0);
              const data = { ...body, v0: force ? "force" : v0 };
              delete data.vForce;
              const { error } = await sb.from(name).upsert({ id, data, updated_at: now() });
              if (error) throw err(error);
              ownV.set(key, (force ? verNum(body.v) : v0) + 1);
            });
          chainV.set(key, run);
          return run;
        }
        if (name === "sites") {
          const pub = {},
            fin = {};
          Object.keys(body || {}).forEach((k) => {
            (FIN.includes(k) ? fin : pub)[k] = body[k];
          });
          const finWrite = isAdmin() && t.finOk;
          if (isAdmin() && !t.finOk) throw { code: "unavailable", message: "finance not loaded yet" };
          t.pub.set(id, pub);
          if (finWrite) t.fin.set(id, fin);
          const { error } = await sb.from("sites").upsert({ id, data: pub, updated_at: now() });
          if (error) throw err(error);
          if (finWrite) {
            const r = await sb.from("site_fin").upsert({ id, data: { ...fin, appv: window.__APPV }, updated_at: now() });
            if (r.error) throw err(r.error);
          }
          return;
        }
        const { error } = await sb.from(name).upsert({ id, data: body, updated_at: now() });
        if (error) throw err(error);
      },
      delete: async () => {
        const t = table(name);
        t.rows.delete(id);
        t.pub.delete(id);
        t.fin.delete(id);
        if (name === "sites" && isAdmin()) {
          const r = await sb.from("site_fin").delete().eq("id", id);
          if (r.error) throw err(r.error);
        }
        const { error } = await sb.from(name).delete().eq("id", id);
        if (error) throw err(error);
      },
      onSnapshot: (next, onErr) => {
        const t = table(name);
        const f = () => {
          const d = t.rows.get(id);
          next({ id, exists: !!d, data: () => (d ? freeze(d) : undefined), metadata: {} });
        };
        t.docSubs.add(f);
        t.load()
          .then(f)
          .catch((e) => onErr && onErr(e));
        t.listen();
        return () => t.docSubs.delete(f);
      },
    };
  },
};

// a link the client opens to approve or reject an extra (admins only; the token is made on the server)
window.__vo = {
  create: async (site, extra) => {
    const { data, error } = await sb.rpc("vo_create", { p_site: site, p_extra: extra });
    if (error) throw err(error);
    return data;
  },
  // answers given from links, kept on the server: the app puts back any it does not show (an answer saved over)
  answers: async () => {
    const since = new Date(Date.now() - 120 * 864e5).toISOString();
    const [v, u] = await Promise.all([
      sb.from("vo_links").select("site_id,extra_id,answer,answered_by,answered_at").not("answer", "is", null).gte("answered_at", since),
      sb
        .from("sub_links")
        .select("site_id,sub_id,rev,code,answered_by,answered_at,note,file_id")
        .not("code", "is", null)
        .gte("answered_at", since),
    ]);
    return { vo: v.error ? [] : v.data || [], sub: u.error ? [] : u.data || [] };
  },
  // the consultant's review page for a submittal (admins and engineers)
  sub: async (site, sub) => {
    const { data, error } = await sb.rpc("sub_create", { p_site: site, p_sub: sub });
    if (error) throw err(error);
    return data;
  },
};

// VAT quarters locked after the return is filed (accountant-setup.sql): the list, lock and reopen (Hesham and GM)
window.__vatLocks = {
  list: async () => {
    const { data, error } = await sb.rpc("vat_locks_list");
    if (error) throw err(error);
    return data || [];
  },
  lock: async (key, from, to) => {
    const { error } = await sb.rpc("lock_vat_quarter", { p_key: key, p_from: from, p_to: to });
    if (error) throw err(error);
  },
  reopen: async (key, reason) => {
    const { error } = await sb.rpc("reopen_vat_quarter", { p_key: key, p_reason: reason });
    if (error) throw err(error);
  },
};
// document numbers come from the database (one counter, locked while taken), never from the phone
window.__docNo = {
  next: async (counter) => {
    const { data, error } = await sb.rpc("next_doc_no", { p_counter: counter });
    if (error) throw err(error);
    return data;
  },
  set: async (counter, last) => {
    const { error } = await sb.rpc("set_doc_counter", { p_counter: counter, p_last: last });
    if (error) throw err(error);
  },
  counters: async () => {
    const { data, error } = await sb.from("doc_counters").select("counter,last");
    if (error) throw err(error);
    return Object.fromEntries((data || []).map((r) => [r.counter, r.last]));
  },
};

// may this account change invoices? (Hesham and GM; null when custody-guard.sql has not been run yet)
// the history of one row from the server's audit log (Hosham and GM only)
window.__audit = async (tbl, id) => {
  const { data, error } = await sb.rpc("audit_of", { p_tbl: tbl, p_id: id });
  if (error) throw error;
  return data || [];
};
// GM's approval of a month's payroll goes through the server, which accepts it only from GM's account
// is this copy of the app older than the database accepts? (true: reload; null: not known)
window.__appStale = async () => {
  try {
    const { data, error } = await sb.from("app_meta").select("value").eq("id", "min_app_version").maybeSingle();
    if (error || !data) return null;
    return Number(data.value) > window.__APPV;
  } catch (e) {
    return null;
  }
};
// an error on this phone, into the server's log (Hosham and GM read it); quiet if anything fails
window.__logError = async (e) => {
  try {
    if (!A.session) return;
    await sb.from("app_errors").insert({
      msg: String(e.msg || "").slice(0, 500),
      stack: String(e.stack || "").slice(0, 2000),
      place: String(e.place || "").slice(0, 200),
      ua: navigator.userAgent.slice(0, 200),
      appv: window.__APPV,
    });
  } catch (x) {}
};
window.__errors = async () => {
  const { data, error } = await sb.from("app_errors").select("at,name,appv,msg,stack,place").order("at", { ascending: false }).limit(30);
  if (error) throw error;
  return data || [];
};
// custody balances as the server computes them (ledger-setup.sql); null when not available there yet
window.__balances = async () => {
  const { data, error } = await sb.rpc("custody_balances");
  if (error) return null;
  return data || null;
};
// phase 1, items 2–4: the server's supplier balances, payroll totals per month and VAT per quarter (ledger-setup.sql);
// a part the server does not have yet (or this account may not see) comes back null
window.__ledger = async (months, quarters, withPay, srep) => {
  const one = async (fn, args) => {
    const { data, error } = await sb.rpc(fn, args);
    return error ? null : data;
  };
  const sup = await one("supplier_balances");
  const pay = {},
    vat = {};
  if (withPay) for (const m of months) pay[m] = await one("payroll_month", { m });
  for (const q of quarters) vat[q.key] = await one("vat_quarter", { p_from: q.from, p_to: q.to });
  const sites = srep ? await one("sites_report", { p_from: srep.from, p_to: srep.to }) : null;
  return { sup, pay, vat, sites };
};
// which setup files have been run on the database (null: none of the files that add this check yet)
// who holds the invoice-editing and payroll-approval rights (security2-setup.sql); null before that file has run
window.__roles = async () => {
  const { data, error } = await sb.rpc("roles_status");
  return error ? null : data || null;
};
window.__schema = async () => {
  const { data, error } = await sb.rpc("schema_status");
  if (error) return null;
  return data || null;
};
window.__payProbe = async () => {
  try {
    const { error } = await sb.from("payroll").select("id").limit(1);
    if (!error) return true;
    return /PGRST20[0-9]|42P01|Could not find|does not exist|schema cache/i.test(String(error.message || error.code || "")) ? false : null;
  } catch (e) {
    return null;
  }
};
window.__payApprove = async (m, rec) => {
  const { data, error } = await sb.rpc("approve_payroll", { p_month: m, p_data: rec });
  if (error) throw error;
  return data;
};
window.__payUnapprove = async (m) => {
  const { error } = await sb.rpc("unapprove_payroll", { p_month: m });
  if (error) throw error;
};
window.__cuEditor = async () => {
  try {
    const { data, error } = await sb.rpc("is_cu_editor");
    return error ? null : !!data;
  } catch (e) {
    return null;
  }
};
