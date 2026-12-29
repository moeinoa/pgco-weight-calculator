/**
 * Public frontend controller for PGCO Weight Calculator (Phase 2).
 * Pure vanilla JS (no jQuery). Zero-latency client-side weight calculation + debounced REST price preview.
 * Emits CustomEvent('pgco-wc:add-item') on add-button click so Phase 3 can mount the project list.
 */
(function () {
	'use strict';

	if (!window.PGCO_WC_DATA || !window.PGCOFormula || !window.PGCOShapes) {
		return;
	}

	var root = document.querySelector('[data-pgco-wc-app]');
	if (!root) {
		return;
	}

	var products = window.PGCO_WC_DATA.products || [];
	var ajaxUrl = window.PGCO_WC_DATA.ajaxUrl || '';
	if (!products.length) {
		return;
	}

	var subcatWrapEl = root.querySelector('[data-pgco-wc-subcat-wrap]');
	var subcatSelectEl = root.querySelector('[data-pgco-wc-subcat-select]');
	var fieldsEl = root.querySelector('[data-pgco-wc-fields]');
	var lenPillsEl = root.querySelector('[data-pgco-wc-len-pills]');
	var lengthInput = root.querySelector('[data-pgco-wc-length]');
	var qtyInput = root.querySelector('[data-pgco-wc-qty]');
	var schematicEl = root.querySelector('[data-pgco-wc-schematic]');
	var countUnitEl = root.querySelector('[data-pgco-wc-count-unit]');
	var unitLabelEl = root.querySelector('[data-pgco-wc-unit-label]');
	var unitLabelTotalEl = root.querySelector('[data-pgco-wc-unit-label-total]');
	var qtyLabelEl = root.querySelector('[data-pgco-wc-qty-label]');
	var unitWeightEl = root.querySelector('[data-pgco-wc-unit-weight]');
	var totalWeightEl = root.querySelector('[data-pgco-wc-total-weight]');
	var stickyWeightEl = root.querySelector('[data-pgco-wc-sticky-weight]');
	var kgmEl = root.querySelector('[data-pgco-wc-kgm]');
	var areaEl = root.querySelector('[data-pgco-wc-area]');
	var totalLenEl = root.querySelector('[data-pgco-wc-total-len]');
	var pricePreviewEl = root.querySelector('[data-pgco-wc-price-preview]');
	var pickerEl = root.querySelector('[data-pgco-wc-picker]');
	var pickerBtn = root.querySelector('[data-pgco-wc-picker-btn]');
	var pickerList = root.querySelector('[data-pgco-wc-picker-list]');
	var pickerIcon = root.querySelector('[data-pgco-wc-picker-icon]');
	var pickerTitle = root.querySelector('[data-pgco-wc-picker-title]');
	var pickerSub = root.querySelector('[data-pgco-wc-picker-sub]');
	var stickyBar = root.querySelector('[data-pgco-wc-sticky]');
	var mainAddBtn = root.querySelector('[data-pgco-wc-main-add]');

	function closePicker() {
		if (!pickerEl || !pickerList || !pickerBtn) { return; }
		pickerEl.classList.remove('is-open');
		pickerList.hidden = true;
		pickerBtn.setAttribute('aria-expanded', 'false');
	}

	function syncPicker(prod) {
		if (pickerIcon) { pickerIcon.innerHTML = prod.icon_svg || ''; }
		if (pickerTitle) { pickerTitle.textContent = prod.title || ''; }
		if (pickerSub) { pickerSub.textContent = prod.subtitle || ''; }
	}

	var state = {
		product: products[0],
		sub: products[0].subcategories[0],
		values: {},
		length: products[0].subcategories[0].default_length || 6,
		qty: 10,
		activeKey: '',
		lastWeight: null,
		lastPrice: null
	};

	var priceTimer = null;
	var priceAbort = null;

	function fmtFa(num, maxDec) {
		if (!isFinite(num)) { return '۰'; }
		return Number(num).toLocaleString('fa-IR', { maximumFractionDigits: maxDec === undefined ? 2 : maxDec });
	}

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}

	function fieldNumericValue(field, raw) {
		raw = window.PGCOFormula.normalize(String(raw == null ? '' : raw)).trim();
		if (field.type === 'select') {
			var opts = field.options || [];
			for (var i = 0; i < opts.length; i++) {
				var o = opts[i];
				var ov = typeof o === 'object' ? window.PGCOFormula.normalize(String(o.value || '')).trim() : window.PGCOFormula.normalize(String(o)).trim();
				if (ov === raw) {
					if (typeof o === 'object' && o.num !== undefined && !isNaN(Number(o.num))) {
						return Number(o.num);
					}
					return ov !== '' && !isNaN(Number(ov)) ? Number(ov) : (i + 1);
				}
			}
		}
		return raw !== '' && !isNaN(Number(raw)) ? Number(raw) : 0;
	}

	function initDefaults(sub) {
		state.values = {};
		(sub.fields || []).forEach(function (f) {
			state.values[f.key] = f.default !== undefined ? String(f.default) : '';
		});
		state.length = Number(sub.default_length) || 6;
		lengthInput.value = String(state.length);
		var cu = sub.count_unit || 'شاخه';
		if (countUnitEl) { countUnitEl.textContent = cu; }
		if (unitLabelEl) { unitLabelEl.textContent = cu; }
		if (unitLabelTotalEl) { unitLabelTotalEl.textContent = cu; }
	}

	function renderSubcats() {
		var subs = state.product.subcategories || [];
		if (!subcatWrapEl || !subcatSelectEl) { return; }
		if (subs.length <= 1) {
			subcatWrapEl.hidden = true;
			subcatSelectEl.innerHTML = '';
			return;
		}
		subcatWrapEl.hidden = false;
		subcatSelectEl.innerHTML = subs.map(function (s) {
			return '<option value="' + esc(s.id) + '"' + (s.id === state.sub.id ? ' selected' : '') + '>' + esc(s.title) + '</option>';
		}).join('');
	}

	function renderLengthControl() {
		var mode = state.sub.length_mode === 'input' ? 'input' : 'pills';
		if (mode === 'input') {
			lenPillsEl.hidden = true;
			lenPillsEl.innerHTML = '';
			lengthInput.hidden = false;
			lengthInput.value = String(state.length);
			return;
		}
		lengthInput.hidden = true;
		lenPillsEl.hidden = false;
		var lens = state.sub.lengths || [6];
		lenPillsEl.innerHTML = lens.map(function (l) {
			return '<button type="button" class="pgco-wc__pill pgco-wc__pill--sm' + (Number(l) === Number(state.length) ? ' is-active' : '') + '" data-pgco-wc-len-pill="' + esc(l) + '">' + fmtFa(l, 1) + ' متر</button>';
		}).join('');
	}

	function renderFields() {
		var html = '';
		(state.sub.fields || []).forEach(function (f) {
			var id = 'pgco-wc-f-' + f.key;
			html += '<div class="pgco-wc__field">';
			html += '<label class="pgco-wc__label" for="' + esc(id) + '">' + esc(f.label) + (f.unit ? ' <span class="pgco-wc__unit">(' + esc(f.unit) + ')</span>' : '') + '</label>';
			if (f.type === 'select') {
				html += '<select id="' + esc(id) + '" class="pgco-wc__input" data-pgco-wc-field="' + esc(f.key) + '">';
				(f.options || []).forEach(function (o) {
					var v = typeof o === 'object' ? o.value : o;
					var l = typeof o === 'object' ? (o.label || o.value) : o;
					html += '<option value="' + esc(v) + '"' + (String(v) === String(state.values[f.key]) ? ' selected' : '') + '>' + esc(l) + '</option>';
				});
				html += '</select>';
			} else {
				html += '<input id="' + esc(id) + '" class="pgco-wc__input" type="number" inputmode="decimal" step="' + esc(f.step || 1) + '" min="' + esc(f.min || 0) + '" max="' + esc(f.max || 10000) + '" value="' + esc(state.values[f.key]) + '" data-pgco-wc-field="' + esc(f.key) + '">';
			}
			html += '</div>';
		});
		fieldsEl.innerHTML = html;
	}

	function exprReadsVar(expr, varName) {
		if (!expr || !varName) { return false; }
		var re = new RegExp('(^|[^A-Za-z0-9_])' + varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)', 'i');
		// Ignore quoted table/column names inside lookup('...', ..., '...')
		var stripped = String(expr).replace(/'[^']*'|"[^"]*"/g, '');
		return re.test(stripped);
	}

	function schematicParams() {
		var sub = state.sub;
		var vars = {
			density: Number(sub.density) || 7.85,
			length: state.length,
			qty: state.qty
		};
		var units = {};
		(sub.fields || []).forEach(function (f) {
			vars[f.key] = fieldNumericValue(f, state.values[f.key]);
			if (f.unit) { units[f.key] = f.unit; }
		});
		var shapeId = sub.shape || state.product.shape;
		var sp = (sub.shape_params && typeof sub.shape_params === 'object') ? sub.shape_params : {};
		var params = Object.assign({}, vars);

		// Apply custom admin variable mapping per schematic side
		Object.keys(sp).forEach(function (pk) {
			var expr = String(sp[pk] || '').trim();
			if (!expr) { return; }
			try {
				params[pk] = window.PGCOFormula.evaluate(expr, vars, sub.tables || {});
			} catch (e) {
				params[pk] = 0;
			}
		});

		if ((shapeId === 'pipe' || shapeId === 'fence_post') && (sp.d === undefined || !String(sp.d).trim()) && params.d === undefined) {
			try {
				params.d = window.PGCOFormula.evaluate("lookup('od', size, 'd')", vars, sub.tables || {});
				units.d = 'mm';
			} catch (e) {
				params.d = 0;
			}
		}
		return { shapeId: shapeId, params: params, units: units, sp: sp };
	}

	function activeSchematicKeys(key, sp) {
		var act = {};
		if (!key) { return act; }
		if (key === 'length') { act.L = true; return act; }
		var matched = false;
		Object.keys(sp || {}).forEach(function (pk) {
			if (exprReadsVar(sp[pk], key)) {
				act[pk] = true;
				matched = true;
			}
		});
		if (!matched) {
			act[key === 'size' ? 'd' : key] = true;
		}
		return act;
	}

	function renderSchematic() {
		if (!schematicEl) { return; }
		var info = schematicParams();
		var err = window.PGCOShapes.check(info.shapeId, info.params);
		if (err) {
			schematicEl.innerHTML = '<p class="pgco-wc__caption" style="color:#b71c1c;text-align:center;">' + esc(err) + '</p>';
			return;
		}
		var act = activeSchematicKeys(state.activeKey, info.sp);
		schematicEl.innerHTML = window.PGCOShapes.draw(info.shapeId, info.params, {
			act: act,
			L: state.length,
			showL: true,
			fmt: function (n) { return fmtFa(n, 2); },
			label: state.sub.title || state.product.title,
			units: info.units
		});
	}

	function computeWeights() {
		var sub = state.sub;
		var vars = {
			density: Number(sub.density) || 7.85,
			length: state.length,
			qty: state.qty
		};
		(sub.fields || []).forEach(function (f) {
			vars[f.key] = fieldNumericValue(f, state.values[f.key]);
		});

		try {
			var kgm = window.PGCOFormula.evaluate(sub.formula_kg_m, vars, sub.tables || {});
			var area = sub.formula_area_mm2
				? window.PGCOFormula.evaluate(sub.formula_area_mm2, vars, sub.tables || {})
				: (kgm / Math.max(0.01, vars.density) * 1000);
			if (kgm <= 0) { return null; }
			var unitW = kgm * state.length;
			var totalW = unitW * state.qty;
			return {
				weight_per_meter: Math.round(kgm * 10000) / 10000,
				unit_weight: Math.round(unitW * 1000) / 1000,
				total_weight: Math.round(totalW * 1000) / 1000,
				total_weight_ton: Math.round((totalW / 1000) * 10000) / 10000,
				area_mm2: Math.round(area * 100) / 100,
				total_length: Math.round(state.length * state.qty * 1000) / 1000
			};
		} catch (e) {
			return null;
		}
	}

	function updatePriceUI(data) {
		state.lastPrice = data;
		if (!pricePreviewEl) { return; }
		if (!data || data.status !== 'ok' || !data.total_price) {
			pricePreviewEl.innerHTML = '<div class="pgco-wc__price-row"><span>قیمت</span><strong>استعلام بگیرید</strong></div>';
			return;
		}
		pricePreviewEl.innerHTML = '<div class="pgco-wc__price-row"><span>قیمت کل</span><strong>' + fmtFa(data.total_price, 0) + ' تومان</strong></div>'
			+ '<div class="pgco-wc__price-sub"><span>' + esc(data.unit_label || 'هر شاخه') + '</span><span>' + fmtFa(data.unit_price, 0) + ' تومان</span></div>';
	}

	function schedulePriceFetch() {
		if (!ajaxUrl) { return; }
		if (priceTimer) { clearTimeout(priceTimer); }
		if (pricePreviewEl) {
			pricePreviewEl.innerHTML = '<span class="pgco-wc__price-muted">در حال دریافت قیمت به‌روز...</span>';
		}
		priceTimer = setTimeout(function () {
			if (priceAbort) { priceAbort.abort(); }
			priceAbort = window.AbortController ? new AbortController() : null;
			var fd = new FormData();
			fd.append('action', 'pgco_wc_price');
			fd.append('pid', state.product.id);
			fd.append('sid', state.sub.id);
			fd.append('values', JSON.stringify(state.values));
			fd.append('length', String(state.length));
			fd.append('qty', String(state.qty));
			var opts = { method: 'POST', body: fd, credentials: 'same-origin' };
			if (priceAbort) { opts.signal = priceAbort.signal; }
			fetch(ajaxUrl, opts)
				.then(function (r) { return r.json(); })
				.then(function (res) { updatePriceUI(res); })
				.catch(function (err) {
					if (err && err.name === 'AbortError') { return; }
					updatePriceUI({ status: 'contact' });
				});
		}, 260);
	}

	function recalculate() {
		var w = computeWeights();
		state.lastWeight = w;
		if (qtyLabelEl) { qtyLabelEl.textContent = fmtFa(state.qty, 0); }
		if (!w) {
			unitWeightEl.textContent = '۰';
			totalWeightEl.textContent = '۰';
			if (stickyWeightEl) { stickyWeightEl.textContent = '۰'; }
			kgmEl.textContent = '۰';
			areaEl.textContent = '۰';
			totalLenEl.textContent = '۰';
			renderSchematic();
			return;
		}
		unitWeightEl.textContent = fmtFa(w.unit_weight, 2);
		totalWeightEl.textContent = fmtFa(w.total_weight, 2);
		if (stickyWeightEl) { stickyWeightEl.textContent = fmtFa(w.total_weight, 2); }
		kgmEl.textContent = fmtFa(w.weight_per_meter, 3);
		areaEl.textContent = fmtFa(w.area_mm2, 1);
		totalLenEl.textContent = fmtFa(w.total_length, 1);
		renderSchematic();
		schedulePriceFetch();
	}

	function selectProduct(pid) {
		var found = products.find(function (p) { return p.id === pid; });
		if (!found) { return; }
		state.product = found;
		state.sub = found.subcategories[0];
		root.querySelectorAll('[data-pgco-wc-product]').forEach(function (btn) {
			var on = btn.getAttribute('data-pgco-wc-product') === pid;
			btn.classList.toggle('is-active', on);
			btn.setAttribute('aria-selected', on ? 'true' : 'false');
		});
		syncPicker(found);
		closePicker();
		initDefaults(state.sub);
		renderSubcats();
		renderFields();
		renderLengthControl();
		renderSchematic();
		recalculate();
	}

	function selectSub(sid) {
		var found = (state.product.subcategories || []).find(function (s) { return s.id === sid; });
		if (!found) { return; }
		state.sub = found;
		initDefaults(state.sub);
		renderSubcats();
		renderFields();
		renderLengthControl();
		renderSchematic();
		recalculate();
	}

	// Event delegation
	root.addEventListener('click', function (e) {
		var openBtn = e.target.closest('[data-pgco-wc-picker-btn]');
		if (openBtn && pickerEl && pickerList) {
			var willOpen = pickerList.hidden;
			pickerList.hidden = !willOpen;
			pickerEl.classList.toggle('is-open', willOpen);
			openBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
			return;
		}

		var pBtn = e.target.closest('[data-pgco-wc-product]');
		if (pBtn) { selectProduct(pBtn.getAttribute('data-pgco-wc-product')); return; }

		var sBtn = e.target.closest('[data-pgco-wc-sub]');
		if (sBtn) { selectSub(sBtn.getAttribute('data-pgco-wc-sub')); return; }

		var lBtn = e.target.closest('[data-pgco-wc-len-pill]');
		if (lBtn) {
			state.length = Number(lBtn.getAttribute('data-pgco-wc-len-pill')) || 6;
			lengthInput.value = String(state.length);
			renderLengthControl();
			recalculate();
			return;
		}

		var qBtn = e.target.closest('[data-pgco-wc-qty-step]');
		if (qBtn) {
			var step = Number(qBtn.getAttribute('data-pgco-wc-qty-step')) || 0;
			state.qty = Math.max(1, Math.round(state.qty + step));
			qtyInput.value = String(state.qty);
			recalculate();
			return;
		}

		var tBtn = e.target.closest('[data-pgco-wc-toggle]');
		if (tBtn) {
			var panel = tBtn.closest('[data-pgco-wc-panel]');
			if (panel) {
				var collapsed = panel.classList.toggle('is-collapsed');
				tBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
			}
			return;
		}

		var addBtn = e.target.closest('[data-pgco-wc-add]');
		if (addBtn) {
			var payload = {
				pid: state.product.id,
				productTitle: state.product.title,
				sid: state.sub.id,
				subTitle: state.sub.title,
				values: Object.assign({}, state.values),
				length: state.length,
				qty: state.qty,
				countUnit: state.sub.count_unit || 'شاخه',
				weight: state.lastWeight,
				price: state.lastPrice
			};
			root.dispatchEvent(new CustomEvent('pgco-wc:add-item', { detail: payload, bubbles: true }));
			var okLabel = payload.merged
				? ('✓ به ردیف موجود اضافه شد (جمع: ' + fmtFa(payload.newQty, 0) + ' ' + payload.countUnit + ')')
				: '✓ به لیست اضافه شد';
			root.querySelectorAll('[data-pgco-wc-add]').forEach(function (btn) {
				if (!btn.dataset.origLabel) { btn.dataset.origLabel = btn.textContent; }
				btn.classList.add('is-added');
				btn.textContent = okLabel;
				if (btn._addedTimer) { clearTimeout(btn._addedTimer); }
				btn._addedTimer = setTimeout(function () {
					btn.classList.remove('is-added');
					btn.textContent = btn.dataset.origLabel;
				}, 2200);
			});
		}
	});

	root.addEventListener('input', function (e) {
		var el = e.target;
		if (el.dataset.pgcoWcField !== undefined) {
			state.values[el.dataset.pgcoWcField] = el.value;
			recalculate();
		} else if (el === lengthInput) {
			state.length = Math.max(0.1, Number(window.PGCOFormula.normalize(el.value)) || 0.1);
			recalculate();
		} else if (el === qtyInput) {
			state.qty = Math.max(1, Math.round(Number(window.PGCOFormula.normalize(el.value)) || 1));
			recalculate();
		}
	});

	root.addEventListener('change', function (e) {
		var el = e.target;
		if (el === subcatSelectEl) {
			selectSub(el.value);
		} else if (el.dataset.pgcoWcField !== undefined) {
			state.values[el.dataset.pgcoWcField] = el.value;
			recalculate();
		}
	});

	function setActiveKey(key) {
		if (state.activeKey === key) { return; }
		state.activeKey = key;
		renderSchematic();
	}

	// Close mobile picker on outside click or Escape
	document.addEventListener('click', function (e) {
		if (pickerEl && !pickerEl.contains(e.target)) { closePicker(); }
	});
	document.addEventListener('keydown', function (e) {
		if (e.key === 'Escape') { closePicker(); }
	});

	// Hide sticky bar while typing on mobile keyboard
	root.addEventListener('focusin', function (e) {
		var el = e.target;
		if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
			root.classList.add('is-typing');
		}
		if (el.dataset && el.dataset.pgcoWcField !== undefined) { setActiveKey(el.dataset.pgcoWcField); }
		else if (el === lengthInput) { setActiveKey('length'); }
	});
	root.addEventListener('mouseover', function (e) {
		var el = e.target.closest('[data-pgco-wc-field], [data-pgco-wc-length], [data-pgco-wc-len-pill]');
		if (!el) { return; }
		if (el.dataset.pgcoWcField !== undefined) { setActiveKey(el.dataset.pgcoWcField); }
		else { setActiveKey('length'); }
	});
	root.addEventListener('focusout', function () {
		root.classList.remove('is-typing');
		setActiveKey('');
	});

	// Hide sticky bar when main add button is already visible in viewport
	if (stickyBar && mainAddBtn && 'IntersectionObserver' in window) {
		var observer = new IntersectionObserver(function (entries) {
			stickyBar.classList.toggle('is-hidden', entries[0].isIntersecting);
		}, { threshold: 0.25 });
		observer.observe(mainAddBtn);
	}

	// Initial render
	syncPicker(state.product);
	initDefaults(state.sub);
	renderSubcats();
	renderFields();
	renderLengthControl();
	renderSchematic();
	recalculate();
})();
