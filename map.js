// Denver restroom map: pins from restrooms.json, reports go to Sarah by email (Web3Forms) for approval.
const COLORS = {
  partner: { fill: '#e2372a', label: 'Period Exchange: always stocked', r: 10 },
  stocked: { fill: '#f0ec22', label: 'Has free products', r: 8 },
  out:     { fill: '#fff6ed', label: 'Reported empty', r: 7, dash: '3 3' },
  unknown: { fill: '#d9d0fa', label: 'Not checked yet', r: 6 },
};
const FOUND_TO_STATUS = { stocked: 'stocked', out: 'out', paid: 'out', none: 'out' };

const map = L.map('map', { zoomControl: true, scrollWheelZoom: false }).setView([39.7392, -104.9903], 12);
map.on('focus click', () => map.scrollWheelZoom.enable());
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

const layers = Object.fromEntries(Object.keys(COLORS).map(k => [k, L.layerGroup().addTo(map)]));
const form = document.getElementById('reportForm');
const picked = document.getElementById('picked');
let draftPin = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function popupHtml(r) {
  const c = COLORS[r.status] || COLORS.unknown;
  const bits = [];
  if (r.products) bits.push(esc(r.products));
  if (r.reported) bits.push('Last report ' + esc(r.reported));
  if (r.wheelchair) bits.push('Wheelchair accessible');
  if (r.notes) bits.push(esc(r.notes));
  return `<div class="pop">
    <h3>${esc(r.place || r.name)}</h3>
    <div class="addr">${r.address ? esc(r.address) : 'Finding the address…'}</div>
    <div class="status"><span class="dot ${esc(r.status)}"></span>${c.label}</div>
    ${bits.length ? `<div class="meta">${bits.join(' · ')}</div>` : ''}
    <div class="row">
      <button type="button" data-report="stocked">Has products</button>
      <button type="button" data-report="out">It's empty</button>
      <a class="dir" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}">Directions</a>
    </div></div>`;
}

// Look up the nearby place and street address (OpenStreetMap Nominatim), once per pin
const PLACE_KEYS = ['amenity', 'leisure', 'park', 'tourism', 'shop', 'building', 'office', 'aeroway', 'railway', 'public_transport'];
function geocode(r) {
  if (!r._geo) r._geo = fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${r.lat}&lon=${r.lng}`)
    .then(res => res.json())
    .then(g => {
      const a = g.address || {};
      const place = g.name || PLACE_KEYS.map(k => a[k]).find(Boolean) || '';
      const street = [a.house_number, a.road].filter(Boolean).join(' ');
      const area = a.neighbourhood || a.suburb || '';
      const city = a.city || a.town || a.village || '';
      r.address = [street === place ? '' : street, area, city].filter(Boolean).join(', ') || 'Address not found';
      if (place && (!r.name || r.name === 'Public restroom')) r.place = place;
      return r;
    })
    .catch(() => { r.address = ''; r._geo = null; return r; });
  return r._geo;
}

function pick(r, found) {
  form.restroom_id.value = r.id || 'new';
  form.lat.value = (+r.lat).toFixed(6);
  form.lng.value = (+r.lng).toFixed(6);
  const title = r.place || (r.name !== 'Public restroom' ? r.name : '');
  form.place.value = title ? title + (r.address ? ` (${r.address})` : '') : (r.address || '');
  picked.innerHTML = r.id
    ? `<strong>${esc(r.place || r.name)}</strong>${r.address ? esc(r.address) : `Picked from the map (${form.lat.value}, ${form.lng.value})`}`
    : `<strong>New restroom</strong>${r.address ? esc(r.address) + '. ' : `Pin dropped at ${form.lat.value}, ${form.lng.value}. `}Drag it if it's not quite right.`;
  if (found) form.found.value = found;
  document.getElementById('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => form.place.focus({ preventScroll: true }), 600);
}

function addPin(r) {
  const c = COLORS[r.status] || COLORS.unknown;
  const m = L.circleMarker([r.lat, r.lng], {
    radius: c.r, color: '#161b18', weight: 2, fillColor: c.fill, fillOpacity: 1, dashArray: c.dash || null,
  }).bindPopup(popupHtml(r));
  const wire = popup => popup.getElement().querySelectorAll('[data-report]').forEach(b =>
    b.addEventListener('click', () => { map.closePopup(); pick(r, b.dataset.report); }));
  m.on('popupopen', e => {
    wire(e.popup);
    if (!r.address) geocode(r).then(() => { if (m.isPopupOpen()) { m.setPopupContent(popupHtml(r)); wire(m.getPopup()); } });
  });
  m.addTo(layers[r.status] || layers.unknown);
}

fetch('restrooms.json?v=' + Date.now().toString().slice(0, -5))
  .then(res => res.json())
  .then(data => {
    // partner and stocked pins draw last so they sit on top
    const order = ['unknown', 'out', 'stocked', 'partner'];
    data.restrooms.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).forEach(addPin);
  })
  .catch(() => { picked.textContent = "The map pins didn't load. Refresh the page, or you can still send a report below."; });

