(function () {
	'use strict';

	if (!window.PGCO_WC_ADMIN) { return; }

	var cfg = window.PGCO_WC_ADMIN;
	var app = document.getElementById('pgco-wc-app');
	if (!app) { return; }

	var catalog = JSON.parse(JSON.stringify(cfg.catalog || { schema: 1, products: [] }));
	var shapes = cfg.shapes || {};
	var funcs = cfg.funcs || [];
	var selP = 0;
	var selS = 0;
	var dirty = false;
	var notice = null;
	var testOut = '';
	var activeFormulaInput = null;

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}

	function shapeIcon(id) {
		return (shapes[id] && shapes[id].icon_svg) ? shapes[id].icon_svg : '';
	}

	function shapeOpts(val) {
		return Object.keys(shapes).map(function (id) {
			return '<option value="' + esc(id) + '"' + (id === val ? ' selected' : '') + '>' + esc(shapes[id].label) + '</option>';
		}).join('');
	}

	function setDirty() {
		dirty = true;
		var el = app.querySelector('.pgco-wc-dirty');
		if (el) { el.hidden = false; }
	}

	function setNotice(msg, isErr) {
		notice = { msg: msg, err: !!isErr };
		render();
	}

	function curP() { return (catalog.products || [])[selP] || null; }
	function curS() {
		var p = curP();
		if (!p) { return null; }
		return (p.subcategories || [])[selS] || null;
	}

	function optionsToText(opts) {
		return (opts || []).map(function (o) {
			if (typeof o === 'object') {
				return o.num !== undefined ? (o.value + '|' + (o.label || o.value) + '|' + o.num) : (o.value + '|' + (o.label || o.value));
			}
			return String(o);
		}).join('\n');
	}

	function textToOptions(txt) {
		return String(txt || '').split(/\r?\n/).map(function (line) {
			line = line.trim();
			if (!line) { return null; }
			var parts = line.split('|');
			var obj = { value: parts[0].trim(), label: (parts[1] || parts[0]).trim() };
			if (parts[2] !== undefined && parts[2].trim() !== '' && !isNaN(Number(parts[2]))) {
				obj.num = Number(parts[2]);
			}
			return obj;
		}).filter(Boolean);
	}

	function render() {
		var p = curP();
		var s = curS();
		var html = '';

		// Sticky top bar
		html += '<div class="pgco-wc-bar">';
		html += '<button type="button" class="button button-primary" data-act="save">ذخیره‌ی تغییرات</button>';
		html += '<span class="pgco-wc-dirty"' + (dirty ? '' : ' hidden') + '>تغییرات ذخیره نشده</span>';
		html += '<span class="pgco-wc-sp"></span>';
		html += '<button type="button" class="button" data-act="export">خروجی JSON</button>';
		html += '<label class="button">ورودی JSON<input type="file" data-act="import" accept="application/json" hidden></label>';
		html += '<button type="button" class="button" data-act="reset">بازگردانی پیش‌فرض</button>';
		html += '</div>';

		if (notice) {
			html += '<div class="pgco-wc-notice ' + (notice.err ? 'pgco-wc-notice--err' : 'pgco-wc-notice--ok') + '">' + esc(notice.msg) + '</div>';
		}

		html += '<div class="pgco-wc-layout">';

		// Sidebar
		html += '<aside class="pgco-wc-side"><h2>مقاطع</h2><ul class="pgco-wc-side__list">';
		(catalog.products || []).forEach(function (pr, i) {
			html += '<li><button type="button" class="pgco-wc-side__b' + (i === selP ? ' is-on' : '') + (pr.active === false ? ' is-off' : '') + '" data-pick-p="' + i + '">'
				+ shapeIcon(pr.shape) + '<span>' + esc(pr.title) + '</span>'
				+ '<span class="pgco-wc-side__meta">' + ((pr.subcategories || []).length) + '</span></button></li>';
		});
		html += '</ul><button type="button" class="button pgco-wc-block" data-act="add-p">+ افزودن مقطع</button></aside>';

		// Main editor
		html += '<main>';
		if (!p) {
			html += '<div class="pgco-wc-empty">هنوز مقطعی وجود ندارد. از ستون راست یک مقطع اضافه کنید.</div>';
		} else {
			// Product card
			html += '<div class="pgco-wc-card">';
			html += '<div class="pgco-wc-card__h"><h3><span class="pgco-wc-shape-preview">' + shapeIcon(p.shape) + '</span>' + esc(p.title) + ' <small class="pgco-wc-muted">(' + esc(p.id) + ')</small></h3>';
			html += '<div class="pgco-wc-act"><label><input type="checkbox" data-p="active"' + (p.active !== false ? ' checked' : '') + '> فعال</label>';
			html += '<button type="button" class="button pgco-wc-mini pgco-wc-del" data-act="del-p">حذف مقطع</button></div></div>';
			html += '<div class="pgco-wc-grid">';
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">عنوان</span><input type="text" data-p="title" value="' + esc(p.title) + '"></label>';
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">شناسه</span><input type="text" class="pgco-wc-mono" data-p="id" value="' + esc(p.id) + '"></label>';
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">توضیح کوتاه</span><input type="text" data-p="subtitle" value="' + esc(p.subtitle || '') + '"></label>';
			html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">شکل شماتیک (آیکن خودکار)</span><select data-p="shape">' + shapeOpts(p.shape) + '</select></label>';
			html += '</div></div>';

			// Subcategory tabs
			html += '<div class="pgco-wc-tabs">';
			(p.subcategories || []).forEach(function (sub, j) {
				html += '<button type="button" class="pgco-wc-tab' + (j === selS ? ' is-on' : '') + (sub.active === false ? ' is-off' : '') + '" data-pick-s="' + j + '">' + esc(sub.title) + '</button>';
			});
			html += '<button type="button" class="button" data-act="add-s">+ افزودن زیردسته</button></div>';

			if (s) {
				html += '<div class="pgco-wc-card">';
				html += '<div class="pgco-wc-card__h"><h3><span class="pgco-wc-shape-preview">' + shapeIcon(s.shape || p.shape) + '</span>' + esc(s.title) + '</h3>';
				html += '<div class="pgco-wc-act"><label><input type="checkbox" data-s="active"' + (s.active !== false ? ' checked' : '') + '> فعال</label>';
				html += '<button type="button" class="button pgco-wc-mini pgco-wc-del" data-act="del-s">حذف زیردسته</button></div></div>';

				html += '<div class="pgco-wc-grid">';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">عنوان زیردسته</span><input type="text" data-s="title" value="' + esc(s.title) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">شناسه</span><input type="text" class="pgco-wc-mono" data-s="id" value="' + esc(s.id) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">توضیح کوتاه</span><input type="text" data-s="subtitle" value="' + esc(s.subtitle || '') + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">شکل شماتیک</span><select data-s="shape">' + shapeOpts(s.shape || p.shape) + '</select></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">چگالی</span><input type="number" step="0.01" data-s="density" value="' + esc(s.density) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">طول‌های استاندارد (با کاما)</span><input type="text" class="pgco-wc-mono" data-s="lengths" value="' + esc((s.lengths || [6]).join(', ')) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">طول پیش‌فرض (متر)</span><input type="number" step="0.1" data-s="default_length" value="' + esc(s.default_length) + '"></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">حالت نمایش طول</span><select data-s="length_mode"><option value="pills"' + ((s.length_mode || 'pills') === 'pills' ? ' selected' : '') + '>دکمه‌های انتخابی</option><option value="input"' + (s.length_mode === 'input' ? ' selected' : '') + '>فیلد ورودی عددی</option></select></label>';
				html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">واحد شمارش</span><input type="text" data-s="count_unit" value="' + esc(s.count_unit || 'شاخه') + '"></label>';
				html += '</div>';

				// Fields editor
				html += '<h4>فیلدهای ورودی</h4>';
				(s.fields || []).forEach(function (f, fi) {
					html += '<div class="pgco-wc-item">';
					html += '<div class="pgco-wc-grid">';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">کلید متغیر</span><input type="text" class="pgco-wc-mono" data-f="' + fi + ':key" value="' + esc(f.key) + '"></label>';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">برچسب فارسی</span><input type="text" data-f="' + fi + ':label" value="' + esc(f.label) + '"></label>';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">نوع</span><select data-f="' + fi + ':type"><option value="number"' + (f.type === 'number' ? ' selected' : '') + '>عددی</option><option value="select"' + (f.type === 'select' ? ' selected' : '') + '>لیست کشویی</option></select></label>';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">واحد</span><input type="text" data-f="' + fi + ':unit" value="' + esc(f.unit || '') + '"></label>';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">مقدار پیش‌فرض</span><input type="text" class="pgco-wc-mono" data-f="' + fi + ':default" value="' + esc(f.default || '') + '"></label>';
					html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">گام (step)</span><input type="number" step="0.01" data-f="' + fi + ':step" value="' + esc(f.step || 1) + '"></label>';
					if (f.type === 'select') {
						html += '<label class="pgco-wc-f pgco-wc-f--wide"><span class="pgco-wc-f__l">گزینه‌ها (هر خط: مقدار|برچسب|عدد اختیاری برای فرمول)</span><textarea rows="3" class="pgco-wc-mono" data-f="' + fi + ':options">' + esc(optionsToText(f.options)) + '</textarea></label>';
					}
					html += '</div>';
					html += '<div class="pgco-wc-act"><button type="button" class="button pgco-wc-mini pgco-wc-del" data-del-f="' + fi + '">حذف فیلد</button></div>';
					html += '</div>';
				});
				html += '<button type="button" class="button" data-act="add-f">+ افزودن فیلد</button>';

				// Formulas editor with clickable chips
				html += '<h4>فرمول‌ها (بدون eval)</h4>';
				html += '<div class="pgco-wc-grid">';
				html += '<label class="pgco-wc-f pgco-wc-f--wide"><span class="pgco-wc-f__l">فرمول وزن هر متر (kg/m)</span><input type="text" class="pgco-wc-mono" data-s="formula_kg_m" value="' + esc(s.formula_kg_m || '') + '"></label>';
				html += '<label class="pgco-wc-f pgco-wc-f--wide"><span class="pgco-wc-f__l">فرمول مساحت مقطع (mm²)</span><input type="text" class="pgco-wc-mono" data-s="formula_area_mm2" value="' + esc(s.formula_area_mm2 || '') + '"></label>';
				html += '</div>';

				// Schematic variable mapping (like Ahanshahr)
				var activeShapeId = s.shape || p.shape;
				var shapeDef = shapes[activeShapeId] || {};
				var shapeParamKeys = shapeDef.params || [];
				if (shapeParamKeys.length) {
					html += '<h4>نگاشت متغیرها روی اضلاع شماتیک (' + esc(shapeDef.label || activeShapeId) + ')</h4>';
					html += '<p class="pgco-wc-muted" style="margin:0 0 8px;">برای هر ضلع شماتیک، کلید متغیر یا فرمول دلخواه (مثل <code>lookup(\'od\', size, \'d\')</code>) وارد کنید؛ اگر خالی باشد، هم‌نام ضلع به‌صورت پیش‌فرض خوانده می‌شود.</p>';
					html += '<div class="pgco-wc-grid">';
					var spMap = (s.shape_params && typeof s.shape_params === 'object') ? s.shape_params : {};
					shapeParamKeys.forEach(function (pk) {
						html += '<label class="pgco-wc-f"><span class="pgco-wc-f__l">ضلع شماتیک: <code>' + esc(pk) + '</code></span><input type="text" class="pgco-wc-mono" placeholder="' + esc(pk) + '" data-sp="' + esc(pk) + '" value="' + esc(spMap[pk] || '') + '"></label>';
					});
					html += '</div>';
				}

				html += '<div class="pgco-wc-chips">';
				(s.fields || []).forEach(function (f) {
					html += '<button type="button" class="pgco-wc-chip" data-ins="' + esc(f.key) + '">' + esc(f.key) + '</button>';
				});
				['density', 'pi', 'length', 'qty'].forEach(function (v) {
					html += '<button type="button" class="pgco-wc-chip" data-ins="' + v + '">' + v + '</button>';
				});
				funcs.forEach(function (fn) {
					html += '<button type="button" class="pgco-wc-chip pgco-wc-chip--fn" data-ins="' + esc(fn) + '()">' + esc(fn) + '()</button>';
				});
				html += '</div>';

				html += '<div class="pgco-wc-act" style="margin-top:12px;">';
				html += '<button type="button" class="button" data-act="test-formula">آزمایش سریع فرمول (ذخیره‌شده)</button>';
				html += '<span class="pgco-wc-muted">جدول‌های قیمت متصل: <strong>' + ((s.sources || []).length) + '</strong> — از منوی «ایندکس قیمت» مدیریت کنید.</span>';
				html += '</div>';
				if (testOut) { html += testOut; }
				html += '</div>';
			}
		}

		html += '</main></div>';
		app.innerHTML = html;
	}

	app.addEventListener('focusin', function (e) {
		if (!e.target.dataset) { return; }
		if (e.target.dataset.s === 'formula_kg_m' || e.target.dataset.s === 'formula_area_mm2') {
			activeFormulaInput = { kind: 's', key: e.target.dataset.s };
		} else if (e.target.dataset.sp !== undefined) {
			activeFormulaInput = { kind: 'sp', key: e.target.dataset.sp };
		}
	});

	app.addEventListener('input', function (e) {
		var el = e.target;
		var p = curP();
		var s = curS();
		if (el.dataset.p && p) {
			if (el.dataset.p === 'active') { p.active = el.checked; }
			else { p[el.dataset.p] = el.value; }
			setDirty();
		} else if (el.dataset.s && s) {
			if (el.dataset.s === 'lengths') {
				s.lengths = el.value.split(/[,\s]+/).map(Number).filter(function (v) { return v > 0; });
			} else if (el.dataset.s === 'density' || el.dataset.s === 'default_length') {
				s[el.dataset.s] = Number(el.value) || 0;
			} else {
				s[el.dataset.s] = el.value;
			}
			setDirty();
		} else if (el.dataset.sp !== undefined && s) {
			if (!s.shape_params || typeof s.shape_params !== 'object') { s.shape_params = {}; }
			if (el.value.trim() === '') { delete s.shape_params[el.dataset.sp]; }
			else { s.shape_params[el.dataset.sp] = el.value; }
			setDirty();
		} else if (el.dataset.f && s) {
			var parts = el.dataset.f.split(':');
			var f = s.fields[Number(parts[0])];
			if (!f) { return; }
			if (parts[1] === 'options') { f.options = textToOptions(el.value); }
			else if (parts[1] === 'step') { f.step = Number(el.value) || 1; }
			else { f[parts[1]] = el.value; }
			setDirty();
		}
	});

	app.addEventListener('change', function (e) {
		var el = e.target;
		var p = curP();
		var s = curS();
		if (el.dataset.act === 'import') {
			var file = el.files[0];
			if (!file) { return; }
			var reader = new FileReader();
			reader.onload = function () {
				try {
					var parsed = JSON.parse(String(reader.result));
					if (!parsed || !Array.isArray(parsed.products)) { throw new Error('bad'); }
					catalog = parsed;
					selP = 0; selS = 0; dirty = true;
					setNotice('فایل JSON بارگذاری شد. برای ثبت نهایی «ذخیره‌ی تغییرات» را بزنید.', false);
				} catch (err) {
					setNotice('فایل JSON نامعتبر است.', true);
				}
			};
			reader.readAsText(file);
			return;
		}
		if (el.dataset.p === 'active' && p) { p.active = el.checked; setDirty(); render(); }
		if (el.dataset.p === 'shape' && p) { p.shape = el.value; setDirty(); render(); }
		if (el.dataset.s === 'active' && s) { s.active = el.checked; setDirty(); render(); }
		if (el.dataset.s === 'shape' && s) { s.shape = el.value; setDirty(); render(); }
		if (el.dataset.s === 'length_mode' && s) { s.length_mode = el.value; setDirty(); }
		if (el.dataset.f && el.dataset.f.endsWith(':type') && s) {
			var fi = Number(el.dataset.f.split(':')[0]);
			s.fields[fi].type = el.value;
			if (el.value === 'select' && !s.fields[fi].options) { s.fields[fi].options = []; }
			setDirty();
			render();
		}
	});

	app.addEventListener('click', function (e) {
		var btn = e.target.closest('button');
		if (!btn) { return; }

		if (btn.dataset.pickP !== undefined) { selP = Number(btn.dataset.pickP); selS = 0; testOut = ''; render(); return; }
		if (btn.dataset.pickS !== undefined) { selS = Number(btn.dataset.pickS); testOut = ''; render(); return; }

		if (btn.dataset.ins !== undefined) {
			var target = activeFormulaInput || { kind: 's', key: 'formula_kg_m' };
			var sel = target.kind === 'sp'
				? 'input[data-sp="' + target.key + '"]'
				: 'input[data-s="' + target.key + '"]';
			var inp = app.querySelector(sel);
			if (inp && curS()) {
				var start = inp.selectionStart || inp.value.length;
				var end = inp.selectionEnd || start;
				inp.value = inp.value.slice(0, start) + btn.dataset.ins + inp.value.slice(end);
				if (target.kind === 'sp') {
					if (!curS().shape_params || typeof curS().shape_params !== 'object') { curS().shape_params = {}; }
					curS().shape_params[target.key] = inp.value;
				} else {
					curS()[target.key] = inp.value;
				}
				setDirty();
				inp.focus();
			}
			return;
		}

		if (btn.dataset.delF !== undefined && curS()) {
			curS().fields.splice(Number(btn.dataset.delF), 1);
			setDirty();
			render();
			return;
		}

		var act = btn.dataset.act;
		if (act === 'add-p') {
			catalog.products.push({ id: 'product-' + Date.now(), title: 'مقطع جدید', subtitle: '', shape: 'pipe', active: true, subcategories: [] });
			selP = catalog.products.length - 1; selS = 0; setDirty(); render();
		} else if (act === 'del-p' && curP()) {
			if (!window.confirm('این مقطع و همه‌ی زیردسته‌های آن حذف شوند؟')) { return; }
			catalog.products.splice(selP, 1); selP = Math.max(0, selP - 1); selS = 0; setDirty(); render();
		} else if (act === 'add-s' && curP()) {
			curP().subcategories.push({ id: 'sub-' + Date.now(), title: 'زیردسته جدید', subtitle: '', shape: curP().shape, active: true, density: 7.85, lengths: [6], default_length: 6, length_unit: 'm', count_unit: 'شاخه', fields: [{ key: 'a', label: 'بعد', type: 'number', unit: 'mm', step: 1, default: '40' }], tables: {}, formula_kg_m: 'a * 0.1', formula_area_mm2: 'a', sources: [] });
			selS = curP().subcategories.length - 1; setDirty(); render();
		} else if (act === 'del-s' && curP() && curS()) {
			if (!window.confirm('این زیردسته حذف شود؟')) { return; }
			curP().subcategories.splice(selS, 1); selS = Math.max(0, selS - 1); setDirty(); render();
		} else if (act === 'add-f' && curS()) {
			curS().fields.push({ key: 'f' + (curS().fields.length + 1), label: 'فیلد جدید', type: 'number', unit: 'mm', step: 1, default: '1' });
			setDirty(); render();
		} else if (act === 'save') {
			var fd = new FormData();
			fd.append('action', 'pgco_wc_admin_save');
			fd.append('nonce', cfg.nonce);
			fd.append('catalog', JSON.stringify(catalog));
			fetch(cfg.ajaxUrl, { method: 'POST', body: fd, credentials: 'same-origin' })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (!res.success) { setNotice(res.data && res.data.message || 'خطا در ذخیره.', true); return; }
					catalog = res.data.catalog; dirty = false; setNotice(res.data.message || 'ذخیره شد.', false);
				})
				.catch(function () { setNotice('خطا در ارتباط با سرور.', true); });
		} else if (act === 'reset') {
			if (!window.confirm('همه‌ی تغییرات با داده‌ی پیش‌فرض جایگزین شوند؟')) { return; }
			var fd2 = new FormData();
			fd2.append('action', 'pgco_wc_admin_reset');
			fd2.append('nonce', cfg.nonce);
			fetch(cfg.ajaxUrl, { method: 'POST', body: fd2, credentials: 'same-origin' })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (!res.success) { setNotice('خطا در بازگردانی.', true); return; }
					catalog = res.data.catalog; selP = 0; selS = 0; dirty = false; setNotice('بازگردانی انجام شد.', false);
				});
		} else if (act === 'export') {
			var blob = new Blob([JSON.stringify(catalog, null, 2)], { type: 'application/json' });
			var a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = 'pgco-weight-catalog.json';
			a.click();
			URL.revokeObjectURL(a.href);
		} else if (act === 'test-formula' && curP() && curS()) {
			var fd3 = new FormData();
			fd3.append('action', 'pgco_wc_admin_test');
			fd3.append('nonce', cfg.nonce);
			fd3.append('pid', curP().id);
			fd3.append('sid', curS().id);
			fd3.append('length', String(curS().default_length || 6));
			fd3.append('qty', '1');
			fd3.append('values', '{}');
			fetch(cfg.ajaxUrl, { method: 'POST', body: fd3, credentials: 'same-origin' })
				.then(function (r) { return r.json(); })
				.then(function (res) {
					if (!res.success) { testOut = '<div class="pgco-wc-notice pgco-wc-notice--err">' + esc(res.data && res.data.message || 'خطا') + '</div>'; }
					else {
						var w = res.data.weight;
						testOut = '<div class="pgco-wc-result-grid">'
							+ '<div class="pgco-wc-stat">وزن هر متر<strong>' + w.weight_per_meter + ' kg/m</strong></div>'
							+ '<div class="pgco-wc-stat">وزن واحد<strong>' + w.unit_weight + ' kg</strong></div>'
							+ '<div class="pgco-wc-stat">مساحت مقطع<strong>' + w.area_mm2 + ' mm²</strong></div>'
							+ '</div>';
					}
					render();
				});
		}
	});

	render();
})();
