'use strict';
/* Trang nhập liệu quán Huế.
   Lưu trong điện thoại (IndexedDB) → bấm Lưu → gửi lên Google Drive qua Apps Script.
   Không có dữ liệu, link hay mã bí mật nào nằm trong mã nguồn. */

const PHIEN_BAN = '1.1';

/* ================= Tiện ích chung ================= */
const $ = (sel, goc = document) => goc.querySelector(sel);
const $$ = (sel, goc = document) => [...goc.querySelectorAll(sel)];
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = (n = 6) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
const bayGio = () => new Date().toISOString();
const sao = o => JSON.parse(JSON.stringify(o));
const boDau = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const slug = t => boDau(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
const hai = n => String(n).padStart(2, '0');
function ngayGio(iso, coNam) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${hai(d.getDate())}/${hai(d.getMonth() + 1)}${coNam ? '/' + d.getFullYear() : ''} ${hai(d.getHours())}:${hai(d.getMinutes())}`;
}
const ngayNgan = iso => { if (!iso) return ''; const d = new Date(iso); return `${hai(d.getDate())}/${hai(d.getMonth() + 1)}`; };
const gioNgan = g => (g || '').replace(/^0(\d)/, '$1');
const layDuong = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function datDuong(o, p, v) {
  const ks = p.split('.'); const cuoi = ks.pop();
  const cha = ks.reduce((a, k) => (a[k] ??= {}), o);
  cha[cuoi] = v;
}
const CAT = k => CATEGORIES.find(c => c.key === k);
const laRutGon = s => CAT(s.category)?.form === 'compact';

/* Dọn chữ: bỏ "-", "•", "|" ở đầu, bỏ dấu chấm cuối, viết hoa chữ đầu */
function donY(t) {
  t = String(t || '').replace(/^[\s\-–—•|*+·]+/, '').trim().replace(/[.。]+$/, '').trim();
  return t ? t[0].toLocaleUpperCase('vi') + t.slice(1) : '';
}
function donDoan(t) {
  t = String(t || '').replace(/[ \t]+$/gm, '').trim();
  return t ? t[0].toLocaleUpperCase('vi') + t.slice(1) : '';
}

/* ================= Bộ nhớ trong điện thoại ================= */
let DB;
function moDB() {
  return new Promise((ok, loi) => {
    const r = indexedDB.open('nhap-quan-hue', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('shops', { keyPath: 'uid' });
      d.createObjectStore('blobs');
      d.createObjectStore('kv');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => loi(r.error);
  });
}
function giaoDich(kho, kieu, viec) {
  return new Promise((ok, loi) => {
    const t = DB.transaction(kho, kieu);
    const yc = viec(t.objectStore(kho));
    let kq;
    if (yc) yc.onsuccess = () => { kq = yc.result; };
    t.oncomplete = () => ok(kq);
    t.onerror = () => loi(t.error);
    t.onabort = () => loi(t.error || new Error('Bộ nhớ máy bị đầy hoặc bị chặn'));
  });
}
const dbGet = (kho, k) => giaoDich(kho, 'readonly', s => s.get(k));
const dbPut = (kho, v, k) => giaoDich(kho, 'readwrite', s => (k === undefined ? s.put(v) : s.put(v, k)));
const dbDel = (kho, k) => giaoDich(kho, 'readwrite', s => s.delete(k));
const dbAll = kho => giaoDich(kho, 'readonly', s => s.getAll());

/* ================= Trạng thái ================= */
const S = {
  shops: [],          // [{uid, shop, meta}]
  catalog: null,      // {subs:[{id,name,cat,icon}], dirty}
  settings: { url: '', secret: '' },
  view: 'list',
  rec: null,
  tab: 'info',
  lsAll: false,
  filter: { status: 'all', cats: [], subs: [], q: '' },
  sync: { running: false, done: 0, total: 0, error: '', again: false },
};
const URLS = new Map();
const ICON_LOC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/></svg>';

function shopMoi() {
  const t = bayGio();
  return {
    schemaVersion: 1, id: '', category: '', subcategories: [], mainSubcategory: '', name: '',
    operatingStatus: 'open', address: '', ward: '', location: null, directions: '', parking: '',
    directionPhotos: { front: null, entrance: null, oppositeSide: null, sameSide: null },
    phones: [''], social: '', hours: [{ open: '', close: '' }], closedDays: [], closedNote: '', mayRunOut: false,
    priceFrom: '', priceTo: '', priceUnit: '', payment: { cash: false, transfer: false },
    intro: '', pros: [], cons: [], tips: [], priceItems: [], menuPhotos: [], photos: [],
    amenities: [], extra: {}, unusual: false, privateNote: '', archived: null, history: [],
    createdAt: t, updatedAt: t,
  };
}

/* ================= Danh mục (mục chung) ================= */
function catalogBanDau() {
  const subs = [];
  for (const [cat, ds] of Object.entries(SEED_SUBCATEGORIES)) {
    for (const m of ds) {
      const [name, icon] = Array.isArray(m) ? m : [m, ''];
      subs.push({ id: cat + '-' + slug(name), name, cat, icon });
    }
  }
  return { subs, dirty: true };
}
const SUB = id => S.catalog.subs.find(m => m.id === id);
const tenSub = id => SUB(id)?.name || '';
async function luuCatalog(ban = true) {
  if (ban) S.catalog.dirty = true;
  await dbPut('kv', S.catalog, 'catalog');
}
function xuatCatalog() {
  return {
    schemaVersion: 1, updatedAt: bayGio(),
    categories: CATEGORIES.map(c => ({ key: c.key, name: c.name, form: c.form })),
    subcategories: S.catalog.subs,
  };
}

/* ================= Ảnh ================= */
function thuNho(file) {
  return new Promise((ok, loi) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? ok(b) : loi(new Error('Không đọc được ảnh'))), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); loi(new Error('Không đọc được ảnh này')); };
    img.src = url;
  });
}
function tatCaAnh(s) {
  return [...s.photos, ...s.menuPhotos, ...Object.values(s.directionPhotos || {}).filter(Boolean)];
}
async function napAnh(ids) {
  for (const id of ids) {
    if (!id || URLS.has(id)) continue;
    const b = await dbGet('blobs', id);
    if (b) URLS.set(id, URL.createObjectURL(b));
  }
}
const nenAnh = id => (URLS.has(id) ? `background-image:url('${URLS.get(id)}')` : '');
const tenNguon = k => PHOTO_SOURCES.find(n => n.key === k)?.name || 'Tự chụp';

/* ================= Thiếu gì ================= */
function thieu(s) {
  const t = { info: [], directions: [], price: [], other: [] };
  const rg = laRutGon(s);
  if (!s.category) t.info.push('mục lớn');
  if (!rg && s.category && !s.subcategories.length) t.info.push('mục chung');
  if (!String(s.name).trim()) t.info.push('tên quán');
  if (!rg && !s.photos.length) t.info.push('ảnh quán');
  if (!s.hours.some(h => h.open && h.close) && !(s.extra.showTimes || []).some(Boolean)) t.info.push('giờ mở cửa');
  if (!rg && s.priceFrom === '' && s.priceTo === '') t.info.push('giá tham khảo');
  if (!s.location) t.directions.push('vị trí');
  if (!String(s.address).trim()) t.directions.push('địa chỉ');
  if (!s.directionPhotos.front) t.directions.push('ảnh mặt tiền');
  if (!s.directionPhotos.entrance) t.directions.push('ảnh lối vào');
  if (!rg && !s.priceItems.some(p => p.name || p.price)) t.price.push('đơn giá');
  return t;
}
const thieuHet = s => Object.values(thieu(s)).flat();

/* ================= Trạng thái gửi ================= */
const laNhap = r => r.meta.sync === 'new' || r.meta.dirty;
function nhanQuan(r) {
  if (r.shop.archived) return '<span class="pill p-luu">Lưu trữ</span>';
  if (laNhap(r)) return '<span class="pill p-xam">Nháp</span>';
  if (r.meta.sync === 'pending') return r.meta.error ? '<span class="pill p-do">Gửi lỗi</span>' : '<span class="pill p-vang">Chờ gửi</span>';
  return '<span class="pill p-xanh">Đã lên Drive</span>';
}
const nhomTrangThai = r => (r.shop.archived ? 'archived' : (laNhap(r) || r.meta.sync === 'pending') ? 'pending' : 'synced');

/* ================= Hiển thị chung ================= */
let henBao;
function bao(chu, ms = 2400) {
  const b = $('#bao');
  b.textContent = chu; b.hidden = false;
  clearTimeout(henBao);
  henBao = setTimeout(() => { b.hidden = true; }, ms);
}
let dongToCb = null;
function moTo(html, { giua = false, khiDong = null } = {}) {
  const to = $('#to');
  to.className = giua ? 'giua' : '';
  to.innerHTML = (giua ? '' : '<div class="keo"></div>') + html;
  to.hidden = false; $('#lop').hidden = false;
  dongToCb = khiDong;
  to.scrollTop = 0;
  requestAnimationFrame(tuCaoHet);
}
function dongTo() {
  if ($('#to').hidden) return false;
  $('#to').hidden = true; $('#lop').hidden = true; $('#to').innerHTML = '';
  const cb = dongToCb; dongToCb = null; if (cb) cb();
  return true;
}
function hoi({ tieu, chu = '', co = 'Đồng ý', khong = 'Thôi', nguy = false }) {
  return new Promise(ok => {
    moTo(`<h4>${esc(tieu)}</h4>${chu ? `<p class="nho">${esc(chu)}</p>` : ''}
      <div class="hai"><button class="nut n3" data-act="hoi-khong">${esc(khong)}</button><button class="nut ${nguy ? 'n-do' : 'n1'}" data-act="hoi-co">${esc(co)}</button></div>`,
    { giua: true, khiDong: () => ok(false) });
    HOI = v => { dongToCb = null; dongTo(); ok(v); };
  });
}
let HOI = null;
function tuCao(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }
function tuCaoHet() { $$('textarea.o').forEach(tuCao); }

/* ================= Điều hướng ================= */
function di(view, giuLichSu) {
  S.view = view;
  if (!giuLichSu && view !== 'list') history.pushState({ view }, '');
  ve();
  window.scrollTo(0, 0);
}
window.addEventListener('popstate', () => {
  if (dongTo()) { if (S.view !== 'list') history.pushState({ view: S.view }, ''); return; }
  if ($('.xt')) { $('.xt').remove(); return; }
  if (S.view === 'edit') roiQuan();
  S.view = 'list'; ve();
});

async function ve() {
  if (S.view === 'list') {
    await napAnh(S.shops.map(r => biaQuan(r.shop)?.id));
    $('#app').innerHTML = veDS();
  } else if (S.view === 'edit') {
    await napAnh(tatCaAnh(S.rec.shop).map(p => p.id));
    $('#app').innerHTML = veQuan();
    const dau = $('.dau'), tabs = $('.tabs');
    if (dau && tabs) tabs.style.top = dau.offsetHeight + 'px';
    requestAnimationFrame(tuCaoHet);
  } else if (S.view === 'settings') {
    $('#app').innerHTML = veCaiDat();
  }
}
function veLai() {
  const y = window.scrollY;
  return ve().then(() => window.scrollTo(0, y));
}

/* ================= Màn chính ================= */
const biaQuan = s => s.photos[0] || s.directionPhotos.front || s.directionPhotos.entrance || null;
function quaLocLoai(r) {
  const f = S.filter, s = r.shop;
  if (f.cats.length && !f.cats.includes(s.category)) return false;
  const subsCuaLoai = f.subs.filter(id => SUB(id)?.cat === s.category);
  if (subsCuaLoai.length && !s.subcategories.some(id => subsCuaLoai.includes(id))) return false;
  if (f.q) {
    const q = boDau(f.q).toLowerCase();
    if (!boDau(s.name + ' ' + s.address + ' ' + s.ward).toLowerCase().includes(q)) return false;
  }
  return true;
}
function demTrangThai() {
  const d = { all: 0, pending: 0, synced: 0, archived: 0 };
  for (const r of S.shops) {
    if (!quaLocLoai(r)) continue;
    const n = nhomTrangThai(r);
    d[n]++; if (n !== 'archived') d.all++;
  }
  return d;
}
function veBanner() {
  const cho = S.shops.filter(r => r.meta.sync === 'pending').length;
  const nhap = S.shops.filter(laNhap).length;
  const sy = S.sync;
  if (sy.running) return `<div class="dongbo"><b>Đang gửi lên Drive… ${sy.done}/${sy.total}</b></div>`;
  if (!S.settings.url || !S.settings.secret) return `<div class="dongbo ${cho ? 'loi' : ''}"><b>${cho ? cho + ' quán chờ gửi · ' : ''}Chưa nối Google Drive</b><button data-act="cai-dat">Cài đặt</button></div>`;
  if (!cho) return nhap ? `<div class="dongbo"><b>${nhap} quán đang nhập dở, chưa bấm Lưu</b></div>` : '';
  if (!navigator.onLine) return `<div class="dongbo"><b>Không có mạng · ${cho} quán sẽ tự gửi khi có mạng</b></div>`;
  if (sy.error) return `<div class="dongbo loi"><b>Gửi lỗi: ${esc(sy.error)}</b><button data-act="gui">Thử lại</button></div>`;
  return `<div class="dongbo"><b>${cho} quán chờ gửi lên Drive</b><button data-act="gui">Gửi ngay</button></div>`;
}
function capNhatBanner() { const b = $('#banner'); if (b) b.innerHTML = veBanner(); }
function theQuan(r) {
  const s = r.shop, c = CAT(s.category), bia = biaQuan(s);
  const sub = SUB(s.mainSubcategory || s.subcategories[0]);
  const dong2 = [c?.name, sub?.name].filter(Boolean).join(' › ') + (s.ward ? ' · ' + s.ward : '');
  let dong3;
  if (s.archived) {
    const ly = ARCHIVE_REASONS.find(a => a.key === s.archived.reason)?.name || '';
    dong3 = `<div class="ld">${esc(s.archived.reason === 'other' && s.archived.note ? 'Khác: ' + s.archived.note : ly)} · ${ngayNgan(s.archived.at)}</div>`;
  } else {
    const th = thieuHet(s);
    dong3 = th.length ? `<div class="th">Thiếu: ${esc(th.slice(0, 3).join(', '))}${th.length > 3 ? '…' : ''}</div>`
      : `<div class="sua">Sửa lần cuối ${ngayGio(r.meta.touchedAt || s.updatedAt)}</div>`;
  }
  const icon = esc(sub?.icon || c?.icon || '') || `<b style="font-family:Mali;color:var(--tim);font-size:22px">${esc((s.name || '?')[0].toUpperCase())}</b>`;
  return `<button class="mq" data-act="mo" data-uid="${r.uid}"><div class="a" style="${bia ? nenAnh(bia.id) : ''}">${bia ? '' : icon}</div>
    <div class="t"><b>${esc(s.name || 'Quán chưa có tên')}</b><small>${esc(dong2 || 'Chưa chọn loại')}</small>${dong3}</div>${nhanQuan(r)}</button>`;
}
function veDS() {
  const f = S.filter, d = demTrangThai();
  const ds = S.shops.filter(r => quaLocLoai(r) && (f.status === 'all' ? nhomTrangThai(r) !== 'archived' : nhomTrangThai(r) === f.status))
    .sort((a, b) => (b.meta.touchedAt || b.shop.updatedAt).localeCompare(a.meta.touchedAt || a.shop.updatedAt));
  const soLoc = f.cats.length + f.subs.length;
  const chip = (k, t) => `<button class="chip ${f.status === k ? 'on' : ''}" data-act="trang-thai" data-k="${k}">${t} ${d[k]}</button>`;
  const dangLoc = soLoc ? `<div class="dang-loc">Đang lọc:
      ${f.cats.map(k => `<button data-act="bo-loc-cat" data-k="${k}">${esc(CAT(k).name)} ✕</button>`).join('')}
      ${f.subs.map(id => `<button data-act="bo-loc-sub" data-k="${id}">${esc(tenSub(id))} ✕</button>`).join('')}</div>` : '';
  const trong = S.shops.length ? 'Không có quán nào khớp bộ lọc.' : 'Chưa có quán nào.<br>Bấm <b>＋ Quán mới</b> để bắt đầu.';
  return `<div class="dau"><h2>Quán đã nhập</h2><button class="tron" data-act="cai-dat" aria-label="Cài đặt">⚙</button></div>
  <div class="than" style="padding-bottom:100px">
    <div id="banner">${veBanner()}</div>
    <div class="hang-tim"><label class="tim">🔍<input id="tim" type="search" placeholder="Tìm tên quán…" value="${esc(f.q)}"></label>
      <button class="loc-nut ${soLoc ? 'on' : ''}" data-act="loc">${ICON_LOC} Lọc${soLoc ? ' · ' + soLoc : ''}</button></div>
    <div class="hang-chip">${chip('all', 'Tất cả')}${chip('pending', 'Chờ gửi')}${chip('synced', 'Đã lên Drive')}${chip('archived', 'Lưu trữ')}</div>
    ${dangLoc}
    <div class="ds" id="ds-quan">${ds.map(theQuan).join('') || `<div class="trong-ds">${trong}</div>`}</div>
  </div>
  <button class="fab" data-act="quan-moi">＋ Quán mới</button>`;
}
function luuLoc() { localStorage.setItem('nhap-loc', JSON.stringify(S.filter)); }

/* Bảng lọc */
let LOC_TAM = null;
function moLoc() {
  LOC_TAM = { cats: [...S.filter.cats], subs: [...S.filter.subs] };
  veLoc();
}
function veLoc() {
  const L = LOC_TAM;
  const subs = S.catalog.subs.filter(m => L.cats.includes(m.cat));
  const n = S.shops.filter(r => {
    const s = r.shop;
    if (L.cats.length && !L.cats.includes(s.category)) return false;
    const sc = L.subs.filter(id => SUB(id)?.cat === s.category);
    if (sc.length && !s.subcategories.some(id => sc.includes(id))) return false;
    return S.filter.status === 'all' ? nhomTrangThai(r) !== 'archived' : nhomTrangThai(r) === S.filter.status;
  }).length;
  moTo(`<h4>Lọc theo loại hình</h4>
    <label class="l">Mục lớn</label>
    <div class="chips">${CATEGORIES.map(c => `<button class="chip ${L.cats.includes(c.key) ? 'on' : ''}" data-act="loc-cat" data-k="${c.key}">${esc(c.name)}</button>`).join('')}</div>
    ${subs.length ? `<label class="l">Mục chung <small>(trong ${esc(L.cats.map(k => CAT(k).name).join(', '))})</small></label>
    <div class="chips">${subs.map(m => `<button class="chip ${L.subs.includes(m.id) ? 'on' : ''}" data-act="loc-sub" data-k="${m.id}">${esc((m.icon ? m.icon + ' ' : '') + m.name)}</button>`).join('')}</div>` : ''}
    <div class="hai" style="margin-top:18px"><button class="nut n3" data-act="loc-xoa">Xóa lọc</button><button class="nut n1" data-act="loc-xem">Xem ${n} quán</button></div>`);
}

/* ================= Màn quán ================= */
const TEN_TAB = { info: 'Thông tin quán', directions: 'Chỉ đường', price: 'Đơn giá', other: 'Khác' };
const dsTab = s => (laRutGon(s) ? ['info', 'directions', 'other'] : ['info', 'directions', 'price', 'other']);

function moQuan(r, tab = 'info') {
  S.rec = r; S.tab = tab; S.lsAll = false;
  localStorage.setItem('quan-dang-mo', r.uid);
  di('edit');
}
function taoQuanMoi() {
  const r = { uid: rid(10), shop: shopMoi(), meta: { sync: 'new', dirty: true, saved: null, sentPhotos: [], blobIds: [], touchedAt: bayGio() } };
  S.shops.push(r);
  moQuan(r);
}
function quanTrong(s) {
  return !s.name.trim() && !s.category && !tatCaAnh(s).length && !s.address && !s.location;
}
function roiQuan() {
  const r = S.rec; if (!r) return;
  clearTimeout(henLuu);
  if (r.meta.sync === 'new' && quanTrong(r.shop) && !r.meta.viTriCho) {
    S.shops = S.shops.filter(x => x !== r);
    dbDel('shops', r.uid).catch(() => {});
  } else {
    dbPut('shops', r).catch(loiBoNho);
    if (r.meta.dirty) bao('Đã giữ bản nháp. Bấm Lưu để gửi lên Drive.');
  }
  S.rec = null;
}

let henLuu;
function daSua() {
  const r = S.rec;
  r.meta.dirty = true; r.meta.touchedAt = bayGio();
  clearTimeout(henLuu);
  henLuu = setTimeout(() => dbPut('shops', r).catch(loiBoNho), 400);
  capNhatThieu();
}
function loiBoNho(e) { bao('Không lưu được vào máy: ' + (e?.message || e), 5000); }

function capNhatThieu() {
  const s = S.rec?.shop; if (!s) return;
  const t = thieu(s);
  $$('.tabs button').forEach(b => b.classList.toggle('thieu', t[b.dataset.tab]?.length > 0 && b.dataset.tab !== S.tab));
  const o = $('#thieu-day'); const ds = Object.values(t).flat();
  if (o) { o.hidden = !ds.length; o.textContent = 'Còn thiếu: ' + ds.join(', '); }
}

function veQuan() {
  const r = S.rec, s = r.shop, c = CAT(s.category);
  const tabs = dsTab(s);
  if (!tabs.includes(S.tab)) S.tab = 'info';
  const sub = [c?.name, tenSub(s.mainSubcategory)].filter(Boolean).join(' › ');
  const t = thieu(s);
  const noiDung = { info: tabThongTin, directions: tabChiDuong, price: tabDonGia, other: tabKhac }[S.tab](s);
  const luuTru = s.archived ? `<div class="luu-tru-bao">🗄 Quán đang <b>lưu trữ</b> (${esc(ARCHIVE_REASONS.find(a => a.key === s.archived.reason)?.name || '')}). Không đưa lên app. Bỏ lưu trữ ở tab Khác.</div>` : '';
  const ds = Object.values(t).flat();
  return `<div class="dau"><button class="tron" data-act="lui" aria-label="Quay lại">‹</button>
    <h2><span id="ten-dau">${esc(s.name || 'Quán mới')}</span><span class="sub">${esc(sub || 'Chưa chọn loại')}</span></h2>${nhanQuan(r)}</div>
  <div class="tabs">${tabs.map(k => `<button data-act="tab" data-tab="${k}" class="${k === S.tab ? 'on' : ''} ${t[k].length && k !== S.tab ? 'thieu' : ''}">${TEN_TAB[k]}</button>`).join('')}</div>
  <div class="than co-day" id="than-quan">${luuTru}${noiDung}</div>
  <div class="day"><div class="thieu" id="thieu-day" ${ds.length ? '' : 'hidden'}>Còn thiếu: ${esc(ds.join(', '))}</div>
    <div class="hai"><button class="nut n3" data-act="xem-truoc">Xem trước</button><button class="nut n1" data-act="luu">Lưu</button></div></div>`;
}

/* --- các mảnh ô nhập --- */
const oChu = (f, v, ph = '', kieu = 'text', them = '') => `<input class="o" type="${kieu}" data-f="${f}" value="${esc(v)}" placeholder="${esc(ph)}" ${them}>`;
const oDai = (f, v, ph = '') => `<textarea class="o" rows="1" data-f="${f}" placeholder="${esc(ph)}">${esc(v)}</textarea>`;
const oTick = (f, on, chu) => `<button class="tick ${on ? 'on' : ''}" data-act="tick" data-f="${f}"><i></i>${esc(chu)}</button>`;
function dsTuMoc(key, arr, ph) {
  return `<div class="ds" id="ls-${key}">${arr.map((v, i) => `<div class="dong"><textarea class="o" rows="1" data-ls="${key}" data-i="${i}" placeholder="${esc(ph)}">${esc(v)}</textarea><button class="x" data-act="ls-bo" data-ls="${key}" data-i="${i}" aria-label="Xóa">✕</button></div>`).join('')}
    <div class="dong"><textarea class="o" rows="1" data-ls="${key}" data-i="${arr.length}" placeholder="${esc(arr.length ? 'Gõ để thêm ý…' : ph)}"></textarea></div></div>`;
}
function oAnh(p, nhom, laBia) {
  return `<button class="anh" style="${nenAnh(p.id)}" data-act="anh" data-g="${nhom}" data-id="${p.id}">${laBia ? '<b>Bìa</b>' : ''}<em>${esc(tenNguon(p.source))}</em></button>`;
}
const nutThemAnh = nhom => `<button class="oanh" data-act="chup" data-g="${nhom}"><span>📷</span>Chụp</button><button class="oanh" data-act="chon" data-g="${nhom}"><span>🖼</span>Chọn ảnh</button>`;
function oThem(fd, v) {
  const f = 'extra.' + fd.key;
  if (fd.type === 'check') return oTick(f, !!v, fd.label);
  if (fd.type === 'number') return `<label class="l">${esc(fd.label)}</label><div class="so-don"><input class="o" type="number" inputmode="decimal" min="0" step="${fd.step || 1}" data-f="${f}" value="${esc(v ?? '')}"><span>${esc(fd.suffix || '')}</span></div>`;
  if (fd.type === 'time') return `<label class="l">${esc(fd.label)}</label>${oChu(f, v || '', '', 'time')}`;
  if (fd.type === 'times') {
    const ds = v || [];
    return `<label class="l">${esc(fd.label)}</label><div class="ds">${ds.map((g, i) => `<div class="gio"><input class="o" type="time" data-et="${fd.key}" data-i="${i}" value="${esc(g)}"><button class="x" data-act="et-bo" data-k="${fd.key}" data-i="${i}">✕</button></div>`).join('')}</div>
      <button class="them" data-act="et-them" data-k="${fd.key}">＋ Thêm suất</button>`;
  }
  return `<label class="l">${esc(fd.label)}</label>${fd.long ? oDai(f, v || '') : oChu(f, v || '')}`;
}
function veThem(s, tab) {
  const ds = (EXTRA_FIELDS[s.category] || []).filter(fd => fd.tab === tab);
  let html = '', nhom = '';
  for (const fd of ds) {
    if (fd.group && fd.group !== nhom) { nhom = fd.group; html += `<div class="nhom-nho">${esc(nhom)}</div>`; }
    html += oThem(fd, s.extra[fd.key]);
  }
  return html;
}

function tabThongTin(s) {
  const c = CAT(s.category), rg = laRutGon(s);
  const chipsSub = s.subcategories.map(id => {
    const m = SUB(id); const chinh = id === s.mainSubcategory;
    return `<span class="chip ${chinh ? 'chinh' : 'phu'}"><button data-act="sub-chinh" data-id="${id}">${chinh ? '★ ' : ''}${esc((m?.icon ? m.icon + ' ' : '') + (m?.name || '?'))}</button><button class="bo" data-act="sub-bo" data-id="${id}" aria-label="Bỏ">✕</button></span>`;
  }).join('');
  const phanLoai = `<div class="the"><h3>Phân loại</h3>
    <label class="l">Mục lớn</label>
    <select class="o" data-act-change="cat"><option value="">Chọn mục lớn…</option>${CATEGORIES.map(k => `<option value="${k.key}" ${k.key === s.category ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select>
    ${s.category ? `<label class="l">Mục chung ${s.subcategories.length > 1 ? '<small>(chạm để chọn mục chính ★)</small>' : ''}</label>
    <div class="chips">${chipsSub}<button class="chip moi" data-act="sub-them">＋ ${s.subcategories.length ? 'Thêm' : 'Chọn mục chung'}</button></div>` : ''}
    <label class="l">Tên quán</label>${oChu('name', s.name, 'Vd. Bún bò O Tho')}</div>`;
  const anh = rg ? '' : `<div class="the"><h3>Ảnh quán, món <small>ảnh đầu là ảnh bìa</small></h3>
    <div class="luoi">${s.photos.map((p, i) => oAnh(p, 'photos', i === 0)).join('')}${nutThemAnh('photos')}</div></div>`;
  const gio = `<div class="the"><h3>Giờ mở cửa</h3>
    <div class="ds">${s.hours.map((h, i) => `<div class="gio"><input class="o" type="time" data-hr="${i}" data-k="open" value="${esc(h.open)}"><span class="g">–</span><input class="o" type="time" data-hr="${i}" data-k="close" value="${esc(h.close)}"><button class="x" data-act="gio-bo" data-i="${i}" aria-label="Xóa">✕</button></div>`).join('')}</div>
    <button class="them" data-act="gio-them">＋ Thêm khung giờ</button>
    <label class="l">Ngày nghỉ</label>
    <div class="ngay">${WEEKDAYS.map((n, i) => `<button class="${s.closedDays.includes(i) ? 'on' : ''}" data-act="ngay" data-i="${i}">${n}</button>`).join('')}</div>
    <div style="margin-top:6px">${oChu('closedNote', s.closedNote, 'Ghi chú (vd. nghỉ rằm, mùng 1, giờ theo mùa)')}</div>
    ${oTick('mayRunOut', s.mayRunOut, 'Có thể hết sớm')}
    ${veThem(s, 'info')}</div>`;
  const gia = rg ? '' : `<div class="the"><h3>Giá tham khảo <small>nghìn đồng</small></h3>
    <div class="gia"><input class="o" type="number" inputmode="numeric" min="0" data-f="priceFrom" value="${esc(s.priceFrom)}" placeholder="từ"><span>–</span><input class="o" type="number" inputmode="numeric" min="0" data-f="priceTo" value="${esc(s.priceTo)}" placeholder="đến"><b>k</b>
    <select class="o" data-f="priceUnit">${UNITS.map(u => `<option ${u === (s.priceUnit || c?.unit) ? 'selected' : ''}>${u}</option>`).join('')}</select></div></div>`;
  const gt = rg ? '' : `<div class="the"><h3>Giới thiệu</h3>${oDai('intro', s.intro, 'Vài câu về quán. Enter để xuống dòng.')}</div>`;
  return phanLoai + anh + gio + gia + gt +
    `<div class="the"><h3>Ưu điểm</h3>${dsTuMoc('pros', s.pros, 'Vd. Nước dùng đậm')}</div>
     <div class="the"><h3>Nhược điểm</h3>${dsTuMoc('cons', s.cons, 'Vd. Chỗ ngồi chật')}</div>
     <div class="the"><h3>Mẹo nhỏ</h3>${dsTuMoc('tips', s.tips, 'Vd. Nữ gọi tô nhỏ là vừa ăn')}</div>`;
}

function tabChiDuong(s) {
  const L = s.location, c = CAT(s.category);
  const cho = S.rec.meta.viTriCho ? '<div class="cho-vt">⏳ Đang chờ đọc vị trí từ link Google Maps đã chia sẻ</div>' : '';
  const dan = '<button class="nut n3 dan-vt" data-act="dan-vt">📋 Dán vị trí từ Google Maps</button>';
  const gps = L ? `<div class="gps"><b>✓ ${L.lat}, ${L.lng}</b>${L.source === 'map' ? 'Lấy từ Google Maps' : `GPS · sai số khoảng ${L.accuracy} m`} · lúc ${ngayGio(L.at)}${cho}
      <div class="n"><a class="nut n2" href="https://www.google.com/maps?q=${L.lat},${L.lng}" target="_blank" rel="noopener">Mở Google Map</a><button class="nut n3" data-act="gps">Lấy lại GPS</button></div>${dan}</div>`
    : `<div class="gps chua"><b>Chưa lấy vị trí</b>Đứng tại quán rồi bấm nút dưới, hoặc dán vị trí từ Google Maps.${cho}
      <div class="n"><button class="nut n1" data-act="gps">📍 Lấy vị trí tại đây</button></div>${dan}</div>`;
  const bon = DIRECTION_PHOTOS.map(d => {
    const p = s.directionPhotos[d.key];
    return p ? `<button class="anh" style="${nenAnh(p.id)}" data-act="anh" data-g="dir:${d.key}" data-id="${p.id}"><em>${esc(d.name)}</em></button>`
      : `<button class="oanh" data-act="anh-cd" data-k="${d.key}"><span>📷</span>${esc(d.name)}</button>`;
  }).join('');
  const an = c?.hide || [];
  return `<div class="the"><h3>Vị trí</h3>
    <div class="hai"><div><label class="l">Địa chỉ</label>${oChu('address', s.address, 'Số nhà, đường')}</div><div><label class="l">Phường / khu</label>${oChu('ward', s.ward, 'Vd. Gia Hội')}</div></div>
    <label class="l">Tọa độ</label>${gps}
    <label class="l">Chỉ đường</label>${oDai('directions', s.directions, 'Vd. Từ cầu Gia Hội đi 200 m, quán bên trái')}
    <label class="l">Ảnh chỉ đường</label><div class="bon">${bon}</div>
    <label class="l">Chỗ gửi xe</label>${oChu('parking', s.parking, 'Vd. Vỉa hè trước quán, miễn phí')}</div>
  <div class="the"><h3>Liên hệ</h3>
    <div class="ds">${s.phones.map((p, i) => `<div class="dong"><input class="o" type="tel" inputmode="tel" data-ph="${i}" value="${esc(p)}" placeholder="Số điện thoại"><button class="x" data-act="sdt-bo" data-i="${i}" aria-label="Xóa">✕</button></div>`).join('')}</div>
    <button class="them" data-act="sdt-them">＋ Thêm số</button>
    ${an.includes('social') ? '' : `<label class="l">Zalo / Facebook</label>${oChu('social', s.social, 'Không bắt buộc')}`}</div>`;
}

function dongDG(p, i, trong, dv) {
  return `<div class="dg"><textarea class="o" rows="1" data-pi="${i}" data-k="name" placeholder="${trong ? 'Tên…' : ''}">${esc(p.name)}</textarea>
    <input class="o" type="number" inputmode="numeric" min="0" data-pi="${i}" data-k="price" value="${esc(p.price)}" placeholder="${trong ? 'giá' : ''}">
    <select class="o" data-pi="${i}" data-k="unit">${UNITS.map(u => `<option ${u === (p.unit || dv) ? 'selected' : ''}>${u}</option>`).join('')}</select>
    ${trong ? '<span></span>' : `<button class="x" data-act="dg-bo" data-i="${i}" aria-label="Xóa">✕</button>`}</div>`;
}
const dvMacDinh = s => s.priceUnit || CAT(s.category)?.unit || '/món';
const dsDG = s => s.priceItems.map((p, i) => dongDG(p, i, false, dvMacDinh(s))).join('') + dongDG({ name: '', price: '', unit: dvMacDinh(s) }, s.priceItems.length, true, dvMacDinh(s));
function tabDonGia(s) {
  const c = CAT(s.category);
  return `<div class="the"><h3>${esc(c?.priceItemsTitle || 'Đơn giá')} <small>nghìn đồng</small></h3>
    <div class="ds" id="ls-priceItems">${dsDG(s)}</div></div>
  <div class="the"><h3>Ảnh thực đơn</h3><div class="luoi">${s.menuPhotos.map(p => oAnh(p, 'menuPhotos')).join('')}${nutThemAnh('menuPhotos')}</div></div>
  <div class="the"><h3>Thanh toán</h3><div class="hai">${oTick('payment.cash', s.payment.cash, 'Tiền mặt')}${oTick('payment.transfer', s.payment.transfer, 'Chuyển khoản')}</div>
    ${veThem(s, 'price')}</div>`;
}

function tabKhac(s) {
  const r = S.rec, c = CAT(s.category), rg = laRutGon(s);
  const them = veThem(s, 'other');
  const ls = [...s.history].reverse();
  const hien = S.lsAll ? ls : ls.slice(0, 5);
  const daGui = at => r.meta.lastSyncAt && at <= r.meta.lastSyncAt;
  return `${them ? `<div class="the"><h3>Thêm cho ${esc(c.name.toLowerCase())}</h3>${them}</div>` : ''}
  ${rg ? '' : `<div class="the"><h3>Tiện ích</h3><div class="hai">${AMENITIES.map(a => `<button class="tick ${s.amenities.includes(a.key) ? 'on' : ''}" data-act="tien-ich" data-k="${a.key}"><i></i>${esc(a.name)}</button>`).join('')}</div></div>`}
  <div class="the"><h3>Quản lý <small>không hiện lên web</small></h3>
    <label class="l">Tình trạng</label>
    <select class="o" data-f="operatingStatus">${OPERATING_STATUS.map(o => `<option value="${o.key}" ${o.key === s.operatingStatus ? 'selected' : ''}>${o.name}</option>`).join('')}</select>
    <div style="margin-top:6px">${oTick('unusual', s.unusual, 'Độc lạ')}</div>
    <label class="l">Ghi chú riêng</label>${oDai('privateNote', s.privateNote, 'Chỉ mình bạn xem')}
    <div class="ngay-ghi">Tạo ${ngayGio(s.createdAt, true)}${s.history.length ? ' · Lưu lần cuối ' + ngayGio(s.updatedAt, true) : ''}${r.meta.lastSyncAt ? ' · Lên Drive ' + ngayGio(r.meta.lastSyncAt, true) : ''}</div>
    ${s.archived ? `<button class="nut n2" style="width:100%;margin-top:12px" data-act="bo-luu-tru">↩ Bỏ lưu trữ</button>`
      : `<button class="nut n-luu" data-act="luu-tru">🗄 Đưa vào lưu trữ</button>`}
    ${r.meta.lastSyncAt ? '' : `<button class="nut n-do" style="width:100%;margin-top:8px" data-act="xoa-quan">Xóa quán này</button>`}</div>
  <div class="the"><h3>Lịch sử chỉnh sửa</h3>
    ${ls.length ? `<div class="ls">${hien.map(h => `<div><b>${ngayGio(h.at)}</b><span>${esc(h.text)}</span>${daGui(h.at) ? '<em>✓ Drive</em>' : '<em class="cho">Chờ gửi</em>'}</div>`).join('')}
      ${ls.length > 5 ? `<button class="them" data-act="ls-them">${S.lsAll ? 'Thu gọn' : `▾ Xem thêm ${ls.length - 5} dòng`}</button>` : ''}</div>`
    : '<div class="vien-chu" style="font-size:13px;color:var(--xam)">Chưa lưu lần nào.</div>'}</div>`;
}

/* --- chọn mục chung --- */
let TIM_MUC = '';
function moChonMuc() { TIM_MUC = ''; veChonMuc(); setTimeout(() => $('#tim-muc')?.focus(), 50); }
function dsChonMuc() {
  const s = S.rec.shop, c = CAT(s.category);
  const q = boDau(TIM_MUC).toLowerCase().trim();
  const ds = S.catalog.subs.filter(m => m.cat === s.category && (!q || boDau(m.name).toLowerCase().includes(q)));
  const trung = S.catalog.subs.some(m => m.cat === s.category && boDau(m.name).toLowerCase() === q);
  return ds.map(m => `<button class="${s.subcategories.includes(m.id) ? 'on' : ''}" data-act="muc-chon" data-id="${m.id}"><span>${esc((m.icon ? m.icon + ' ' : '') + m.name)}</span>${s.subcategories.includes(m.id) ? '✓' : ''}</button>`).join('')
    + (q && !trung ? `<button class="moi" data-act="muc-moi">＋ Thêm mới “${esc(donY(TIM_MUC))}” vào ${esc(c.name)}</button>` : '');
}
function veChonMuc() {
  moTo(`<h4>Mục chung · ${esc(CAT(S.rec.shop.category).name)}</h4>
    <input class="o" id="tim-muc" placeholder="Tìm hoặc gõ tên mục mới…" value="${esc(TIM_MUC)}">
    <div class="ds-chon" id="ds-muc">${dsChonMuc()}</div>
    <button class="nut n1" style="width:100%;margin-top:12px" data-act="dong-to">Xong</button>`, { khiDong: () => veLai() });
}
function chonMuc(id) {
  const s = S.rec.shop;
  if (s.subcategories.includes(id)) {
    s.subcategories = s.subcategories.filter(x => x !== id);
    if (s.mainSubcategory === id) s.mainSubcategory = s.subcategories[0] || '';
  } else {
    s.subcategories.push(id);
    if (!s.mainSubcategory) s.mainSubcategory = id;
  }
  daSua();
  $('#ds-muc').innerHTML = dsChonMuc();
}

/* --- ảnh của quán --- */
let CHO_ANH = null; // {nhom:'photos'|'menuPhotos'|'dir', key}
function layNhomAnh(g) { return g.startsWith('dir:') ? { nhom: 'dir', key: g.slice(4) } : { nhom: g }; }
async function themAnh(files) {
  const r = S.rec, s = r.shop, dich = CHO_ANH; CHO_ANH = null;
  if (!dich || !files.length) return;
  bao('Đang thu nhỏ ảnh…', 10000);
  let n = 0;
  for (const f of files) {
    try {
      const blob = await thuNho(f);
      const id = rid(8);
      await dbPut('blobs', blob, id);
      URLS.set(id, URL.createObjectURL(blob));
      r.meta.blobIds = [...(r.meta.blobIds || []), id];
      const p = { id, file: 'anh-' + id + '.jpg', source: 'self', link: '' };
      if (dich.nhom === 'dir') { s.directionPhotos[dich.key] = p; break; }
      s[dich.nhom].push(p); n++;
    } catch (e) { bao(e.message, 4000); }
  }
  daSua();
  await veLai();
  bao(dich.nhom === 'dir' ? 'Đã thêm ảnh' : `Đã thêm ${n} ảnh`);
}
function timAnh(g, id) {
  const s = S.rec.shop, d = layNhomAnh(g);
  if (d.nhom === 'dir') return { p: s.directionPhotos[d.key], d };
  return { p: s[d.nhom].find(x => x.id === id), d, i: s[d.nhom].findIndex(x => x.id === id) };
}
function moAnh(g, id) {
  const { p, d, i } = timAnh(g, id); if (!p) return;
  const tieu = d.nhom === 'dir' ? DIRECTION_PHOTOS.find(x => x.key === d.key).name : d.nhom === 'menuPhotos' ? 'Ảnh thực đơn' : 'Ảnh quán, món';
  moTo(`<h4>${esc(tieu)}</h4><img class="anh-lon" src="${URLS.get(p.id) || ''}" alt="">
    <label class="l" style="margin-top:0">Nguồn ảnh</label>
    ${PHOTO_SOURCES.map(n => `<button class="radio ${p.source === n.key ? 'on' : ''}" data-act="nguon" data-g="${g}" data-id="${p.id}" data-k="${n.key}"><i></i>${n.name}</button>`).join('')}
    ${p.source === 'web' ? `<input class="o" type="url" data-link="${p.id}" data-g="${g}" value="${esc(p.link)}" placeholder="Dán link nguồn ảnh">` : ''}
    <div class="hai" style="margin-top:12px">
      ${d.nhom === 'photos' && i > 0 ? `<button class="nut n2" data-act="anh-bia" data-id="${p.id}">Đặt làm ảnh bìa</button>` : d.nhom === 'dir' ? `<button class="nut n2" data-act="anh-cd-doi" data-k="${d.key}">Đổi ảnh khác</button>` : '<span></span>'}
      <button class="nut n-do" data-act="anh-xoa" data-g="${g}" data-id="${p.id}">Xóa ảnh</button></div>
    <button class="nut n1" style="width:100%;margin-top:8px" data-act="dong-to">Xong</button>`, { khiDong: () => veLai() });
}
function moChonNguonAnh(key) {
  moTo(`<h4>${esc(DIRECTION_PHOTOS.find(x => x.key === key).name)}</h4>
    <div class="hai"><button class="nut n1" data-act="chup" data-g="dir:${key}">📷 Chụp ảnh</button><button class="nut n2" data-act="chon" data-g="dir:${key}">🖼 Chọn ảnh có sẵn</button></div>`);
}

/* --- vị trí --- */
function layViTri() {
  return new Promise(ok => {
    if (!navigator.geolocation) { bao('Máy này không lấy được vị trí'); return ok(false); }
    bao('Đang lấy vị trí…', 20000);
    navigator.geolocation.getCurrentPosition(p => {
      if (!S.rec) return ok(false);
      S.rec.shop.location = { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracy: Math.round(p.coords.accuracy), source: 'gps', at: bayGio() };
      daSua(); bao('Đã lấy vị trí · sai số khoảng ' + Math.round(p.coords.accuracy) + ' m');
      if (S.tab === 'directions') veLai();
      ok(true);
    }, e => {
      bao(e.code === 1 ? 'Bạn chưa cho phép lấy vị trí. Bật quyền vị trí cho trình duyệt rồi thử lại.' : 'Không lấy được vị trí. Ra chỗ thoáng rồi thử lại.', 5000);
      ok(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

/* ================= Vị trí từ Google Maps ================= */
const HUE = { lat: 16.4637, lng: 107.5909 };
function cachHue(v) {
  const R = 6371, r = x => x * Math.PI / 180;
  const a = Math.sin(r(v.lat - HUE.lat) / 2) ** 2 + Math.cos(r(HUE.lat)) * Math.cos(r(v.lat)) * Math.sin(r(v.lng - HUE.lng) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}
function docToaDo(t) {
  t = String(t || '');
  try { t = decodeURIComponent(t); } catch { /* giữ nguyên */ }
  t = t.replace(/\+/g, ' ');
  const mau = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/,
    /\/(?:search|place|dir)\/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/,
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/,
  ];
  for (const m of mau) {
    const k = t.match(m);
    if (!k) continue;
    const lat = +k[1], lng = +k[2];
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
  }
  return null;
}
const timLinkMaps = t => (String(t || '').match(/https:\/\/\S+/g) || []).find(u => /goo\.gl\/|google\.[a-z.]+\/maps|maps\.google\./.test(u)) || null;
function loiCho(chu, link) { const e = new Error(chu); e.link = link; return e; }
async function docViTri(text) {
  let vt = docToaDo(text);
  if (vt) return vt;
  const link = timLinkMaps(text);
  if (!link) throw new Error('Không thấy tọa độ hay link Google Maps trong nội dung này.');
  if (!S.settings.url || !S.settings.secret) throw loiCho('Chưa nối Google Drive nên chưa đọc được link này.', link);
  if (!navigator.onLine) throw loiCho('Không có mạng.', link);
  let j;
  try { j = await goiDrive({ action: 'resolveLink', url: link }); } catch (e) {
    if (/Yêu cầu không rõ/.test(e.message)) throw new Error('Apps Script chưa cập nhật bản mới. Xem mục "Khi Claude gửi bản mã mới" trong hướng dẫn.');
    if (/Không có mạng|Không gọi được/.test(e.message)) throw loiCho(e.message, link);
    throw e;
  }
  vt = docToaDo(j.url);
  if (!vt) throw new Error('Link này không có vị trí. Nhấn giữ để thả ghim đúng chỗ quán rồi chia sẻ lại.');
  return vt;
}
async function hoiNeuXa(vt) {
  const km = cachHue(vt);
  return km <= 150 || hoi({ tieu: `Vị trí cách Huế khoảng ${km} km`, chu: 'Có thể chép nhầm. Vẫn dùng vị trí này?', co: 'Vẫn dùng' });
}
const viTriMap = vt => ({ lat: vt.lat, lng: vt.lng, accuracy: null, source: 'map', at: bayGio() });

async function moDanViTri() {
  let san = '';
  try { const t = await navigator.clipboard.readText(); if (docToaDo(t) || timLinkMaps(t)) san = t; } catch { /* không đọc được bộ nhớ tạm */ }
  moTo(`<h4>Dán vị trí từ Google Maps</h4>
    <p class="nho">Trong Google Maps: nhấn giữ đúng chỗ quán để thả ghim → chạm dòng tọa độ trên ô tìm kiếm để chép (hoặc Chia sẻ → Sao chép đường liên kết). Rồi dán vào đây.</p>
    <textarea class="o" id="dan-vt" rows="2" placeholder="16.472183, 107.588941 hoặc link Google Maps">${esc(san)}</textarea>
    <div id="kq-vt"></div>
    <div class="hai" style="margin-top:12px"><button class="nut n3" data-act="dong-to">Thôi</button><button class="nut n1" data-act="dan-vt-ok">Dùng vị trí này</button></div>`);
}
async function xacNhanDanViTri() {
  const t = $('#dan-vt').value.trim(), o = $('#kq-vt'), r = S.rec;
  if (!t) { o.innerHTML = '<div class="ok loi">Chưa dán gì.</div>'; return; }
  o.innerHTML = '<div class="ok">Đang đọc…</div>';
  let vt;
  try { vt = await docViTri(t); } catch (e) {
    if (!e.link) { o.innerHTML = `<div class="ok loi">${esc(e.message)}</div>`; return; }
    r.meta.viTriCho = e.link; daSua(); dongTo(); veLai();
    return bao(e.message + ' Trang sẽ tự đọc khi có mạng và đã nối Drive.', 5000);
  }
  dongToCb = null; dongTo();
  if (!await hoiNeuXa(vt)) return veLai();
  r.shop.location = viTriMap(vt); r.meta.viTriCho = '';
  daSua(); await veLai();
  bao('Đã cập nhật vị trí. Bấm Lưu để gửi lên Drive.', 3500);
}

/* Nhận vị trí chia sẻ từ Google Maps (trang đã cài ra màn hình chính, Android) */
let CHIA_SE = null;
async function nhanChiaSe(text) {
  let vt = null, cho = '';
  bao('Đang đọc vị trí…', 20000);
  try { vt = await docViTri(text); $('#bao').hidden = true; } catch (e) {
    if (!e.link) return bao(e.message, 6000);
    cho = e.link; bao(e.message + ' Trang sẽ tự đọc sau.', 4000);
  }
  if (vt && !await hoiNeuXa(vt)) return;
  CHIA_SE = { vt, cho };
  moChonQuanVT();
}
function moChonQuanVT() {
  const { vt } = CHIA_SE, dangMo = localStorage.getItem('quan-dang-mo');
  const ds = S.shops.filter(r => !r.shop.archived)
    .sort((a, b) => (b.uid === dangMo) - (a.uid === dangMo) || (b.meta.touchedAt || b.shop.updatedAt).localeCompare(a.meta.touchedAt || a.shop.updatedAt));
  moTo(`<h4>Gán vị trí này cho quán nào?</h4>
    <p class="nho">${vt ? `📍 ${vt.lat}, ${vt.lng}` : '⏳ Link Google Maps, sẽ đọc khi có mạng'}</p>
    <button class="radio" data-act="vt-quan-moi"><i></i>＋ Quán mới</button>
    <div class="ds-chon">${ds.map(r => `<button data-act="vt-quan" data-uid="${r.uid}"><span>${esc(r.shop.name || 'Quán chưa có tên')}${r.uid === dangMo ? ' <small>· đang nhập</small>' : ''}</span><small>${r.shop.location ? 'đã có vị trí' : 'chưa có vị trí'}</small></button>`).join('')}</div>`,
  { khiDong: () => { CHIA_SE = null; } });
}
async function ganChiaSe(r) {
  const { vt, cho } = CHIA_SE; CHIA_SE = null;
  dongToCb = null; dongTo();
  if (vt) { r.shop.location = viTriMap(vt); r.meta.viTriCho = ''; } else r.meta.viTriCho = cho;
  r.meta.dirty = true; r.meta.touchedAt = bayGio();
  await dbPut('shops', r).catch(loiBoNho);
  moQuan(r, r.meta.sync === 'new' && !r.shop.name ? 'info' : 'directions');
  bao(vt ? 'Đã cập nhật vị trí. Bấm Lưu để gửi lên Drive.' : 'Đã ghi link, sẽ đọc vị trí khi có mạng.', 3500);
}
let DANG_DOC_CHO = false;
async function docViTriCho() {
  if (DANG_DOC_CHO || !navigator.onLine || !S.settings.url) return;
  DANG_DOC_CHO = true;
  for (const r of S.shops.filter(x => x.meta.viTriCho)) {
    try {
      const vt = await docViTri(r.meta.viTriCho);
      r.shop.location = viTriMap(vt); r.meta.viTriCho = ''; r.meta.dirty = true; r.meta.touchedAt = bayGio();
      await dbPut('shops', r);
      bao(`Đã đọc vị trí cho “${r.shop.name || 'quán chưa có tên'}”. Bấm Lưu để gửi.`, 3500);
      if (S.rec === r && S.tab === 'directions') veLai(); else if (S.view === 'list') veLai();
    } catch (e) {
      if (!e.link) { r.meta.viTriCho = ''; await dbPut('shops', r); bao(e.message, 5000); }
    }
  }
  DANG_DOC_CHO = false;
}

/* ================= Lưu ================= */
function donQuan(s) {
  s.name = donY(s.name);
  s.address = donDoan(s.address); s.ward = donDoan(s.ward); s.parking = donDoan(s.parking);
  s.intro = donDoan(s.intro); s.directions = donDoan(s.directions); s.closedNote = donDoan(s.closedNote);
  s.social = String(s.social || '').trim(); s.privateNote = String(s.privateNote || '').trim();
  for (const k of ['pros', 'cons', 'tips']) s[k] = s[k].map(donY).filter(Boolean);
  s.phones = s.phones.map(p => p.trim()).filter(Boolean);
  s.hours = s.hours.filter(h => h.open || h.close);
  s.priceItems = s.priceItems.map(p => ({ name: donY(p.name), price: p.price === '' || p.price == null ? '' : Number(p.price), unit: p.unit || '' })).filter(p => p.name || p.price !== '');
  for (const k of ['priceFrom', 'priceTo']) s[k] = s[k] === '' || s[k] == null ? '' : Number(s[k]);
  if (!s.priceUnit && !laRutGon(s)) s.priceUnit = CAT(s.category)?.unit || '';
  for (const fd of EXTRA_FIELDS[s.category] || []) {
    const v = s.extra[fd.key];
    if (fd.type === 'text' && typeof v === 'string') s.extra[fd.key] = donDoan(v);
    if (fd.type === 'number' && v !== '' && v != null) s.extra[fd.key] = Number(v);
    if (fd.type === 'times' && Array.isArray(v)) s.extra[fd.key] = v.filter(Boolean).sort();
  }
  // bỏ ô riêng của loại hình khác (khi đã đổi mục lớn)
  const keys = new Set((EXTRA_FIELDS[s.category] || []).map(f => f.key));
  for (const k of Object.keys(s.extra)) if (!keys.has(k) || s.extra[k] === '' || s.extra[k] === false || (Array.isArray(s.extra[k]) && !s.extra[k].length)) delete s.extra[k];
}
const NHOM_SUA = [
  ['phân loại', ['category', 'subcategories', 'mainSubcategory', 'name']], ['giờ mở cửa', ['hours', 'closedDays', 'closedNote', 'mayRunOut']],
  ['giá tham khảo', ['priceFrom', 'priceTo', 'priceUnit']], ['giới thiệu', ['intro']], ['ưu điểm', ['pros']], ['nhược điểm', ['cons']],
  ['mẹo nhỏ', ['tips']], ['vị trí', ['address', 'ward', 'location']], ['chỉ đường', ['directions', 'parking']], ['liên hệ', ['phones', 'social']],
  ['đơn giá', ['priceItems', 'payment']], ['tiện ích', ['amenities']], ['thông tin riêng', ['extra']], ['quản lý', ['operatingStatus', 'unusual', 'privateNote']],
];
function moTaSua(cu, moi, boNhom = []) {
  if (!cu) return 'Tạo mới';
  const j = v => JSON.stringify(v ?? null);
  const doi = NHOM_SUA.filter(([t, ks]) => !boNhom.includes(t) && ks.some(k => j(cu[k]) !== j(moi[k]))).map(([t]) => t);
  const a = new Map(tatCaAnh(cu).map(p => [p.id, p])), b = new Map(tatCaAnh(moi).map(p => [p.id, p]));
  const them = [...b.keys()].filter(k => !a.has(k)).length, bot = [...a.keys()].filter(k => !b.has(k)).length;
  const nguon = [...b.keys()].some(k => a.has(k) && (a.get(k).source !== b.get(k).source || a.get(k).link !== b.get(k).link));
  const bia = cu.photos[0]?.id !== moi.photos[0]?.id && !them && !bot;
  const phan = [];
  if (doi.length) phan.push('sửa ' + doi.join(', '));
  if (them) phan.push(`thêm ${them} ảnh`);
  if (bot) phan.push(`xóa ${bot} ảnh`);
  if (nguon || bia) phan.push('sửa thông tin ảnh');
  return phan.length ? donY(phan.join(', ')) : '';
}
async function bamLuu() {
  const r = S.rec, s = r.shop;
  if (!s.category) { bao('Chọn mục lớn trước đã'); return chuyenTab('info'); }
  if (!String(s.name).trim()) { bao('Nhập tên quán trước đã'); chuyenTab('info'); return setTimeout(() => $('[data-f="name"]')?.focus(), 80); }
  if (!s.location && r.meta.sync === 'new') {
    const lay = await hoi({ tieu: 'Chưa lấy vị trí quán', chu: 'Bạn đang ở quán không? Lấy vị trí ngay để chỉ đường cho đúng.', co: '📍 Lấy ngay', khong: 'Để sau' });
    if (lay) await layViTri();
  }
  await luuThat();
}
async function luuThat(ghiThem = '', boNhom = []) {
  const r = S.rec, s = r.shop;
  donQuan(s);
  const cu = r.meta.saved ? JSON.parse(r.meta.saved) : null;
  let moTa = moTaSua(cu, s, boNhom);
  if (ghiThem) moTa = ghiThem + (moTa && cu ? ' · ' + moTa.toLowerCase() : '');
  if (!moTa) moTa = 'Lưu lại, không đổi gì';
  const t = bayGio();
  s.history.push({ at: t, text: moTa });
  s.updatedAt = t;
  if (!s.id) {
    let id;
    do { id = (slug(s.name) || 'quan') + '-' + rid(4); } while (S.shops.some(x => x.shop.id === id));
    s.id = id;
  }
  r.meta.sync = 'pending'; r.meta.dirty = false; r.meta.error = '';
  r.meta.saved = JSON.stringify(s); r.meta.savedAt = t; r.meta.touchedAt = t;
  clearTimeout(henLuu);
  try { await dbPut('shops', r); } catch (e) { return loiBoNho(e); }
  S.rec = null;
  history.back();
  if (S.view !== 'list') { S.view = 'list'; ve(); }
  bao(S.settings.url ? 'Đã lưu · đang gửi lên Drive' : 'Đã lưu trong máy · chưa nối Drive');
  dongBo();
}
function chuyenTab(k) {
  if (S.tab === k) return;
  S.tab = k;
  ve().then(() => window.scrollTo(0, 0));
}

/* --- lưu trữ --- */
let LUU_TRU = { reason: 'temporarilyClosed', note: '' };
function moLuuTru() {
  moTo(`<h4>Đưa vào lưu trữ</h4><p class="nho">Quán sẽ ẩn khỏi danh sách và không đưa lên app. Dữ liệu, ảnh trên Drive giữ nguyên. Lấy lại được bất cứ lúc nào.</p>
    ${ARCHIVE_REASONS.map(a => `<button class="radio ${LUU_TRU.reason === a.key ? 'on' : ''}" data-act="ly-do" data-k="${a.key}"><i></i>${a.name}</button>`).join('')}
    <textarea class="o" rows="1" id="ly-do-ghi" placeholder="Ghi chú thêm (không bắt buộc)" style="margin:2px 0 14px">${esc(LUU_TRU.note)}</textarea>
    <div class="hai"><button class="nut n3" data-act="dong-to">Thôi</button><button class="nut n1" data-act="luu-tru-ok">Đưa vào lưu trữ</button></div>`);
}
async function xacNhanLuuTru() {
  const r = S.rec, s = r.shop;
  if (!s.category || !String(s.name).trim()) { dongTo(); bao('Cần có mục lớn và tên quán trước khi lưu trữ'); return chuyenTab('info'); }
  LUU_TRU.note = $('#ly-do-ghi')?.value.trim() || '';
  s.archived = { reason: LUU_TRU.reason, note: LUU_TRU.note, at: bayGio() };
  if (LUU_TRU.reason === 'temporarilyClosed') s.operatingStatus = 'paused';
  dongTo();
  const ten = ARCHIVE_REASONS.find(a => a.key === LUU_TRU.reason).name;
  await luuThat('Đưa vào lưu trữ: ' + (LUU_TRU.reason === 'other' && LUU_TRU.note ? LUU_TRU.note : ten), ['quản lý']);
  LUU_TRU = { reason: 'temporarilyClosed', note: '' };
}

/* ================= Gửi lên Google Drive ================= */
async function goiDrive(yeuCau, cai = S.settings) {
  let res;
  try {
    res = await fetch(cai.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...yeuCau, secret: cai.secret }), redirect: 'follow' });
  } catch (e) {
    throw new Error(navigator.onLine ? 'Không gọi được Apps Script. Kiểm tra lại link.' : 'Không có mạng');
  }
  const t = await res.text();
  let j;
  try { j = JSON.parse(t); } catch { throw new Error('Link Apps Script chưa đúng (phải là link /exec, quyền "Bất kỳ ai").'); }
  if (!j.ok) throw new Error(j.error || 'Lỗi không rõ');
  return j;
}
function sangBase64(blob) {
  return new Promise((ok, loi) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1]);
    fr.onerror = () => loi(fr.error);
    fr.readAsDataURL(blob);
  });
}
function xuatShop(s) {
  const c = CAT(s.category);
  return {
    ...s,
    categoryName: c?.name || '',
    subcategories: s.subcategories.map(id => ({ id, name: tenSub(id), icon: SUB(id)?.icon || '' })),
    mainSubcategory: s.mainSubcategory ? { id: s.mainSubcategory, name: tenSub(s.mainSubcategory) } : null,
    exportedAt: bayGio(),
  };
}
async function guiQuan(r) {
  const mocLuu = r.meta.savedAt;
  const snap = JSON.parse(r.meta.saved);
  const anh = tatCaAnh(snap);
  const daGui = new Set(r.meta.sentPhotos || []);
  for (const p of anh) {
    if (daGui.has(p.file)) continue;
    const blob = await dbGet('blobs', p.id);
    if (!blob) continue;
    await goiDrive({ action: 'savePhoto', id: snap.id, name: p.file, base64: await sangBase64(blob), mime: 'image/jpeg' });
    daGui.add(p.file);
    r.meta.sentPhotos = [...daGui];
    await dbPut('shops', r);
  }
  await goiDrive({ action: 'saveShop', id: snap.id, data: xuatShop(snap) });
  await goiDrive({ action: 'cleanPhotos', id: snap.id, keep: anh.map(p => p.file) });
  r.meta.sentPhotos = anh.map(p => p.file);
  r.meta.error = '';
  if (r.meta.savedAt === mocLuu) { r.meta.sync = 'synced'; r.meta.lastSyncAt = bayGio(); }
  await dbPut('shops', r);
  await donAnhThua(r);
}
async function donAnhThua(r) {
  const dung = new Set(tatCaAnh(r.shop).map(p => p.id));
  if (r.meta.saved) tatCaAnh(JSON.parse(r.meta.saved)).forEach(p => dung.add(p.id));
  const bo = (r.meta.blobIds || []).filter(id => !dung.has(id));
  for (const id of bo) { await dbDel('blobs', id).catch(() => {}); if (URLS.has(id)) { URL.revokeObjectURL(URLS.get(id)); URLS.delete(id); } }
  r.meta.blobIds = (r.meta.blobIds || []).filter(id => dung.has(id));
  await dbPut('shops', r);
}
async function dongBo() {
  const sy = S.sync;
  if (sy.running) { sy.again = true; return; }
  if (!S.settings.url || !S.settings.secret || !navigator.onLine) { capNhatBanner(); return; }
  const ds = S.shops.filter(r => r.meta.sync === 'pending');
  if (!ds.length && !S.catalog.dirty) return;
  Object.assign(sy, { running: true, done: 0, total: ds.length, error: '' });
  capNhatBanner();
  try {
    if (S.catalog.dirty) { await goiDrive({ action: 'saveCatalog', data: xuatCatalog() }); S.catalog.dirty = false; await luuCatalog(false); }
    for (const r of ds) {
      try { await guiQuan(r); } catch (e) { r.meta.error = e.message; await dbPut('shops', r); throw e; }
      sy.done++; capNhatBanner();
    }
  } catch (e) { sy.error = e.message; }
  sy.running = false;
  if (S.view === 'list') veLai(); else capNhatBanner();
  if (sy.again) { sy.again = false; if (!sy.error) dongBo(); }
  else if (!sy.error && ds.length) bao(`Đã gửi ${ds.length} quán lên Drive`);
}
window.addEventListener('online', () => { S.sync.error = ''; dongBo(); docViTriCho(); });
window.addEventListener('offline', capNhatBanner);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') dongBo(); });
setInterval(() => { if (!S.sync.error) dongBo(); }, 60000);

/* ================= Cài đặt ================= */
function veCaiDat() {
  const st = S.settings;
  const theoLoai = CATEGORIES.map(c => {
    const subs = S.catalog.subs.filter(m => m.cat === c.key);
    if (!subs.length) return '';
    return `<div class="nhom-muc">${esc(c.name)}</div>` + subs.map(m => {
      const n = S.shops.filter(r => r.shop.subcategories.includes(m.id)).length;
      return `<button class="dm" data-act="muc-sua" data-id="${m.id}"><span class="ic2">${esc(m.icon || m.name[0])}</span><span class="t">${esc(m.name)} <small>· ${n} quán</small></span>✎</button>`;
    }).join('');
  }).join('');
  const chuaSaoLuu = S.shops.filter(r => r.meta.sync !== 'new' && (!r.meta.backedUpAt || r.meta.backedUpAt < (r.shop.updatedAt || ''))).length;
  return `<div class="dau"><button class="tron" data-act="lui" aria-label="Quay lại">‹</button><h2>Cài đặt</h2></div>
  <div class="than">
    <div class="the"><h3>Kết nối Google Drive</h3>
      <label class="l">Link Apps Script</label><input class="o" id="cd-url" type="url" value="${esc(st.url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off">
      <label class="l">Mã bí mật</label><div class="dong"><input class="o" id="cd-ma" type="password" value="${esc(st.secret)}" autocomplete="off"><button class="x" data-act="hien-ma" aria-label="Hiện mã">👁</button></div>
      <div class="hai" style="margin-top:10px"><button class="nut n1" data-act="ket-noi">Lưu & thử kết nối</button>${st.folderUrl ? `<a class="nut n3" href="${esc(st.folderUrl)}" target="_blank" rel="noopener">Mở thư mục</a>` : '<span></span>'}</div>
      <div id="kq-ket-noi"></div>
      <div class="vien-chu" style="font-size:12px;color:var(--xam);margin-top:8px">Link và mã chỉ lưu trong điện thoại này. Cách lấy: xem hướng dẫn cài Google Drive.</div></div>
    <div class="the"><h3>Mục chung <small>sửa, xóa, gộp</small></h3>${theoLoai}</div>
    <div class="the"><h3>Sao lưu dự phòng</h3>
      <div class="vien-chu" style="font-size:13px;color:var(--xam);margin-bottom:10px">Xuất 1 file nén (mỗi quán 1 thư mục) để cất vào Drive, Zalo… Dùng khi đổi hoặc mất điện thoại.</div>
      <button class="nut n2" style="width:100%" data-act="sao-luu" data-k="moi" ${chuaSaoLuu ? '' : 'disabled'}>Sao lưu quán mới / vừa sửa (${chuaSaoLuu})</button>
      <div class="hai" style="margin-top:8px"><button class="nut n3" data-act="sao-luu" data-k="het">Sao lưu tất cả (${S.shops.filter(r => r.meta.sync !== 'new').length})</button><button class="nut n3" data-act="nhap-lai">Nhập lại từ file</button></div></div>
    <div class="vien-chu" style="text-align:center;font-size:12px;color:var(--xam)">Nhập quán Huế · bản ${PHIEN_BAN}</div>
  </div>`;
}
async function ketNoi() {
  const url = $('#cd-url').value.trim(), secret = $('#cd-ma').value.trim();
  const o = $('#kq-ket-noi');
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) { o.innerHTML = '<div class="ok loi">Link phải bắt đầu bằng https://script.google.com/ và kết thúc bằng /exec</div>'; return; }
  if (secret.length < 12) { o.innerHTML = '<div class="ok loi">Mã bí mật phải có ít nhất 12 ký tự, giống hệt giá trị SECRET trong Apps Script.</div>'; return; }
  o.innerHTML = '<div class="ok">Đang thử…</div>';
  try {
    const j = await goiDrive({ action: 'ping' }, { url, secret });
    S.settings = { url, secret, folderUrl: j.folderUrl || '' };
    await dbPut('kv', S.settings, 'settings');
    S.sync.error = '';
    await veLai();
    $('#kq-ket-noi').innerHTML = '<div class="ok">✓ Đã kết nối · thư mục “Du lieu quan Hue”</div>';
    dongBo(); docViTriCho();
  } catch (e) {
    o.innerHTML = `<div class="ok loi">${esc(e.message)}</div>`;
  }
}
function moSuaMuc(id) {
  const m = SUB(id); if (!m) return;
  const n = S.shops.filter(r => r.shop.subcategories.includes(id)).length;
  const khac = S.catalog.subs.filter(x => x.cat === m.cat && x.id !== id);
  moTo(`<h4>Sửa mục chung</h4><p class="nho">${esc(CAT(m.cat).name)} · ${n} quán đang dùng</p>
    <label class="l" style="margin-top:0">Tên</label><input class="o" id="muc-ten" value="${esc(m.name)}">
    <label class="l">Biểu tượng <small>(không bắt buộc, vd. ⛽)</small></label><input class="o" id="muc-icon" value="${esc(m.icon || '')}" maxlength="4">
    <button class="nut n1" style="width:100%;margin-top:10px" data-act="muc-luu" data-id="${id}">Lưu</button>
    ${khac.length ? `<label class="l">Gộp vào mục khác <small>(quán chuyển sang mục đó, mục này bị xóa)</small></label>
      <div class="dong"><select class="o" id="muc-gop">${khac.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select><button class="nut n2" data-act="muc-gop" data-id="${id}">Gộp</button></div>` : ''}
    <button class="nut n-do" style="width:100%;margin-top:14px" data-act="muc-xoa" data-id="${id}" ${n ? 'disabled' : ''}>Xóa mục này${n ? ' (đang có quán dùng, hãy gộp)' : ''}</button>`);
}
async function danhDauGuiLai(loc) {
  for (const r of S.shops) {
    if (!loc(r)) continue;
    if (r.meta.sync === 'synced') r.meta.sync = 'pending';
    await dbPut('shops', r);
  }
}
async function suaMuc(id) {
  const m = SUB(id), ten = donY($('#muc-ten').value);
  if (!ten) return bao('Tên không được để trống');
  m.name = ten; m.icon = $('#muc-icon').value.trim();
  await luuCatalog();
  await danhDauGuiLai(r => r.shop.subcategories.includes(id));
  dongTo(); veLai(); bao('Đã đổi. Các quán dùng mục này sẽ gửi lại lên Drive.'); dongBo();
}
async function gopMuc(id) {
  const dich = $('#muc-gop').value, m = SUB(id), d = SUB(dich);
  if (!await hoi({ tieu: `Gộp “${m.name}” vào “${d.name}”?`, co: 'Gộp' })) return;
  const doi = s => {
    if (!s.subcategories.includes(id)) return;
    s.subcategories = [...new Set(s.subcategories.map(x => (x === id ? dich : x)))];
    if (s.mainSubcategory === id) s.mainSubcategory = dich;
  };
  for (const r of S.shops) {
    if (!r.shop.subcategories.includes(id) && !(r.meta.saved || '').includes(id)) continue;
    doi(r.shop);
    if (r.meta.saved) { const sn = JSON.parse(r.meta.saved); doi(sn); r.meta.saved = JSON.stringify(sn); }
    if (r.meta.sync === 'synced') r.meta.sync = 'pending';
    await dbPut('shops', r);
  }
  S.catalog.subs = S.catalog.subs.filter(x => x.id !== id);
  S.filter.subs = S.filter.subs.filter(x => x !== id); luuLoc();
  await luuCatalog();
  veLai(); bao('Đã gộp'); dongBo();
}
async function xoaMuc(id) {
  if (!await hoi({ tieu: `Xóa mục “${tenSub(id)}”?`, co: 'Xóa', nguy: true })) return;
  S.catalog.subs = S.catalog.subs.filter(x => x.id !== id);
  S.filter.subs = S.filter.subs.filter(x => x !== id); luuLoc();
  await luuCatalog();
  veLai(); bao('Đã xóa mục'); dongBo();
}

/* ================= Sao lưu: file nén ================= */
const BANG_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = BANG_CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function taoZip(files) {
  const enc = new TextEncoder(), phan = [], muc = [];
  let off = 0;
  for (const f of files) {
    const ten = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true);
    h.setUint16(26, ten.length, true); h.setUint16(28, 0, true);
    phan.push(h.buffer, ten, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true);
    c.setUint16(28, ten.length, true); c.setUint32(42, off, true);
    muc.push(c.buffer, ten);
    off += 30 + ten.length + n;
  }
  const co = muc.reduce((a, b) => a + b.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, co, true); e.setUint32(16, off, true);
  return new Blob([...phan, ...muc, e.buffer], { type: 'application/zip' });
}
async function docZip(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer()), dv = new DataView(buf.buffer);
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('File không phải file sao lưu');
  const soMuc = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder(), ra = [];
  for (let k = 0; k < soMuc; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('File sao lưu bị hỏng');
    const cach = dv.getUint16(p + 10, true), nen = dv.getUint32(p + 20, true);
    const lt = dv.getUint16(p + 28, true), le = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const ten = dec.decode(buf.subarray(p + 46, p + 46 + lt));
    const bd = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    let data = buf.subarray(bd, bd + nen);
    if (cach === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (cach !== 0) throw new Error('File sao lưu dùng kiểu nén lạ');
    if (!ten.endsWith('/')) ra.push({ name: ten, data });
    p += 46 + lt + le + lc;
  }
  return ra;
}
async function saoLuu(kieu) {
  const ds = S.shops.filter(r => r.meta.sync !== 'new' && (kieu === 'het' || !r.meta.backedUpAt || r.meta.backedUpAt < (r.shop.updatedAt || '')));
  if (!ds.length) return bao('Không có quán nào cần sao lưu');
  bao('Đang tạo file sao lưu…', 30000);
  const enc = new TextEncoder(), files = [];
  files.push({ name: 'catalog.json', data: enc.encode(JSON.stringify(xuatCatalog(), null, 2)) });
  for (const r of ds) {
    const thu = r.shop.id || r.uid;
    files.push({ name: `${thu}/shop.json`, data: enc.encode(JSON.stringify(xuatShop(r.shop), null, 2)) });
    files.push({ name: `${thu}/record.json`, data: enc.encode(JSON.stringify({ uid: r.uid, shop: r.shop, meta: { sync: r.meta.sync, saved: r.meta.saved, savedAt: r.meta.savedAt, lastSyncAt: r.meta.lastSyncAt, sentPhotos: r.meta.sentPhotos, touchedAt: r.meta.touchedAt, dirty: r.meta.dirty } })) });
    const anh = new Map();
    tatCaAnh(r.shop).forEach(p => anh.set(p.id, p));
    if (r.meta.saved) tatCaAnh(JSON.parse(r.meta.saved)).forEach(p => anh.set(p.id, p));
    for (const p of anh.values()) {
      const b = await dbGet('blobs', p.id);
      if (b) files.push({ name: `${thu}/${p.file}`, data: new Uint8Array(await b.arrayBuffer()) });
    }
  }
  const d = new Date();
  const ten = `sao-luu-nhap-quan-${d.getFullYear()}${hai(d.getMonth() + 1)}${hai(d.getDate())}-${hai(d.getHours())}${hai(d.getMinutes())}.zip`;
  const file = new File([taoZip(files)], ten, { type: 'application/zip' });
  let xong = false;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: ten }); xong = true; } catch (e) { if (e.name === 'AbortError') return bao('Đã hủy sao lưu'); }
  }
  if (!xong) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = ten; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const t = bayGio();
  for (const r of ds) { r.meta.backedUpAt = t; await dbPut('shops', r); }
  await veLai();
  bao(`Đã sao lưu ${ds.length} quán`);
}
async function nhapLai(file) {
  if (!file) return;
  try {
    bao('Đang đọc file sao lưu…', 30000);
    const ds = await docZip(file);
    const theoTen = new Map(ds.map(f => [f.name, f.data]));
    const dec = new TextDecoder();
    let them = 0, giu = 0;
    const cat = theoTen.get('catalog.json');
    if (cat) {
      const c = JSON.parse(dec.decode(cat));
      for (const m of c.subcategories || []) if (!SUB(m.id)) S.catalog.subs.push(m);
      await luuCatalog();
    }
    for (const f of ds.filter(x => x.name.endsWith('/record.json'))) {
      const thu = f.name.slice(0, -'record.json'.length);
      const rec = JSON.parse(dec.decode(f.data));
      const cu = S.shops.find(r => r.uid === rec.uid);
      if (cu && (cu.meta.touchedAt || '') >= (rec.meta.touchedAt || '')) { giu++; continue; }
      const anh = new Map();
      tatCaAnh(rec.shop).forEach(p => anh.set(p.id, p));
      if (rec.meta.saved) tatCaAnh(JSON.parse(rec.meta.saved)).forEach(p => anh.set(p.id, p));
      const ids = [];
      for (const p of anh.values()) {
        const d = theoTen.get(thu + p.file);
        if (d) { await dbPut('blobs', new Blob([d], { type: 'image/jpeg' }), p.id); ids.push(p.id); }
      }
      const r = { uid: rec.uid, shop: rec.shop, meta: { ...rec.meta, blobIds: ids, error: '' } };
      if (cu) Object.assign(cu, r); else S.shops.push(r);
      await dbPut('shops', cu || r);
      them++;
    }
    await veLai();
    bao(`Đã nhập ${them} quán${giu ? `, giữ nguyên ${giu} quán mới hơn trong máy` : ''}`, 4000);
  } catch (e) { bao('Không nhập được: ' + e.message, 5000); }
}

