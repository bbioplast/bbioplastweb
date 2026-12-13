// Address auto-complete for Thai sub-district / district / province / postal code.
// Typing in ANY of the four fields suggests "sub-district » district » province » postal code" rows;
// choosing one fills all four. Uses the self-hosted table in /vendor/thai-address-data.js.
const ThaiAddress = (() => {
  const FIELDS = { subdistrict: 'sub', district: 'dist', province: 'prov', postal_code: 'zip' };
  let rows = null;
  function table() {
    if (rows) return rows;
    const D = (typeof window !== 'undefined' ? window.THAI_ADDRESS : null) || (typeof module !== 'undefined' ? ThaiAddress.data : null);
    if (!D) return null;
    rows = D.r.map(([sub, di, zip]) => ({ sub, dist: D.d[di][0], prov: D.p[D.d[di][1]], zip }));
    return rows;
  }
  const loaded = () => !!table();

  // Rows whose <key> field starts with the query (prefix match, as people type from the start of a name).
  // `context` narrows the suggestions by the other fields that already hold a complete, known value
  // (e.g. once the province is chosen, sub-district suggestions come only from that province).
  function search(key, query, limit = 12, context = {}) {
    const all = table(), q = String(query ?? '').trim();
    if (!all || !q) return [];
    const need = Object.entries(context).filter(([k, v]) => k !== key && v);
    const out = [];
    for (const r of all) {
      if (!r[key].startsWith(q) || !need.every(([k, v]) => r[k] === v)) continue;
      out.push(r); if (out.length >= limit) break;
    }
    return out;
  }
  let known = null;
  function knownValues() {
    if (known) return known;
    const all = table() || [];
    return (known = { sub: new Set(all.map(r => r.sub)), dist: new Set(all.map(r => r.dist)), prov: new Set(all.map(r => r.prov)), zip: new Set(all.map(r => r.zip)) });
  }
  const find = (sub, dist, prov, zip) => (table() || []).find(r => r.sub === sub && r.dist === dist && r.prov === prov && r.zip === zip) || null;
  const isBangkok = prov => prov === 'กรุงเทพมหานคร';
  // "ต.บางพูน อ.เมืองปทุมธานี จ.ปทุมธานี 12000" / "แขวงจตุจักร เขตจตุจักร กรุงเทพมหานคร 10900"
  const region = ({ subdistrict, district, province, postal_code }) => (isBangkok(province) ? `แขวง${subdistrict} เขต${district} ${province}` : `ต.${subdistrict} อ.${district} จ.${province}`) + ' ' + postal_code;

  function attach(form) {
    if (typeof document === 'undefined') return;
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const inputs = Object.fromEntries(Object.keys(FIELDS).map(name => [name, form.elements[name]]));
    const lists = {};
    let activeField = null, active = -1, results = [];
    const closeAll = () => { for (const [name, list] of Object.entries(lists)) { list.hidden = true; inputs[name].setAttribute('aria-expanded', 'false'); inputs[name].removeAttribute('aria-activedescendant'); } active = -1; };
    const choose = row => {
      inputs.subdistrict.value = row.sub; inputs.district.value = row.dist; inputs.province.value = row.prov; inputs.postal_code.value = row.zip;
      for (const input of Object.values(inputs)) { input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }
      closeAll();
    };
    const render = name => {
      const key = FIELDS[name], list = lists[name], q = inputs[name].value.trim();
      const ctx = {}, kv = knownValues();
      for (const [other, otherKey] of Object.entries(FIELDS)) { const v = inputs[other] && inputs[other].value.trim(); if (other !== name && v && kv[otherKey].has(v)) ctx[otherKey] = v; }
      results = search(key, q, 12, ctx); if (!results.length && Object.keys(ctx).length) results = search(key, q);
      activeField = name; active = results.length ? 0 : -1;
      list.innerHTML = results.map((r, i) => {
        const part = (k, text) => k === key ? `<b>${esc(text.slice(0, q.length))}</b>${esc(text.slice(q.length))}` : esc(text);
        return `<li role="option" id="${list.id}-${i}" data-i="${i}" aria-selected="${i === active}" class="${i === active ? 'is-active' : ''}">${part('sub', r.sub)} » ${part('dist', r.dist)} » ${part('prov', r.prov)} » ${part('zip', r.zip)}</li>`;
      }).join('');
      list.hidden = !results.length; inputs[name].setAttribute('aria-expanded', String(!!results.length));
      if (active >= 0) inputs[name].setAttribute('aria-activedescendant', `${list.id}-${active}`);
    };
    const move = (name, delta) => {
      if (!results.length) return;
      active = (active + delta + results.length) % results.length;
      lists[name].querySelectorAll('li').forEach((li, i) => { li.classList.toggle('is-active', i === active); li.setAttribute('aria-selected', String(i === active)); if (i === active) li.scrollIntoView({ block: 'nearest' }); });
      inputs[name].setAttribute('aria-activedescendant', `${lists[name].id}-${active}`);
    };
    for (const name of Object.keys(FIELDS)) {
      const input = inputs[name]; if (!input) continue;
      const list = document.createElement('ul');
      list.className = 'ta-list'; list.id = 'ta-' + name; list.setAttribute('role', 'listbox'); list.hidden = true;
      input.insertAdjacentElement('afterend', list); lists[name] = list;
      input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', list.id); input.autocomplete = 'off';
      input.addEventListener('input', () => { if (!loaded()) return; closeAll(); if (input.value.trim()) render(name); });
      input.addEventListener('keydown', e => {
        if (list.hidden) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); move(name, 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(name, -1); }
        else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(results[active]); }
        else if (e.key === 'Escape') { e.preventDefault(); closeAll(); }
      });
      input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) { list.hidden = true; input.setAttribute('aria-expanded', 'false'); } }, 120));
      list.addEventListener('mousedown', e => { e.preventDefault(); const li = e.target.closest('li'); if (li) choose(results[Number(li.dataset.i)]); });
    }
  }

  return { search, find, region, attach, loaded, isBangkok };
})();
if (typeof module !== 'undefined') { ThaiAddress.data = require('./vendor/thai-address-data.js'); module.exports = ThaiAddress; }
