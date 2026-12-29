/**
 * Dependency-free pure-JS RTL XLSX workbook builder for PGCO Weight Calculator.
 * Builds a valid OOXML (.xlsx) file with stored ZIP entries, rightToLeft="1", styled header,
 * wrapped cells, column widths, and totals row.
 * Exposes window.PGCOXlsx (and module.exports for Node tests).
 */
(function (root, factory) {
	'use strict';
	if (typeof module === 'object' && module.exports) {
		module.exports = factory();
	} else {
		root.PGCOXlsx = factory();
	}
}(typeof self !== 'undefined' ? self : this, function () {
	'use strict';

	var encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

	function xmlEsc(value) {
		return String(value == null ? '' : value)
			.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
			.replace(/[&<>"']/g, function (ch) {
				return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch];
			});
	}

	function toBytes(str) {
		if (encoder) { return encoder.encode(str); }
		var encoded = encodeURIComponent(str);
		var out = new Uint8Array(encoded.length);
		var len = 0;
		for (var i = 0; i < encoded.length; i++) {
			if (encoded.charAt(i) === '%') {
				out[len++] = parseInt(encoded.substr(i + 1, 2), 16);
				i += 2;
			} else {
				out[len++] = encoded.charCodeAt(i);
			}
		}
		return out.subarray(0, len);
	}

	function crc32(data) {
		var crc = 0xFFFFFFFF;
		for (var i = 0; i < data.length; i++) {
			crc ^= data[i];
			for (var bit = 0; bit < 8; bit++) {
				crc = (crc >>> 1) ^ ((crc & 1) ? 0xEDB88320 : 0);
			}
		}
		return (crc ^ 0xFFFFFFFF) >>> 0;
	}

	function put16(view, off, val) { view.setUint16(off, val, true); }
	function put32(view, off, val) { view.setUint32(off, val >>> 0, true); }

	function buildZip(files) {
		var localParts = [];
		var centralParts = [];
		var offset = 0;
		var now = new Date();
		var dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
		var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);

		files.forEach(function (file) {
			var name = toBytes(file.name);
			var content = toBytes(file.content);
			var crc = crc32(content);

			var local = new Uint8Array(30 + name.length);
			var lv = new DataView(local.buffer);
			put32(lv, 0, 0x04034B50); put16(lv, 4, 20); put16(lv, 6, 0x0800);
			put16(lv, 8, 0); put16(lv, 10, dosTime); put16(lv, 12, dosDate);
			put32(lv, 14, crc); put32(lv, 18, content.length); put32(lv, 22, content.length);
			put16(lv, 26, name.length); put16(lv, 28, 0);
			local.set(name, 30);
			localParts.push(local, content);

			var central = new Uint8Array(46 + name.length);
			var cv = new DataView(central.buffer);
			put32(cv, 0, 0x02014B50); put16(cv, 4, 20); put16(cv, 6, 20);
			put16(cv, 8, 0x0800); put16(cv, 10, 0); put16(cv, 12, dosTime); put16(cv, 14, dosDate);
			put32(cv, 16, crc); put32(cv, 20, content.length); put32(cv, 24, content.length);
			put16(cv, 28, name.length); put16(cv, 30, 0); put16(cv, 32, 0);
			put16(cv, 34, 0); put16(cv, 36, 0); put32(cv, 38, 0); put32(cv, 42, offset);
			central.set(name, 46);
			centralParts.push(central);

			offset += local.length + content.length;
		});

		var centralSize = centralParts.reduce(function (s, p) { return s + p.length; }, 0);
		var eocd = new Uint8Array(22);
		var ev = new DataView(eocd.buffer);
		put32(ev, 0, 0x06054B50); put16(ev, 4, 0); put16(ev, 6, 0);
		put16(ev, 8, files.length); put16(ev, 10, files.length);
		put32(ev, 12, centralSize); put32(ev, 16, offset); put16(ev, 20, 0);

		var total = offset + centralSize + eocd.length;
		var out = new Uint8Array(total);
		var pos = 0;
		localParts.concat(centralParts, [eocd]).forEach(function (part) {
			out.set(part, pos);
			pos += part.length;
		});
		return out;
	}

	function colLetter(n) {
		var s = '';
		while (n > 0) {
			var rem = (n - 1) % 26;
			s = String.fromCharCode(65 + rem) + s;
			n = Math.floor((n - 1) / 26);
		}
		return s;
	}

	function cellXml(colIdx, rowIdx, value, styleIdx, isNum) {
		var ref = colLetter(colIdx) + rowIdx;
		if (isNum && typeof value === 'number' && isFinite(value)) {
			return '<c r="' + ref + '" s="' + styleIdx + '"><v>' + value + '</v></c>';
		}
		return '<c r="' + ref + '" t="inlineStr" s="' + styleIdx + '"><is><t>' + xmlEsc(value) + '</t></is></c>';
	}

	function build(items, totals) {
		items = items || [];
		totals = totals || {};

		var widths = [8, 34, 14, 10, 10, 14, 15, 13, 18, 20, 16];
		var headers = [
			'ردیف', 'مشخصات محصول', 'طول (متر)', 'تعداد', 'واحد',
			'وزن واحد (kg)', 'وزن کل (kg)', 'وزن کل (تن)',
			'قیمت واحد (تومان)', 'مبلغ کل (تومان)', 'وضعیت قیمت'
		];

		var colsXml = '<cols>' + widths.map(function (w, i) {
			return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
		}).join('') + '</cols>';

		var rowsXml = [];
		// Row 1: Title
		rowsXml.push('<row r="1" ht="26" customHeight="1">' + cellXml(1, 1, 'لیست محاسبه وزن و برآورد هزینه آهن‌آلات — پتروگرایش', 1, false) + '</row>');

		// Row 2: Headers
		rowsXml.push('<row r="2" ht="24" customHeight="1">' + headers.map(function (h, i) {
			return cellXml(i + 1, 2, h, 1, false);
		}).join('') + '</row>');

		// Item rows
		items.forEach(function (it, idx) {
			var r = idx + 3;
			var w = it.weight || {};
			var p = it.price || {};
			var statusTxt = p.status === 'ok' ? 'دقیق' : (p.status === 'estimated' ? 'تقریبی (مشابه)' : 'استعلام بگیرید');
			var cells = [
				cellXml(1, r, idx + 1, 2, true),
				cellXml(2, r, it.summary || it.subTitle || '', 3, false),
				cellXml(3, r, Number(it.length || 0), 2, true),
				cellXml(4, r, Number(it.qty || 0), 2, true),
				cellXml(5, r, it.countUnit || 'شاخه', 2, false),
				cellXml(6, r, Number(w.unit_weight || 0), 2, true),
				cellXml(7, r, Number(w.total_weight || 0), 2, true),
				cellXml(8, r, Number(w.total_weight_ton || 0), 2, true),
				p.unit_price ? cellXml(9, r, Number(p.unit_price), 4, true) : cellXml(9, r, '—', 2, false),
				p.total_price ? cellXml(10, r, Number(p.total_price), 4, true) : cellXml(10, r, '—', 2, false),
				cellXml(11, r, statusTxt, 2, false)
			];
			rowsXml.push('<row r="' + r + '">' + cells.join('') + '</row>');
		});

		// Summary row
		var sumRow = items.length + 3;
		rowsXml.push('<row r="' + sumRow + '" ht="24" customHeight="1">'
			+ cellXml(1, sumRow, '', 5, false)
			+ cellXml(2, sumRow, 'جمع کل پروژه', 5, false)
			+ cellXml(3, sumRow, '', 5, false)
			+ cellXml(4, sumRow, '', 5, false)
			+ cellXml(5, sumRow, '', 5, false)
			+ cellXml(6, sumRow, '', 5, false)
			+ cellXml(7, sumRow, Number(totals.weightKg || 0), 5, true)
			+ cellXml(8, sumRow, Number(totals.weightTon || 0), 5, true)
			+ cellXml(9, sumRow, '', 5, false)
			+ cellXml(10, sumRow, Number(totals.price || 0), 5, true)
			+ cellXml(11, sumRow, totals.hasContact ? 'بدون ردیف‌های استعلامی' : '', 5, false)
			+ '</row>');

		var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
			+ '<sheetViews><sheetView workbookViewId="0" rightToLeft="1"/></sheetViews>'
			+ '<sheetFormatPr defaultRowHeight="20"/>'
			+ colsXml
			+ '<sheetData>' + rowsXml.join('') + '</sheetData>'
			+ '<mergeCells count="1"><mergeCell ref="A1:K1"/></mergeCells>'
			+ '</worksheet>';

		var stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
			+ '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>'
			+ '<fonts count="3">'
			+ '<font><sz val="11"/><name val="Tahoma"/></font>'
			+ '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Tahoma"/></font>'
			+ '<font><b/><sz val="11"/><color rgb="FF1F1F1F"/><name val="Tahoma"/></font>'
			+ '</fonts>'
			+ '<fills count="4">'
			+ '<fill><patternFill patternType="none"/></fill>'
			+ '<fill><patternFill patternType="gray125"/></fill>'
			+ '<fill><patternFill patternType="solid"><fgColor rgb="FFD71A20"/></patternFill></fill>'
			+ '<fill><patternFill patternType="solid"><fgColor rgb="FFF4F4F4"/></patternFill></fill>'
			+ '</fills>'
			+ '<borders count="2">'
			+ '<border><left/><right/><top/><bottom/><diagonal/></border>'
			+ '<border><left style="thin"><color rgb="FFDFDFDF"/></left><right style="thin"><color rgb="FFDFDFDF"/></right><top style="thin"><color rgb="FFDFDFDF"/></top><bottom style="thin"><color rgb="FFDFDFDF"/></bottom></border>'
			+ '</borders>'
			+ '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
			+ '<cellXfs count="6">'
			+ '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
			+ '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
			+ '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
			+ '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>'
			+ '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
			+ '<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
			+ '</cellXfs></styleSheet>';

		var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
			+ '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
			+ '<Default Extension="xml" ContentType="application/xml"/>'
			+ '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
			+ '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
			+ '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
			+ '</Types>';

		var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
			+ '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
			+ '</Relationships>';

		var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
			+ '<sheets><sheet name="برآورد وزن و قیمت" sheetId="1" r:id="rId1"/></sheets>'
			+ '</workbook>';

		var wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
			+ '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
			+ '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
			+ '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
			+ '</Relationships>';

		return buildZip([
			{ name: '[Content_Types].xml', content: contentTypes },
			{ name: '_rels/.rels', content: rels },
			{ name: 'xl/workbook.xml', content: wb },
			{ name: 'xl/_rels/workbook.xml.rels', content: wbRels },
			{ name: 'xl/styles.xml', content: stylesXml },
			{ name: 'xl/worksheets/sheet1.xml', content: sheetXml }
		]);
	}

	function download(items, totals, filename) {
		var bytes = build(items, totals);
		var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
		var a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = filename || 'pgco-weight-estimate.xlsx';
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
	}

	return { build: build, download: download };
}));
