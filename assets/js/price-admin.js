(function () {
	'use strict';

	if (!window.PGCO_WC_PRICE_ADMIN) { return; }

	var cfg = window.PGCO_WC_PRICE_ADMIN;
	var app = document.getElementById('pgco-wc-price-app');
	if (!app) { return; }

	var catalog = JSON.parse(JSON.stringify(cfg.catalog || { schema: 1, products: [] }));
	var shapes = cfg.shapes || {};
	var tables = cfg.tables || [];
	var dirty = false;
	var notice = null;
	var items = [];
	var selIdx = 0;
	var testHtml = '';

	function rebuildItems() {
		items = [];
		(catalog.products || []).forEach(function (p, pi) {
			(p.subcategories || []).forEach(function (s, si) {
				items.push({ pi: pi, si: si, p: p, s: s });
			});
		});
		if (selIdx >= items.length) { selIdx = Math.max(0, items.length - 1); }
	}

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}

	function setDirty() {
		dirty = true;
		var el = app.querySelector('.pgco-wc-dirty');
		if (el) { el.hidden = false; }
	}

	function getTable(tid) {
		return tables.find(function (t) { return Number(t.id) === Number(tid); }) || null;
	}

	function tableOpts(tid) {
		var html = '<option value="0">— انتخاب جدول از pgco-tables —</option>';
		tables.forEach(function (t) {
			var vatTxt = (t.vat && t.vat.operation === 'divide') ? ('تقسیم بر ' + t.vat.rate) : 'مستقیم';
			html += '<option value="' + t.id + '"' + (Number(t.id) === Number(tid) ? ' selected' : '') + '>'
				+ esc(t.title + ' (#' + t.id + ' · ' + t.rows_count + ' ردیف · ' + vatTxt + ')') + '</option>';
		});
		return html;
	}

	function colOpts(tbl, selected) {
		if (!tbl || !tbl.headers || !tbl.headers.length) {
			return '<option value="' + esc(selected) + '">' + esc(selected || 'ستون') + '</option>';
		}
		var html = '';
		var found = false;
		tbl.headers.forEach(function (h) {
			var sel = (String(h).trim() === String(selected).trim());
			if (sel) { found = true; }
			html += '<option value="' + esc(h) + '"' + (sel ? ' selected' : '') + '>' + esc(h) + '</option>';
		});
		if (!found && selected !== '') {
			html += '<option value="' + esc(selected) + '" selected>' + esc(selected) + '</option>';
		}
		return html;
	}

	function render() {
		rebuildItems();
		var cur = items[selIdx] || null;
		var html = '';

		// Sticky bar
		html += '<div class="pgco-wc-bar">';
		html += '<button type="button" class="button button-primary" data-act="save">ذخیره‌ی نگاشت‌ها</button>';
		html += '<span class="pgco-wc-dirty"' + (dirty ? '' : ' hidden') + '>تغییرات ذخیره نشده</span>';
		html += '<span class="pgco-wc-sp"></span>';
		html += '<button type="button" class="button" data-act="export">خروجی JSON</button>';
		html += '</div>';

		if (notice) {
			html += '<div class="pgco-wc-notice ' + (notice.err ? 'pgco-wc-notice--err' : 'pgco-wc-notice--ok') + '">' + esc(notice.msg) + '</div>';
		}

		html += '<div class="pgco-wc-layout">';

		// Sidebar
		html += '<aside class="pgco-wc-side"><h2>زیردسته‌ها</h2><ul class="pgco-wc-side__list">';
		items.forEach(function (it, i) {
			var icon = (shapes[it.s.shape || it.p.shape] || {}).icon_svg || '';
			html += '<li><button type="button" class="pgco-wc-side__b' + (i === selIdx ? ' is-on' : '') + '" data-pick="' + i + '">'
				+ icon + '<span>' + esc(it.p.title + ' ← ' + it.s.title) + '</span>'
				+ '<span class="pgco-wc-side__meta">' + ((it.s.sources || []).length) + '</span></button></li>';
		});
		html += '</ul></aside>';

		// Main area
		html += '<main>';
		if (!cur) {
			html += '<div class="pgco-wc-empty">ابتدا در منوی «ماشین‌حساب وزن» مقطع و زیردسته تعریف کنید.</div>';
		} else {
			var s = cur.s;
			var sources = s.sources || [];
			var fieldKeys = (s.fields || []).map(function (f) { return f.key; });

			html += '<div class="pgco-wc-card"><div class="pgco-wc-card__h"><h3>' + esc(cur.p.title + ' ← ' + s.title) + '</h3>';
			html += '<button type="button" class="button" data-act="add-src">+ افزودن جدول منبع</button></div>';
			html += '<p class="pgco-wc-muted">افزونه فقط از متای جداول می‌خواند و هیچ تغییری در pgco-tables نمی‌دهد. قیمت‌ها دقیقاً مطابق نمایش در سایت محاسبه می‌شوند.</p></div>';

			sources.forEach(function (src, si) {
				var tbl = getTable(src.table_id);
				html += '<div class="pgco-wc-card">';
				html += '<div class="pgco-wc-card__h"><h3>منبع #' + (si + 1) + ' — ' + esc(src.label || (tbl ? tbl.title : 'جدول انتخاب‌نشده')) + '</h3>';
				html += '<button type="button" class="button pgco-wc-mini pgco-wc-del" data-del-src="' + si + '">حذف منبع</button></div>';

				html += '<div class="pgco-wc-grid">';
				html += '<label class="pgco-wc-f pgco-wc-f--wide"><span class="pgco-wc-f__l">جدول قیمت (pgco-tables)</span><select data-src="' + si + ':table_id">' + tableOpts(src.table_id) + '</select></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">برچسب داخلی</span><input type="text" data-src="' + si + ':label" value="' + esc(src.label || '') + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">واحد قیمت در جدول</span><select data-src="' + si + ':unit">'
					+ '<option value="branch"' + (src.unit === 'branch' ? ' selected' : '') + '>هر شاخه</option>'
					+ '<option value="meter"' + (src.unit === 'meter' ? ' selected' : '') + '>هر متر</option>'
					+ '<option value="kg"' + (src.unit === 'kg' ? ' selected' : '') + '>هر کیلوگرم</option>'
					+ '<option value="piece"' + (src.unit === 'piece' ? ' selected' : '') + '>هر عدد</option>'
					+ '</select></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">طول ردیف (برای شاخه‌ای)</span><input type="number" step="0.1" data-src="' + si + ':row_length" value="' + esc(src.row_length || 6) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">ستون قیمت</span><select data-src="' + si + ':price_col"><option value="-1"' + (Number(src.price_col ?? -1) < 0 ? ' selected' : '') + '>خودکار (آخرین ستون)</option>';
				if (tbl && tbl.headers) {
					tbl.headers.forEach(function (h, hi) {
						html += '<option value="' + hi + '"' + (Number(src.price_col) === hi ? ' selected' : '') + '>' + esc((hi + 1) + ': ' + h) + '</option>';
					});
				}
				html += '</select></label>';
				html += '</div>';

				if (tbl && tbl.headers && tbl.headers.length) {
					html += '<div class="pgco-wc-badges">' + tbl.headers.map(function (h) { return '<span class="pgco-wc-badge">' + esc(h) + '</span>'; }).join('') + '</div>';
				}

				// Visual WHEN rules
				html += '<h4>محدوده‌ی منبع (when) — اختیاری</h4>';
				var whenEntries = Object.keys(src.when || {});
				whenEntries.forEach(function (wk) {
					html += '<div class="pgco-wc-when-row">';
					html += '<select data-when-key="' + si + ':' + esc(wk) + '">' + fieldKeys.map(function (fk) {
						return '<option value="' + esc(fk) + '"' + (fk === wk ? ' selected' : '') + '>' + esc(fk) + '</option>';
					}).join('') + '</select>';
					html += '<input type="text" class="pgco-wc-mono" placeholder="مقدار (جداکننده: |)" data-when-val="' + si + ':' + esc(wk) + '" value="' + esc(src.when[wk]) + '">';
					html += '<button type="button" class="button pgco-wc-mini pgco-wc-del" data-del-when="' + si + ':' + esc(wk) + '">حذف</button>';
					html += '</div>';
				});
				html += '<button type="button" class="button pgco-wc-mini" data-add-when="' + si + '">+ افزودن شرط محدوده</button>';

				// Visual MATCH rules
				html += '<h4>قوانین تطبیق ردیف (match)</h4>';
				(src.match || []).forEach(function (m, mi) {
					html += '<div class="pgco-wc-rule-row">';
					html += '<select data-match="' + si + ':' + mi + ':col">' + colOpts(tbl, m.col) + '</select>';
					html += '<select data-match="' + si + ':' + mi + ':mode">'
						+ '<option value="exact"' + (m.mode === 'exact' ? ' selected' : '') + '>دقیق (exact)</option>'
						+ '<option value="number"' + (m.mode === 'number' ? ' selected' : '') + '>عددی (number)</option>'
						+ '<option value="contains"' + (m.mode === 'contains' ? ' selected' : '') + '>شامل (contains)</option>'
						+ '</select>';
					html += '<input type="text" class="pgco-wc-mono" placeholder="مثال: {a}*{b}|{b}*{a}" data-match="' + si + ':' + mi + ':expr" value="' + esc(m.expr) + '">';
					html += '<button type="button" class="button pgco-wc-mini pgco-wc-del" data-del-match="' + si + ':' + mi + '">حذف</button>';
					html += '</div>';
				});
				html += '<div class="pgco-wc-act"><button type="button" class="button pgco-wc-mini" data-add-match="' + si + '">+ افزودن قانون تطبیق</button>';
				html += '<span class="pgco-wc-muted">فیلدهای قابل استفاده در expr: ' + fieldKeys.map(function (k) { return '<code>{' + esc(k) + '}</code>'; }).join(' ') + '</span></div>';

				html += '</div>';
			});

			// Live Price Test Card
			html += '<div class="pgco-wc-card"><h3>تست زنده قیمت برای «' + esc(s.title) + '»</h3>';
			html += '<div class="pgco-wc-grid" style="margin-top:10px;">';
			(s.fields || []).forEach(function (f) {
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">' + esc(f.label + (f.unit ? ' (' + f.unit + ')' : '')) + '</span>';
				if (f.type === 'select') {
					html += '<select data-test="' + esc(f.key) + '">';
					(f.options || []).forEach(function (o) {
						var v = typeof o === 'object' ? o.value : o;
						var l = typeof o === 'object' ? (o.label || o.value) : o;
						html += '<option value="' + esc(v) + '"' + (String(v) === String(f.default) ? ' selected' : '') + '>' + esc(l) + '</option>';
					});
					html += '</select>';
				} else {
					html += '<input type="number" step="' + esc(f.step || 1) + '" data-test="' + esc(f.key) + '" value="' + esc(f.default || 0) + '">';
				}
				html += '</label>';
			});
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">طول شاخه (متر)</span><input type="number" step="0.1" id="pgco-wc-live-len" value="' + esc(s.default_length || 6) + '"></label>';
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">تعداد</span><input type="number" step="1" min="1" id="pgco-wc-live-qty" value="10"></label>';
			html += '</div>';
			html += '<div class="pgco-wc-act"><button type="button" class="button button-primary" data-act="run-test">اجرای تست قیمت</button><span class="pgco-wc-muted">تست روی نسخه‌ی ذخیره‌شده انجام می‌شود.</span></div>';
			if (testHtml) { html += testHtml; }
			html += '</div>';
		}

		html += '</main></div>';
		app.innerHTML = html;
	}

	app.addEventListener('change', function (e) {
		var el = e.target;
		var cur = items[selIdx];
		if (!cur) { return; }
		var s = cur.s;
		if (el.dataset.src) {
			var sp = el.dataset.src.split(':');
			var src = s.sources[Number(sp[0])];
			if (!src) { return; }
			if (sp[1] === 'table_id') { src.table_id = Number(el.value) || 0; setDirty(); render(); return; }
			if (sp[1] === 'row_length') { src.row_length = Number(el.value) || 0; }
			else if (sp[1] === 'price_col') { src.price_col = Number(el.value); }
			else { src[sp[1]] = el.value; }
			setDirty();
		} else if (el.dataset.match) {
			var mp = el.dataset.match.split(':');
			var rule = s.sources[Number(mp[0])].match[Number(mp[1])];
			if (rule) { rule[mp[2]] = el.value; setDirty(); }
		} else if (el.dataset.whenKey) {
			var wp = el.dataset.whenKey.split(':');
			var srcW = s.sources[Number(wp[0])];
			var oldKey = wp[1];
			var newKey = el.value;
			if (newKey !== oldKey) {
				var val = srcW.when[oldKey];
				delete srcW.when[oldKey];
				srcW.when[newKey] = val;
				setDirty(); render();
			}
		} else if (el.dataset.whenVal) {
			var wp2 = el.dataset.whenVal.split(':');
			s.sources[Number(wp2[0])].when[wp2[1]] = el.value;
			setDirty();
		}
	});

	app.addEventListener('input', function (e) {
		var el = e.target;
		var cur = items[selIdx];
		if (!cur) { return; }
		var s = cur.s;
		if (el.dataset.src && el.dataset.src.endsWith(':label')) {
			s.sources[Number(el.dataset.src.split(':')[0])].label = el.value;
			setDirty();
		} else if (el.dataset.match && el.dataset.match.endsWith(':expr')) {
			var mp = el.dataset.match.split(':');
			s.sources[Number(mp[0])].match[Number(mp[1])].expr = el.value;
			setDirty();
		} else if (el.dataset.whenVal) {
			var wp = el.dataset.whenVal.split(':');
			s.sources[Number(wp[0])].when[wp[1]] = el.value;
			setDirty();
		}
	});

	app.addEventListener('click', function (e) {
		var btn = e.target.closest('button');
		if (!btn) { return; }

		if (btn.dataset.pick !== undefined) { selIdx = Number(btn.dataset.pick); testHtml = ''; render(); return; }
		var cur = items[selIdx];

		if (btn.dataset.delSrc !== undefined && cur) {
			cur.s.sources.splice(Number(btn.dataset.delSrc), 1); setDirty(); render(); return;
		}
		if (btn.dataset.addMatch !== undefined && cur) {
			var si = Number(btn.dataset.addMatch);
			cur.s.sources[si].match = cur.s.sources[si].match || [];
			cur.s.sources[si].match.push({ col: '', mode: 'exact', expr: '' });
			setDirty(); render(); return;
		}
		if (btn.dataset.delMatch !== undefined && cur) {
			var mp = btn.dataset.delMatch.split(':');
			cur.s.sources[Number(mp[0])].match.splice(Number(mp[1]), 1);
			setDirty(); render(); return;
		}
		if (btn.dataset.addWhen !== undefined && cur) {
			var siW = Number(btn.dataset.addWhen);
			cur.s.sources[siW].when = cur.s.sources[siW].when || {};
			var fk = (cur.s.fields && cur.s.fields[0]) ? cur.s.fields[0].key : 't';
			cur.s.sources[siW].when[fk] = '';
			setDirty(); render(); return;
		}
		if (btn.dataset.delWhen !== undefined && cur) {
			var wp = btn.dataset.delWhen.split(':');
			delete cur.s.sources[Number(wp[0])].when[wp[1]];
			setDirty(); render(); return;
		}

		var act = btn.dataset.act;
		if (act === 'add-src' && cur) {
			cur.s.sources = cur.s.sources || [];
			cur.s.sources.push({ table_id: 0, label: '', unit: 'branch', row_length: 6, price_col: -1, when: {}, match: [] });
			setDirty(); render();
		} else if (act === 'save') {
			var fd = new FormData();
			fd.append('action', 'pgco_wc_admin_save');
			fd.append('nonce', cfg.nonce);
			fd.append('catalog', JSON.stringify(catalog));
			fetch(cfg.ajaxUrl, { method: 'POST', body: fd, credentials: 'same-origin' })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (!res.success) { notice = { msg: res.data && res.data.message || 'خطا در ذخیره.', err: true }; render(); return; }
					catalog = res.data.catalog; dirty = false; notice = { msg: 'نگاشت‌ها با موفقیت ذخیره شدند.', err: false }; render();
				});
		} else if (act === 'export') {
			var blob = new Blob([JSON.stringify(catalog, null, 2)], { type: 'application/json' });
			var a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = 'pgco-weight-catalog.json';
			a.click();
			URL.revokeObjectURL(a.href);
		} else if (act === 'run-test' && cur) {
			var vals = {};
			app.querySelectorAll('[data-test]').forEach(function (el) { vals[el.dataset.test] = el.value; });
			var fd2 = new FormData();
			fd2.append('action', 'pgco_wc_admin_test');
			fd2.append('nonce', cfg.nonce);
			fd2.append('pid', cur.p.id);
			fd2.append('sid', cur.s.id);
			fd2.append('length', (document.getElementById('pgco-wc-live-len') || {}).value || '6');
			fd2.append('qty', (document.getElementById('pgco-wc-live-qty') || {}).value || '1');
			fd2.append('values', JSON.stringify(vals));
			testHtml = '<p class="pgco-wc-muted">در حال محاسبه...</p>'; render();
			fetch(cfg.ajaxUrl, { method: 'POST', body: fd2, credentials: 'same-origin' })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (!res.success) {
						testHtml = '<div class="pgco-wc-notice pgco-wc-notice--err">' + esc(res.data && res.data.message || 'خطا') + '</div>';
					} else {
						var w = res.data.weight;
						var pr = res.data.price;
						var map = { ok: 'قیمت دقیق', estimated: '≈ تقریبی (نزدیک‌ترین ردیف)', contact: 'تماس بگیرید', error: 'خطا' };
						testHtml = '<div class="pgco-wc-result-grid">'
							+ '<div class="pgco-wc-stat">وزن هر متر<strong>' + w.weight_per_meter + ' kg/m</strong></div>'
							+ '<div class="pgco-wc-stat">وزن کل<strong>' + w.total_weight + ' kg (' + w.total_weight_ton + ' تن)</strong></div>'
							+ '<div class="pgco-wc-stat pgco-wc-stat--accent">وضعیت<strong>' + esc(map[pr.status] || pr.status) + '</strong></div>'
							+ '<div class="pgco-wc-stat pgco-wc-stat--accent">قیمت واحد<strong>' + (pr.unit_price ? Number(pr.unit_price).toLocaleString('fa-IR') + ' تومان' : '—') + '</strong></div>'
							+ '<div class="pgco-wc-stat pgco-wc-stat--accent">مبلغ کل<strong>' + (pr.total_price ? Number(pr.total_price).toLocaleString('fa-IR') + ' تومان' : '—') + '</strong></div>'
							+ '</div><h4>جزئیات فنی (فقط ادمین)</h4><pre class="pgco-wc-debug-pre">' + esc(JSON.stringify(pr.debug || {}, null, 2)) + '</pre>';
					}
					render();
				});
		}
	});

	render();
})();
