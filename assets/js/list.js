/**
 * Phase 3: Project estimate list (localStorage), live price refresh, XLSX export,
 * print trigger, and Send-to-Expert modal matching Figma frame 180:3770.
 */
(function () {
	'use strict';

	if (!window.PGCO_WC_DATA || !window.PGCOFormula) { return; }

	var root = document.querySelector('[data-pgco-wc-app]');
	var mount = root && root.querySelector('[data-pgco-wc-list-section]');
	if (!root || !mount) { return; }

	var STORAGE_KEY = 'pgco-wc-list-v1';
	var products = window.PGCO_WC_DATA.products || [];
	var ajaxUrl = window.PGCO_WC_DATA.ajaxUrl || '';
	var pageUrl = window.PGCO_WC_DATA.pageUrl || window.location.href;

	var items = [];

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}

	function fmtFa(num, maxDec) {
		if (!isFinite(num)) { return '۰'; }
		return Number(num).toLocaleString('fa-IR', { maximumFractionDigits: maxDec === undefined ? 2 : maxDec });
	}

	function findSub(pid, sid) {
		for (var i = 0; i < products.length; i++) {
			if (products[i].id !== pid) { continue; }
			var subs = products[i].subcategories || [];
			for (var j = 0; j < subs.length; j++) {
				if (subs[j].id === sid) { return { product: products[i], sub: subs[j] }; }
			}
		}
		return null;
	}

	function fieldNum(field, raw) {
		raw = window.PGCOFormula.normalize(String(raw == null ? '' : raw)).trim();
		if (field.type === 'select') {
			var opts = field.options || [];
			for (var i = 0; i < opts.length; i++) {
				var o = opts[i];
				var ov = typeof o === 'object' ? window.PGCOFormula.normalize(String(o.value || '')).trim() : window.PGCOFormula.normalize(String(o)).trim();
				if (ov === raw) {
					if (typeof o === 'object' && o.num !== undefined && !isNaN(Number(o.num))) { return Number(o.num); }
					return ov !== '' && !isNaN(Number(ov)) ? Number(ov) : (i + 1);
				}
			}
		}
		return raw !== '' && !isNaN(Number(raw)) ? Number(raw) : 0;
	}

	function computeWeight(sub, values, length, qty) {
		var vars = { density: Number(sub.density) || 7.85, length: length, qty: qty };
		(sub.fields || []).forEach(function (f) { vars[f.key] = fieldNum(f, values[f.key]); });
		try {
			var kgm = window.PGCOFormula.evaluate(sub.formula_kg_m, vars, sub.tables || {});
			if (kgm <= 0) { return null; }
			var unitW = kgm * length;
			var totalW = unitW * qty;
			return {
				weight_per_meter: Math.round(kgm * 10000) / 10000,
				unit_weight: Math.round(unitW * 1000) / 1000,
				total_weight: Math.round(totalW * 1000) / 1000,
				total_weight_ton: Math.round((totalW / 1000) * 10000) / 10000
			};
		} catch (e) {
			return null;
		}
	}

	function describeItem(found, values, length) {
		var parts = [];
		(found.sub.fields || []).forEach(function (f) {
			var v = values[f.key];
			if (v !== undefined && v !== '') {
				parts.push(f.label + ' ' + v + (f.unit ? ' ' + f.unit : ''));
			}
		});
		return {
			title: found.sub.title,
			subline: 'طول هر ' + (found.sub.count_unit || 'شاخه') + ' ' + fmtFa(length, 1) + ' متر' + (parts.length ? ' · ' + parts.join(' · ') : ''),
			summary: found.sub.title + (parts.length ? ' (' + parts.join('، ') + ')' : '')
		};
	}

	function saveStorage() {
		try {
			var slim = items.map(function (it) {
				return { id: it.id, pid: it.pid, sid: it.sid, values: it.values, length: it.length, qty: it.qty };
			});
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
		} catch (e) { /* storage disabled */ }
	}

	function fetchItemPrice(it) {
		if (!ajaxUrl) { return; }
		it.loading = true;
		render();
		var fd = new FormData();
		fd.append('action', 'pgco_wc_price');
		fd.append('pid', it.pid);
		fd.append('sid', it.sid);
		fd.append('values', JSON.stringify(it.values));
		fd.append('length', String(it.length));
		fd.append('qty', String(it.qty));
		fetch(ajaxUrl, {
			method: 'POST',
			body: fd,
			credentials: 'same-origin'
		})
			.then(function (r) { return r.json(); })
			.then(function (res) {
				it.price = res;
				it.loading = false;
				render();
			})
			.catch(function () {
				it.price = { status: 'contact', unit_price: 0, total_price: 0 };
				it.loading = false;
				render();
			});
	}

	function loadStorage() {
		try {
			var raw = window.localStorage.getItem(STORAGE_KEY);
			if (!raw) { return; }
			var parsed = JSON.parse(raw);
			if (!Array.isArray(parsed)) { return; }
			parsed.forEach(function (row) {
				var found = findSub(row.pid, row.sid);
				if (!found) { return; }
				var w = computeWeight(found.sub, row.values || {}, Number(row.length) || 6, Number(row.qty) || 1);
				if (!w) { return; }
				var desc = describeItem(found, row.values || {}, Number(row.length) || 6);
				var item = {
					id: row.id || ('i-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
					pid: row.pid,
					sid: row.sid,
					values: row.values || {},
					length: Number(row.length) || 6,
					qty: Number(row.qty) || 1,
					countUnit: found.sub.count_unit || 'شاخه',
					title: desc.title,
					subline: desc.subline,
					summary: desc.summary,
					weight: w,
					price: null,
					loading: true
				};
				items.push(item);
				fetchItemPrice(item);
			});
		} catch (e) { /* ignore malformed storage */ }
	}

	function computeTotals() {
		var kg = 0;
		var price = 0;
		var hasContact = false;
		var hasEstimated = false;
		items.forEach(function (it) {
			kg += Number((it.weight && it.weight.total_weight) || 0);
			if (it.price && it.price.total_price > 0) {
				price += Number(it.price.total_price);
				if (it.price.estimated) { hasEstimated = true; }
			} else if (!it.loading) {
				hasContact = true;
			}
		});
		return {
			weightKg: Math.round(kg * 100) / 100,
			weightTon: Math.round((kg / 1000) * 1000) / 1000,
			price: Math.round(price),
			hasContact: hasContact,
			hasEstimated: hasEstimated
		};
	}

	function render() {
		var totals = computeTotals();
		var isEmpty = !items.length;
		var dis = isEmpty ? ' disabled' : '';
		var html = '';

		html += '<div class="pgco-wc__panel pgco-wc__list-panel">';
		html += '<h2 class="pgco-wc__print-title">لیست برآورد هزینه</h2>';
		html += '<div class="pgco-wc__list-head">';
		html += '<div class="pgco-wc__list-heading">';
		html += '<h3 class="pgco-wc__title">لیست محاسبه‌ها برای برآورد هزینه</h3>';
		html += '<p class="pgco-wc__list-note"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8h.01M12 12v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>محصولاتی که قیمت‌شان «تماس بگیرید» است با قیمت نزدیک‌ترین محصول مشابه برآورد می‌شوند.</p>';
		html += '</div>';
		html += '<div class="pgco-wc__list-actions">';
		html += '<button type="button" class="pgco-wc__btn-outline" data-pgco-wc-xlsx' + dis + '><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M14 2v6h6M8 13h8M8 17h5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>خروجی اکسل</button>';
		html += '<button type="button" class="pgco-wc__btn-outline" data-pgco-wc-print' + dis + '><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="6" y="14" width="12" height="8" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>چاپ برگه</button>';
		html += '<button type="button" class="pgco-wc__btn-outline" data-pgco-wc-clear' + dis + '><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>پاک کردن لیست</button>';
		html += '</div>';
		html += '</div>';

		if (isEmpty) {
			html += '<div class="pgco-wc__list-empty">'
				+ '<svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9" y="3" width="6" height="4" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 12h6M9 16h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'
				+ '<strong>لیست محاسبه‌ها خالی است</strong>'
				+ '<p>مقطع و ابعاد مورد نظر را انتخاب کنید و روی «افزودن به لیست محاسبه‌ها» بزنید تا وزن و برآورد قیمت هر ردیف اینجا ثبت شود.</p>'
				+ '</div></div>';
			mount.innerHTML = html;
			return;
		}

		html += '<div class="pgco-wc__table-wrap"><table class="pgco-wc__table">';
		html += '<thead><tr><th>مشخصات محصول</th><th>تعداد</th><th>قیمت</th><th>وزن</th><th class="pgco-wc__col-act"></th></tr></thead><tbody>';

		items.forEach(function (it, idx) {
			var pHtml = '<span class="pgco-wc__price-muted">در حال دریافت...</span>';
			if (!it.loading && it.price) {
				if (it.price.total_price > 0) {
					var badge = it.price.estimated ? ' <span class="pgco-wc__approx">≈ تقریبی</span>' : '';
					pHtml = '<strong class="pgco-wc__cell-main">' + fmtFa(it.price.total_price, 0) + ' تومان' + badge + '</strong>'
						+ '<span class="pgco-wc__cell-sub">' + fmtFa(it.price.unit_price, 0) + ' تومان (' + esc(it.price.unit_label || 'واحد') + ')</span>';
				} else {
					pHtml = '<strong class="pgco-wc__cell-main">استعلام بگیرید</strong>';
				}
			}

			html += '<tr>';
			html += '<td data-label="مشخصات محصول"><strong class="pgco-wc__cell-main">' + esc(it.title) + '</strong><span class="pgco-wc__cell-sub">' + esc(it.subline) + '</span></td>';
			html += '<td data-label="تعداد"><strong class="pgco-wc__cell-main">' + fmtFa(it.qty, 0) + ' ' + esc(it.countUnit) + '</strong></td>';
			html += '<td data-label="قیمت">' + pHtml + '</td>';
			html += '<td data-label="وزن"><strong class="pgco-wc__cell-main" dir="ltr">' + fmtFa(it.weight.total_weight, 2) + ' kg</strong><span class="pgco-wc__cell-sub">' + fmtFa(it.weight.total_weight_ton, 3) + ' تن</span></td>';
			html += '<td class="pgco-wc__col-act"><button type="button" class="pgco-wc__del-btn" data-pgco-wc-remove="' + idx + '" aria-label="حذف ردیف"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></td>';
			html += '</tr>';
		});

		html += '</tbody></table></div>';

		// Mobile accordion cards (< 768px, Ahanshahr pattern)
		html += '<div class="pgco-wc__mobile-list">';
		items.forEach(function (it, idx) {
			var totalPriceTxt = 'در حال دریافت...';
			var unitPriceTxt = '—';
			var approxBadge = '';
			if (!it.loading && it.price) {
				if (it.price.total_price > 0) {
					approxBadge = it.price.estimated ? ' <span class="pgco-wc__approx">≈ تقریبی</span>' : '';
					totalPriceTxt = fmtFa(it.price.total_price, 0) + ' تومان';
					unitPriceTxt = fmtFa(it.price.unit_price, 0) + ' تومان (' + esc(it.price.unit_label || 'واحد') + ')';
				} else {
					totalPriceTxt = 'استعلام بگیرید';
				}
			}
			html += '<details class="pgco-wc__mcard">';
			html += '<summary class="pgco-wc__mcard-head">'
				+ '<span class="pgco-wc__mcard-title"><strong>' + esc(it.title) + '</strong><small>' + fmtFa(it.weight.total_weight, 2) + ' kg</small></span>'
				+ '<span class="pgco-wc__mcard-price">' + totalPriceTxt + '</span>'
				+ '<svg class="pgco-wc__mcard-chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
				+ '</summary>';
			html += '<div class="pgco-wc__mcard-body">'
				+ '<div class="pgco-wc__mcard-row"><span>مشخصات</span><span>' + esc(it.subline) + '</span></div>'
				+ '<div class="pgco-wc__mcard-row"><span>تعداد</span><strong>' + fmtFa(it.qty, 0) + ' ' + esc(it.countUnit) + '</strong></div>'
				+ '<div class="pgco-wc__mcard-row"><span>وزن کل</span><strong>' + fmtFa(it.weight.total_weight, 2) + ' kg (' + fmtFa(it.weight.total_weight_ton, 3) + ' تن)</strong></div>'
				+ '<div class="pgco-wc__mcard-row"><span>قیمت واحد</span><span>' + unitPriceTxt + approxBadge + '</span></div>'
				+ '<div class="pgco-wc__mcard-actions"><button type="button" class="pgco-wc__del-btn pgco-wc__mcard-del" data-pgco-wc-remove="' + idx + '"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>حذف ردیف</button></div>'
				+ '</div></details>';
		});
		html += '</div>';

		// Totals footer
		html += '<div class="pgco-wc__list-totals">';
		html += '<div class="pgco-wc__total-block"><span class="pgco-wc__total-main">جمع وزن: <strong dir="ltr">' + fmtFa(totals.weightKg, 2) + ' kg</strong></span><span class="pgco-wc__cell-sub">' + fmtFa(totals.weightTon, 3) + ' تن</span></div>';
		if (totals.price > 0) {
			html += '<div class="pgco-wc__total-block pgco-wc__total-block--price"><span class="pgco-wc__total-main">برآورد جمع قیمت: <strong>' + fmtFa(totals.price, 0) + ' تومان</strong></span>'
				+ (totals.hasContact ? '<span class="pgco-wc__cell-sub">بدون احتساب ردیف‌های استعلامی</span>' : (totals.hasEstimated ? '<span class="pgco-wc__cell-sub">شامل برآورد تقریبی ردیف‌های مشابه</span>' : ''))
				+ '</div>';
		}
		html += '</div>';

		// Bottom dark CTA bar matching Figma 180:3770
		html += '<div class="pgco-wc__cta-bar">';
		html += '<div class="pgco-wc__cta-text"><strong>لیست آماده است؛ سفارش خود را نهایی کنید</strong><p>لیست برای کارشناس فروش ارسال می‌شود و کارشناس بعد از تماس با شما سفارش را نهایی می‌کند.</p></div>';
		html += '<button type="button" class="pgco-wc__btn-dark" data-pgco-wc-open-modal>ارسال لیست برای کارشناس</button>';
		html += '</div>';

		html += '</div>';
		mount.innerHTML = html;
	}

	function openModal() {
		var existing = document.getElementById('pgco-wc-modal');
		if (existing) { existing.remove(); }

		var modal = document.createElement('div');
		modal.id = 'pgco-wc-modal';
		modal.className = 'pgco-wc-modal';
		modal.setAttribute('role', 'dialog');
		modal.setAttribute('aria-modal', 'true');
		modal.setAttribute('dir', 'rtl');
		modal.innerHTML = '<div class="pgco-wc-modal__backdrop" data-pgco-wc-close></div>'
			+ '<div class="pgco-wc-modal__box">'
			+ '<div class="pgco-wc-modal__head"><h3>ارسال لیست برای کارشناس فروش</h3><button type="button" class="pgco-wc-modal__close" data-pgco-wc-close aria-label="بستن">×</button></div>'
			+ '<p class="pgco-wc-modal__desc">مشخصات تماس خود را وارد کنید تا لیست محاسبه‌شده برای کارشناس فروش ثبت شود و با شما تماس بگیریم.</p>'
			+ '<form class="pgco-wc-modal__form" data-pgco-wc-submit-form>'
			+ '<input type="text" name="hp" tabindex="-1" autocomplete="off" class="pgco-wc-hp" aria-hidden="true">'
			+ '<div class="pgco-wc-modal__field"><label class="pgco-wc-modal__label" for="pgco-wc-m-name">نام و نام خانوادگی <span class="pgco-wc-req">*</span></label><input id="pgco-wc-m-name" class="pgco-wc-modal__control" type="text" name="name" autocomplete="name" required maxlength="120" placeholder="مثلاً علی رضایی"></div>'
			+ '<div class="pgco-wc-modal__field"><label class="pgco-wc-modal__label" for="pgco-wc-m-phone">شماره موبایل <span class="pgco-wc-req">*</span></label><input id="pgco-wc-m-phone" class="pgco-wc-modal__control" type="tel" inputmode="tel" name="phone" autocomplete="tel" required maxlength="20" dir="ltr" placeholder="09123456789"></div>'
			+ '<div class="pgco-wc-modal__field"><label class="pgco-wc-modal__label" for="pgco-wc-m-note">توضیحات تکمیلی (اختیاری)</label><textarea id="pgco-wc-m-note" class="pgco-wc-modal__control pgco-wc-modal__textarea" name="note" rows="3" maxlength="500" placeholder="محل تحویل یا نکات پروژه..."></textarea></div>'
			+ '<div class="pgco-wc-modal__msg" data-pgco-wc-modal-msg hidden></div>'
			+ '<button type="submit" class="pgco-wc-modal__submit">ثبت و ارسال لیست</button>'
			+ '</form></div>';

		document.body.appendChild(modal);

		modal.addEventListener('click', function (e) {
			if (e.target.hasAttribute('data-pgco-wc-close')) { modal.remove(); }
		});

		var form = modal.querySelector('[data-pgco-wc-submit-form]');
		var msgEl = modal.querySelector('[data-pgco-wc-modal-msg]');
		form.addEventListener('submit', function (e) {
			e.preventDefault();
			var submitBtn = form.querySelector('button[type="submit"]');
			submitBtn.disabled = true;
			msgEl.hidden = true;

			var fd = new FormData();
			fd.append('action', 'pgco_wc_submit');
			fd.append('name', form.elements.name.value);
			fd.append('phone', form.elements.phone.value);
			fd.append('note', form.elements.note.value);
			fd.append('hp', form.elements.hp.value);
			fd.append('page', pageUrl);
			fd.append('items', JSON.stringify(items.map(function (it) {
				return { pid: it.pid, sid: it.sid, values: it.values, length: it.length, qty: it.qty };
			})));

			fetch(ajaxUrl, {
				method: 'POST',
				body: fd,
				credentials: 'same-origin'
			})
				.then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
				.then(function (res) {
					submitBtn.disabled = false;
					msgEl.hidden = false;
					if (!res.ok || !res.data.ok) {
						msgEl.className = 'pgco-wc-modal__msg is-err';
						msgEl.textContent = (res.data && (res.data.error || res.data.message)) || 'خطا در ارسال لیست.';
						return;
					}
					msgEl.className = 'pgco-wc-modal__msg is-ok';
					msgEl.textContent = res.data.message || 'لیست با موفقیت ثبت شد. کارشناس فروش به‌زودی با شما تماس می‌گیرد.';
					form.reset();
					setTimeout(function () { modal.remove(); }, 2500);
				})
				.catch(function () {
					submitBtn.disabled = false;
					msgEl.hidden = false;
					msgEl.className = 'pgco-wc-modal__msg is-err';
					msgEl.textContent = 'خطا در ارتباط با سرور. لطفاً دوباره تلاش کنید.';
				});
		});
	}

	function sameValues(a, b) {
		var ka = Object.keys(a || {}).sort();
		var kb = Object.keys(b || {}).sort();
		if (ka.length !== kb.length) { return false; }
		for (var i = 0; i < ka.length; i++) {
			if (ka[i] !== kb[i] || String(a[ka[i]]) !== String(b[kb[i]])) { return false; }
		}
		return true;
	}

	// Listen for Add-Item from calculator.js (merge duplicates by adding qty)
	root.addEventListener('pgco-wc:add-item', function (e) {
		var d = e.detail;
		if (!d || !d.weight) { return; }
		var found = findSub(d.pid, d.sid);
		if (!found) { return; }
		var len = Number(d.length) || 6;
		var addQty = Number(d.qty) || 1;

		var existing = items.find(function (it) {
			return it.pid === d.pid && it.sid === d.sid && Math.abs(it.length - len) < 1e-6 && sameValues(it.values, d.values);
		});

		if (existing) {
			existing.qty += addQty;
			existing.weight = computeWeight(found.sub, existing.values, existing.length, existing.qty) || existing.weight;
			existing.price = null;
			d.merged = true;
			d.newQty = existing.qty;
			saveStorage();
			render();
			fetchItemPrice(existing);
			return;
		}

		var desc = describeItem(found, d.values || {}, len);
		var item = {
			id: 'i-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
			pid: d.pid,
			sid: d.sid,
			values: Object.assign({}, d.values),
			length: len,
			qty: addQty,
			countUnit: d.countUnit || 'شاخه',
			title: desc.title,
			subline: desc.subline,
			summary: desc.summary,
			weight: d.weight,
			price: d.price || null,
			loading: !d.price
		};
		items.push(item);
		saveStorage();
		render();
		if (!item.price) { fetchItemPrice(item); }
	});

	// List actions
	mount.addEventListener('click', function (e) {
		var rem = e.target.closest('[data-pgco-wc-remove]');
		if (rem) {
			items.splice(Number(rem.getAttribute('data-pgco-wc-remove')), 1);
			saveStorage();
			render();
			return;
		}
		if (e.target.closest('[data-pgco-wc-clear]')) {
			if (!window.confirm('تمام ردیف‌های لیست پاک شوند؟')) { return; }
			items = [];
			saveStorage();
			render();
			return;
		}
		if (e.target.closest('[data-pgco-wc-print]')) {
			window.print();
			return;
		}
		if (e.target.closest('[data-pgco-wc-xlsx]')) {
			if (window.PGCOXlsx) {
				window.PGCOXlsx.download(items, computeTotals(), 'pgco-weight-estimate.xlsx');
			}
			return;
		}
		if (e.target.closest('[data-pgco-wc-open-modal]')) {
			openModal();
		}
	});

	loadStorage();
	render();
})();