/* ================= Xem trước ================= */
function xemTruoc() {
  const s = sao(S.rec.shop); donQuan(s);
  const c = CAT(s.category), rg = laRutGon(s);
  const bia = biaQuan(s);
  const gio = s.hours.filter(h => h.open && h.close).map(h => `${gioNgan(h.open)} – ${gioNgan(h.close)}`).join(', ');
  const nghi = s.closedDays.length ? 'Nghỉ ' + s.closedDays.map(i => WEEKDAYS[i]).join(', ') : '';
  const gia = s.priceFrom !== '' || s.priceTo !== '' ? `${[s.priceFrom, s.priceTo].filter(x => x !== '').join(' – ')}k ${s.priceUnit}` : '';
  const ds = a => `<ul>${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const nho = s.photos.length > 1 ? `<div class="nho-anh">${s.photos.map(p => `<div style="${nenAnh(p.id)}"></div>`).join('')}</div>` : '';
  const them = (EXTRA_FIELDS[s.category] || []).filter(f => s.extra[f.key] !== undefined).map(f => {
    const v = s.extra[f.key];
    return f.type === 'check' ? esc(f.label) : `${esc(f.label)}: ${esc(Array.isArray(v) ? v.map(gioNgan).join(', ') : v)}${f.suffix ? ' ' + f.suffix : ''}`;
  });
  const tienIch = AMENITIES.filter(a => s.amenities.includes(a.key)).map(a => a.name).concat(them);
  const anhCd = DIRECTION_PHOTOS.filter(d => s.directionPhotos[d.key]);
  const coMeo = gio || gia || s.tips.length || s.mayRunOut;
  const tt = s.operatingStatus !== 'open' ? `<div class="luu-tru-bao">${esc(OPERATING_STATUS.find(o => o.key === s.operatingStatus).name)}</div>` : '';
  const html = `<div class="xt"><div class="anh-bia" style="${bia ? nenAnh(bia.id) : ''}">
      <button class="tron" data-act="dong-xt" aria-label="Đóng">‹</button>${gio ? `<div class="gio-anh">${esc(gio)}</div>` : ''}
      <div class="ten"><h2>${esc(s.name || 'Tên quán')}</h2>${s.address ? `<div class="dc">${esc(s.address)}${s.ward ? ', ' + esc(s.ward) : ''}</div>` : ''}</div></div>
    ${nho}
    <div class="noi">${tt}
      ${s.intro && !rg ? `<p class="gt">${esc(s.intro)}</p>` : ''}
      ${s.pros.length || s.cons.length ? `<div class="un">${s.pros.length ? `<div><h4>Ưu điểm</h4>${ds(s.pros)}</div>` : ''}${s.cons.length ? `<div><h4>Nhược điểm</h4>${ds(s.cons)}</div>` : ''}</div>` : ''}
      ${coMeo ? `<div class="meo"><div class="g2">${gio ? `<div><b>Giờ mở cửa</b>${esc(gio)}${nghi ? '<br>' + nghi : ''}${s.mayRunOut ? '<br>Có thể hết sớm' : ''}</div>` : ''}${gia && !rg ? `<div><b>Giá tham khảo</b>${esc(gia)}</div>` : ''}</div>
        ${s.tips.length ? `${gio || gia ? '<hr>' : ''}<h5>ⓘ Mẹo nhỏ</h5>${ds(s.tips)}` : ''}</div>` : ''}
      ${s.directions || anhCd.length || s.phones.length || s.location ? `<div class="the"><h3>Chỉ đường</h3>${s.directions ? `<p class="gt" style="margin-bottom:8px">${esc(s.directions)}</p>` : ''}
        ${s.parking ? `<p class="gt" style="margin-bottom:8px">Gửi xe: ${esc(s.parking)}</p>` : ''}
        ${anhCd.length ? `<div class="bon">${anhCd.map(d => `<div style="${nenAnh(s.directionPhotos[d.key].id)}"></div>`).join('')}</div>` : ''}
        <div class="hai" style="margin-top:8px">${s.location ? `<a class="nut n2" href="https://www.google.com/maps?q=${s.location.lat},${s.location.lng}" target="_blank" rel="noopener">Google Map</a>` : '<span></span>'}${s.phones[0] ? `<a class="nut n1" href="tel:${esc(s.phones[0])}">Gọi ${esc(s.phones[0])}</a>` : ''}</div></div>` : ''}
      ${s.priceItems.length && !rg ? `<div class="the"><h3>${esc(c?.priceItemsTitle || 'Đơn giá')}</h3><div class="dgia">${s.priceItems.map(p => `<div><span>${esc(p.name)}</span><b>${p.price !== '' ? esc(p.price) + 'k' : ''} ${esc(p.unit)}</b></div>`).join('')}</div></div>` : ''}
      ${tienIch.length ? `<div class="tag">${tienIch.map(t => `<span>${t}</span>`).join('')}</div>` : ''}
    </div></div>`;
  document.body.insertAdjacentHTML('beforeend', html);
  history.pushState({ view: S.view, xt: 1 }, '');
}

/* ================= Sự kiện ================= */
document.addEventListener('click', async e => {
  if (e.target.id === 'lop') return dongTo();
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const d = b.dataset, r = S.rec, s = r?.shop;
  switch (d.act) {
    case 'hoi-co': return HOI?.(true);
    case 'hoi-khong': return HOI?.(false);
    case 'dong-to': return dongTo();
    case 'lui': return history.back();
    case 'cai-dat': return di('settings');
    case 'gui': S.sync.error = ''; return dongBo();
    case 'quan-moi': return taoQuanMoi();
    case 'mo': return moQuan(S.shops.find(x => x.uid === d.uid));
    case 'trang-thai': S.filter.status = d.k; luuLoc(); return veLai();
    case 'loc': return moLoc();
    case 'loc-cat': {
      const L = LOC_TAM;
      if (L.cats.includes(d.k)) { L.cats = L.cats.filter(x => x !== d.k); L.subs = L.subs.filter(id => SUB(id)?.cat !== d.k); } else L.cats.push(d.k);
      return veLoc();
    }
    case 'loc-sub': LOC_TAM.subs = LOC_TAM.subs.includes(d.k) ? LOC_TAM.subs.filter(x => x !== d.k) : [...LOC_TAM.subs, d.k]; return veLoc();
    case 'loc-xoa': LOC_TAM = { cats: [], subs: [] }; return veLoc();
    case 'loc-xem': Object.assign(S.filter, LOC_TAM); luuLoc(); dongTo(); return veLai();
    case 'bo-loc-cat': S.filter.cats = S.filter.cats.filter(x => x !== d.k); S.filter.subs = S.filter.subs.filter(id => SUB(id)?.cat !== d.k); luuLoc(); return veLai();
    case 'bo-loc-sub': S.filter.subs = S.filter.subs.filter(x => x !== d.k); luuLoc(); return veLai();

    case 'tab': return chuyenTab(d.tab);
    case 'luu': return bamLuu();
    case 'xem-truoc': return xemTruoc();
    case 'dong-xt': return history.back();
    case 'tick': datDuong(s, d.f, !layDuong(s, d.f)); b.classList.toggle('on'); return daSua();
    case 'tien-ich': s.amenities = s.amenities.includes(d.k) ? s.amenities.filter(x => x !== d.k) : [...s.amenities, d.k]; b.classList.toggle('on'); return daSua();
    case 'ngay': { const i = +d.i; s.closedDays = s.closedDays.includes(i) ? s.closedDays.filter(x => x !== i) : [...s.closedDays, i].sort(); b.classList.toggle('on'); return daSua(); }
    case 'gio-them': s.hours.push({ open: '', close: '' }); daSua(); return veLai();
    case 'gio-bo': s.hours.splice(+d.i, 1); daSua(); return veLai();
    case 'sdt-them': s.phones.push(''); daSua(); await veLai(); return $$('[data-ph]').pop()?.focus();
    case 'sdt-bo': s.phones.splice(+d.i, 1); daSua(); return veLai();
    case 'et-them': (s.extra[d.k] ??= []).push(''); daSua(); return veLai();
    case 'et-bo': s.extra[d.k].splice(+d.i, 1); daSua(); return veLai();
    case 'ls-bo': s[d.ls].splice(+d.i, 1); daSua(); return veDsTuMoc(d.ls);
    case 'dg-bo': s.priceItems.splice(+d.i, 1); daSua(); $('#ls-priceItems').innerHTML = dsDG(s); return $$('#ls-priceItems textarea').forEach(tuCao);
    case 'sub-them': return moChonMuc();
    case 'sub-chinh': s.mainSubcategory = d.id; daSua(); return veLai();
    case 'sub-bo': s.subcategories = s.subcategories.filter(x => x !== d.id); if (s.mainSubcategory === d.id) s.mainSubcategory = s.subcategories[0] || ''; daSua(); return veLai();
    case 'muc-chon': return chonMuc(d.id);
    case 'muc-moi': {
      const ten = donY(TIM_MUC); if (!ten) return;
      const m = { id: s.category + '-' + slug(ten) + '-' + rid(3), name: ten, cat: s.category, icon: '' };
      S.catalog.subs.push(m); await luuCatalog();
      TIM_MUC = ''; $('#tim-muc').value = '';
      return chonMuc(m.id);
    }
    case 'chup': case 'chon': {
      CHO_ANH = layNhomAnh(d.g); dongToCb = null; dongTo();
      const inp = $(d.act === 'chup' ? '#file-chup' : '#file-chon');
      inp.multiple = d.act === 'chon' && CHO_ANH.nhom !== 'dir';
      inp.value = ''; return inp.click();
    }
    case 'anh-cd': return moChonNguonAnh(d.k);
    case 'anh-cd-doi': dongToCb = null; return moChonNguonAnh(d.k);
    case 'anh': return moAnh(d.g, d.id);
    case 'nguon': { const { p } = timAnh(d.g, d.id); p.source = d.k; if (d.k !== 'web') p.link = ''; daSua(); dongToCb = null; return moAnh(d.g, d.id); }
    case 'anh-bia': { const i = s.photos.findIndex(x => x.id === d.id); s.photos.unshift(...s.photos.splice(i, 1)); daSua(); return dongTo(); }
    case 'anh-xoa': {
      dongToCb = null; dongTo();
      if (!await hoi({ tieu: 'Xóa ảnh này?', co: 'Xóa', nguy: true })) return veLai();
      const g = layNhomAnh(d.g);
      if (g.nhom === 'dir') s.directionPhotos[g.key] = null; else s[g.nhom] = s[g.nhom].filter(x => x.id !== d.id);
      daSua(); return veLai();
    }
    case 'gps': return layViTri();
    case 'dan-vt': return moDanViTri();
    case 'dan-vt-ok': return xacNhanDanViTri();
    case 'vt-quan': return ganChiaSe(S.shops.find(x => x.uid === d.uid));
    case 'vt-quan-moi': {
      const moi = { uid: rid(10), shop: shopMoi(), meta: { sync: 'new', dirty: true, saved: null, sentPhotos: [], blobIds: [], touchedAt: bayGio() } };
      S.shops.push(moi);
      return ganChiaSe(moi);
    }
    case 'luu-tru': return moLuuTru();
    case 'ly-do': LUU_TRU.reason = d.k; LUU_TRU.note = $('#ly-do-ghi')?.value || ''; return moLuuTru();
    case 'luu-tru-ok': return xacNhanLuuTru();
    case 'bo-luu-tru': if (s.archived.reason === 'temporarilyClosed' && s.operatingStatus === 'paused') s.operatingStatus = 'open'; s.archived = null; return luuThat('Bỏ lưu trữ', ['quản lý']);
    case 'xoa-quan': {
      if (!await hoi({ tieu: 'Xóa hẳn quán này?', chu: 'Quán chưa lên Drive nên sẽ mất hẳn, không lấy lại được.', co: 'Xóa', nguy: true })) return;
      for (const id of r.meta.blobIds || []) await dbDel('blobs', id).catch(() => {});
      await dbDel('shops', r.uid);
      S.shops = S.shops.filter(x => x !== r); S.rec = null;
      history.back(); bao('Đã xóa quán'); return;
    }
    case 'ls-them': S.lsAll = !S.lsAll; return veLai();

    case 'hien-ma': { const i = $('#cd-ma'); i.type = i.type === 'password' ? 'text' : 'password'; return; }
    case 'ket-noi': return ketNoi();
    case 'muc-sua': return moSuaMuc(d.id);
    case 'muc-luu': return suaMuc(d.id);
    case 'muc-gop': return gopMuc(d.id);
    case 'muc-xoa': return xoaMuc(d.id);
    case 'sao-luu': return saoLuu(d.k);
    case 'nhap-lai': return $('#file-zip').click();
  }
});

function veDsTuMoc(key, focusI) {
  const s = S.rec.shop, o = $('#ls-' + key); if (!o) return;
  const ph = { pros: 'Vd. Nước dùng đậm', cons: 'Vd. Chỗ ngồi chật', tips: 'Vd. Nữ gọi tô nhỏ là vừa ăn' }[key];
  o.outerHTML = dsTuMoc(key, s[key], ph);
  $$(`#ls-${key} textarea`).forEach(tuCao);
  if (focusI != null) { const t = $(`#ls-${key} [data-i="${focusI}"]`); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
}

document.addEventListener('input', e => {
  const t = e.target;
  if (t.tagName === 'TEXTAREA') tuCao(t);
  if (t.id === 'tim') { S.filter.q = t.value; luuLoc(); const ds = $('#ds-quan'); const st = S.filter.status; const ra = S.shops.filter(r => quaLocLoai(r) && (st === 'all' ? nhomTrangThai(r) !== 'archived' : nhomTrangThai(r) === st)).sort((a, b) => (b.meta.touchedAt || '').localeCompare(a.meta.touchedAt || '')); ds.innerHTML = ra.map(theQuan).join('') || '<div class="trong-ds">Không có quán nào khớp.</div>'; return; }
  if (t.id === 'tim-muc') { TIM_MUC = t.value; $('#ds-muc').innerHTML = dsChonMuc(); return; }
  const s = S.rec?.shop; if (!s) return;
  const d = t.dataset;
  if (d.f) {
    if (t.tagName === 'SELECT') return; // xử lý ở change
    datDuong(s, d.f, t.value);
    if (d.f === 'name') { const h = $('#ten-dau'); if (h) h.textContent = t.value || 'Quán mới'; }
    return daSua();
  }
  if (d.ls) {
    const arr = s[d.ls], i = +d.i;
    if (i === arr.length) { if (!t.value) return; arr.push(t.value); daSua(); return veDsTuMoc(d.ls, i); }
    arr[i] = t.value; return daSua();
  }
  if (d.pi != null && d.pi !== undefined && t.tagName !== 'SELECT') {
    const i = +d.pi;
    if (i === s.priceItems.length) {
      if (!t.value) return;
      const dong = t.closest('.dg');
      s.priceItems.push({ name: '', price: '', unit: $('select', dong)?.value || s.priceUnit || CAT(s.category)?.unit || '' });
      s.priceItems[i][d.k] = t.value; daSua();
      $('#ls-priceItems').innerHTML = dsDG(s); $$('#ls-priceItems textarea').forEach(tuCao);
      const o = $(`[data-pi="${i}"][data-k="${d.k}"]`);
      if (o) { o.focus(); try { o.setSelectionRange(o.value.length, o.value.length); } catch { /* ô số */ } }
      return;
    }
    s.priceItems[i][d.k] = t.value; return daSua();
  }
  if (d.hr != null) { s.hours[+d.hr][d.k] = t.value; return daSua(); }
  if (d.ph != null) {
    const v = t.value.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    if (v !== t.value) t.value = v;
    s.phones[+d.ph] = v; return daSua();
  }
  if (d.et != null) { s.extra[d.et][+d.i] = t.value; return daSua(); }
  if (d.link) { const { p } = timAnh(d.g, d.link); if (p) { p.link = t.value.trim(); daSua(); } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'file-chup' || t.id === 'file-chon') return themAnh([...t.files]);
  if (t.id === 'file-zip') return nhapLai(t.files[0]);
  const s = S.rec?.shop; if (!s) return;
  if (t.dataset.actChange === 'cat') {
    const cu = CAT(s.category), moi = CAT(t.value);
    s.category = t.value;
    if (!s.priceUnit || s.priceUnit === cu?.unit) s.priceUnit = moi?.unit || '';
    s.subcategories = s.subcategories.filter(id => SUB(id)?.cat === s.category);
    if (!s.subcategories.includes(s.mainSubcategory)) s.mainSubcategory = s.subcategories[0] || '';
    daSua(); return veLai();
  }
  if (t.tagName === 'SELECT' && t.dataset.f) { datDuong(s, t.dataset.f, t.value); return daSua(); }
  if (t.tagName === 'SELECT' && t.dataset.pi != null) {
    const i = +t.dataset.pi;
    if (i < s.priceItems.length) { s.priceItems[i].unit = t.value; daSua(); }
  }
});

/* vuốt ngang để đổi tab */
let VUOT = null;
document.addEventListener('touchstart', e => {
  if (S.view !== 'edit' || !e.target.closest('#than-quan') || e.target.closest('input,textarea,select,.hang-chip')) { VUOT = null; return; }
  VUOT = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!VUOT || !S.rec) return;
  const dx = e.changedTouches[0].clientX - VUOT.x, dy = e.changedTouches[0].clientY - VUOT.y; VUOT = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > 45) return;
  const ds = dsTab(S.rec.shop), i = ds.indexOf(S.tab) + (dx < 0 ? 1 : -1);
  if (i >= 0 && i < ds.length) chuyenTab(ds[i]);
}, { passive: true });