// Legend buttons show/hide each kind of pin
document.querySelectorAll('.legend button').forEach(b => b.addEventListener('click', () => {
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', on);
  on ? layers[b.dataset.status].addTo(map) : map.removeLayer(layers[b.dataset.status]);
}));

// Near me
let meMarker = null;
document.getElementById('locateBtn').addEventListener('click', () => map.locate({ setView: true, maxZoom: 15 }));
map.on('locationfound', e => {
  if (meMarker) meMarker.remove();
  meMarker = L.circleMarker(e.latlng, { radius: 7, color: '#fff6ed', weight: 3, fillColor: '#161b18', fillOpacity: 1 }).addTo(map).bindTooltip('You are here');
});
map.on('locationerror', () => alertTip("Couldn't find your location. Check your browser's location setting."));

// Add a restroom: next tap on the map drops a draggable pin
const addBtn = document.getElementById('addBtn');
const tip = document.getElementById('placingTip');
let placing = false;
function alertTip(msg) { tip.textContent = msg; tip.hidden = false; setTimeout(() => { tip.hidden = true; tip.textContent = 'Tap the map where the restroom is'; }, 4000); }
addBtn.addEventListener('click', () => {
  placing = !placing;
  addBtn.classList.toggle('on', placing);
  addBtn.textContent = placing ? 'Cancel' : '+ Add a restroom';
  tip.hidden = !placing;
  map.getContainer().style.cursor = placing ? 'crosshair' : '';
});
map.on('click', e => {
  if (!placing) return;
  placing = false; addBtn.classList.remove('on'); addBtn.textContent = '+ Add a restroom'; tip.hidden = true; map.getContainer().style.cursor = '';
  if (draftPin) draftPin.remove();
  draftPin = L.marker(e.latlng, { draggable: true }).addTo(map);
  const update = () => {
    const p = draftPin.getLatLng(); const r = { lat: p.lat, lng: p.lng };
    pick(r);
    geocode(r).then(() => { if (draftPin && draftPin.getLatLng().equals(p)) pick(r); });
  };
  draftPin.on('dragend', update);
  update();
});

// Send the report; the email includes a ready-to-paste line for restrooms.json
form.addEventListener('submit', async e => {
  e.preventDefault();
  const note = form.querySelector('.form-note');
  const btn = form.querySelector('button[type=submit]');
  if (!form.lat.value) { note.hidden = false; note.textContent = 'Pick a pin on the map first, or add a new one.'; picked.scrollIntoView({ block: 'center' }); return; }
  const data = new FormData(form);
  const products = data.getAll('products'); data.delete('products');
  data.set('products', products.join(' + ') || 'not specified');
  const today = new Date().toISOString().slice(0, 10);
  const id = data.get('restroom_id') === 'new' ? 'c' + Date.now().toString(36) : data.get('restroom_id');
  data.set('approve_line', JSON.stringify({
    id, name: data.get('place') || 'Public restroom', lat: +data.get('lat'), lng: +data.get('lng'),
    status: FOUND_TO_STATUS[data.get('found')], products: products.join(' + ') || undefined,
    notes: data.get('message') || undefined, reported: today, source: 'community',
  }));
  data.set('map_link', `https://www.openstreetmap.org/?mlat=${data.get('lat')}&mlon=${data.get('lng')}#map=19/${data.get('lat')}/${data.get('lng')}`);

  btn.disabled = true; btn.textContent = 'Sending…';
  note.hidden = false; note.textContent = 'Sending…';
  try {
    const res = await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || String(json.success) === 'false') throw new Error(json.message || res.status);
    note.textContent = "Thank you! We'll check it and add it to the map.";
    form.reset();
    picked.textContent = 'No restroom picked yet. Tap a pin on the map, or add a new one.';
    if (draftPin) { draftPin.remove(); draftPin = null; }
  } catch (err) {
    const body = `Restroom report\nPlace: ${data.get('place')}\nFound: ${data.get('found')}\nProducts: ${data.get('products')}\nLocation: ${data.get('lat')}, ${data.get('lng')}\nNotes: ${data.get('message')}\n\n${data.get('approve_line')}`;
    const mailto = `mailto:sarah@periodexchange.com?subject=${encodeURIComponent('Restroom map report')}&body=${encodeURIComponent(body)}`;
    note.innerHTML = `That didn't send. <a href="${mailto}">Email it instead</a>. Your report is already filled in.`;
  } finally {
    btn.disabled = false; btn.textContent = 'Send report';
  }
});

document.getElementById('year').textContent = new Date().getFullYear();