/* ================= Khởi động ================= */
async function batDau() {
  try { DB = await moDB(); } catch (e) {
    $('#app').innerHTML = `<div class="than"><div class="the">Không mở được bộ nhớ của trình duyệt (${esc(e.message)}). Hãy tắt chế độ ẩn danh rồi mở lại.</div></div>`;
    return;
  }
  S.shops = await dbAll('shops');
  S.catalog = (await dbGet('kv', 'catalog')) || catalogBanDau();
  if (!(await dbGet('kv', 'catalog'))) await dbPut('kv', S.catalog, 'catalog');
  S.settings = (await dbGet('kv', 'settings')) || { url: '', secret: '' };
  try { Object.assign(S.filter, JSON.parse(localStorage.getItem('nhap-loc') || '{}')); } catch { /* bỏ qua */ }
  S.filter.cats = S.filter.cats.filter(k => CAT(k));
  S.filter.subs = S.filter.subs.filter(id => SUB(id));
  const q = new URLSearchParams(location.search);
  const chiaSe = q.has('chia-se') ? [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n') : '';
  history.replaceState({ view: 'list' }, '', chiaSe ? location.pathname : undefined);
  await ve();
  navigator.storage?.persist?.();
  dongBo();
  docViTriCho();
  if (chiaSe) nhanChiaSe(chiaSe);
  const dev = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw=1');
  if ('serviceWorker' in navigator && !dev) navigator.serviceWorker.register('sw.js').catch(() => {});
}
batDau();
